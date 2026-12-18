// Browser capture, Web Audio mixing and Obsidian editor adapters.
import type { App, TFile } from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import { createRecordingPorts, getSelectableAudioInputDevices, getSelectableTrackSources } from '../../src/adapters';
import { SYSTEM_AUDIO_GUIDE, SYSTEM_AUDIO_UNAVAILABLE } from '../../src/ports';
import { FakeRecorder } from './fakes/session';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function ports() { return createRecordingPorts({} as App, vi.fn()); }

it('enumerates microphones and requests the chosen device and sample rate', async () => {
    const mic = { deviceId: 'desk', kind: 'audioinput' };
    const getUserMedia = vi.fn(async () => ({ getAudioTracks: () => [{ readyState: 'live' }] }));
    vi.stubGlobal('navigator', { mediaDevices: {
        enumerateDevices: async () => [mic, { kind: 'audiooutput' }], getUserMedia,
    } });
    const adapter = ports();
    expect(await adapter.getAudioInputDevices()).toEqual([mic]);
    await adapter.getAudioStream('desk', 48000);
    await adapter.getAudioStream('', 44100);
    expect(getUserMedia.mock.calls).toEqual([
        [{ audio: { deviceId: { exact: 'desk' }, sampleRate: 48000 } }],
        [{ audio: { deviceId: undefined, sampleRate: 44100 } }],
    ]);
});

it.each([false, true])('stops every probe track before enumerating again (enumeration fails: %s)', async fails => {
    const hidden = { kind: 'audioinput', deviceId: '', label: '' };
    const mic = { ...hidden, deviceId: 'desk', label: 'Desk mic' };
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    const enumerateDevices = vi.fn().mockResolvedValueOnce([hidden]).mockImplementationOnce(async () => {
        for (const track of tracks) expect(track.stop).toHaveBeenCalledOnce();
        if (fails) throw new Error('Enumeration failed');
        return [mic];
    });
    const getUserMedia = vi.fn(async () => ({ getTracks: () => tracks }));
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } });

    const devices = getSelectableAudioInputDevices();
    if (fails) await expect(devices).rejects.toThrow('Enumeration failed');
    else await expect(devices).resolves.toEqual([mic]);
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true });
});

it('omits hidden device IDs from the picker when permission is denied', async () => {
    vi.stubGlobal('navigator', { mediaDevices: {
        enumerateDevices: async () => [{ kind: 'audioinput', deviceId: '', label: '' }],
        getUserMedia: vi.fn().mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError')),
    } });
    await expect(getSelectableAudioInputDevices()).resolves.toEqual([]);
});

it('passes the chosen stream and supported MIME type to MediaRecorder', () => {
    class Recorder extends FakeRecorder {
        static isTypeSupported = vi.fn(() => true);
        constructor(readonly stream: MediaStream, readonly options: MediaRecorderOptions) { super(); }
    }
    vi.stubGlobal('MediaRecorder', Recorder);
    const adapter = ports();
    const stream = {} as MediaStream;
    const type = 'audio/ogg;codecs=opus';
    expect(adapter.isTypeSupported(type)).toBe(true);
    expect(Recorder.isTypeSupported).toHaveBeenCalledWith(type);
    expect(adapter.createRecorder(stream, type)).toMatchObject({ stream, options: { mimeType: type } });
});

it('writes ordered embeds into the active editor', () => {
    const editor = { replaceSelection: vi.fn() };
    const getActiveViewOfType = vi.fn().mockReturnValueOnce({ editor }).mockReturnValue(null);
    const adapter = createRecordingPorts({ workspace: { getActiveViewOfType } } as unknown as App, vi.fn());
    adapter.insertFileLinks(['second.wav', 'first.wav']);
    adapter.insertFileLinks(['other.wav']);
    expect(editor.replaceSelection.mock.calls).toEqual([['![[second.wav]]\n![[first.wav]]\n']]);
});

it('uses the browser clock and cancels repeating callbacks', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.stubGlobal('window', globalThis);
    const { clock } = ports();
    const callback = vi.fn();
    expect(clock.now()).toEqual(new Date(0));
    const id = clock.setInterval(callback, 20);
    await vi.advanceTimersByTimeAsync(40);
    clock.clearInterval(id);
    await vi.advanceTimersByTimeAsync(20);
    expect(callback).toHaveBeenCalledTimes(2);
});

function decoder() {
    const close = vi.fn();
    const decodeAudioData = vi.fn(async (data: ArrayBuffer) => ({ duration: data.byteLength / 8 }));
    class Context {
        sampleRate = 8;
        close = close;
        decodeAudioData = decodeAudioData;
    }
    vi.stubGlobal('window', { AudioContext: Context });
    return { close, decodeAudioData };
}

it('decodes nonempty inputs sequentially and writes the longest track as stereo', async () => {
    const { close, decodeAudioData } = decoder();
    let releaseFirst!: (buffer: { duration: number }) => void;
    let firstStarted!: () => void;
    const started = new Promise<void>(resolve => { firstStarted = resolve; });
    decodeAudioData.mockImplementationOnce(() => new Promise(resolve => {
        releaseFirst = resolve;
        firstStarted();
    }));
    const first = {
        duration: 3 / 8, length: 3, numberOfChannels: 1,
        getChannelData: vi.fn(() => Float32Array.of(0.5, 0.5, 0.5)),
    };
    decodeAudioData.mockImplementationOnce(async () => {
        expect(first.getChannelData).toHaveBeenCalledOnce();
        return {
            duration: 6 / 8, length: 6, numberOfChannels: 2,
            getChannelData: (channel: number) => Float32Array.of(channel ? -0.5 : 0.5, 0, 0, 0, 0, 0.25),
        };
    });
    const tracks = ['one', '', 'longer'].map(text => ({ deviceId: text, chunks: text ? [new Blob([text])] : [] }));
    const pending = ports().mergeAudioTracks(tracks, 'webm');
    await started;
    expect(decodeAudioData).toHaveBeenCalledOnce();
    releaseFirst(first);

    const wav = await pending;
    expect(decodeAudioData).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledOnce();
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + 2 * 2 * 6);
    const bytes = await wav.arrayBuffer();
    expect(Array.from(new Int16Array(bytes, 44))).toEqual([
        32767, 0, 16383, 16383, 16383, 16383, 0, 0, 0, 0, 8191, 8191,
    ]);
});

it('closes the decoder when decoding fails or all inputs are empty', async () => {
    const { close, decodeAudioData } = decoder();
    decodeAudioData.mockRejectedValueOnce(new Error('invalid container'));
    await expect(ports().mergeAudioTracks([{ deviceId: '', chunks: [new Blob(['audio'])] }], 'wav'))
        .rejects.toThrow('invalid container');
    await expect(ports().mergeAudioTracks([], 'webm')).rejects.toThrow('No audio data recorded');
    expect(close).toHaveBeenCalledTimes(2);
});

it('checks checkpoint identity at its current vault path', () => {
    const file = { path: 'Audio/checkpoint.webm' } as TFile;
    const getAbstractFileByPath = vi.fn().mockReturnValueOnce(file).mockReturnValueOnce(null)
        .mockReturnValueOnce({ path: file.path });
    const { vault } = createRecordingPorts({ vault: { getAbstractFileByPath } } as unknown as App, vi.fn());
    expect(vault.isCurrent(file)).toBe(true);
    expect(vault.isCurrent(file)).toBe(false);
    expect(vault.isCurrent(file)).toBe(false);
    expect(getAbstractFileByPath).toHaveBeenLastCalledWith(file.path);
});

it.each([true, false])('rechecks folder existence after a creation error (exists = %s)', async exists => {
    const data = new ArrayBuffer(8);
    const vault = {
        adapter: { exists: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(exists).mockResolvedValue(false) },
        createFolder: vi.fn().mockRejectedValue(new Error('could not create folder')),
        createBinary: vi.fn(async (path: string) => ({ path })),
    };
    const adapter = createRecordingPorts({ vault } as unknown as App, vi.fn());
    const write = adapter.vault.createAudioFile('Audio', 'take?.webm', data);
    if (exists) {
        await expect(write).resolves.toEqual({ path: 'Audio/take-.webm' });
        expect(vault.createBinary).toHaveBeenCalledWith('Audio/take-.webm', data);
    } else {
        await expect(write).rejects.toThrow('could not create folder');
        expect(vault.createBinary).not.toHaveBeenCalled();
    }
});

it('converts a single decoded track to WAV with its original channel count', async () => {
    const { close, decodeAudioData } = decoder();
    const buffer = {
        duration: 0.25, numberOfChannels: 1, sampleRate: 8, length: 2,
        getChannelData: () => new Float32Array([0.25, -0.25]),
    };
    decodeAudioData.mockResolvedValue(buffer);
    const wav = await ports().convertAudioToWav(new Blob(['captured'], { type: 'audio/webm' }));
    expect(close).toHaveBeenCalledOnce();
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(48);
    expect(await wav.slice(0, 4).text()).toBe('RIFF');
});

it('releases a microphone stream that arrives without a live track', async () => {
    const track = { readyState: 'ended', stop: vi.fn() };
    vi.stubGlobal('navigator', { mediaDevices: {
        getUserMedia: async () => ({ getAudioTracks: () => [track], getTracks: () => [track] }),
    } });
    await expect(ports().getAudioStream('desk', 48000)).rejects.toThrow('The selected audio input is unavailable');
    expect(track.stop).toHaveBeenCalledOnce();
});

it('links the system audio guide from the capture failure notice', () => {
    const link = {};
    const content = { append: vi.fn() };
    vi.stubGlobal('document', { createDocumentFragment: () => content, createElement: () => link });
    ports().notice(SYSTEM_AUDIO_UNAVAILABLE);
    expect(content.append).toHaveBeenCalledWith(
        SYSTEM_AUDIO_UNAVAILABLE + ' ',
        { href: SYSTEM_AUDIO_GUIDE, textContent: 'System audio guide', target: '_blank' },
    );
});

it('reports enumeration errors when system audio is unavailable', async () => {
    vi.stubGlobal('navigator', { mediaDevices: {
        enumerateDevices: async () => { throw Error('Enumeration failed'); },
    } });
    await expect(getSelectableTrackSources()).rejects.toThrow('Enumeration failed');
});
