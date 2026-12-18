// Recording ports backed by controllable media, a fake clock and an in-memory Obsidian vault.
import type { App, TFile } from 'obsidian';
import { vi } from 'vitest';
import { createRecordingPorts } from '../../../src/adapters';
import { RecordingSession } from '../../../src/recording-session';
import type { RecordedTrack, RecordingStatus } from '../../../src/ports';
import { getDefaultSettings, type AudioRecorderSettings } from '../../../src/settings';

export class FakeRecorder extends EventTarget {
    state: RecordingState = 'inactive';
    mimeType = 'audio/webm;codecs=opus';
    pending = '';
    ondataavailable?: (event: { data: Blob }) => void;
    onerror?: () => void;

    start() { this.state = 'recording'; }
    pause() { this.state = 'paused'; }
    resume() { this.state = 'recording'; }
    emit(text: string) { this.ondataavailable?.({ data: new Blob([text], { type: this.mimeType }) }); }
    requestData() {
        this.emit(this.pending);
        this.pending = '';
    }
    stop() {
        this.state = 'inactive';
        queueMicrotask(() => {
            this.requestData();
            this.dispatchEvent(new Event('stop'));
        });
    }
}

export function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

export const multi = { enableMultiTrack: true, trackAudioSources: { 1: 'left', 2: 'right' } };
export const minute = 60_000;
export const stamp = '1970-01-01T00-00-00-000Z';
export const tick = (ms = minute) => vi.advanceTimersByTimeAsync(ms);

export function setup(options: Partial<AudioRecorderSettings> = {}, maxSize?: number) {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(0);
    const settings = { ...getDefaultSettings(), autoSaveInterval: 0, outputMode: 'multiple' as const,
        filePrefix: 'meeting', saveFolder: 'Notes/Audio', ...options };
    const files = new Map<string, TFile>();
    const contents = new Map<string, ArrayBuffer>();
    const folders = new Set<string>();
    async function createFile(path: string, data: ArrayBuffer) {
        const file = { path } as TFile;
        files.set(path, file);
        contents.set(path, data);
        return file;
    }
    const store = {
        adapter: { exists: async (path: string) => folders.has(path) || files.has(path) },
        createFolder: async (path: string) => { folders.add(path); },
        createBinary: vi.fn(createFile),
        getAbstractFileByPath: (path: string) => files.get(path),
        modifyBinary: vi.fn(async (file: TFile, data: ArrayBuffer) => { contents.set(file.path, data); }),
        delete: vi.fn(async (file: TFile) => { files.delete(file.path); contents.delete(file.path); }),
    };
    const streams: ReturnType<typeof makeStream>[] = [];
    function makeStream() {
        const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
        return { getTracks: () => tracks };
    }
    async function acquire(_id: string, _rate: number) {
        const stream = makeStream();
        streams.push(stream);
        return stream as unknown as MediaStream;
    }
    const recorders: FakeRecorder[] = [];
    const ports = {
        ...createRecordingPorts({ vault: store } as unknown as App, vi.fn()),
        probeAudioInputPermission: vi.fn(async () => {}),
        getAudioInputDevices: vi.fn(async () => [
            { deviceId: 'left', label: 'Desk Mic!' }, { deviceId: 'right', label: 'USB #2' },
        ]),
        getAudioStream: vi.fn(acquire),
        isTypeSupported: vi.fn((_mimeType: string) => true),
        createRecorder: vi.fn((_stream: MediaStream, _mimeType?: string) => {
            const recorder = new FakeRecorder();
            recorders.push(recorder);
            return recorder as unknown as MediaRecorder;
        }),
        clock: {
            now: () => new Date(),
            setInterval: (fn: () => void, ms: number) => globalThis.setInterval(fn, ms) as unknown as number,
            clearInterval: (id: number) => globalThis.clearInterval(id),
        },
        convertAudioToWav: vi.fn(async (_audio: Blob) => new Blob(['converted'], { type: 'audio/wav' })),
        mergeAudioTracks: vi.fn(async (_tracks: RecordedTrack[], _format: string) => new Blob(['mixed'], { type: 'audio/wav' })),
        notice: vi.fn<(message: string) => void>(),
        updateStatus: vi.fn<(status: RecordingStatus) => void>(),
        insertFileLinks: vi.fn<(paths: string[]) => void>(),
    };
    const session = new RecordingSession(() => settings, ports, maxSize);
    return { session, ports, acquire, createFile, recorders, streams, store, folders, files,
        paths: () => [...files.keys()], audio: (path: string) => new TextDecoder().decode(contents.get(path)) };
}
