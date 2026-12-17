import { expect, it } from 'vitest';
import { WavMixer } from '../../src/wav-mixer';

function audioBuffer(sampleRate: number, inputs: Float32Array[]): AudioBuffer {
    const length = inputs[0].length;
    return {
        sampleRate, length, duration: length / sampleRate, numberOfChannels: inputs.length,
        getChannelData: (channel: number) => inputs[channel],
    } as AudioBuffer;
}

// Model the old offline stereo destination and contiguous PCM export for mono and stereo inputs.
function offlineReference(buffers: AudioBuffer[], sampleRate: number): ArrayBuffer {
    const length = Math.ceil(sampleRate * Math.max(...buffers.map(buffer => buffer.duration)));
    const wave = new ArrayBuffer(4 * length);
    const pcm = new DataView(wave);
    for (let frame = 0; frame < length; frame++) {
        for (let channel = 0; channel < 2; channel++) {
            let mixed = 0;
            for (const buffer of buffers) {
                if (frame < buffer.length) {
                    const input = buffer.getChannelData(buffer.numberOfChannels === 1 ? 0 : channel);
                    mixed = Math.fround(mixed + input[frame]);
                }
            }
            const clipped = Math.max(-1, Math.min(1, mixed));
            pcm.setInt16(frame * 4 + channel * 2, clipped * (clipped < 0 ? 32768 : 32767), true);
        }
    }
    return wave;
}

it.each([false, true])('matches the offline reference exactly across blocks (longer input first: %s)', async reverse => {
    const sampleRate = 48000;
    const signal = (length: number, scale: number) =>
        Float32Array.from({ length }, (_, frame) => Math.sin(frame / 31) * scale);

    const buffers = [
        audioBuffer(sampleRate, [signal(7001, 0.75)]),
        audioBuffer(sampleRate, [signal(262145, 0.6), signal(262145, -0.35)]),
    ];
    if (reverse) buffers.reverse();
    const mixer = new WavMixer(sampleRate);
    for (const buffer of buffers) mixer.add(buffer);

    const wav = mixer.toWave();
    const actual = Buffer.from(await wav.slice(44).arrayBuffer());
    expect(actual.equals(Buffer.from(offlineReference(buffers, sampleRate)))).toBe(true);
});

it.each([
    [[0.25, -0.25, 0.5], [8191, -8192]],
    [[0.25, -0.25, 0.5, -0.5], [12287, -12288]],
    [[0.25, -0.25, 0.5, 1, 0.25, -0.25], [25569, -2399]],
])('uses stereo speaker routing for channel values %j', async (values, expected) => {
    const mixer = new WavMixer(48000);
    mixer.add(audioBuffer(48000, values.map(value => Float32Array.of(value))));
    const samples = new Int16Array(await mixer.toWave().slice(44).arrayBuffer());
    expect(Array.from(samples)).toEqual(expected);
});

it('preserves the offline renderer’s rounded duration even at the end of a block', async () => {
    const sampleRate = 44100;
    const length = 256 * 1024;
    const buffer = audioBuffer(sampleRate, [new Float32Array(length)]);
    // Exercise a duration whose multiplication rounds up past the last decoded frame.
    Object.defineProperty(buffer, 'duration', { value: (length + Number.EPSILON * length) / sampleRate });
    const mixer = new WavMixer(sampleRate);
    mixer.add(buffer);
    const wav = mixer.toWave();
    expect(wav.size).toBe(44 + 4 * (length + 1));
    expect(new Uint8Array(await wav.slice(-4).arrayBuffer())).toEqual(new Uint8Array(4));
});
