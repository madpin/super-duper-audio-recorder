import assert from 'node:assert/strict';
import { files, pauseResume, prepare, start, stop, waitStatus } from './helpers';

describe('Pause and resume', () => {
    it('updates the status on resume and saves when stopped while paused', async () => {
        await prepare();
        await start();
        await pauseResume();
        await waitStatus('Recording paused 🎙️', true);
        await pauseResume();
        await waitStatus('Recording 🎙️...', true);
        await pauseResume();
        await waitStatus('Recording paused 🎙️', true);
        await stop();
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.ok(recordings[0].size > 0);
    });
});
