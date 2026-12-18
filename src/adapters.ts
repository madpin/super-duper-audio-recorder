// Browser and Obsidian adapters for recording sessions.
import { App, MarkdownView, normalizePath, Notice, Platform, TFile, Vault } from 'obsidian';
import { SYSTEM_AUDIO_GUIDE, SYSTEM_AUDIO_LABEL, SYSTEM_AUDIO_SOURCE, SYSTEM_AUDIO_UNAVAILABLE } from './ports';
import type { RecordedTrack, RecordingPorts, RecordingStatus } from './ports';
import { canCaptureSystemAudio, captureSystemAudio } from './system-audio';
import { bufferToWave } from './wav-exporter';
import { WavMixer } from './wav-mixer';

async function getAudioStream(deviceId: string, sampleRate: number): Promise<MediaStream> {
	if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
		throw new Error('Microphone capture is unavailable in this version of Obsidian. Update Obsidian and try again.');
	}
	return navigator.mediaDevices.getUserMedia({
		audio: {
			deviceId: deviceId ? { exact: deviceId } : undefined,
			sampleRate
		}
	});
}

export async function getAudioInputDevices(): Promise<MediaDeviceInfo[]> {
	const devices = await navigator.mediaDevices.enumerateDevices();
	return devices.filter(device => device.kind === 'audioinput' && device.deviceId !== SYSTEM_AUDIO_SOURCE);
}

async function probeAudioInputPermission(): Promise<void> {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
	for (const track of stream.getTracks()) track.stop();
}

export async function getSelectableAudioInputDevices(): Promise<MediaDeviceInfo[]> {
	let devices = await getAudioInputDevices();
	if (!devices.length || devices.some(device => !device.deviceId || !device.label)) {
		try {
			await probeAudioInputPermission();
		} catch {
			return devices.filter(device => device.deviceId);
		}
		devices = await getAudioInputDevices();
	}
	return devices.filter(device => device.deviceId);
}

export async function getSelectableTrackSources(): Promise<Pick<MediaDeviceInfo, 'deviceId' | 'label'>[]> {
	const system = canCaptureSystemAudio();
	const devices = await getSelectableAudioInputDevices().catch(error => {
		if (!system) throw error;
		return [];
	});
	return system ? [...devices, { deviceId: SYSTEM_AUDIO_SOURCE, label: SYSTEM_AUDIO_LABEL }] : devices;
}

function showNotice(message: string) {
	if (!message.includes(SYSTEM_AUDIO_UNAVAILABLE)) {
		new Notice(message);
		return;
	}
	const content = document.createDocumentFragment();
	const link = document.createElement('a');
	link.href = SYSTEM_AUDIO_GUIDE;
	link.textContent = 'System audio guide';
	link.target = '_blank';
	content.append(message + ' ', link);
	new Notice(content, 10000);
}

function createAudioContext() {
	const audioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
	return new (window.AudioContext || audioWindow.webkitAudioContext)();
}

async function convertAudioToWav(audio: Blob): Promise<Blob> {
	const audioContext = createAudioContext();
	try {
		const buffer = await audioContext.decodeAudioData(await audio.arrayBuffer());
		return bufferToWave(buffer, buffer.length);
	} finally {
		await audioContext.close();
	}
}

async function mergeAudioTracks(tracks: RecordedTrack[], format: string): Promise<Blob> {
	const audioContext = createAudioContext();
	const mixer = new WavMixer(audioContext.sampleRate);
	try {
		for (const { chunks } of tracks) {
			if (chunks.length === 0) continue;
			const blob = new Blob(chunks, { type: `audio/${format}` });
			mixer.add(await audioContext.decodeAudioData(await blob.arrayBuffer()));
		}
	} finally {
		await audioContext.close();
	}

	return mixer.toWave();
}

async function ensureSaveFolder(vault: Vault, folder: string) {
	let path = '';
	for (const part of folder.split('/').filter(Boolean)) {
		path = path ? `${path}/${part}` : part;
		if (await vault.adapter.exists(path)) continue;
		try {
			await vault.createFolder(path);
		} catch (error) {
			if (!(await vault.adapter.exists(path))) throw error;
		}
	}
}

async function createAudioFile(vault: Vault, saveFolder: string, fileName: string, arrayBuffer: ArrayBuffer, creating: Set<string>) {
	const folder = normalizePath(saveFolder);
	await ensureSaveFolder(vault, folder);
	let sanitizedFileName = fileName.replace(/[\\\\/:*?"<>|]/g, '-');
	let filePath = normalizePath(folder + '/' + sanitizedFileName);

	let counter = 1;
	while (await vault.adapter.exists(filePath) || creating.has(filePath)) {
		const parts = sanitizedFileName.split('.');
		const ext = parts.pop();
		const name = parts.join('.');
		sanitizedFileName = `${name}_${counter}.${ext}`;
		filePath = normalizePath(folder + '/' + sanitizedFileName);
		counter++;
	}

	creating.add(filePath);
	try {
		return await vault.createBinary(filePath, arrayBuffer);
	} finally {
		creating.delete(filePath);
	}
}

function insertFileLinks(app: App, fileLinks: string[]) {
	const editor = app.workspace.getActiveViewOfType(MarkdownView)?.editor;
	if (editor) {
		const links = fileLinks.map(path => `![[${path}]]`).join('\n');
		editor.replaceSelection(links + '\n');
	}
}

export function createRecordingPorts(app: App, updateStatus: (status: RecordingStatus) => void): RecordingPorts<TFile> {
	const vault = app.vault;
	const creating = new Set<string>();
	return {
		mobilePlatform: Platform.isMobile ? (Platform.isIosApp ? 'ios' : 'android') : undefined,
		getAudioStream,
		captureSystemAudio,
		getAudioInputDevices,
		probeAudioInputPermission,
		isTypeSupported: type => {
			if (!globalThis.MediaRecorder?.isTypeSupported) {
				throw new Error('Audio recording is unavailable in this version of Obsidian. Update Obsidian and try again.');
			}
			return MediaRecorder.isTypeSupported(type);
		},
		createRecorder: (stream, mimeType) => new MediaRecorder(stream, { mimeType }),
		clock: {
			now: () => new Date(),
			setInterval: (callback, delay) => window.setInterval(callback, delay),
			clearInterval: timer => clearInterval(timer)
		},
		vault: {
			createAudioFile: (folder, name, data) => createAudioFile(vault, folder, name, data, creating),
			isCreating: path => creating.has(path),
			isCurrent: file => vault.getAbstractFileByPath(file.path) === file,
			modifyBinary: (file, data) => vault.modifyBinary(file, data),
			delete: file => vault.delete(file)
		},
		convertAudioToWav,
		mergeAudioTracks,
		updateStatus,
		notice: showNotice,
		insertFileLinks: paths => insertFileLinks(app, paths)
	};
}
