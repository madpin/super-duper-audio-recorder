import { Platform } from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import { getSelectableTrackSources } from '../../src/adapters';
import { SYSTEM_AUDIO_LABEL, SYSTEM_AUDIO_SOURCE, SYSTEM_AUDIO_UNAVAILABLE } from '../../src/ports';
import { captureSystemAudio } from '../../src/system-audio';
import { minute, setup, tick } from './fakes/session';

afterEach(() => {
    Object.assign(Platform, { isDesktopApp: false, isMacOS: false, isWin: false });
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function host({ mac = true, win = false, remote = true } = {}) {
    Object.assign(Platform, { isDesktopApp: true, isMacOS: mac, isWin: win });
    const mainFrame = { processId: 1, routingId: 2 };
    const setDisplayMediaRequestHandler = vi.fn();
    const session = { setDisplayMediaRequestHandler };
    vi.stubGlobal('window', { require: () => remote ? {
        remote: { getCurrentWebContents: () => ({ session, mainFrame }) },
    } : {} });
    return { mainFrame, setDisplayMediaRequestHandler };
}

it.each([
    [{}, true],
    [{ mac: false, win: true }, true],
    [{ remote: false }, false],
    [{ mac: false }, false],
])('offers loopback only on a compatible host (%j)', async (platform, visible) => {
    host(platform);
    const mic = { deviceId: 'desk', label: 'Desk mic', kind: 'audioinput' };
    vi.stubGlobal('navigator', { mediaDevices: {
        enumerateDevices: async () => [mic, { ...mic, deviceId: SYSTEM_AUDIO_SOURCE }],
    } });
    expect(await getSelectableTrackSources()).toEqual(visible
        ? [mic, { deviceId: SYSTEM_AUDIO_SOURCE, label: SYSTEM_AUDIO_LABEL }]
        : [mic]);
});

it.each(['live', 'ended', 'missing', 'denied', 'error'] as const)(
    'clears the remote handler after %s capture', async outcome => {
        const { mainFrame, setDisplayMediaRequestHandler: install } = host();
        const video = { stop: vi.fn() };
        const audio = { readyState: outcome, stop: vi.fn() };
        const audioTracks = outcome === 'missing' ? [] : [audio];
        const stream = {
            getVideoTracks: () => [video],
            getAudioTracks: () => audioTracks,
            getTracks: () => audioTracks,
            removeTrack: vi.fn(),
        };
        const getDisplayMedia = vi.fn(async () => {
            if (outcome === 'error') throw Error('Capture failed');
            const handler = install.mock.calls[0][0];
            const grant = vi.fn();
            handler({ frame: { ...mainFrame, routingId: 3 }, userGesture: true }, grant);
            expect(grant).toHaveBeenLastCalledWith({});
            handler({ frame: null, userGesture: true }, grant);
            expect(grant).toHaveBeenLastCalledWith({});
            handler({ frame: { ...mainFrame, processId: 3 }, userGesture: true }, grant);
            expect(grant).toHaveBeenLastCalledWith({});
            handler({ frame: mainFrame, userGesture: false }, grant);
            expect(grant).toHaveBeenLastCalledWith({});
            if (outcome === 'denied') throw new DOMException('Denied', 'NotAllowedError');
            handler({ frame: mainFrame, userGesture: true }, grant);
            expect(grant).toHaveBeenLastCalledWith({ video: mainFrame, audio: 'loopback' });
            handler({ frame: mainFrame, userGesture: true }, grant);
            expect(grant).toHaveBeenLastCalledWith({});
            return stream;
        });
        vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } });

        const capture = captureSystemAudio();
        if (outcome === 'live') await expect(capture).resolves.toBe(stream);
        else await expect(capture).rejects.toThrow(SYSTEM_AUDIO_UNAVAILABLE);
        expect(install.mock.calls).toEqual([[expect.any(Function)], [null]]);
        expect(getDisplayMedia).toHaveBeenCalledExactlyOnceWith({ video: true, audio: true });
        if (outcome !== 'denied' && outcome !== 'error') {
            expect(video.stop).toHaveBeenCalledOnce();
            expect(stream.removeTrack).toHaveBeenCalledWith(video);
        }
        if (outcome === 'ended') expect(audio.stop).toHaveBeenCalledOnce();
    },
);

it('rejects capture when the remote bridge throws', async () => {
    host();
    vi.stubGlobal('window', { require: () => { throw Error('Remote is disabled'); } });
    await expect(captureSystemAudio()).rejects.toThrow(SYSTEM_AUDIO_UNAVAILABLE);
});

it('clears the handler after failed installation', async () => {
    const { setDisplayMediaRequestHandler } = host();
    setDisplayMediaRequestHandler.mockImplementationOnce(() => { throw Error('Could not install handler'); });
    await expect(captureSystemAudio()).rejects.toThrow(SYSTEM_AUDIO_UNAVAILABLE);
    expect(setDisplayMediaRequestHandler.mock.calls).toEqual([[expect.any(Function)], [null]]);
});

it('does not replace a loopback request already in progress', async () => {
    const { setDisplayMediaRequestHandler } = host();
    vi.stubGlobal('navigator', { mediaDevices: {
        getDisplayMedia: () => Promise.reject(new Error('Capture failed')),
    } });
    const first = captureSystemAudio();
    const second = captureSystemAudio();
    await Promise.all([
        expect(first).rejects.toThrow(SYSTEM_AUDIO_UNAVAILABLE),
        expect(second).rejects.toThrow(SYSTEM_AUDIO_UNAVAILABLE),
    ]);
    expect(setDisplayMediaRequestHandler.mock.calls).toEqual([[expect.any(Function)], [null]]);
});

function loopback() {
    const track = { readyState: 'live', stop: vi.fn() };
    return {
        track,
        getAudioTracks: () => [track],
        getTracks: () => [track],
        clone: vi.fn((): MediaStream => loopback() as unknown as MediaStream),
    };
}

it.each(['missing', 'ended', 'denied'] as const)('reports %s system audio and starts no recorder', async outcome => {
    const h = setup({ enableMultiTrack: true, trackAudioSources: { 1: 'left', 2: SYSTEM_AUDIO_SOURCE } });
    const stream = loopback();
    stream.track.readyState = 'ended';
    if (outcome === 'denied') {
        h.ports.captureSystemAudio = vi.fn().mockRejectedValue(new Error(SYSTEM_AUDIO_UNAVAILABLE));
    } else {
        const getAudioTracks = outcome === 'missing' ? () => [] : stream.getAudioTracks;
        h.ports.captureSystemAudio = vi.fn().mockResolvedValue({ ...stream, getAudioTracks });
    }
    await h.session.toggleRecording();
    expect(h.recorders).toHaveLength(0);
    expect(h.ports.notice).toHaveBeenCalledWith('Error starting recording: ' + SYSTEM_AUDIO_UNAVAILABLE);
    if (outcome !== 'denied') expect(stream.track.stop).toHaveBeenCalledOnce();
});

it('preserves track order, clones loopback at a split, and saves when it ends', async () => {
    const h = setup({ enableMultiTrack: true, splitFileDuration: 1,
        trackAudioSources: { 1: 'left', 2: SYSTEM_AUDIO_SOURCE } });
    const stream = loopback();
    h.ports.captureSystemAudio = vi.fn().mockResolvedValue(stream);
    await h.session.toggleRecording();
    expect(h.ports.createRecorder.mock.calls[1][0]).toBe(stream);
    await tick(minute);
    expect(h.ports.captureSystemAudio).toHaveBeenCalledOnce();
    expect(stream.clone).toHaveBeenCalledOnce();
    expect(stream.track.stop).toHaveBeenCalledOnce();

    h.recorders[2].pending = 'mic';
    h.recorders[3].pending = 'system';
    h.recorders[3].stop();
    await tick(0);
    expect(h.paths().map(path => [path.split('/').pop()?.split('-1970')[0], h.audio(path)]))
        .toEqual([['meeting-track-1-DeskMic', 'mic'], ['meeting-track-2-SystemAudio', 'system']]);
    expect(h.ports.notice).toHaveBeenCalledWith('Recording stopped because an audio input ended. Saving captured audio');
});

it('skips an unavailable microphone row and keeps system audio in place', async () => {
    const h = setup({ enableMultiTrack: true, maxTracks: 3,
        trackAudioSources: { 1: 'missing', 2: SYSTEM_AUDIO_SOURCE, 3: 'left' } });
    const stream = loopback();
    h.ports.captureSystemAudio = vi.fn().mockResolvedValue(stream);
    await h.session.toggleRecording();
    expect(h.ports.getAudioStream).toHaveBeenCalledOnce();
    expect(h.ports.getAudioStream.mock.calls[0][0]).toBe('left');
    expect(h.ports.createRecorder.mock.calls[0][0]).toBe(stream);
    expect(h.recorders).toHaveLength(2);
});

it('records system audio when microphone enumeration fails, but not mic-only', async () => {
    const h = setup({ enableMultiTrack: true, trackAudioSources: { 1: 'left', 2: SYSTEM_AUDIO_SOURCE } });
    h.ports.captureSystemAudio = vi.fn().mockResolvedValue(loopback());
    h.ports.getAudioInputDevices.mockRejectedValue(new Error('Enumeration failed'));
    await h.session.toggleRecording();
    expect(h.recorders).toHaveLength(1);

    const mic = setup({ enableMultiTrack: true, trackAudioSources: { 1: 'left' } });
    mic.ports.getAudioInputDevices.mockRejectedValue(new Error('Enumeration failed'));
    await mic.session.toggleRecording();
    expect(mic.ports.notice).toHaveBeenCalledWith('Error starting recording: Enumeration failed');
});
