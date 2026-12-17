import type { App, PluginManifest } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import AudioRecorderPlugin from '../../src/main';
import { getDefaultSettings } from '../../src/settings';

describe('getDefaultSettings', () => {
    it('returns the default recording, track, and autosave settings', () => {
        expect(getDefaultSettings()).toEqual({
            recordingFormat: 'webm',
            saveFolder: '',
            filePrefix: 'recording',
            audioDeviceId: '',
            sampleRate: 44100,
            enableMultiTrack: false,
            maxTracks: 2,
            outputMode: 'single',
            trackAudioSources: {},
            debug: false,
            autoSaveInterval: 5,
            splitFileDuration: 0,
        });
    });

    it('creates independent settings and track source maps on each call', () => {
        const first = getDefaultSettings();
        first.filePrefix = 'meeting';
        first.trackAudioSources[1] = 'microphone';

        const second = getDefaultSettings();

        expect(second).not.toBe(first);
        expect(second.filePrefix).toBe('recording');
        expect(second.trackAudioSources).not.toBe(first.trackAudioSources);
        expect(second.trackAudioSources).toEqual({});
    });
});

describe('AudioRecorderPlugin.loadSettings', () => {
    it('falls back to defaults when no data is saved', async () => {
        const plugin = new AudioRecorderPlugin({} as App, {} as PluginManifest);

        await plugin.loadSettings();

        expect(plugin.settings).toEqual(getDefaultSettings());
    });

    it('overlays saved values, fills missing keys, and drops removed settings', async () => {
        const plugin = new AudioRecorderPlugin({} as App, {} as PluginManifest);
        const trackAudioSources = { 1: 'microphone' };
        vi.spyOn(plugin, 'loadData').mockResolvedValue({
            filePrefix: 'meeting',
            autoSaveInterval: 0,
            trackAudioSources,
            bitrate: 128000,
            startStopHotkey: 'Ctrl+R',
            pauseHotkey: 'Ctrl+P',
            resumeHotkey: 'Ctrl+Shift+P',
            useSourceNamesForTracks: true,
            otherSavedKey: 'preserved',
        });

        await plugin.loadSettings();

        expect(plugin.settings).toEqual({
            ...getDefaultSettings(),
            filePrefix: 'meeting',
            autoSaveInterval: 0,
            trackAudioSources,
            otherSavedKey: 'preserved',
        });
        expect(plugin.settings.trackAudioSources).toBe(trackAudioSources);
    });
});
