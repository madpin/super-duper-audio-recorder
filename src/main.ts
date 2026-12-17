import { App, MarkdownView, Modal, normalizePath, Notice, Plugin, Setting, TFile } from 'obsidian';
import { AudioRecorderSettingTab } from './settings-tab';
import { AudioRecorderSettings, getDefaultSettings } from './settings';
import { bufferToWave } from './wav-exporter';

enum RecordingStatus {
	Idle,
	Recording,
	Paused,
	Saving
}

interface RecordedTrack {
	deviceId: string;
	chunks: Blob[];
}

interface RecordingTrack extends RecordedTrack {
	recorder: MediaRecorder;
	stopped: Promise<void>;
	size: number;
	autosave?: { file: TFile; chunkCount: number };
}

interface RecordingSegment {
	deviceIds: string[];
	format: string;
	mimeType: string | undefined;
	streams: { deviceId: string; stream: MediaStream }[];
	tracks: RecordingTrack[];
	timestamp: string;
	autosaveErrorShown?: boolean;
}

class AudioRecorderPlugin extends Plugin {
	settings: AudioRecorderSettings;
	private recording: RecordingSegment | null = null;
	private opening: RecordingSegment | null = null;
	private pendingSave: Promise<void> = Promise.resolve();
	private activeAutosave: { segment: RecordingSegment; write: Promise<void> } | null = null;
	private unloading = false;
	private statusBarItem: HTMLElement | null = null;
	private recordingStatus: RecordingStatus = RecordingStatus.Idle;
	private autoSaveTimer: number | null = null;
	private splitTimer: number | null = null;
	private readonly MAX_FILE_SIZE = 500 * 1024 * 1024;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new AudioRecorderSettingTab(this.app, this));
		this.registerCommands();
		this.addRibbonIcon('microphone', 'Start/Stop Recording', () => this.toggleRecording());
		this.setupStatusBar();
	}

	onunload() {
		this.unloading = true;
		this.statusBarItem = null;
		void this.stopRecording(false);
	}

	async loadSettings() {
		const saved: Partial<AudioRecorderSettings> & Record<string, unknown> = (await this.loadData()) ?? {};
		for (const key of ['bitrate', 'startStopHotkey', 'pauseHotkey', 'resumeHotkey', 'useSourceNamesForTracks']) {
			delete saved[key];
		}
		this.settings = Object.assign(getDefaultSettings(), saved);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private registerCommands() {
		this.addCommand({
			id: 'start-stop-recording',
			name: 'Start/Stop Recording',
			callback: () => this.toggleRecording()
		});
		this.addCommand({
			id: 'pause-resume-recording',
			name: 'Pause/Resume Recording',
			callback: () => this.togglePauseResume()
		});
		this.addCommand({
			id: 'select-audio-input-device',
			name: 'Select Audio Input Device',
			callback: () => this.showDeviceSelectionModal()
		});
	}

	private setupStatusBar() {
		this.statusBarItem = this.addStatusBarItem();
		this.updateStatusBar();
	}

	private log(message: string, isError = false) {
		if (this.settings.debug || isError) {
			console.log(`[AudioRecorder${isError ? ' ERROR' : ' Debug'}] ${message}`);
		}
	}

	private updateStatusBar() {
		if (!this.statusBarItem) return;

		switch (this.recordingStatus) {
			case RecordingStatus.Recording:
				this.statusBarItem.setText('Recording 🎙️...');
				this.statusBarItem.addClass('is-recording');
				break;
			case RecordingStatus.Paused:
				this.statusBarItem.setText('Recording paused 🎙️');
				this.statusBarItem.addClass('is-recording');
				break;
			case RecordingStatus.Saving:
				this.statusBarItem.setText('Saving recording…');
				this.statusBarItem.removeClass('is-recording');
				break;
			case RecordingStatus.Idle:
			default:
				this.statusBarItem.setText('');
				this.statusBarItem.removeClass('is-recording');
				break;
		}
	}

	private async toggleRecording() {
		if (this.recording || this.opening) {
			await this.stopRecording();
		} else {
			await this.startRecording();
		}
	}

	private async startRecording() {
		if (this.unloading) return;
		if (this.recordingStatus === RecordingStatus.Saving) {
			new Notice('Wait for the previous recording to finish saving');
			return;
		}
		if (this.opening) return;

		try {
			const format = this.settings.recordingFormat;
			const mimeType = format === 'wav' ? 'audio/webm;codecs=opus' : `audio/${format};codecs=opus`;
			const supported = MediaRecorder.isTypeSupported(mimeType);
			if (format !== 'wav' && !supported) {
				throw new Error(`The format ${mimeType} is not supported in this browser.`);
			}

			const segment = await this.openRecording(format, supported ? mimeType : undefined);
			if (!segment || this.recording !== segment) return;
			this.recordingStatus = RecordingStatus.Recording;
			this.updateStatusBar();
			this.startTimers();
			new Notice('Recording started');
		} catch (error) {
			new Notice(`Error starting recording: ${error.message}`);
			this.log(`Error in startRecording: ${error}`, true);
		}
	}

	private async openRecording(format: string, mimeType: string | undefined, previous?: RecordingSegment) {
		const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
		const segment: RecordingSegment = { format, mimeType, deviceIds: [], streams: [], tracks: [], timestamp };
		this.opening = segment;
		try {
			segment.deviceIds = previous?.deviceIds ?? await this.getRecordingDeviceIds();
			for (const deviceId of segment.deviceIds) {
				if (this.opening !== segment) return;
				const stream = await this.getAudioStream(deviceId);
				segment.streams.push({ deviceId, stream });
			}
			if (this.opening !== segment || (previous && this.recordingStatus !== RecordingStatus.Recording)) return;

			for (const { deviceId, stream } of segment.streams) {
				const recorder = new MediaRecorder(stream, { mimeType });
				const stopped = new Promise<void>(resolve => {
					recorder.addEventListener('stop', () => resolve(), { once: true });
				});
				const track: RecordingTrack = { deviceId, chunks: [], recorder, stopped, size: 0 };
				segment.tracks.push(track);
				recorder.ondataavailable = ({ data }) => {
					if (data.size === 0) return;
					track.chunks.push(data);
					track.size += data.size;
					if (track.size > this.MAX_FILE_SIZE && this.recording === segment) {
						void this.splitRecording(true);
					}
				};
				recorder.onerror = () => {
					if (this.recording !== segment) return;
					new Notice('Recording error. Saving captured audio');
					void this.stopRecording(false);
				};
				recorder.start(10000);
			}

			this.recording = segment;
			if (previous) this.finishRecording(previous);
			return segment;
		} catch (error) {
			if (this.opening === segment) throw error;
		} finally {
			if (this.opening === segment) this.opening = null;
			if (this.recording !== segment) this.releaseRecording(segment);
		}
	}

	private startTimers() {
		this.stopTimers();
		if (this.settings.autoSaveInterval > 0) {
			this.autoSaveTimer = window.setInterval(() => this.autoSave(), this.settings.autoSaveInterval * 60 * 1000);
		}
		if (this.settings.splitFileDuration > 0) {
			this.splitTimer = window.setInterval(() => this.splitRecording(), this.settings.splitFileDuration * 60 * 1000);
		}
	}

	private stopTimers() {
		if (this.autoSaveTimer) {
			clearInterval(this.autoSaveTimer);
			this.autoSaveTimer = null;
		}
		if (this.splitTimer) {
			clearInterval(this.splitTimer);
			this.splitTimer = null;
		}
	}

	private async autoSave() {
		const segment = this.recording;
		if (!segment || this.activeAutosave) return;

		const write = this.writeAutosaves(segment);
		this.activeAutosave = { segment, write };
		try {
			await write;
		} finally {
			this.activeAutosave = null;
		}
	}

	private async writeAutosaves(segment: RecordingSegment) {
		const vault = this.app.vault;
		for (const [index, track] of segment.tracks.entries()) {
			const chunkCount = track.chunks.length;
			if (chunkCount === (track.autosave?.chunkCount ?? 0)) continue;

			try {
				const mimeType = track.chunks[0].type || track.recorder.mimeType;
				const blob = new Blob(track.chunks, { type: mimeType });
				const data = await blob.arrayBuffer();
				let file = track.autosave?.file;
				if (file) {
					if (vault.getAbstractFileByPath(file.path) !== file) {
						throw new Error(`Autosave file is missing at ${file.path}`);
					}
					await vault.modifyBinary(file, data);
				} else {
					const extension = mimeType.split(';')[0].split('/')[1]?.trim().toLowerCase().replace(/^x-/, '');
					if (!extension) throw new Error('Could not determine the recording container');
					const sourceName = await this.getAudioSourceName(track.deviceId);
					const fileName = `${this.settings.filePrefix}-track-${index + 1}-${sourceName}-${segment.timestamp}-autosave.${extension}`;
					file = await this.createAudioFile(fileName, data);
				}
				track.autosave = { file, chunkCount };
			} catch (error) {
				this.log(`Error writing autosave for track ${index + 1}: ${error}`, true);
				if (!segment.autosaveErrorShown) {
					segment.autosaveErrorShown = true;
					new Notice(`Error writing recording autosave: ${error.message}`);
				}
			}
		}
	}

	private async splitRecording(sizeLimitReached = false) {
		const previous = this.recording;
		if (!previous || this.opening || this.recordingStatus !== RecordingStatus.Recording) return;

		try {
			this.log('Splitting recording...');
			const segment = await this.openRecording(previous.format, previous.mimeType, previous);
			if (segment && this.recording === segment) this.startTimers();
		} catch (error) {
			this.log(`Error in splitRecording: ${error}`, true);
			if (sizeLimitReached && this.recording === previous) {
				new Notice(`Could not split recording at the file size limit. Saving captured audio: ${error.message}`);
				await this.stopRecording(false);
			} else {
				new Notice(`Error splitting recording: ${error.message}`);
			}
		}
	}

	private async stopRecording(showNotice = true) {
		this.stopTimers();
		if (this.opening) {
			const opening = this.opening;
			this.opening = null;
			this.releaseRecording(opening);
		}

		const segment = this.recording;
		if (!segment) return;
		this.recording = null;
		this.recordingStatus = RecordingStatus.Saving;
		try {
			this.finishRecording(segment);
			this.updateStatusBar();
			if (showNotice) new Notice('Recording stopped');
			await this.pendingSave;
		} finally {
			this.recordingStatus = RecordingStatus.Idle;
			this.updateStatusBar();
		}
	}

	private releaseRecording(segment: RecordingSegment): Promise<void>[] {
		try {
			return segment.tracks.map(({ recorder, stopped }) => {
				try {
					if (recorder.state !== 'inactive') recorder.stop();
					return stopped;
				} catch (error) {
					this.log(`Error stopping recorder: ${error}`, true);
					return Promise.resolve();
				}
			});
		} finally {
			for (const { stream } of segment.streams.splice(0)) {
				stream.getTracks().forEach(track => track.stop());
			}
		}
	}

	private finishRecording(segment: RecordingSegment) {
		const stops = this.releaseRecording(segment);
		// The final dataavailable event arrives before the stop event.
		const tracks = Promise.all(stops).then(() => segment.tracks.map(({ deviceId, chunks }) => ({
			deviceId,
			chunks: chunks.slice()
		})));
		const autosave = this.activeAutosave?.segment === segment ? this.activeAutosave.write : undefined;
		this.pendingSave = this.pendingSave.then(async () => {
			// A tick may still be creating an autosave when the segment stops.
			await autosave;
			const { fileLinks, complete } = await this.saveRecording(await tracks, segment.format).catch(error => {
				this.noticeKeptAutosaves(segment);
				throw error;
			});
			if (complete) {
				await this.deleteAutosaves(segment);
			} else {
				this.noticeKeptAutosaves(segment);
			}
			if (fileLinks.length > 0) {
				if (!this.unloading) this.insertFileLinks(fileLinks);
				new Notice(`Saved ${fileLinks.length} audio file(s)`);
			} else if (complete) {
				new Notice('No audio data recorded');
			}
		}).catch(error => {
			this.log(`Error saving recording: ${error}`, true);
			new Notice(`Error saving recording: ${error.message}`);
		});
	}

	private noticeKeptAutosaves(segment: RecordingSegment) {
		const paths = segment.tracks.map(track => track.autosave?.file.path).filter(Boolean);
		if (paths.length > 0) new Notice(`Final save incomplete. Autosave copies kept at ${paths.join(', ')}`);
	}

	private async deleteAutosaves(segment: RecordingSegment) {
		const vault = this.app.vault;
		for (const track of segment.tracks) {
			const file = track.autosave?.file;
			if (!file) continue;
			try {
				if (vault.getAbstractFileByPath(file.path) === file) await vault.delete(file);
				delete track.autosave;
			} catch (error) {
				this.log(`Error deleting autosave ${file.path}: ${error}`, true);
				new Notice(`Could not delete autosave at ${file.path}: ${error.message}`);
			}
		}
	}

	private togglePauseResume() {
		const segment = this.recording;
		if (!segment) {
			new Notice('No active recording to pause or resume');
			return;
		}

		try {
			if (this.recordingStatus === RecordingStatus.Recording) {
				segment.tracks.forEach(({ recorder }) => recorder.pause());
				this.recordingStatus = RecordingStatus.Paused;
				new Notice('Recording paused');
			} else {
				segment.tracks.forEach(({ recorder }) => recorder.resume());
				this.recordingStatus = RecordingStatus.Recording;
				new Notice('Recording resumed');
			}
			this.updateStatusBar();
		} catch (error) {
			new Notice(`Error changing recording state: ${error.message}`);
			void this.stopRecording(false);
		}
	}

	private async getRecordingDeviceIds(): Promise<string[]> {
		if (!this.settings.enableMultiTrack) return [this.settings.audioDeviceId];

		const devices = await this.getAudioInputDevices();
		const available = new Set(devices.map(device => device.deviceId));
		const selected: string[] = [];
		for (let number = 1; number <= this.settings.maxTracks; number++) {
			const deviceId = this.settings.trackAudioSources[number];
			if (deviceId && available.has(deviceId)) selected.push(deviceId);
		}
		if (!selected.length) throw new Error('Select at least one available audio input in the multi-track settings');
		return selected;
	}

	private async getAudioStream(deviceId?: string): Promise<MediaStream> {
		return navigator.mediaDevices.getUserMedia({
			audio: {
				deviceId: deviceId ? { exact: deviceId } : undefined,
				sampleRate: this.settings.sampleRate
			}
		});
	}

	private async getAudioInputDevices(): Promise<MediaDeviceInfo[]> {
		const devices = await navigator.mediaDevices.enumerateDevices();
		return devices.filter(device => device.kind === 'audioinput');
	}

	private async saveRecording(tracks: RecordedTrack[], format: string) {
		const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
		const tracksWithAudio = tracks.filter(({ chunks }) => chunks.some(chunk => chunk.size > 0));
		if (tracksWithAudio.length === 0) return { fileLinks: [], complete: true };

		if (this.settings.outputMode === 'single') {
			try {
				const mergedAudio = await this.mergeAudioTracks(tracksWithAudio, format);
				const fileName = `${this.settings.filePrefix}-combined-${timestamp}.wav`;
				const filePath = await this.saveAudioFile(mergedAudio, fileName);
				return { fileLinks: filePath ? [filePath] : [], complete: filePath !== null };
			} catch (error) {
				this.log(`Failed to merge tracks: ${error}`, true);
			}
		}

		const fileLinks = await this.saveTracksSeparately(tracksWithAudio, format, timestamp, tracks.length > 1);
		return { fileLinks, complete: fileLinks.length === tracksWithAudio.length };
	}

	private async saveTracksSeparately(tracks: RecordedTrack[], format: string, timestamp: string, multiTrack: boolean) {
		const fileLinks: string[] = [];
		for (const [index, { deviceId, chunks }] of tracks.entries()) {
			const audioBlob = new Blob(chunks, { type: `audio/${format}` });
			const sourceName = await this.getAudioSourceName(deviceId);
			const trackName = multiTrack ? `track-${index + 1}-${sourceName}` : sourceName;
			const fileName = `${this.settings.filePrefix}-${trackName}-${timestamp}.${format}`;
			const filePath = await this.saveAudioFile(audioBlob, fileName);
			if (filePath) fileLinks.push(filePath);
		}
		return fileLinks;
	}

	private async mergeAudioTracks(tracks: RecordedTrack[], format: string): Promise<Blob> {
		const audioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
		const audioContext = new (window.AudioContext || audioWindow.webkitAudioContext)();
		const sampleRate = audioContext.sampleRate;
		let buffers: (AudioBuffer | null)[];
		try {
			buffers = await Promise.all(tracks.map(async ({ chunks }) => {
				if (chunks.length === 0) return null;
				const blob = new Blob(chunks, { type: `audio/${format}` });
				const arrayBuffer = await blob.arrayBuffer();
				return audioContext.decodeAudioData(arrayBuffer);
			}));
		} finally {
			await audioContext.close();
		}

		const validBuffers = buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);
		if (validBuffers.length === 0) {
			throw new Error('No audio data recorded');
		}

		const longestDuration = Math.max(...validBuffers.map(buffer => buffer.duration));
		const offlineContext = new OfflineAudioContext(2, Math.ceil(sampleRate * longestDuration), sampleRate);

		validBuffers.forEach(buffer => {
			const source = offlineContext.createBufferSource();
			source.buffer = buffer;
			source.connect(offlineContext.destination);
			source.start(0);
		});

		const renderedBuffer = await offlineContext.startRendering();
		return bufferToWave(renderedBuffer, renderedBuffer.length);
	}

	private async ensureSaveFolder(folder: string) {
		let path = '';
		for (const part of folder.split('/').filter(Boolean)) {
			path = path ? `${path}/${part}` : part;
			if (await this.app.vault.adapter.exists(path)) continue;
			try {
				await this.app.vault.createFolder(path);
			} catch (error) {
				if (!(await this.app.vault.adapter.exists(path))) throw error;
			}
		}
	}

	private async saveAudioFile(audioBlob: Blob, fileName: string): Promise<string | null> {
		if (audioBlob.size === 0) {
			this.log(`Skipping empty file: ${fileName}`);
			return null;
		}

		try {
			const arrayBuffer = await audioBlob.arrayBuffer();
			return (await this.createAudioFile(fileName, arrayBuffer)).path;
		} catch (error) {
			this.log(`Error saving audio file ${fileName}: ${error}`, true);
			new Notice(`Error saving recording: ${error.message}`);
			return null;
		}
	}

	private async createAudioFile(fileName: string, arrayBuffer: ArrayBuffer) {
		const folder = normalizePath(this.settings.saveFolder);
		await this.ensureSaveFolder(folder);
		let sanitizedFileName = fileName.replace(/[\\\\/:*?"<>|]/g, '-');
		let filePath = normalizePath(folder + '/' + sanitizedFileName);

		let counter = 1;
		while (await this.app.vault.adapter.exists(filePath)) {
			const parts = sanitizedFileName.split('.');
			const ext = parts.pop();
			const name = parts.join('.');
			sanitizedFileName = `${name}_${counter}.${ext}`;
			filePath = normalizePath(folder + '/' + sanitizedFileName);
			counter++;
		}

		return this.app.vault.createBinary(filePath, arrayBuffer);
	}

	private insertFileLinks(fileLinks: string[]) {
		const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
		if (editor) {
			const links = fileLinks.map(path => `![[${path}]]`).join('\n');
			editor.replaceSelection(links + '\n');
		}
	}

	private async getAudioSourceName(deviceId: string): Promise<string> {
		try {
			const devices = await this.getAudioInputDevices();
			const device = devices.find(d => d.deviceId === deviceId);
			return device ? device.label.replace(/[^a-zA-Z0-9]/g, '') || `Device${deviceId}` : 'DefaultDevice';
		} catch (error) {
			this.log(`Error looking up audio source: ${error}`, true);
			return 'DefaultDevice';
		}
	}

	private async showDeviceSelectionModal() {
		const devices = await this.getAudioInputDevices();
		if (devices.length === 0) {
			new Notice('No audio input devices found');
			return;
		}
		new SelectInputDeviceModal(this.app, this, devices).open();
	}
}

class SelectInputDeviceModal extends Modal {
	constructor(app: App, private plugin: AudioRecorderPlugin, private devices: MediaDeviceInfo[]) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;

		new Setting(contentEl).setName('Select audio input device').setHeading();
		const dropdown = contentEl.createEl('select');
		this.devices.forEach(device => {
			const option = dropdown.createEl('option');
			option.value = device.deviceId;
			option.text = device.label || `Device ${device.deviceId}`;
			if (device.deviceId === this.plugin.settings.audioDeviceId) {
				option.selected = true;
			}
		});

		const button = contentEl.createEl('button', { text: 'Select' });
		button.onclick = async () => {
			const selectedDeviceId = dropdown.value;
			this.plugin.settings.audioDeviceId = selectedDeviceId;
			await this.plugin.saveSettings();
			new Notice(`Selected audio device: ${dropdown.selectedOptions[0].text}`);
			this.close();
		};
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}

export default AudioRecorderPlugin;
