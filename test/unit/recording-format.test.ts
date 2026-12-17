import { expect, it } from 'vitest';
import { getSupportedFormats, resolveRecordingFormat } from '../../src/recording-format';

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
