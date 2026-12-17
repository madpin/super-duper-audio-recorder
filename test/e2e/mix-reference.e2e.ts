import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { browser } from '@wdio/globals';

describe('WAV mixer reference', () => {
    it('matches Chromium’s offline graph for synthetic recordings', async () => {
        const { outputFiles } = await build({
            entryPoints: ['src/wav-mixer.ts'], bundle: true, write: false,
            format: 'iife', globalName: 'mixerModule',
        });
        const diffs = await browser.execute(async source => {
            const { WavMixer } = new Function(source + '\nreturn mixerModule;')() as typeof import('../../src/wav-mixer');
            const rate = 48000;
            const results: number[] = [];
            for (const shapes of [[[1, 2003], [2, 262145]], [[4, 1600], [2, 2001]],
                [[6, 1600], [2, 2001]], [[2, 6000], [1, 6001], [1, 6002], [2, 6003]]]) {
                const context = new OfflineAudioContext(2, Math.ceil(rate * Math.max(...shapes.map(([, n]) => n / rate))), rate);
                const mixer = new WavMixer(rate);
                for (const [index, [channels, frames]] of shapes.entries()) {
                    const buffer = context.createBuffer(channels, frames, rate);
                    for (let channel = 0; channel < channels; channel++) {
                        const pcm = buffer.getChannelData(channel);
                        for (let frame = 0; frame < frames; frame++) {
                            pcm[frame] = Math.sin((frame + index * 35) / (31 + channel)) * 0.7;
                        }
                    }
                    mixer.add(buffer);
                    const node = context.createBufferSource();
                    node.buffer = buffer;
                    node.connect(context.destination);
                    node.start(0);
                }
                const offline = await context.startRendering();
                const actual = new Int16Array(await mixer.toWave().slice(44).arrayBuffer());
                if (actual.length !== offline.length * 2) throw new Error('WAV frame count differs from offline render');
                let maxDiff = 0;
                for (let channel = 0; channel < 2; channel++) {
                    const audio = offline.getChannelData(channel);
                    for (let frame = 0; frame < audio.length; frame++) {
                        const sample = Math.max(-1, Math.min(1, audio[frame]));
                        const reference = Math.trunc(sample * (sample < 0 ? 32768 : 32767));
                        maxDiff = Math.max(maxDiff, Math.abs(reference - actual[frame * 2 + channel]));
                    }
                }
                results.push(maxDiff);
            }
            return results;
        }, outputFiles[0].text);
        assert.equal(diffs[0], 0);
        // Chromium can sum connections in a different order. Surround downmix adds several
        // terms per connection, so even two tracks can differ by one 16-bit quantization step.
        assert.ok(diffs.slice(1).every(diff => diff <= 1), `Maximum PCM differences: ${diffs.join(', ')}`);
    });
});
