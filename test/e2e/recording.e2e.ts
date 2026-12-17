import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { files, noteText, prepare, start, stop, twoInputs, waitRibbon, waitStatus } from './helpers';

async function readHeader(path: string) {
    const bytes = await browser.executeObsidian(async ({ app }, path) => {
        const data = await app.vault.adapter.readBinary(path);
        return Array.from(new Uint8Array(data, 0, 12));
    }, path);
    return Buffer.from(bytes);
}

describe('Recording into a note', () => {
    it('saves the recording and clears the status when the input ends', async () => {
        await prepare();
        await browser.execute(() => {
            const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getUserMedia = async constraints => {
                const stream = await getUserMedia(constraints);
                const [track] = stream.getAudioTracks();
                window.addEventListener('end-test-input', () => MediaStreamTrack.prototype.stop.call(track), { once: true });
                return stream;
            };
        });
        await start();
        await browser.execute(() => { window.dispatchEvent(new Event('end-test-input')); });
        await waitStatus('', false);
        await waitRibbon('mic', 'Start/Stop Recording');
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.equal((await readHeader(recordings[0].path)).readUInt32BE(), 0x1a45dfa3);
        assert.equal(await noteText(), `Before ![[${recordings[0].path}]]\nafter\n`);
    });

    it('saves one WebM in Single File mode and inserts its embed at the cursor', async () => {
        await prepare({ outputMode: 'single' });
        await start();
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.match(recordings[0].path, /^Recordings\/session-BuiltinMicrophone-.+\.webm$/);
        assert.equal((await readHeader(recordings[0].path)).readUInt32BE(), 0x1a45dfa3);
        assert.equal(await noteText(), `Before ![[${recordings[0].path}]]\nafter\n`);
    });

    it('converts one track to WAV and inserts its embed at the cursor', async () => {
        await prepare({ recordingFormat: 'wav', outputMode: 'single' });
        await start();
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.match(recordings[0].path, /^Recordings\/session-BuiltinMicrophone-.+\.wav$/);
        const header = await readHeader(recordings[0].path);
        assert.equal(header.toString('ascii', 0, 4), 'RIFF');
        assert.equal(header.toString('ascii', 8), 'WAVE');
        assert.equal(await noteText(), `Before ![[${recordings[0].path}]]\nafter\n`);
    });

    it('saves and embeds separate files for both selected inputs', async () => {
        await prepare(twoInputs);
        await start();
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 2);
        assert.match(recordings[0].path, /^Recordings\/session-track-1-BuiltinMicrophone-.+\.webm$/);
        assert.match(recordings[1].path, /^Recordings\/session-track-2-BlackHole2chVirtual-.+\.webm$/);
        assert.ok(recordings.every(file => file.size > 0));
        assert.equal(await noteText(), `Before ![[${recordings[0].path}]]\n![[${recordings[1].path}]]\nafter\n`);
    });

    it('starts both saved inputs when enumeration hides device IDs until capture', async () => {
        await prepare(twoInputs, true);
        assert.deepEqual(await browser.execute(async () =>
            (await navigator.mediaDevices.enumerateDevices()).map(({ deviceId, label }) => ({ deviceId, label }))),
        [{ deviceId: '', label: '' }]);
        await start();
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 2);
        assert.match(recordings[0].path, /track-1-BuiltinMicrophone/);
        assert.match(recordings[1].path, /track-2-BlackHole2chVirtual/);
    });

    it('combines two simultaneous inputs into one WAV', async () => {
        await prepare({ ...twoInputs, outputMode: 'single' });
        await start();
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.match(recordings[0].path, /^Recordings\/session-combined-.+\.wav$/);
        const header = await readHeader(recordings[0].path);
        assert.equal(header.toString('ascii', 0, 4), 'RIFF');
        assert.equal(header.toString('ascii', 8), 'WAVE');
        assert.ok(recordings[0].size > 4096);
    });
});
