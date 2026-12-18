import { getDefaultSettings } from './settings';

const captureFormats = new Map([
    ['ogg', 'audio/ogg'],
    ['webm', 'audio/webm'],
    ['m4a', 'audio/mp4'],
    ['mp4', 'audio/mp4'],
]);

export function getSupportedFormats(isSupported: (mimeType: string) => boolean): string[] {
    return [...captureFormats].filter(([, mimeType]) => isSupported(mimeType))
        .map(([format]) => format).concat('wav');
}

export function resolveRecordingFormat(value: string, supportedFormats: string[]): string {
    return supportedFormats.includes(value) ? value : getDefaultSettings().recordingFormat;
}

export function getCaptureMimeType(format: string, isSupported: (mimeType: string) => boolean): string | undefined {
    const mimeType = captureFormats.get(format === 'wav' ? getDefaultSettings().recordingFormat : format);
    return mimeType && isSupported(mimeType) ? mimeType : undefined;
}

export function getMobileCaptureMimeType(platform: 'ios' | 'android', isSupported: (mimeType: string) => boolean): string | undefined {
    const mp4 = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];
    const webm = ['audio/webm;codecs=opus', 'audio/webm'];
    const candidates = platform === 'ios' ? [...mp4, ...webm] : [...webm, ...mp4];
    return candidates.find(isSupported);
}

export function getContainerExtension(mimeType: string): string | undefined {
    const container = mimeType.split(';')[0].trim().toLowerCase().match(/^audio\/(.+)$/)?.[1];
    return container === 'mp4' ? 'm4a' : container?.replace(/^x-/, '');
}
