// Dependencies used by the recording lifecycle.
// Chromium device IDs are hashes or aliases such as "default".
export const SYSTEM_AUDIO_SOURCE = 'system-audio';
export const SYSTEM_AUDIO_LABEL = 'System audio (experimental)';
export const SYSTEM_AUDIO_UNAVAILABLE = 'System audio unavailable. Check OS audio capture permission or use a virtual input.';
export const SYSTEM_AUDIO_GUIDE = 'https://github.com/madpin/super-duper-audio-recorder/blob/master/docs/system-audio.md';

export enum RecordingStatus {
	Idle,
	Recording,
	Paused,
	Saving
}

export interface RecordedTrack {
	deviceId: string;
	chunks: Blob[];
}

export interface RecordingPorts<File extends { path: string }> {
	mobilePlatform?: 'ios' | 'android';
	probeAudioInputPermission(): Promise<void>;
	getAudioInputDevices(): Promise<Pick<MediaDeviceInfo, 'deviceId' | 'label'>[]>;
	captureSystemAudio(): Promise<MediaStream>;
	getAudioStream(deviceId: string, sampleRate: number): Promise<MediaStream>;
	isTypeSupported(mimeType: string): boolean;
	createRecorder(stream: MediaStream, mimeType?: string): MediaRecorder;
	clock: {
		now(): Date;
		setInterval(callback: () => void, delay: number): number;
		clearInterval(timer: number): void;
	};
	vault: {
		createAudioFile(folder: string, fileName: string, data: ArrayBuffer): Promise<File>;
		isCreating(path: string): boolean;
		isCurrent(file: File): boolean;
		modifyBinary(file: File, data: ArrayBuffer): Promise<void>;
		delete(file: File): Promise<void>;
	};
	convertAudioToWav(audio: Blob): Promise<Blob>;
	mergeAudioTracks(tracks: RecordedTrack[], format: string): Promise<Blob>;
	notice(message: string): void;
	updateStatus(status: RecordingStatus): void;
	insertFileLinks(paths: string[]): void;
}
