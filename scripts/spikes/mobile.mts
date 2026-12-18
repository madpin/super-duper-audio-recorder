// Probes single-track recording in Obsidian's desktop mobile emulation.
// Run from the repository root: npm run build && npx wdio run ./scripts/spikes/mobile.conf.mts
import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { setTimeout as delay } from 'node:timers/promises';
import { files, noteText, toggle } from '../../test/e2e/helpers';

describe('Mobile recording probe', () => {
    it('records, stops, saves and embeds one track', async () => {
        await browser.getObsidianPage().openFile('Session.md');
        const flags = await browser.executeObsidian(async ({ obsidian, plugins, app }) => {
            const plugin = plugins.superDuperAudioRecorder;
            if (!plugin) throw Error('Recorder plugin did not load');
            Object.assign(plugin.settings, {
                audioDeviceId: '', saveFolder: 'Recordings', filePrefix: 'mobile',
                recordingFormat: 'webm', outputMode: 'single', enableMultiTrack: false,
                autoSaveInterval: 0,
            });
            const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor;
            if (!editor) throw Error('Session.md has no active editor');
            editor.setCursor({ line: 0, ch: 7 });
            return {
                isMobile: obsidian.Platform.isMobile,
                webmOpus: MediaRecorder.isTypeSupported('audio/webm;codecs=opus'),
                mp4: MediaRecorder.isTypeSupported('audio/mp4'),
            };
        });
        console.log('Mobile capabilities:', JSON.stringify(flags));
        assert.equal(flags.isMobile, true);

        await toggle();
        const started = 'Recording started';
        const notices = () => browser.execute(() =>
            Array.from(document.querySelectorAll('.notice'), notice => notice.textContent));
        await browser.waitUntil(async () => (await notices()).includes(started), {
            timeout: 5000, timeoutMsg: 'Recording start notice did not appear',
        }).catch(async error => {
            throw Error(error.message + '. Notices: ' + JSON.stringify(await notices()));
        });
        console.log(started);
        await delay(700);
        await toggle();
        await browser.waitUntil(async () => (await files()).some(file => file.size > 0), {
            timeout: 5000, timeoutMsg: 'No nonempty recording appeared in the vault',
        }).catch(async error => {
            throw Error(error.message + '. Notices: ' + JSON.stringify(await notices()));
        });

        const recordings = await files();
        assert.equal(recordings.length, 1);
        const [{ path, size }] = recordings;
        assert.match(path, /\.webm$/);
        const header = await browser.executeObsidian(async ({ app }, path) =>
            Array.from(new Uint8Array(await app.vault.adapter.readBinary(path), 0, 4)), path);
        assert.deepEqual(header, [0x1a, 0x45, 0xdf, 0xa3]);
        await browser.waitUntil(async () => await noteText() === `Before ![[${path}]]\nafter\n`, {
            timeout: 5000, timeoutMsg: 'Expected the recording embed at the cursor in Session.md',
        });
        console.log(`Stopped and saved ${size} bytes of WebM with an embed in Session.md`);
    });
});
