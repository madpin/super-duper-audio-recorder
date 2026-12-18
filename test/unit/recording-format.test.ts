import { expect, it } from 'vitest';
import { getMobileCaptureMimeType, getSupportedFormats, resolveRecordingFormat } from '../../src/recording-format';

it('offers only supported capture containers and always offers WAV conversion', () => {
    expect(getSupportedFormats(type => ['audio/webm', 'audio/mp4', 'audio/mp3'].includes(type)))
        .toEqual(['webm', 'm4a', 'mp4', 'wav']);
    expect(getSupportedFormats(() => false)).toEqual(['wav']);
});

it('shows the default format for an unsupported saved value', () => {
    const supported = getSupportedFormats(type => type === 'audio/webm');
    expect(resolveRecordingFormat('ogg', supported)).toBe('webm');
    expect(resolveRecordingFormat('wav', supported)).toBe('wav');
});

it('prefers MP4 with AAC on iOS and WebM with Opus on Android', () => {
    expect(getMobileCaptureMimeType('ios', () => true)).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(getMobileCaptureMimeType('android', () => true)).toBe('audio/webm;codecs=opus');
});

it('supports generic MIME types and falls back to the other container', () => {
    const webmOnly = (type: string) => type === 'audio/webm';
    const mp4Only = (type: string) => type === 'audio/mp4';
    expect(getMobileCaptureMimeType('ios', mp4Only)).toBe('audio/mp4');
    expect(getMobileCaptureMimeType('ios', webmOnly)).toBe('audio/webm');
    expect(getMobileCaptureMimeType('android', mp4Only)).toBe('audio/mp4');
    expect(getMobileCaptureMimeType('android', () => false)).toBeUndefined();
});
