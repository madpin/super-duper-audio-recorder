import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { files, noteText, prepare, start, stop, twoInputs } from './helpers';

async function readHeader(path: string) {
    const bytes = await browser.executeObsidian(async ({ app }, path) => {
        const data = await app.vault.adapter.readBinary(path);
        return Array.from(new Uint8Array(data, 0, 12));
    }, path);
    return Buffer.from(bytes);
}

describe('Recording into a note', () => {
    it('saves one WebM and inserts its embed at the cursor', async () => {
        await prepare();
        await start();
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.match(recordings[0].path, /^Recordings\/session-BuiltinMicrophone-.+\.webm$/);
        assert.equal((await readHeader(recordings[0].path)).readUInt32BE(), 0x1a45dfa3);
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
