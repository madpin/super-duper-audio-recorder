import { browser } from '@wdio/globals';
import { setTimeout as delay } from 'node:timers/promises';
import { installMedia } from '../support/media.mts';
import type AudioRecorderPlugin from '../../src/main';
import type { AudioRecorderSettings } from '../../src/settings';

declare module 'wdio-obsidian-service' {
    interface InstalledPlugins {
        superDuperAudioRecorder: AudioRecorderPlugin;
    }
}

export const pluginId = 'super-duper-audio-recorder';
export const twoInputs = { enableMultiTrack: true, maxTracks: 2, trackAudioSources: { 1: 'mic-0', 2: 'mic-2' } };
export const toggle = () => browser.executeObsidianCommand(pluginId + ':start-stop-recording');
export const pauseResume = () => browser.executeObsidianCommand(pluginId + ':pause-resume-recording');

export async function prepare(settings: Partial<AudioRecorderSettings> = {}, hideUntilCapture = false) {
    const page = browser.getObsidianPage();
    await browser.executeObsidian(async ({ app, obsidian }) => {
        await app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.save();
        app.workspace.detachLeavesOfType('markdown');
    });
    await page.resetVault();
    await installMedia(browser, hideUntilCapture);
    await browser.executeObsidian(async ({ plugins }, overrides) => {
        const plugin = plugins.superDuperAudioRecorder;
        Object.assign(plugin.settings, {
            audioDeviceId: 'mic-0', saveFolder: 'Recordings', filePrefix: 'session',
            recordingFormat: 'webm', outputMode: 'multiple', enableMultiTrack: false, autoSaveInterval: 0,
        }, overrides);
        await plugin.saveSettings();
    }, settings);
    await page.openFile('Session.md');
    await browser.executeObsidian(({ app, obsidian }) => {
        const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor;
        if (!editor) throw Error('Session.md has no active editor');
        editor.setCursor({ line: 0, ch: 7 });
    });
}

const status = '.status-bar-item.plugin-super-duper-audio-recorder';
export async function waitRibbon(icon: string, label: string) {
    await browser.waitUntil(() => browser.execute((icon, label) => {
        const ribbon = document.querySelector('.sdar-recording-ribbon');
        return ribbon?.getAttribute('aria-label') === label && !!ribbon.querySelector('svg.lucide-' + icon);
    }, icon, label), { timeoutMsg: 'Expected recorder ribbon: ' + icon + ', ' + label });
}

export async function waitStatus(value: string, active: boolean) {
    await browser.waitUntil(() => browser.execute((selector, value, active) => {
        const item = document.querySelector(selector);
        return item?.textContent === value && item.classList.contains('is-recording') === active;
    }, status, value, active), { timeoutMsg: 'Expected recorder status: ' + value });
}

export async function start() {
    await toggle();
    await waitStatus('Recording 🎙️...', true);
    await delay(700);
}

export async function stop() {
    await toggle();
    await waitStatus('', false);
}

export const files = () => browser.executeObsidian(({ app }) => app.vault.getFiles()
    .filter(file => file.path.startsWith('Recordings/'))
    .map(file => ({ path: file.path, size: file.stat.size }))
    .sort((a, b) => a.path.localeCompare(b.path)));

export const noteText = () => browser.executeObsidian(({ app, obsidian }) =>
    app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor.getValue());
