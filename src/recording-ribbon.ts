import { RecordingStatus } from './ports';

const appearances = {
	[RecordingStatus.Idle]: { icon: 'microphone', label: 'Start/Stop Recording', className: '' },
	[RecordingStatus.Recording]: { icon: 'square', label: 'Stop recording', className: 'sdar-ribbon-recording' },
	[RecordingStatus.Paused]: { icon: 'pause', label: 'Recording paused. Stop recording', className: '' },
	[RecordingStatus.Saving]: { icon: 'square', label: 'Saving recording…', className: 'sdar-ribbon-saving' },
};

export function getRecordingRibbonAppearance(status: RecordingStatus) {
	return appearances[status];
}
