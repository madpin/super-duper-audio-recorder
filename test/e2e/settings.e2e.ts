import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { installMedia } from '../support/media.mts';
import { pluginId, prepare } from './helpers';

describe('Saved settings', () => {
    it('persists the selected input and recording settings across an app reload', async () => {
        await prepare({ filePrefix: 'interview', autoSaveInterval: 0.25 });
        await browser.executeObsidianCommand(pluginId + ':select-audio-input-device');
        const picker = browser.$('.modal select');
        await picker.selectByVisibleText('USB Podcast Mic');
        await browser.$('.modal').$('button=Select').click();
        await picker.waitForExist({ reverse: true });
        const saved = JSON.parse(await browser.executeObsidian(({ app }, id) =>
            app.vault.adapter.read(`${app.vault.configDir}/plugins/${id}/data.json`), pluginId));
        assert.equal(saved.audioDeviceId, 'mic-1');
        assert.equal(saved.filePrefix, 'interview');
        assert.equal(saved.autoSaveInterval, 0.25);
        await browser.reloadObsidian();
        await installMedia(browser);
        const loaded = await browser.executeObsidian(({ plugins }) => plugins.superDuperAudioRecorder.settings);
        assert.deepEqual(loaded, saved);
    });
});
