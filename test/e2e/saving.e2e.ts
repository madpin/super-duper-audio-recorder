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
            const ribbon = document.querySelector('.sdar-recording-ribbon');
            const ribbonLabel = ribbon?.getAttribute('aria-label');
            const ribbonDimmed = ribbon?.classList.contains('sdar-ribbon-saving');
            commands.executeCommandById(id);
            const notices = Array.from(document.querySelectorAll('.notice'), notice => notice.textContent);
            return { status, ribbonLabel, ribbonDimmed, notices };
        }, pluginId + ':start-stop-recording');
        assert.equal(result.status, 'Saving recording…');
        assert.equal(result.ribbonLabel, 'Saving recording…');
        assert.equal(result.ribbonDimmed, true);
        assert.ok(result.notices.includes('Wait for the previous recording to finish saving'));
        await waitStatus('', false);
        assert.equal((await files()).length, 1);
    });
});
