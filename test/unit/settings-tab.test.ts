import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type AudioRecorderPlugin from '../../src/main';
import { AudioRecorderSettingTab } from '../../src/settings-tab';
import { getDefaultSettings } from '../../src/settings';

const { dropdowns } = vi.hoisted(() => ({
    dropdowns: new Map<string, { options: [string, string][]; value?: string }>(),
}));

vi.mock('../../src/adapters', () => ({ getSelectableAudioInputDevices: async () => [] }));
vi.mock('obsidian', () => ({
    PluginSettingTab: class {
        containerEl = { empty() {} };
    },
    Setting: class {
        name = '';
        setName(name: string) { this.name = name; return this; }
        setDesc() { return this; }
        setHeading() { return this; }
        addText() { return this; }
        addToggle() { return this; }
        addSlider() { return this; }
        addDropdown(configure: (dropdown: unknown) => void) {
            if (!['Recording format', 'Output mode'].includes(this.name)) return this;
            const state: { options: [string, string][]; value?: string } = { options: [] };
            dropdowns.set(this.name, state);
            configure({
                addOption(value: string, label: string) { state.options.push([value, label]); return this; },
                setValue(value: string) { state.value = value; return this; },
                onChange() { return this; },
            });
            return this;
        }
    },
}));

afterEach(() => {
    dropdowns.clear();
    vi.unstubAllGlobals();
});

it('labels WAV conversion and the output modes without changing stored values', () => {
    vi.stubGlobal('MediaRecorder', { isTypeSupported: (type: string) => type === 'audio/webm' });
    const settings = { ...getDefaultSettings(), enableMultiTrack: true, recordingFormat: 'mp3' };
    const plugin = { settings, saveSettings: vi.fn() };
    const tab = new AudioRecorderSettingTab({} as App, plugin as unknown as AudioRecorderPlugin);
    tab.display();

    expect(dropdowns.get('Recording format')).toEqual({
        options: [['webm', 'webm'], ['wav', 'wav (converted after recording)']],
        value: 'webm',
    });
    expect(dropdowns.get('Output mode')).toEqual({
        options: [['single', 'Single file (WAV mix)'], ['multiple', 'One file per track']],
        value: 'single',
    });
    expect(plugin.saveSettings).not.toHaveBeenCalled();
});
