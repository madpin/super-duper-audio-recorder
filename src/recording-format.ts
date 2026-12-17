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

export function getContainerExtension(mimeType: string): string | undefined {
    const container = mimeType.split(';')[0].trim().toLowerCase().match(/^audio\/(.+)$/)?.[1];
    return container === 'mp4' ? 'm4a' : container?.replace(/^x-/, '');
}
