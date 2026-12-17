import { channelsToWave } from './wav-exporter';

const BLOCK_FRAMES = 256 * 1024;
const SURROUND_GAIN = Math.fround(Math.SQRT1_2);

export class WavMixer {
    private readonly blocks: [Float32Array, Float32Array][] = [];
    private length = 0;

    constructor(private readonly sampleRate: number) {}

    add(buffer: AudioBuffer): void {
        const { numberOfChannels, length } = buffer;
        // Preserve the offline renderer's duration-to-frame rounding.
        this.length = Math.max(this.length, Math.ceil(buffer.duration * this.sampleRate));

        const leftInput = buffer.getChannelData(0);
        const rightInput = numberOfChannels === 1 ? leftInput : buffer.getChannelData(1);
        for (let start = 0; start < length; start += BLOCK_FRAMES) {
            const index = start / BLOCK_FRAMES;
            this.blocks[index] ??= [new Float32Array(BLOCK_FRAMES), new Float32Array(BLOCK_FRAMES)];
            const [left, right] = this.blocks[index];
            const frames = Math.min(BLOCK_FRAMES, length - start);

            if (numberOfChannels === 4) {
                addChannel(left, leftInput, start, frames, 0.5);
                addChannel(left, buffer.getChannelData(2), start, frames, 0.5);
                addChannel(right, rightInput, start, frames, 0.5);
                addChannel(right, buffer.getChannelData(3), start, frames, 0.5);
            } else {
                addChannel(left, leftInput, start, frames, 1);
                addChannel(right, rightInput, start, frames, 1);
                if (numberOfChannels === 6) {
                    const center = buffer.getChannelData(2);
                    addChannel(left, center, start, frames, SURROUND_GAIN);
                    addChannel(right, center, start, frames, SURROUND_GAIN);
                    addChannel(left, buffer.getChannelData(4), start, frames, SURROUND_GAIN);
                    addChannel(right, buffer.getChannelData(5), start, frames, SURROUND_GAIN);
                }
            }
        }
    }

    toWave(): Blob {
        if (this.blocks.length === 0) throw new Error('No audio data recorded');
        return channelsToWave(this.blocks, 2, this.sampleRate, this.length);
    }
}

function addChannel(output: Float32Array, input: Float32Array, start: number, frames: number, gain: number): void {
    for (let frame = 0; frame < frames; frame++) {
        output[frame] += Math.fround(input[start + frame] * gain);
    }
}
