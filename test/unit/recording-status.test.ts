// Status bar text shown by the plugin during a recording.
import type { App, PluginManifest } from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import * as adapters from '../../src/adapters';
import AudioRecorderPlugin from '../../src/main';
import { setup } from './fakes/session';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it('shows recording, paused, saving and idle text through the registered commands', async () => {
    const h = setup();
    vi.spyOn(adapters, 'createRecordingPorts').mockImplementation((_app, updateStatus) => ({ ...h.ports, updateStatus }));
    const plugin = new AudioRecorderPlugin({} as App, {} as PluginManifest);
    const commands = new Map<string, () => Promise<void>>();
    const bar = { setText: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    const ribbon = { setAttribute: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    Object.assign(plugin, {
        app: { workspace: { on: vi.fn() } }, registerEvent: vi.fn(),
        addCommand: ({ id, callback }: { id: string; callback: () => Promise<void> }) => commands.set(id, callback),
        addRibbonIcon: () => ribbon, addSettingTab: vi.fn(), addStatusBarItem: () => bar,
    });
    await plugin.onload();
    const toggle = commands.get('start-stop-recording');
    const pause = commands.get('pause-resume-recording');
    if (!toggle || !pause) throw new Error('Missing recording commands');
    await toggle();
    await pause();
    await toggle();
    expect(bar.setText.mock.calls.flat()).toEqual(['', 'Recording 🎙️...', 'Recording paused 🎙️', 'Saving recording…', '']);
});
