import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { files, prepare, start, stop, twoInputs } from './helpers';

describe('Rolling autosave', () => {
    it('grows, recreates and cleans up rolling WebM backups', async () => {
        await prepare({ ...twoInputs, autoSaveInterval: 0.05 });
        await start();
        await browser.waitUntil(async () => (await files()).length === 2, { timeout: 15000, timeoutMsg: 'Expected two autosave files' });
        const first = await files();
        assert.match(first[0].path, /^Recordings\/session-track-1-BuiltinMicrophone-.+-autosave\.webm$/);
        assert.match(first[1].path, /^Recordings\/session-track-2-BlackHole2chVirtual-.+-autosave\.webm$/);
        assert.ok(first.every(file => file.size > 0));
        await browser.waitUntil(async () => {
            const next = await files();
            return next.length === 2 && next.every((file, i) =>
                file.path === first[i].path && file.size > first[i].size);
        }, { timeout: 15000, timeoutMsg: 'Expected both autosave files to grow in place' });
        const [checkpoint] = await files();
        await browser.executeObsidian(async ({ app }, path) => {
            const file = app.vault.getFileByPath(path);
            if (!file) throw new Error(`Missing checkpoint at ${path}`);
            await app.vault.delete(file);
        }, checkpoint.path);
        await browser.waitUntil(async () => (await files()).some(file =>
            file.path === checkpoint.path && file.size >= checkpoint.size),
        { timeout: 15000, timeoutMsg: 'Expected the deleted autosave to be recreated' });
        await stop();
        const final = await files();
        assert.equal(final.length, 2);
        for (const [i, source] of ['BuiltinMicrophone', 'BlackHole2chVirtual'].entries()) {
            assert.ok(final[i].path.startsWith(`Recordings/session-track-${i + 1}-${source}-`));
            assert.ok(final[i].path.endsWith('.webm') && !final[i].path.includes('-autosave'));
            assert.ok(final[i].size >= first[i].size);
        }
    });
});
