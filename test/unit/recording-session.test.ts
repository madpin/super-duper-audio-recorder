// Smoke tests for saving a recording through the session ports.
import { expect, it, vi } from 'vitest';
import { RecordingSession } from '../../src/recording-session';
import { RecordingPorts, RecordingStatus } from '../../src/ports';
import { getDefaultSettings } from '../../src/settings';

it.each(['single', 'multiple'] as const)('saves one file in %s output mode', async outputMode => {
    const settings = { ...getDefaultSettings(), outputMode, autoSaveInterval: 0 };
    const events = new EventTarget();
    const recorder = {
        state: 'recording',
        start: vi.fn(),
        addEventListener: events.addEventListener.bind(events),
        ondataavailable: (_event: { data: Blob }) => {},
        stop() {
            this.ondataavailable({ data: new Blob(['track']) });
            events.dispatchEvent(new Event('stop'));
        },
    };
    const createAudioFile = vi.fn(async (_folder: string, name: string, _data: ArrayBuffer) => ({ path: name }));
    const ports: RecordingPorts<{ path: string }> = {
        getAudioInputDevices: async () => [],
        getAudioStream: async () => ({ getTracks: () => [] } as unknown as MediaStream),
        isTypeSupported: () => true,
        createRecorder: () => recorder as unknown as MediaRecorder,
        clock: { now: () => new Date(0), setInterval: vi.fn(), clearInterval: vi.fn() },
        vault: { createAudioFile, isCurrent: vi.fn(), modifyBinary: vi.fn(), delete: vi.fn() },
        mergeAudioTracks: async () => new Blob(['merged']),
        notice: vi.fn(),
        updateStatus: vi.fn(),
        insertFileLinks: vi.fn(),
    };
    const session = new RecordingSession(() => settings, ports);

    await session.toggleRecording();
    expect(ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Recording);
    await session.toggleRecording();

    const stamp = '1970-01-01T00-00-00-000Z';
    const name = outputMode === 'single' ? `recording-combined-${stamp}.wav` : `recording-DefaultDevice-${stamp}.webm`;
    expect(createAudioFile).toHaveBeenCalledTimes(1);
    const [folder, filename, data] = createAudioFile.mock.calls[0];
    expect([folder, filename]).toEqual(['', name]);
    expect(new TextDecoder().decode(data)).toBe(outputMode === 'single' ? 'merged' : 'track');
    expect(ports.insertFileLinks).toHaveBeenCalledWith([name]);
    expect(ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Idle);
});
