export interface AudioRecorderSettings {
    recordingFormat: string;
    saveFolder: string;
    filePrefix: string;
    audioDeviceId: string;
    sampleRate: number;

    enableMultiTrack: boolean;
    maxTracks: number;
    outputMode: 'single' | 'multiple';
    trackAudioSources: { [key: number]: string };
    debug: boolean;

    autoSaveInterval: number; // in minutes, 0 to disable
    splitFileDuration: number; // in minutes, 0 to disable
}

export function getDefaultSettings(): AudioRecorderSettings {
    return {
        recordingFormat: 'webm',
        saveFolder: '',
        filePrefix: 'recording',
        audioDeviceId: '',
        sampleRate: 44100,

        enableMultiTrack: false,
        maxTracks: 2,
        outputMode: 'single',
        trackAudioSources: {},
        debug: false,

        autoSaveInterval: 5,
        splitFileDuration: 0
    };
}
