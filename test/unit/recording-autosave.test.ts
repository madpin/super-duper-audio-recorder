// Rolling checkpoints and their lifetime across final writes and segment boundaries.
import { afterEach, expect, it, vi } from 'vitest';
import { deferred, multi, setup, stamp, tick } from './fakes/session';

afterEach(() => vi.useRealTimers());

it('overwrites each checkpoint and keeps it until the segment final writes finish', async () => {
    const h = setup({ ...multi, autoSaveInterval: 1 });
    await h.session.toggleRecording();
    h.recorders.forEach((r, i) => r.emit(String(i)));
    await tick();
    const checkpoints = ['track-1-DeskMic', 'track-2-USB2'].map(track =>
        `Notes/Audio/meeting-${track}-${stamp}-autosave.webm`);
    expect(h.paths()).toEqual(checkpoints);
    const checkpoint = h.files.get(checkpoints[0]);
    if (!checkpoint) throw new Error('Missing checkpoint');
    expect(h.session.isFileBusy(checkpoint)).toBe(true);
    h.recorders.forEach(r => r.emit('more'));
    await tick();
    expect(h.paths()).toEqual(checkpoints);
    expect(checkpoints.map(h.audio)).toEqual(['0more', '1more']);
    await tick();
    expect(h.store.modifyBinary).toHaveBeenCalledTimes(2);

    const gate = deferred<void>();
    h.store.createBinary.mockImplementationOnce(async (...args) => { await gate.promise; return h.createFile(...args); });
    const stopping = h.session.toggleRecording();
    await tick(0);
    expect(h.store.createBinary).toHaveBeenCalledTimes(3);
    expect(h.paths()).toEqual(checkpoints);
    expect(h.session.isFileBusy(checkpoint)).toBe(true);
    gate.resolve();
    await stopping;
    expect(h.session.isFileBusy(checkpoint)).toBe(false);
    expect(h.store.delete).toHaveBeenCalledTimes(2);
    expect(h.paths().some(path => path.includes('autosave'))).toBe(false);
    expect(h.paths().map(h.audio)).toEqual(['0more', '1more']);
});

it('creates fresh checkpoints for the next segment on the same input', async () => {
    const h = setup({ autoSaveInterval: 1, splitFileDuration: 2 });
    await h.session.toggleRecording();
    h.recorders[0].emit('old');
    await tick();
    const [first] = h.paths();
    await tick();
    expect(h.files.has(first)).toBe(false);
    h.recorders[1].emit('new');
    await tick();
    const checkpoints = h.paths().filter(path => path.includes('autosave'));
    expect(checkpoints).toEqual(['Notes/Audio/meeting-DefaultDevice-1970-01-01T00-02-00-000Z-autosave.webm']);
    expect(h.audio(checkpoints[0])).toBe('new');
    await h.session.toggleRecording();
});

it('keeps both checkpoints and links the successful final file after a partial save', async () => {
    const h = setup({ ...multi, autoSaveInterval: 1 });
    await h.session.toggleRecording();
    h.recorders.forEach((r, i) => r.emit(String(i)));
    await tick();
    const copies = h.paths();
    const checkpoint = h.files.get(copies[0]);
    if (!checkpoint) throw new Error('Missing checkpoint');
    h.store.createBinary.mockRejectedValueOnce(new Error('disk full'));
    await h.session.toggleRecording();
    expect(h.session.isFileBusy(checkpoint)).toBe(false);
    expect(copies.map(h.audio)).toEqual(['0', '1']);
    expect(h.store.delete).not.toHaveBeenCalled();
    expect(h.ports.notice).toHaveBeenCalledWith(`Final save incomplete. Autosave copies kept at ${copies.join(', ')}`);
    expect(h.ports.insertFileLinks).toHaveBeenCalledWith([h.paths()[2]]);
});

it('waits for an in-flight checkpoint before cleaning it up at stop', async () => {
    const h = setup({ autoSaveInterval: 1 });
    const gate = deferred<void>();
    h.store.createBinary.mockImplementationOnce(async (...args) => {
        const file = await h.createFile(...args);
        await gate.promise;
        return file;
    });
    await h.session.toggleRecording();
    h.recorders[0].emit('checkpoint');
    await tick();
    const checkpoint = h.files.get(h.paths()[0]);
    if (!checkpoint) throw new Error('Missing checkpoint');
    expect(h.session.isFileBusy(checkpoint)).toBe(true);
    h.recorders[0].emit(' and tail');
    await tick();
    const stopping = h.session.toggleRecording();
    await tick(0);
    expect(h.store.createBinary).toHaveBeenCalledTimes(1);
    expect(h.store.delete).not.toHaveBeenCalled();
    gate.resolve();
    await stopping;
    expect(h.store.delete).toHaveBeenCalledOnce();
    expect(h.paths().map(h.audio)).toEqual(['checkpoint and tail']);
});

it('uses the same source name and MP4 extension on a single-input autosave and final file', async () => {
    const h = setup({ autoSaveInterval: 1, recordingFormat: 'm4a', audioDeviceId: 'left' });
    await h.session.toggleRecording();
    h.recorders[0].mimeType = 'audio/mp4;codecs=mp4a.40.2';
    h.recorders[0].emit('audio');
    await tick();
    expect(h.paths()).toEqual([`Notes/Audio/meeting-DeskMic-${stamp}-autosave.m4a`]);
    await h.session.toggleRecording();
    expect(h.paths()).toEqual(['Notes/Audio/meeting-DeskMic-1970-01-01T00-01-00-000Z.m4a']);
});
