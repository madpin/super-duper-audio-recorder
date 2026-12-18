// Ribbon icon resets when the plugin unloads or a recording fails to start.
import { Platform, type App, type PluginManifest, type TFile } from 'obsidian';
import { SYSTEM_AUDIO_SOURCE } from '../../src/ports';
import { afterEach, expect, it, vi } from 'vitest';
import * as adapters from '../../src/adapters';
import AudioRecorderPlugin from '../../src/main';
import { deferred, setup } from './fakes/session';

afterEach(() => {
    Platform.isMobile = false;
    Platform.isIosApp = false;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});


async function load(portOverrides: Record<string, unknown> = {}) {
    const h = setup();
    vi.spyOn(adapters, 'createRecordingPorts').mockImplementation((_app, updateStatus) => ({ ...h.ports, ...portOverrides, updateStatus }));
    const app = { workspace: { on: vi.fn() } } as unknown as App;
    const plugin = new AudioRecorderPlugin(app, {} as PluginManifest);
    const commands = new Map<string, () => Promise<void>>();
    const bar = { setText: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    const addStatusBarItem = vi.fn(() => bar);
    let click: () => unknown = () => undefined;
    const ribbon = { setAttribute: vi.fn(), addClass: vi.fn(), removeClass: vi.fn() };
    Object.assign(plugin, {
        app,
        addCommand: ({ id, callback }: { id: string; callback: () => Promise<void> }) => commands.set(id, callback),
        addRibbonIcon: (_icon: string, _label: string, callback: () => unknown) => { click = callback; return ribbon; },
        addSettingTab: vi.fn(), registerEvent: vi.fn(), addStatusBarItem,
        registerDomEvent: (target: EventTarget, name: string, callback: EventListener) => target.addEventListener(name, callback),
    });
    await plugin.onload();
    return { plugin, ribbon, h, commands, addStatusBarItem,
        click: () => click(), toggle: commands.get('start-stop-recording') as () => Promise<void> };
}

it('uses one default microphone and saves once on backgrounding without changing desktop preferences', async () => {
    Platform.isMobile = true;
    Platform.isIosApp = true;
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', doc);
    const captureSystemAudio = vi.fn();
    const { plugin, h, commands, addStatusBarItem, toggle } = await load({ captureSystemAudio });
    const desktopPreferences = {
        enableMultiTrack: true, trackAudioSources: { 1: SYSTEM_AUDIO_SOURCE, 2: 'right' },
        audioDeviceId: 'desk', recordingFormat: 'wav',
    };
    Object.assign(plugin.settings, desktopPreferences, { autoSaveInterval: 1 });

    expect(addStatusBarItem).not.toHaveBeenCalled();
    expect(commands.has('select-audio-input-device')).toBe(false);
    await toggle();
    expect(h.ports.getAudioStream).toHaveBeenCalledExactlyOnceWith('', 44100);
    expect(captureSystemAudio).not.toHaveBeenCalled();
    expect(h.ports.createRecorder).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'audio/mp4;codecs=mp4a.40.2');
    expect(h.ports.getAudioInputDevices).not.toHaveBeenCalled();

    h.recorders[0].mimeType = 'audio/mp4;codecs=mp4a.40.2';
    h.recorders[0].emit('captured ');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.paths()).toHaveLength(1);
    expect(h.paths()[0]).toMatch(/-autosave\.m4a$/);
    h.recorders[0].pending = 'audio';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(h.recorders[0].state).toBe('recording');
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);

    expect(h.recorders[0].state).toBe('inactive');
    expect(h.ports.notice.mock.calls.filter(([message]) => message.includes('Stopping and saving'))).toHaveLength(1);
    expect(h.store.createBinary).toHaveBeenCalledTimes(2);
    expect(h.store.delete).toHaveBeenCalledOnce();
    expect(h.paths()).toHaveLength(1);
    expect(h.paths()[0]).toMatch(/-DefaultDevice-.+\.m4a$/);
    expect(h.audio(h.paths()[0])).toBe('captured audio');
    expect(h.ports.insertFileLinks).toHaveBeenCalledExactlyOnceWith(h.paths());
    expect(h.ports.convertAudioToWav).not.toHaveBeenCalled();
    expect(plugin.settings).toMatchObject(desktopPreferences);
});

it('tells mobile users how to retry after permission denial', async () => {
    Platform.isMobile = true;
    vi.stubGlobal('document', new EventTarget());
    const { h, toggle } = await load();
    h.ports.isTypeSupported.mockReturnValue(true);
    h.ports.getAudioStream.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    await toggle();
    expect(h.ports.notice).toHaveBeenLastCalledWith(expect.stringContaining('Allow microphone access for Obsidian in your device settings'));
    await toggle();
    expect(h.ports.notice).toHaveBeenLastCalledWith('Recording started');
    await toggle();
});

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

it('lets the mobile recorder pick its default container when no candidate is reported as supported', async () => {
    Platform.isMobile = true;
    vi.stubGlobal('document', new EventTarget());
    const { h, toggle } = await load();
    h.ports.isTypeSupported.mockReturnValue(false);
    await toggle();
    expect(h.ports.notice).toHaveBeenLastCalledWith('Recording started');
    expect(h.ports.createRecorder).toHaveBeenCalledWith(expect.anything(), undefined);
});
