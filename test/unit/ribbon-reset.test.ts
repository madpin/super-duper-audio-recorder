// Ribbon icon resets when the plugin unloads or a recording fails to start.
import type { App, PluginManifest, TFile } from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import * as adapters from '../../src/adapters';
import AudioRecorderPlugin from '../../src/main';
import { deferred, setup } from './fakes/session';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });


async function load(portOverrides: Record<string, unknown> = {}) {
    const h = setup();
    vi.spyOn(adapters, 'createRecordingPorts').mockImplementation((_app, updateStatus) => ({ ...h.ports, ...portOverrides, updateStatus }));
    const app = { workspace: { on: vi.fn() } } as unknown as App;
    const plugin = new AudioRecorderPlugin(app, {} as PluginManifest);
    const commands = new Map<string, () => Promise<void>>();
    const bar = { setText: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    let click: () => unknown = () => undefined;
    const ribbon = { setAttribute: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    Object.assign(plugin, {
        app,
        addCommand: ({ id, callback }: { id: string; callback: () => Promise<void> }) => commands.set(id, callback),
        addRibbonIcon: (_icon: string, _label: string, callback: () => unknown) => { click = callback; return ribbon; }, addSettingTab: vi.fn(), registerEvent: vi.fn(), addStatusBarItem: () => bar,
    });
    await plugin.onload();
    return { plugin, ribbon, h, click: () => click(), toggle: commands.get('start-stop-recording') as () => Promise<void> };
}

it('restores the idle ribbon and clears the state class when the plugin unloads mid-recording', async () => {
    const { plugin, ribbon, toggle } = await load();
    await toggle();
    expect(ribbon.addClass).toHaveBeenLastCalledWith('sdar-ribbon-recording');
    plugin.onunload();
    expect(ribbon.removeClass).toHaveBeenLastCalledWith('sdar-ribbon-recording');
    expect(ribbon.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Start/Stop Recording');
});

it('leaves the ribbon idle and shows a notice when a ribbon click fails to start a recording', async () => {
    const { ribbon, h, click } = await load({ getAudioStream: vi.fn().mockRejectedValue(new Error('no microphone')) });
    await expect(click()).resolves.toBeUndefined();
    expect(h.ports.notice).toHaveBeenCalledWith('Error starting recording: no microphone');
    expect(ribbon.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Start/Stop Recording');
    expect(ribbon.addClass).not.toHaveBeenCalledWith('sdar-ribbon-recording');
});

it('ignores a ribbon click while saving instead of starting or saving twice', async () => {
    const { ribbon, h, click } = await load();
    const save = deferred<TFile>();
    h.store.createBinary.mockImplementationOnce(() => save.promise);
    await click();
    h.recorders[0].emit('audio');
    const stopping = click();
    await vi.advanceTimersByTimeAsync(0);
    expect(ribbon.addClass).toHaveBeenLastCalledWith('sdar-ribbon-saving');
    await click();
    expect(h.ports.notice).toHaveBeenCalledWith('Wait for the previous recording to finish saving');
    expect(h.recorders).toHaveLength(1);
    save.resolve({ path: 'Notes/Audio/x.webm' } as TFile);
    await stopping;
    expect(h.store.createBinary).toHaveBeenCalledTimes(1);
    expect(ribbon.removeClass).toHaveBeenLastCalledWith('sdar-ribbon-saving');
});
