// Expected behavior for confirmed recording regressions.
import { afterEach, expect, it, vi } from 'vitest';
import { RecordingStatus } from '../../src/ports';
import { deferred, minute, multi, setup, tick } from './fakes/session';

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

it('known: kept-autosave notice lists only surviving files', async () => {
    const { h, kept } = await checkpoint();
    h.store.createBinary.mockRejectedValueOnce(new Error('disk full'));
    await h.session.toggleRecording();
    expect(h.ports.notice).toHaveBeenCalledWith(`Final save incomplete. Autosave copies kept at ${kept.path}`);
});

it('known: WAV merge fallback names raw recordings for their capture container', async () => {
    const h = setup({ outputMode: 'single', recordingFormat: 'wav' });
    h.ports.mergeAudioTracks.mockRejectedValue(new Error('decode failed'));
    await h.session.toggleRecording();
    h.recorders[0].emit('raw');
    await h.session.toggleRecording();
    expect(h.paths().map(h.audio)).toEqual(['raw']);
    expect(h.paths()[0]).toMatch(/\.webm$/);
});

it('known: size limit reached during a failed timed split stops and saves', async () => {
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

it('known: a silent earlier track preserves later track numbers', async () => {
    const h = setup(multi);
    await h.session.toggleRecording();
    h.recorders[1].emit('right');
    await h.session.toggleRecording();
    expect(h.paths().map(h.audio)).toEqual(['right']);
    expect(h.paths()[0]).toContain('-track-2-USB2-');
});

it('known: unexpected recorder stop finalizes the active segment', async () => {
    const h = setup();
    await h.session.toggleRecording();
    h.recorders[0].pending = 'tail';
    h.recorders[0].stop();
    await tick(0);
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Idle);
    expect(h.paths().map(h.audio)).toEqual(['tail']);
    expect(h.ports.notice).toHaveBeenCalledWith('Recording stopped because an audio input ended. Saving captured audio');
});

it('stops and saves all tracks when one input ends', async () => {
    const h = setup(multi);
    await h.session.toggleRecording();
    const [left, right] = h.recorders;
    left.pending = 'left';
    right.pending = 'right';
    left.stop();
    await tick(0);
    expect(right.state).toBe('inactive');
    expect(h.paths().map(h.audio)).toEqual(['left', 'right']);
    expect(h.ports.insertFileLinks).toHaveBeenCalledWith(h.paths());
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(RecordingStatus.Idle);
    for (const stream of h.streams) {
        for (const track of stream.getTracks()) expect(track.stop).toHaveBeenCalledOnce();
    }
    const inputEnded = 'Recording stopped because an audio input ended. Saving captured audio';
    expect(h.ports.notice.mock.calls.filter(([message]) => message === inputEnded)).toHaveLength(1);
});

it.each(['rotation', 'unload'] as const)('does not report an ended input when the session stops recorders on %s', async action => {
    const h = setup({ ...multi, splitFileDuration: action === 'rotation' ? 1 : 0 });
    await h.session.toggleRecording();
    h.recorders.forEach(recorder => recorder.emit('audio'));
    if (action === 'rotation') await tick(minute);
    else h.session.unload();
    await tick(0);
    const notices = h.ports.notice.mock.calls.map(([message]) => message);
    expect(notices.some(message => message.includes('input ended'))).toBe(false);
    expect(h.paths()).toHaveLength(2);
    await h.session.toggleRecording();
});

it('known: later autosave replaces a deleted checkpoint', async () => {
    const { h, removed, kept } = await checkpoint();
    await tick();
    expect(h.audio(removed.path)).toBe('0');
    expect(h.files.get(removed.path)).not.toBe(removed);
    h.recorders[0].emit('more');
    await tick();
    expect(h.paths().filter(path => path !== kept.path).map(h.audio)).toEqual(['0more']);
    expect(h.files.get(kept.path)).toBe(kept);
    const recreated = h.files.get(removed.path);
    if (!recreated) throw new Error('Missing recreated checkpoint');
    await h.store.delete(recreated);
    h.store.delete.mockClear();
    await h.session.toggleRecording();
    expect(h.store.delete.mock.calls).toEqual([[kept]]);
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
