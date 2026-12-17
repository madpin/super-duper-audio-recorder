import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { files, pluginId, prepare, start, waitStatus } from './helpers';

describe('Start during a save', () => {
    it('shows a notice and completes only the original recording', async () => {
        await prepare();
        await start();
        const result = await browser.executeObsidian(({ app }, id) => {
            const { commands } = app as typeof app & { commands: { executeCommandById(id: string): boolean } };
            commands.executeCommandById(id);
            const status = document.querySelector('.status-bar-item.plugin-super-duper-audio-recorder')?.textContent;
            commands.executeCommandById(id);
            return { status, notices: Array.from(document.querySelectorAll('.notice'), notice => notice.textContent) };
        }, pluginId + ':start-stop-recording');
        assert.equal(result.status, 'Saving recording…');
        assert.ok(result.notices.includes('Wait for the previous recording to finish saving'));
        await waitStatus('', false);
        assert.equal((await files()).length, 1);
    });
});
