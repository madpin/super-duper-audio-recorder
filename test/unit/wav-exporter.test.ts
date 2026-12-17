import { describe, expect, it } from 'vitest';
import { bufferToWave } from '../../src/wav-exporter';

function audioBuffer(...channels: number[][]): AudioBuffer {
    const samples = channels.map(channel => new Float32Array(channel));
    const buffer: Pick<AudioBuffer, 'numberOfChannels' | 'sampleRate' | 'length' | 'getChannelData'> = {
        numberOfChannels: samples.length,
        sampleRate: 48000,
        length: samples[0].length,
        getChannelData: channel => samples[channel],
    };
    return buffer as AudioBuffer;
}

function readChunkId(view: DataView, offset: number): string {
    return String.fromCharCode(
        view.getUint8(offset), view.getUint8(offset + 1),
        view.getUint8(offset + 2), view.getUint8(offset + 3),
    );
}

describe('bufferToWave', () => {
    it('writes a PCM WAV header and sizes the output to the requested frame count', async () => {
        const blob = bufferToWave(audioBuffer([0.5, 0, 1], [-0.5, 0, -1]), 2);
        const view = new DataView(await blob.arrayBuffer());

        expect(blob.type).toBe('audio/wav');
        expect(view.byteLength).toBe(52);
        expect(readChunkId(view, 0)).toBe('RIFF');
        expect(view.getUint32(4, true)).toBe(44);
        expect(readChunkId(view, 8)).toBe('WAVE');
        expect(readChunkId(view, 12)).toBe('fmt ');
        expect(view.getUint32(16, true)).toBe(16);
        expect(view.getUint16(20, true)).toBe(1);
        expect(view.getUint16(22, true)).toBe(2);
        expect(view.getUint32(24, true)).toBe(48000);
        expect(view.getUint32(28, true)).toBe(192000);
        expect(view.getUint16(32, true)).toBe(4);
        expect(view.getUint16(34, true)).toBe(16);
        expect(readChunkId(view, 36)).toBe('data');
        expect(view.getUint32(40, true)).toBe(8);
    });

    it('interleaves channels and clips samples to the signed 16-bit range', async () => {
        const blob = bufferToWave(audioBuffer([1.5, 0.5], [-0.5, -1.5]), 2);
        const view = new DataView(await blob.arrayBuffer());

        expect([
            view.getInt16(44, true),
            view.getInt16(46, true),
            view.getInt16(48, true),
            view.getInt16(50, true),
        ]).toEqual([32767, -16384, 16383, -32768]);
    });
});

it('preserves interleaving across chunk boundaries and zero-pads missing frames', async () => {
    const framesPerChunk = 1024 * 1024 / 4;
    const left = Array<number>(framesPerChunk + 1).fill(0);
    const right = left.slice();
    left[0] = 0.5;
    left[framesPerChunk - 1] = -1;
    left[framesPerChunk] = 1;
    right[framesPerChunk] = -0.5;
    const frames = framesPerChunk + 2;
    const wave = bufferToWave(audioBuffer(left, right), frames);
    const view = new DataView(await wave.arrayBuffer());

    expect(view.byteLength).toBe(44 + frames * 4);
    expect(view.getUint32(40, true)).toBe(frames * 4);
    expect(view.getInt16(44, true)).toBe(16383);
    const boundary = 44 + framesPerChunk * 4;
    expect([-4, -2, 0, 2, 4, 6].map(offset => view.getInt16(boundary + offset, true)))
        .toEqual([-32768, 0, 32767, -16384, 0, 0]);
});
