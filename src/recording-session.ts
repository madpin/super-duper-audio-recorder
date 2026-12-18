// Recording lifecycle, segment rotation, autosaves and final saves.
import { RecordedTrack, RecordingPorts, RecordingStatus, SYSTEM_AUDIO_SOURCE, SYSTEM_AUDIO_UNAVAILABLE } from './ports';
import { getCaptureMimeType, getContainerExtension, getMobileCaptureMimeType, getSupportedFormats, resolveRecordingFormat } from './recording-format';
import type { AudioRecorderSettings } from './settings';

interface RecordingTrack<File> extends RecordedTrack {
	recorder: MediaRecorder;
	stopped: Promise<void>;
	size: number;
	autosave?: { file: File; chunkCount: number };
}

interface FinalTrack extends RecordedTrack {
	number: number;
	mimeType: string;
}

interface RecordingSegment<File> {
	deviceIds: string[];
	multiTrack: boolean;
	format: string;
	mimeType: string | undefined;
	streams: { deviceId: string; stream: MediaStream }[];
	tracks: RecordingTrack<File>[];
	outputs: Set<File>;
	timestamp: string;
	autosaveErrorShown?: boolean;
	sizeLimitReached?: boolean;
}

export class RecordingSession<File extends { path: string }> {
	private recording: RecordingSegment<File> | null = null;
	private opening: RecordingSegment<File> | null = null;
	private readonly finishing = new Set<RecordingSegment<File>>();
	private pendingSave: Promise<void> = Promise.resolve();
	private activeAutosave: { segment: RecordingSegment<File>; write: Promise<void> } | null = null;
	private unloading = false;
	private recordingStatus: RecordingStatus = RecordingStatus.Idle;
	private autoSaveTimer: number | null = null;
	private splitTimer: number | null = null;

	constructor(
		private readonly getSettings: () => AudioRecorderSettings,
		private readonly ports: RecordingPorts<File>,
		private readonly maxFileSize = 500 * 1024 * 1024
	) {}

	private get settings() {
		return this.getSettings();
	}

	isFileBusy(file: File): boolean {
		if (this.ports.vault.isCreating(file.path)) return true;
		const segments = [...this.finishing, this.recording];
		return segments.some(segment => segment && (segment.outputs.has(file) || segment.tracks.some(track => track.autosave?.file === file)));
	}

	unload() {
		this.unloading = true;
		void this.stopRecording(false);
	}

	private log(message: string, isError = false) {
		if (this.settings.debug || isError) {
			console.log(`[AudioRecorder${isError ? ' ERROR' : ' Debug'}] ${message}`);
		}
	}

	async toggleRecording() {
		if (this.recording || this.opening) {
			await this.stopRecording();
		} else {
			await this.startRecording();
		}
	}

	async stopWhenHidden() {
		if (!this.recording && !this.opening) return;
		this.ports.notice(this.recording
			? 'Obsidian moved to the background. Stopping and saving the recording'
			: 'Recording canceled because Obsidian moved to the background');
		await this.stopRecording(false);
	}

	private getCaptureFormat() {
		const isSupported = (type: string) => this.ports.isTypeSupported(type);
		if (this.ports.mobilePlatform) {
			const mimeType = getMobileCaptureMimeType(this.ports.mobilePlatform, isSupported);
			const format = mimeType && getContainerExtension(mimeType);
			if (!format) throw new Error('No supported mobile recording format is available. Update Obsidian or your device and try again.');
			return { format, mimeType };
		}
		const format = resolveRecordingFormat(this.settings.recordingFormat, getSupportedFormats(isSupported));
		return { format, mimeType: getCaptureMimeType(format, isSupported) };
	}

	private async startRecording() {
		if (this.unloading) return;
		if (this.recordingStatus === RecordingStatus.Saving) {
			this.ports.notice('Wait for the previous recording to finish saving');
			return;
		}
		if (this.opening) return;

		try {
			const { format, mimeType } = this.getCaptureFormat();
			const segment = await this.openRecording(format, mimeType);
			if (!segment || this.recording !== segment) return;
			this.recordingStatus = RecordingStatus.Recording;
			this.ports.updateStatus(this.recordingStatus);
			this.startTimers();
			this.ports.notice('Recording started');
		} catch (error) {
			if (this.ports.mobilePlatform && (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError')) {
				this.ports.notice('Microphone access was denied. Allow microphone access for Obsidian in your device settings, then try recording again.');
			} else {
				this.ports.notice(`Error starting recording: ${error.message}`);
			}
			this.log(`Error in startRecording: ${error}`, true);
		}
	}

	private async openRecording(format: string, mimeType: string | undefined, previous?: RecordingSegment<File>) {
		const timestamp = this.ports.clock.now().toISOString().replace(/[:.]/g, "-");
		const multiTrack = previous?.multiTrack ?? (!this.ports.mobilePlatform && this.settings.enableMultiTrack);
		const segment: RecordingSegment<File> = { format, mimeType, multiTrack, deviceIds: [], streams: [], tracks: [], outputs: new Set(), timestamp };
		this.opening = segment;
		try {
			const savedIds = previous?.deviceIds ?? this.getSavedSourceIds(multiTrack);
			let systemStream: MediaStream | undefined;
			if (multiTrack && !previous && savedIds.includes(SYSTEM_AUDIO_SOURCE)) {
				// Display capture needs the activation from the recording command.
				systemStream = await this.ports.captureSystemAudio();
				segment.streams.push({ deviceId: SYSTEM_AUDIO_SOURCE, stream: systemStream });
				if (this.opening !== segment) return;
			}
			segment.deviceIds = previous ? savedIds : await this.getRecordingDeviceIds(segment, savedIds);
			const systemIndex = multiTrack ? segment.deviceIds.indexOf(SYSTEM_AUDIO_SOURCE) : -1;
			for (const [index, deviceId] of segment.deviceIds.entries()) {
				if (this.opening !== segment) return;
				if (systemStream && index === systemIndex) continue;
				let stream: MediaStream;
				if (multiTrack && deviceId === SYSTEM_AUDIO_SOURCE) {
					// Cloning a live source lets timed splits proceed without a new display request.
					const source = previous?.streams[index].stream ?? systemStream;
					if (!source) throw new Error(SYSTEM_AUDIO_UNAVAILABLE);
					stream = source.clone();
				} else {
					stream = await this.ports.getAudioStream(deviceId, this.settings.sampleRate);
				}
				segment.streams.splice(index, 0, { deviceId, stream });
			}
			if (segment.streams.some(({ deviceId, stream }) =>
				deviceId === SYSTEM_AUDIO_SOURCE && stream.getAudioTracks()[0]?.readyState !== 'live')) {
				throw new Error(SYSTEM_AUDIO_UNAVAILABLE);
			}
			if (this.opening !== segment || (previous && this.recordingStatus !== RecordingStatus.Recording)) return;

			for (const { deviceId, stream } of segment.streams) {
				const recorder = this.ports.createRecorder(stream, mimeType);
				const stopped = new Promise<void>(resolve => {
					recorder.addEventListener('stop', () => {
						resolve();
						if (this.recording !== segment) return;
						this.ports.notice('Recording stopped because an audio input ended. Saving captured audio');
						void this.stopRecording(false);
					}, { once: true });
				});
				const track: RecordingTrack<File> = { deviceId, chunks: [], recorder, stopped, size: 0 };
				segment.tracks.push(track);
				recorder.ondataavailable = ({ data }) => {
					if (data.size === 0) return;
					track.chunks.push(data);
					track.size += data.size;
					if (track.size > this.maxFileSize && recorder.state !== 'inactive' && this.recording === segment) {
						void this.splitRecording(true);
					}
				};
				recorder.onerror = () => {
					if (this.recording !== segment) return;
					this.ports.notice('Recording error. Saving captured audio');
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
			this.autoSaveTimer = this.ports.clock.setInterval(() => this.autoSave(), this.settings.autoSaveInterval * 60 * 1000);
		}
		if (this.settings.splitFileDuration > 0) {
			this.splitTimer = this.ports.clock.setInterval(() => this.splitRecording(), this.settings.splitFileDuration * 60 * 1000);
		}
	}

	private stopTimers() {
		if (this.autoSaveTimer) {
			this.ports.clock.clearInterval(this.autoSaveTimer);
			this.autoSaveTimer = null;
		}
		if (this.splitTimer) {
			this.ports.clock.clearInterval(this.splitTimer);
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

	private async writeAutosaves(segment: RecordingSegment<File>) {
		const vault = this.ports.vault;
		for (const [index, track] of segment.tracks.entries()) {
			const chunkCount = track.chunks.length;
			const checkpoint = track.autosave;
			if (chunkCount === 0) continue;

			try {
				if (chunkCount === checkpoint?.chunkCount && vault.isCurrent(checkpoint.file)) continue;
				const mimeType = track.chunks[0].type || track.recorder.mimeType;
				const blob = new Blob(track.chunks, { type: mimeType });
				const data = await blob.arrayBuffer();
				let file = checkpoint?.file;
				if (file && vault.isCurrent(file)) {
					await vault.modifyBinary(file, data);
				} else if (file) {
					const separator = file.path.lastIndexOf('/');
					const folder = separator === -1 ? '' : file.path.slice(0, separator);
					file = await vault.createAudioFile(folder, file.path.slice(separator + 1), data);
				} else {
					const extension = getContainerExtension(mimeType);
					if (!extension) throw new Error('Could not determine the recording container');
					const trackName = await this.getTrackName(track.deviceId, index + 1, segment.multiTrack);
					const fileName = `${this.settings.filePrefix}-${trackName}-${segment.timestamp}-autosave.${extension}`;
					file = await vault.createAudioFile(this.settings.saveFolder, fileName, data);
				}
				track.autosave = { file, chunkCount };
			} catch (error) {
				this.log(`Error writing autosave for track ${index + 1}: ${error}`, true);
				if (!segment.autosaveErrorShown) {
					segment.autosaveErrorShown = true;
					this.ports.notice(`Error writing recording autosave: ${error.message}`);
				}
			}
		}
	}

	private async splitRecording(sizeLimitReached = false) {
		const previous = this.recording;
		if (!previous) return;
		if (sizeLimitReached) previous.sizeLimitReached = true;
		if (this.opening || this.recordingStatus !== RecordingStatus.Recording) return;

		try {
			this.log('Splitting recording...');
			const segment = await this.openRecording(previous.format, previous.mimeType, previous);
			if (segment && this.recording === segment) this.startTimers();
		} catch (error) {
			this.log(`Error in splitRecording: ${error}`, true);
			if (previous.sizeLimitReached && this.recording === previous) {
				this.ports.notice(`Could not split recording at the file size limit. Saving captured audio: ${error.message}`);
				await this.stopRecording(false);
			} else {
				this.ports.notice(`Error splitting recording: ${error.message}`);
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
			this.ports.updateStatus(this.recordingStatus);
			if (showNotice) this.ports.notice('Recording stopped');
			await this.pendingSave;
		} finally {
			this.recordingStatus = RecordingStatus.Idle;
			this.ports.updateStatus(this.recordingStatus);
		}
	}

	private releaseRecording(segment: RecordingSegment<File>): Promise<void>[] {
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

	private finishRecording(segment: RecordingSegment<File>) {
		this.finishing.add(segment);
		const stops = this.releaseRecording(segment);
		// The final dataavailable event arrives before the stop event.
		const tracks = Promise.all(stops).then(() => segment.tracks.map(({ deviceId, chunks, recorder }, index) => ({
			deviceId,
			chunks: chunks.slice(),
			number: index + 1,
			mimeType: chunks[0]?.type || recorder.mimeType
		})));
		const autosave = this.activeAutosave?.segment === segment ? this.activeAutosave.write : undefined;
		this.pendingSave = this.pendingSave.then(async () => {
			// A tick may still be creating an autosave when the segment stops.
			await autosave;
			const { fileLinks, complete } = await this.saveRecording(await tracks, segment).catch(error => {
				this.noticeKeptAutosaves(segment);
				throw error;
			});
			if (complete) {
				await this.deleteAutosaves(segment);
			} else {
				this.noticeKeptAutosaves(segment);
			}
			if (fileLinks.length > 0) {
				if (!this.unloading) this.ports.insertFileLinks(fileLinks);
				this.ports.notice(`Saved ${fileLinks.length} audio file(s)`);
			} else if (complete) {
				this.ports.notice('No audio data recorded');
			}
		}).catch(error => {
			this.log(`Error saving recording: ${error}`, true);
			this.ports.notice(`Error saving recording: ${error.message}`);
		}).finally(() => {
			this.finishing.delete(segment);
		});
	}

	private noticeKeptAutosaves(segment: RecordingSegment<File>) {
		const paths = segment.tracks.flatMap(({ autosave }) =>
			autosave && this.ports.vault.isCurrent(autosave.file) ? [autosave.file.path] : []);
		if (paths.length > 0) this.ports.notice(`Final save incomplete. Autosave copies kept at ${paths.join(', ')}`);
	}

	private async deleteAutosaves(segment: RecordingSegment<File>) {
		const vault = this.ports.vault;
		for (const track of segment.tracks) {
			const file = track.autosave?.file;
			if (!file) continue;
			try {
				if (vault.isCurrent(file)) await vault.delete(file);
				delete track.autosave;
			} catch (error) {
				this.log(`Error deleting autosave ${file.path}: ${error}`, true);
				this.ports.notice(`Could not delete autosave at ${file.path}: ${error.message}`);
			}
		}
	}

	togglePauseResume() {
		const segment = this.recording;
		if (!segment) {
			this.ports.notice('No active recording to pause or resume');
			return;
		}

		try {
			if (this.recordingStatus === RecordingStatus.Recording) {
				segment.tracks.forEach(({ recorder }) => recorder.pause());
				this.recordingStatus = RecordingStatus.Paused;
				this.ports.notice('Recording paused');
			} else {
				segment.tracks.forEach(({ recorder }) => recorder.resume());
				this.recordingStatus = RecordingStatus.Recording;
				this.ports.notice('Recording resumed');
			}
			this.ports.updateStatus(this.recordingStatus);
		} catch (error) {
			this.ports.notice(`Error changing recording state: ${error.message}`);
			void this.stopRecording(false);
		}
	}

	private getSavedSourceIds(multiTrack: boolean): string[] {
		if (this.ports.mobilePlatform) return [''];
		if (!multiTrack) return [this.settings.audioDeviceId];
		const savedIds: string[] = [];
		for (let number = 1; number <= this.settings.maxTracks; number++) {
			const deviceId = this.settings.trackAudioSources[number];
			if (deviceId) savedIds.push(deviceId);
		}
		return savedIds;
	}

	private async getRecordingDeviceIds(segment: RecordingSegment<File>, savedIds: string[]): Promise<string[]> {
		if (!segment.multiTrack) return savedIds;
		const noInput = 'Select at least one available audio input in the multi-track settings';
		if (!savedIds.length) throw new Error(noInput);

		const microphoneIds = savedIds.filter(id => id !== SYSTEM_AUDIO_SOURCE);
		if (!microphoneIds.length) return savedIds;
		const hasSystem = microphoneIds.length < savedIds.length;
		let devices = await this.ports.getAudioInputDevices().catch((error): Pick<MediaDeviceInfo, 'deviceId' | 'label'>[] => {
			if (!hasSystem) throw error;
			return [];
		});
		if (this.opening !== segment) return [];
		const hasSaved = () => microphoneIds.some(id => devices.some(device => device.deviceId === id));
		if (!hasSaved() || devices.some(device => !device.deviceId || !device.label)) {
			try {
				await this.ports.probeAudioInputPermission();
				devices = await this.ports.getAudioInputDevices();
			} catch (error) {
				if (!hasSaved() && !hasSystem) throw error;
			}
		}
		const available = new Set(devices.map(device => device.deviceId));
		const selected = savedIds.filter(id => id === SYSTEM_AUDIO_SOURCE || available.has(id));
		if (!selected.length) throw new Error(noInput);
		return selected;
	}

	private async saveRecording(tracks: FinalTrack[], { format, multiTrack, outputs }: RecordingSegment<File>) {
		const timestamp = this.ports.clock.now().toISOString().replace(/[:.]/g, "-");
		const tracksWithAudio = tracks.filter(({ chunks }) => chunks.some(chunk => chunk.size > 0));
		if (tracksWithAudio.length === 0) return { fileLinks: [], complete: true };

		const mix = tracksWithAudio.length > 1 && this.settings.outputMode === 'single';
		if (mix) {
			try {
				const mergedAudio = await this.ports.mergeAudioTracks(tracksWithAudio, format);
				const fileName = `${this.settings.filePrefix}-combined-${timestamp}.wav`;
				const filePath = await this.saveAudioFile(mergedAudio, fileName, outputs);
				return { fileLinks: filePath ? [filePath] : [], complete: filePath !== null };
			} catch (error) {
				this.log(`Failed to merge tracks: ${error}`, true);
			}
		}

		const fileLinks = await this.saveTracksSeparately(tracksWithAudio, format, timestamp, multiTrack, format === 'wav' && !mix, outputs);
		return { fileLinks, complete: fileLinks.length === tracksWithAudio.length };
	}

	private async saveTracksSeparately(tracks: FinalTrack[], format: string, timestamp: string, multiTrack: boolean, convertToWav: boolean, outputs: Set<File>) {
		const fileLinks: string[] = [];
		for (const { deviceId, chunks, number, mimeType } of tracks) {
			let extension = getContainerExtension(mimeType) ?? (format === 'wav' ? 'webm' : format);
			let audioBlob = new Blob(chunks, { type: mimeType });
			if (convertToWav) {
				try {
					audioBlob = await this.ports.convertAudioToWav(audioBlob);
					extension = 'wav';
				} catch (error) {
					this.log(`Failed to convert track ${number} to WAV: ${error}`, true);
					this.ports.notice(`Could not convert recording to WAV. Saving captured audio: ${error.message}`);
				}
			}
			const trackName = await this.getTrackName(deviceId, number, multiTrack);
			const fileName = `${this.settings.filePrefix}-${trackName}-${timestamp}.${extension}`;
			const filePath = await this.saveAudioFile(audioBlob, fileName, outputs);
			if (filePath) fileLinks.push(filePath);
		}
		return fileLinks;
	}

	private async saveAudioFile(audioBlob: Blob, fileName: string, outputs: Set<File>): Promise<string | null> {
		if (audioBlob.size === 0) {
			this.log(`Skipping empty file: ${fileName}`);
			return null;
		}

		try {
			const arrayBuffer = await audioBlob.arrayBuffer();
			const file = await this.ports.vault.createAudioFile(this.settings.saveFolder, fileName, arrayBuffer);
			outputs.add(file);
			return file.path;
		} catch (error) {
			this.log(`Error saving audio file ${fileName}: ${error}`, true);
			this.ports.notice(`Error saving recording: ${error.message}`);
			return null;
		}
	}

	private async getTrackName(deviceId: string, number: number, multiTrack: boolean) {
		const sourceName = await this.getAudioSourceName(deviceId);
		return multiTrack ? `track-${number}-${sourceName}` : sourceName;
	}

	private async getAudioSourceName(deviceId: string): Promise<string> {
		if (this.ports.mobilePlatform) return 'DefaultDevice';
		if (deviceId === SYSTEM_AUDIO_SOURCE) return 'SystemAudio';
		try {
			const devices = await this.ports.getAudioInputDevices();
			const device = devices.find(d => d.deviceId === deviceId);
			return device ? device.label.replace(/[^a-zA-Z0-9]/g, '') || `Device${deviceId}` : 'DefaultDevice';
		} catch (error) {
			this.log(`Error looking up audio source: ${error}`, true);
			return 'DefaultDevice';
		}
	}
}
