// Ribbon icon resets when the plugin unloads or a recording fails to start.
import type { App, PluginManifest } from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import * as adapters from '../../src/adapters';
import AudioRecorderPlugin from '../../src/main';
import { setup } from './fakes/session';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });


async function load(portOverrides: Record<string, unknown> = {}) {
    const h = setup();
    vi.spyOn(adapters, 'createRecordingPorts').mockImplementation((_app, updateStatus) => ({ ...h.ports, ...portOverrides, updateStatus }));
    const plugin = new AudioRecorderPlugin({} as App, {} as PluginManifest);
    const commands = new Map<string, () => Promise<void>>();
    const bar = { setText: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    const ribbon = { setAttribute: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    Object.assign(plugin, {
        addCommand: ({ id, callback }: { id: string; callback: () => Promise<void> }) => commands.set(id, callback),
        addRibbonIcon: () => ribbon, addSettingTab: vi.fn(), addStatusBarItem: () => bar,
    });
    await plugin.onload();
    return { plugin, ribbon, toggle: commands.get('start-stop-recording') as () => Promise<void> };
}

it('restores the idle ribbon and clears the state class when the plugin unloads mid-recording', async () => {
    const { plugin, ribbon, toggle } = await load();
    await toggle();
    expect(ribbon.addClass).toHaveBeenLastCalledWith('sdar-ribbon-recording');
    plugin.onunload();
    expect(ribbon.removeClass).toHaveBeenLastCalledWith('sdar-ribbon-recording');
    expect(ribbon.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Start/Stop Recording');
});

it('leaves the ribbon idle when starting a recording fails', async () => {
    const { ribbon, toggle } = await load({ getAudioStream: vi.fn().mockRejectedValue(new Error('no microphone')) });
    await toggle().catch(() => undefined);
    expect(ribbon.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Start/Stop Recording');
    expect(ribbon.addClass).not.toHaveBeenCalledWith('sdar-ribbon-recording');
});
