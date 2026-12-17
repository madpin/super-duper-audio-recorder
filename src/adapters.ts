// Browser and Obsidian adapters for recording sessions.
import { App, MarkdownView, normalizePath, Notice, TFile, Vault } from 'obsidian';
import type { RecordedTrack, RecordingPorts, RecordingStatus } from './ports';
import { bufferToWave } from './wav-exporter';

async function getAudioStream(deviceId: string, sampleRate: number): Promise<MediaStream> {
	return navigator.mediaDevices.getUserMedia({
		audio: {
			deviceId: deviceId ? { exact: deviceId } : undefined,
			sampleRate
		}
	});
}

export async function getAudioInputDevices(): Promise<MediaDeviceInfo[]> {
	const devices = await navigator.mediaDevices.enumerateDevices();
	return devices.filter(device => device.kind === 'audioinput');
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

async function createAudioFile(vault: Vault, saveFolder: string, fileName: string, arrayBuffer: ArrayBuffer) {
	const folder = normalizePath(saveFolder);
	await ensureSaveFolder(vault, folder);
	let sanitizedFileName = fileName.replace(/[\\\\/:*?"<>|]/g, '-');
	let filePath = normalizePath(folder + '/' + sanitizedFileName);

	let counter = 1;
	while (await vault.adapter.exists(filePath)) {
		const parts = sanitizedFileName.split('.');
		const ext = parts.pop();
		const name = parts.join('.');
		sanitizedFileName = `${name}_${counter}.${ext}`;
		filePath = normalizePath(folder + '/' + sanitizedFileName);
		counter++;
	}

	return vault.createBinary(filePath, arrayBuffer);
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
	return {
		getAudioStream,
		getAudioInputDevices,
		probeAudioInputPermission,
		isTypeSupported: type => MediaRecorder.isTypeSupported(type),
		createRecorder: (stream, mimeType) => new MediaRecorder(stream, { mimeType }),
		clock: {
			now: () => new Date(),
			setInterval: (callback, delay) => window.setInterval(callback, delay),
			clearInterval: timer => clearInterval(timer)
		},
		vault: {
			createAudioFile: (folder, name, data) => createAudioFile(vault, folder, name, data),
			isCurrent: file => vault.getAbstractFileByPath(file.path) === file,
			modifyBinary: (file, data) => vault.modifyBinary(file, data),
			delete: file => vault.delete(file)
		},
		convertAudioToWav,
		mergeAudioTracks,
		updateStatus,
		notice: message => new Notice(message),
		insertFileLinks: paths => insertFileLinks(app, paths)
	};
}
