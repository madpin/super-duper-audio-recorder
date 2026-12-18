import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { browser } from '@wdio/globals';
import { files, noteText, toggle, twoInputs } from '../helpers';

const hasStatusBarItem = () => browser.execute(() =>
    !!document.querySelector('.status-bar-item.plugin-super-duper-audio-recorder'));

describe('Experimental mobile recording', () => {
    it('saves and embeds one track with the mobile UI and synced desktop settings', async () => {
        await browser.getObsidianPage().openFile('Session.md');
        const { isMobile, isIosApp } = await browser.executeObsidian(({ app, obsidian, plugins }, multiTrack) => {
            Object.assign(plugins.superDuperAudioRecorder.settings, multiTrack, {
                audioDeviceId: 'unavailable-desktop-input', recordingFormat: 'wav',
                saveFolder: 'Recordings', filePrefix: 'mobile', autoSaveInterval: 0,
            });
            const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor;
            if (!editor) throw Error('Session.md has no active editor');
            editor.setCursor({ line: 0, ch: 7 });
            return { isMobile: obsidian.Platform.isMobile, isIosApp: obsidian.Platform.isIosApp };
        }, twoInputs);
        assert.equal(isMobile, true);

        await toggle();
        await browser.waitUntil(() => browser.execute(() =>
            Array.from(document.querySelectorAll('.notice')).some(notice => notice.textContent === 'Recording started')),
        { timeout: 5000, timeoutMsg: 'Expected the mobile recording start notice' });
        assert.equal(await hasStatusBarItem(), false);
        await delay(700);
        await toggle();
        await browser.waitUntil(async () => (await files()).some(file => file.size > 0),
            { timeout: 5000, timeoutMsg: 'Expected a nonempty mobile recording' });

        const recordings = await files();
        assert.equal(recordings.length, 1);
        const [{ path }] = recordings;
        assert.match(path, isIosApp ? /^Recordings\/mobile-DefaultDevice-.+\.m4a$/ : /^Recordings\/mobile-DefaultDevice-.+\.webm$/);
        const header = await browser.executeObsidian(async ({ app }, path) =>
            Array.from(new Uint8Array(await app.vault.adapter.readBinary(path), 0, 8)), path);
        if (isIosApp) assert.equal(String.fromCharCode(...header.slice(4)), 'ftyp');
        else assert.deepEqual(header.slice(0, 4), [0x1a, 0x45, 0xdf, 0xa3]);
        await browser.waitUntil(async () => await noteText() === `Before ![[${path}]]\nafter\n`,
            { timeout: 5000, timeoutMsg: 'Expected the mobile recording embed at the cursor' });
        assert.equal(await hasStatusBarItem(), false);
    });
});
