import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { SYSTEM_AUDIO_GUIDE, SYSTEM_AUDIO_LABEL, SYSTEM_AUDIO_SOURCE, SYSTEM_AUDIO_UNAVAILABLE } from '../../src/ports';
import { installMedia } from '../support/media.mts';
import { files, pluginId, prepare, waitStatus } from './helpers';

describe('Experimental system audio', () => {
    it('offers the source on macOS and aborts with the guide when capture is denied', async function () {
        if (process.platform !== 'darwin') this.skip();
        await prepare({ enableMultiTrack: true, trackAudioSources: { 1: 'mic-0' } });
        const main = await browser.getWindowHandle();
        await browser.executeObsidian(({ app }, id) => {
            const { setting } = app as typeof app & { setting: { open(): void; openTabById(id: string): void } };
            setting.open();
            setting.openTabById(id);
        }, pluginId);
        await browser.waitUntil(async () => (await browser.getWindowHandles()).length === 2);
        const settingsWindow = (await browser.getWindowHandles()).find(handle => handle !== main);
        assert.ok(settingsWindow);
        await browser.switchToWindow(settingsWindow);
        await installMedia(browser);
        const source = browser.$('select[aria-label="Audio Source for Track 2"]');
        await source.$(`option[value="${SYSTEM_AUDIO_SOURCE}"]`).waitForExist();
        await source.selectByVisibleText(SYSTEM_AUDIO_LABEL);
        await browser.closeWindow();
        await browser.switchToWindow(main);
        await browser.waitUntil(() => browser.executeObsidian(({ plugins }, id) =>
            plugins.superDuperAudioRecorder.settings.trackAudioSources[2] === id, SYSTEM_AUDIO_SOURCE));

        await browser.executeObsidianCommand(pluginId + ':select-audio-input-device');
        const picker = browser.$('.modal');
        await picker.$('select[aria-label="Track"]').selectByVisibleText('Track 2');
        assert.equal(await picker.$('select[aria-label="Audio source"]').getValue(), SYSTEM_AUDIO_SOURCE);
        await picker.$('button=Select').click();
        await picker.waitForExist({ reverse: true });

        await browser.execute(() => {
            navigator.mediaDevices.getDisplayMedia = async () => {
                throw new DOMException('Denied by test', 'NotAllowedError');
            };
        });
        await browser.$('.sdar-recording-ribbon').click();
        const guide = browser.$(`.notice a[href="${SYSTEM_AUDIO_GUIDE}"]`);
        await guide.waitForDisplayed();
        assert.ok((await guide.parentElement().getText()).includes(SYSTEM_AUDIO_UNAVAILABLE));
        await waitStatus('', false);
        assert.deepEqual(await files(), []);
    });
});
