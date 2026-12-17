// Recording lifecycle, output, rotation and recovery through the public session commands.
import { afterEach, expect, it, vi } from 'vitest';
import { RecordingStatus as Status } from '../../src/ports';
import { deferred, minute, multi, setup, stamp, tick } from './fakes/session';

afterEach(() => vi.useRealTimers());

function expectReleased(h: ReturnType<typeof setup>, count = h.streams.length) {
    for (const stream of h.streams.slice(0, count)) {
        for (const track of stream.getTracks()) expect(track.stop).toHaveBeenCalledTimes(1);
    }
    for (const recorder of h.recorders.slice(0, count)) expect(recorder.state).toBe('inactive');
}

it.each([
    { tracks: 1, mode: 'multiple' }, { tracks: 1, mode: 'single' },
    { tracks: 2, mode: 'multiple' }, { tracks: 2, mode: 'single' },
] as const)('saves $tracks input(s) in $mode mode, including final recorder data', async ({ tracks, mode }) => {
    const h = setup({ ...(tracks === 2 ? multi : { audioDeviceId: 'left' }), outputMode: mode });
    await h.session.toggleRecording();
    expect(h.recorders.map(r => r.state)).toEqual(Array(tracks).fill('recording'));
    h.recorders.forEach((recorder, i) => { recorder.pending = String(i); });
    await h.session.toggleRecording();

    const mix = tracks === 2 && mode === 'single';
    const names = mix ? ['combined'] : tracks === 2 ? ['track-1-DeskMic', 'track-2-USB2'] : ['DeskMic'];
    const paths = names.map(name => `Notes/Audio/meeting-${name}-${stamp}.${mix ? 'wav' : 'webm'}`);
    expect(h.paths()).toEqual(paths);
    expect(paths.map(h.audio)).toEqual(mix ? ['mixed'] : tracks === 2 ? ['0', '1'] : ['0']);
    if (mix) {
        const [inputs] = h.ports.mergeAudioTracks.mock.calls[0];
        expect(inputs.map(track => track.deviceId)).toEqual(['left', 'right']);
        expect(await Promise.all(inputs.map(track => track.chunks[0].text()))).toEqual(['0', '1']);
    } else {
        expect(h.ports.mergeAudioTracks).not.toHaveBeenCalled();
        expect(h.ports.convertAudioToWav).not.toHaveBeenCalled();
    }
    expect(h.folders).toEqual(new Set(['Notes', 'Notes/Audio']));
    expect(h.ports.insertFileLinks).toHaveBeenCalledWith(paths);
    expect(h.ports.updateStatus.mock.calls.flat()).toEqual([Status.Recording, Status.Saving, Status.Idle]);
    expectReleased(h);
});

it('falls back to separate files in capture order when decoding fails', async () => {
    const h = setup({ ...multi, outputMode: 'single' });
    h.ports.mergeAudioTracks.mockRejectedValue(new Error('decode failed'));
    await h.session.toggleRecording();
    h.recorders.forEach((r, i) => r.emit(String(i)));
    await h.session.toggleRecording();
    expect(h.paths().map(h.audio)).toEqual(['0', '1']);
    expect(h.ports.insertFileLinks).toHaveBeenCalledWith(h.paths());
});

it.each([
    ['ogg', 'audio/ogg;codecs=opus', 'ogg'],
    ['m4a', 'audio/mp4', 'm4a'],
    ['mp4', 'audio/mp4', 'm4a'],
    ['webm', '', 'webm'],
])('saves %s directly with capture MIME type "%s"', async (format, mimeType, extension) => {
    const h = setup({ recordingFormat: format, outputMode: 'single' });
    await h.session.toggleRecording();
    expect(h.ports.createRecorder).toHaveBeenCalledWith(h.streams[0], format === 'm4a' ? 'audio/mp4' : `audio/${format}`);
    h.recorders[0].mimeType = mimeType;
    h.recorders[0].emit('raw');
    await h.session.toggleRecording();
    expect(h.paths().map(h.audio)).toEqual(['raw']);
    expect(h.paths()[0]).toMatch(new RegExp(`\\.${extension}$`));
});

it('pauses and resumes every recorder and can stop while paused', async () => {
    const h = setup(multi);
    h.session.togglePauseResume();
    await h.session.toggleRecording();
    for (const state of ['paused', 'recording', 'paused']) {
        h.session.togglePauseResume();
        expect(h.recorders.map(r => r.state)).toEqual([state, state]);
    }
    await h.session.toggleRecording();
    expect(h.ports.updateStatus.mock.calls.flat()).toEqual([
        Status.Recording, Status.Paused, Status.Recording, Status.Paused, Status.Saving, Status.Idle,
    ]);
    expect(h.ports.notice.mock.calls.flat()).toEqual(['No active recording to pause or resume', 'Recording started',
        'Recording paused', 'Recording resumed', 'Recording paused', 'Recording stopped', 'No audio data recorded']);
    expectReleased(h);
});

it('blocks start while saving, then preserves an existing file on a naming collision', async () => {
    const h = setup({ ...multi, outputMode: 'single' });
    const merge = deferred<Blob>();
    h.ports.mergeAudioTracks.mockReturnValueOnce(merge.promise);
    await h.session.toggleRecording();
    h.recorders.forEach(recorder => recorder.emit('first'));
    const saving = h.session.toggleRecording();
    await h.session.toggleRecording();
    expect(h.ports.notice).toHaveBeenCalledWith('Wait for the previous recording to finish saving');
    expect(h.recorders).toHaveLength(2);
    merge.resolve(new Blob(['first mix']));
    await saving;
    await h.session.toggleRecording();
    h.recorders.slice(2).forEach(recorder => recorder.emit('second'));
    await h.session.toggleRecording();
    const base = `Notes/Audio/meeting-combined-${stamp}`;
    expect(h.paths()).toEqual([base + '.wav', base + '_1.wav']);
    expect(h.paths().map(h.audio)).toEqual(['first mix', 'mixed']);
});

it('a second toggle during capture setup cancels the opening and releases a late stream', async () => {
    const h = setup();
    const capture = deferred<MediaStream>();
    const stop = vi.fn();
    h.ports.getAudioStream.mockReturnValueOnce(capture.promise);
    const opening = h.session.toggleRecording();
    await tick(0);
    expect(h.ports.getAudioStream).toHaveBeenCalledTimes(1);
    await h.session.toggleRecording();
    capture.resolve({ getTracks: () => [{ stop }] } as unknown as MediaStream);
    await opening;
    expect(stop).toHaveBeenCalledOnce();
    expect(h.recorders).toHaveLength(0);
    expect(h.ports.updateStatus).not.toHaveBeenCalled();
});

it('skips unavailable and unconfigured rows among saved inputs', async () => {
    const h = setup({ ...multi, maxTracks: 4, trackAudioSources: { 1: 'missing', 3: 'right' }, outputMode: 'single' });
    h.ports.getAudioInputDevices.mockResolvedValueOnce([{ deviceId: 'other', label: 'Other mic' }]);
    await h.session.toggleRecording();
    expect(h.ports.probeAudioInputPermission).toHaveBeenCalledOnce();
    expect(h.ports.getAudioStream.mock.calls).toEqual([['right', 44100]]);
    h.recorders[0].emit('audio');
    await h.session.toggleRecording();
    expect(h.paths()).toEqual([`Notes/Audio/meeting-track-1-USB2-${stamp}.webm`]);
    expect(h.ports.mergeAudioTracks).not.toHaveBeenCalled();
});

it('reports microphone permission denial before starting any track', async () => {
    const h = setup(multi);
    h.ports.getAudioInputDevices.mockResolvedValueOnce([{ deviceId: '', label: '' }]);
    h.ports.probeAudioInputPermission.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
    await h.session.toggleRecording();
    expect(h.ports.notice).toHaveBeenCalledWith('Error starting recording: Permission denied');
    expect(h.ports.getAudioStream).not.toHaveBeenCalled();
    expect(h.ports.updateStatus).not.toHaveBeenCalled();
});

it('keeps a matching saved input when the permission probe fails', async () => {
    const h = setup(multi);
    h.ports.getAudioInputDevices.mockResolvedValueOnce([{ deviceId: 'left', label: 'Left' }, { deviceId: 'x', label: '' }]);
    h.ports.probeAudioInputPermission.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
    await h.session.toggleRecording();
    expect(h.ports.getAudioStream.mock.calls).toEqual([['left', 44100]]);
    await h.session.toggleRecording();
});

it('does not ask for microphone access when startup is cancelled during enumeration', async () => {
    const h = setup(multi);
    const devices = deferred<{ deviceId: string; label: string }[]>();
    h.ports.getAudioInputDevices.mockReturnValueOnce(devices.promise);
    const opening = h.session.toggleRecording();
    await tick(0);
    await h.session.toggleRecording();
    devices.resolve([{ deviceId: '', label: '' }]);
    await opening;
    expect(h.ports.probeAudioInputPermission).not.toHaveBeenCalled();
    expect(h.ports.getAudioStream).not.toHaveBeenCalled();
});

it('reports when no multi-track input is selected', async () => {
    const h = setup({ enableMultiTrack: true });
    await h.session.toggleRecording();
    expect(h.ports.notice).toHaveBeenCalledWith('Error starting recording: Select at least one available audio input in the multi-track settings');
    expect(h.ports.getAudioStream).not.toHaveBeenCalled();
});

it('releases acquired streams when a later capture fails', async () => {
    const h = setup(multi);
    h.ports.getAudioStream.mockImplementationOnce(h.acquire).mockRejectedValueOnce(new Error('denied'));
    await h.session.toggleRecording();
    expect(h.ports.notice).toHaveBeenCalledWith('Error starting recording: denied');
    expect(h.streams).toHaveLength(1);
    expectReleased(h);
    expect(h.recorders).toHaveLength(0);
});

it('rotates on the same inputs and starts the next interval when opening finishes', async () => {
    const h = setup({ ...multi, splitFileDuration: 1 });
    await h.session.toggleRecording();
    h.recorders[0].emit('old');
    h.session.togglePauseResume();
    await tick();
    expect(h.recorders).toHaveLength(2);
    h.session.togglePauseResume();
    const gate = deferred<void>();
    h.ports.getAudioStream.mockImplementationOnce(async (...args) => { await gate.promise; return h.acquire(...args); });
    await tick();
    await tick(5000);
    gate.resolve();
    await tick(0);
    expect(h.paths().map(h.audio)).toEqual(['old']);
    expectReleased(h, 2);
    await tick(minute - 1);
    expect(h.recorders).toHaveLength(4);
    await tick(1);
    expect(h.ports.getAudioStream.mock.calls.map(([id]) => id)).toEqual(['left', 'right', 'left', 'right', 'left', 'right']);
    await h.session.toggleRecording();
    expectReleased(h);
    expect(vi.getTimerCount()).toBe(0);
});

it('rotates when accumulated bytes on one track exceed the limit', async () => {
    const h = setup(multi, 3);
    await h.session.toggleRecording();
    h.recorders[0].emit('abc');
    h.recorders[1].emit('def');
    await tick(0);
    expect(h.recorders).toHaveLength(2);
    h.recorders[1].emit('g');
    await tick(0);
    expect(h.recorders).toHaveLength(4);
    expect(h.paths().map(h.audio)).toEqual(['abc', 'defg']);
    expectReleased(h, 2);
    await h.session.toggleRecording();
});

it('stops and saves captured bytes when the size-limit split cannot open', async () => {
    const h = setup({}, 2);
    await h.session.toggleRecording();
    h.ports.getAudioStream.mockRejectedValueOnce(new Error('disconnected'));
    h.recorders[0].emit('abc');
    await tick(0);
    expect(h.ports.notice).toHaveBeenCalledWith('Could not split recording at the file size limit. Saving captured audio: disconnected');
    expect(h.paths().map(h.audio)).toEqual(['abc']);
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(Status.Idle);
    expectReleased(h);
});

it.each(['error', 'unload'] as const)('%s finalizes audio and releases all inputs and timers', async action => {
    const h = setup({ ...multi, autoSaveInterval: 1 });
    await h.session.toggleRecording();
    h.recorders[0].pending = 'tail';
    if (action === 'error') h.recorders[1].onerror?.();
    else h.session.unload();
    await tick(0);
    expectReleased(h);
    expect(h.paths().map(h.audio)).toEqual(['tail']);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.ports.updateStatus).toHaveBeenLastCalledWith(Status.Idle);
    if (action === 'error') expect(h.ports.notice).toHaveBeenCalledWith('Recording error. Saving captured audio');
    else expect(h.ports.insertFileLinks).not.toHaveBeenCalled();
});

it.each(['ogg', 'mp3'])('falls back to WebM for saved format %s when unavailable', async recordingFormat => {
    const h = setup({ recordingFormat });
    h.ports.isTypeSupported.mockImplementation(type => type === 'audio/webm');
    await h.session.toggleRecording();
    expect(h.ports.createRecorder).toHaveBeenCalledWith(h.streams[0], 'audio/webm');
    h.recorders[0].emit('audio');
    await h.session.toggleRecording();
    expect(h.paths()[0]).toMatch(/\.webm$/);
});

it('converts each captured track to WAV when saving one file per track', async () => {
    const h = setup({ ...multi, recordingFormat: 'wav' });
    await h.session.toggleRecording();
    expect(h.ports.createRecorder).toHaveBeenCalledWith(h.streams[0], 'audio/webm');
    h.recorders.forEach((recorder, i) => recorder.emit(String(i)));
    await h.session.toggleRecording();
    expect(h.paths()).toEqual(['track-1-DeskMic', 'track-2-USB2'].map(name =>
        `Notes/Audio/meeting-${name}-${stamp}.wav`));
    expect(h.paths().map(h.audio)).toEqual(['converted', 'converted']);
    expect(await Promise.all(h.ports.convertAudioToWav.mock.calls.map(([audio]) => audio.text()))).toEqual(['0', '1']);
    expect(h.ports.mergeAudioTracks).not.toHaveBeenCalled();
});

it('allows the browser default capture format for WAV conversion', async () => {
    const h = setup({ recordingFormat: 'wav', outputMode: 'single' });
    h.ports.isTypeSupported.mockReturnValue(false);
    await h.session.toggleRecording();
    expect(h.ports.createRecorder).toHaveBeenCalledWith(h.streams[0], undefined);
    h.recorders[0].emit('source');
    await h.session.toggleRecording();
    expect(h.paths()).toEqual([`Notes/Audio/meeting-DefaultDevice-${stamp}.wav`]);
    expect(h.paths().map(h.audio)).toEqual(['converted']);
    expect(h.ports.mergeAudioTracks).not.toHaveBeenCalled();
});

it('keeps the first output busy while the second track is saving and releases both after linking', async () => {
    const h = setup(multi);
    const secondWrite = deferred<void>();
    h.store.createBinary.mockImplementationOnce(h.createFile).mockImplementationOnce(async (...args) => {
        await secondWrite.promise;
        return h.createFile(...args);
    });
    await h.session.toggleRecording();
    h.recorders.forEach(recorder => recorder.emit('audio'));

    const saving = h.session.toggleRecording();
    await tick(0);
    expect(h.store.createBinary).toHaveBeenCalledTimes(2);
    const first = h.files.get(h.paths()[0]);
    if (!first) throw new Error('Missing first output');
    expect(h.session.isFileBusy(first)).toBe(true);
    const busyWhenLinked: boolean[] = [];
    h.ports.insertFileLinks.mockImplementation(paths => {
        for (const path of paths) {
            const file = h.files.get(path);
            busyWhenLinked.push(!!file && h.session.isFileBusy(file));
        }
    });

    secondWrite.resolve();
    await saving;
    expect(busyWhenLinked).toEqual([true, true]);
    expect([...h.files.values()].map(file => h.session.isFileBusy(file))).toEqual([false, false]);
});
