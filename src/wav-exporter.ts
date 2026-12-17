const PCM_CHUNK_BYTES = 1024 * 1024;

export function bufferToWave(buffer: AudioBuffer, length: number): Blob {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
    return channelsToWave([channels], buffer.numberOfChannels, buffer.sampleRate, length);
}

export function channelsToWave(
    blocks: Iterable<readonly Float32Array[]>, channelCount: number, sampleRate: number, length: number,
): Blob {
    const frameBytes = channelCount * 2;
    const dataBytes = length * frameBytes;
    const header = new DataView(new ArrayBuffer(44));
    header.setUint32(0, 0x46464952, true); // RIFF
    header.setUint32(4, dataBytes + 36, true);
    header.setUint32(8, 0x45564157, true); // WAVE
    header.setUint32(12, 0x20746d66, true); // fmt
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true); // PCM
    header.setUint16(22, channelCount, true);
    header.setUint32(24, sampleRate, true);
    header.setUint32(28, sampleRate * frameBytes, true);
    header.setUint16(32, frameBytes, true);
    header.setUint16(34, 16, true);
    header.setUint32(36, 0x61746164, true); // data
    header.setUint32(40, dataBytes, true);

    const parts: BlobPart[] = [header.buffer];
    const chunkFrames = Math.floor(PCM_CHUNK_BYTES / frameBytes);
    const scratch = new Uint8Array(Math.min(chunkFrames, length) * frameBytes);
    const pcm = new DataView(scratch.buffer);
    let remaining = length;
    for (const channels of blocks) {
        const frames = Math.min(channels[0].length, remaining);
        for (let start = 0; start < frames; start += chunkFrames) {
            const count = Math.min(chunkFrames, frames - start);
            let offset = 0;
            for (let frame = start; frame < start + count; frame++) {
                for (const channel of channels) {
                    const sample = Math.max(-1, Math.min(1, channel[frame]));
                    pcm.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
                    offset += 2;
                }
            }
            // Snapshot each part so the encoder can reuse the same scratch buffer.
            parts.push(new Blob([scratch.subarray(0, offset)]));
        }
        remaining -= frames;
    }
    if (remaining > 0) {
        scratch.fill(0);
        const silence = new Blob([scratch]);
        while (remaining > 0) {
            const count = Math.min(chunkFrames, remaining);
            parts.push(silence.slice(0, count * frameBytes));
            remaining -= count;
        }
    }

    return new Blob(parts, { type: 'audio/wav' });
}
