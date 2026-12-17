import assert from 'node:assert/strict';
import { files, pauseResume, prepare, start, stop, waitRibbon, waitStatus } from './helpers';

describe('Pause and resume', () => {
    it('updates the status on resume and saves when stopped while paused', async () => {
        await prepare();
        await waitRibbon('mic', 'Start/Stop Recording');
        await start();
        await waitRibbon('square', 'Stop recording');
        await pauseResume();
        await waitStatus('Recording paused 🎙️', true);
        await waitRibbon('pause', 'Recording paused. Stop recording');
        await pauseResume();
        await waitStatus('Recording 🎙️...', true);
        await waitRibbon('square', 'Stop recording');
        await pauseResume();
        await waitStatus('Recording paused 🎙️', true);
        await stop();
        await waitRibbon('mic', 'Start/Stop Recording');
        const recordings = await files();
        assert.equal(recordings.length, 1);
        assert.ok(recordings[0].size > 0);
    });
});
