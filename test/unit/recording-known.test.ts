// Expected behavior for confirmed recording regressions.
import { afterEach, expect, it, vi } from 'vitest';
import { RecordingStatus } from '../../src/ports';
import { deferred, multi, setup, tick } from './fakes/session';

afterEach(() => vi.useRealTimers());

async function checkpoint() {
    const h = setup({ ...multi, autoSaveInterval: 1 });
    await h.session.toggleRecording();
    h.recorders.forEach((r, i) => r.emit(String(i)));
    await tick();
    const [removed, kept] = h.files.values();
    await h.store.delete(removed);
    return { h, removed, kept };
}

// src/recording-session.ts:297 — check vault identity before listing each checkpoint.
it.skip('known: kept-autosave notice lists only surviving files', async () => {
    const { h, kept } = await checkpoint();
    h.store.createBinary.mockRejectedValueOnce(new Error('disk full'));
    await h.session.toggleRecording();
    expect(h.ports.notice).toHaveBeenCalledWith(`Final save incomplete. Autosave copies kept at ${kept.path}`);
});

// src/recording-session.ts:380 — use the captured container extension for unconverted chunks.
it.skip('known: WAV merge fallback names raw recordings for their capture container', async () => {
    const h = setup({ outputMode: 'single', recordingFormat: 'wav' });
    h.ports.mergeAudioTracks.mockRejectedValue(new Error('decode failed'));
    await h.session.toggleRecording();
    h.recorders[0].emit('raw');
    await h.session.toggleRecording();
    expect(h.paths().map(h.audio)).toEqual(['raw']);
    expect(h.paths()[0]).toMatch(/\.webm$/);
});

// src/recording-session.ts:206 — carry the size-limit flag into the in-flight rotation failure handler.
it.skip('known: size limit reached during a failed timed split stops and saves', async () => {
    const h = setup({ splitFileDuration: 1 }, 3);
    await h.session.toggleRecording();
    const capture = deferred<MediaStream>();
    h.ports.getAudioStream.mockReturnValueOnce(capture.promise);
    await tick();
    expect(h.ports.getAudioStream).toHaveBeenCalledTimes(2);
    h.recorders[0].emit('full');
    capture.reject(new Error('capture failed'));
    await tick(0);
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Idle);
    expect(h.paths().map(h.audio)).toEqual(['full']);
});

// src/recording-session.ts:356 — preserve capture indices when filtering empty tracks.
it.skip('known: a silent earlier track preserves later track numbers', async () => {
    const h = setup(multi);
    await h.session.toggleRecording();
    h.recorders[1].emit('right');
    await h.session.toggleRecording();
    expect(h.paths().map(h.audio)).toEqual(['right']);
    expect(h.paths()[0]).toContain('-track-2-USB2-');
});

// src/recording-session.ts:105 — finalize the active segment on an unsolicited recorder stop.
it.skip('known: unexpected recorder stop finalizes the active segment', async () => {
    const h = setup();
    await h.session.toggleRecording();
    h.recorders[0].pending = 'tail';
    h.recorders[0].stop();
    await tick(0);
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Idle);
    expect(h.paths().map(h.audio)).toEqual(['tail']);
});

// src/recording-session.ts:182 — recreate a missing checkpoint on the next write.
it.skip('known: later autosave replaces a deleted checkpoint', async () => {
    const { h, removed, kept } = await checkpoint();
    h.recorders[0].emit('more');
    await tick();
    expect(h.paths().filter(path => path !== kept.path).map(h.audio)).toEqual(['0more']);
    expect(h.files.get(kept.path)).toBe(kept);
    expect(h.files.get(removed.path)).not.toBe(removed);
    await h.session.toggleRecording();
});

// src/recording-session.ts:348 — resolve saved inputs after obtaining permission when IDs are hidden.
it.skip('known: saved inputs can start when enumeration hides IDs until capture', async () => {
    const h = setup(multi);
    const enumerate = h.ports.getAudioInputDevices.getMockImplementation();
    if (!enumerate) throw new Error('Missing device enumeration');
    h.ports.getAudioInputDevices.mockImplementation(async () =>
        h.streams.length ? enumerate() : [{ deviceId: '', label: '' }]);
    await h.session.toggleRecording();
    expect(h.ports.getAudioStream.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining(['left', 'right']));
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Recording);
    await h.session.toggleRecording();
});
