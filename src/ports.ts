// Dependencies used by the recording lifecycle.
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
	probeAudioInputPermission(): Promise<void>;
	getAudioInputDevices(): Promise<Pick<MediaDeviceInfo, 'deviceId' | 'label'>[]>;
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
