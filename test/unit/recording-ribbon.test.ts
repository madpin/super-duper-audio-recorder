import { expect, it } from 'vitest';
import { RecordingStatus } from '../../src/ports';
import { getRecordingRibbonAppearance } from '../../src/recording-ribbon';

it.each([
    [RecordingStatus.Idle, 'microphone', 'Start/Stop Recording', ''],
    [RecordingStatus.Recording, 'square', 'Stop recording', 'sdar-ribbon-recording'],
    [RecordingStatus.Paused, 'pause', 'Recording paused. Stop recording', ''],
    [RecordingStatus.Saving, 'square', 'Saving recording…', 'sdar-ribbon-saving'],
])('maps recording status %s to its ribbon appearance', (status, icon, label, className) => {
    expect(getRecordingRibbonAppearance(status)).toEqual({ icon, label, className });
});
