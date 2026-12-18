import { Platform } from 'obsidian';
import { SYSTEM_AUDIO_UNAVAILABLE } from './ports';

interface Frame {
	processId: number;
	routingId: number;
}

type DisplayMediaHandler = (
	request: { frame: Frame | null; userGesture: boolean },
	grant: (streams: { video?: Frame; audio?: 'loopback' }) => void
) => void;

interface DisplayMediaSession {
	setDisplayMediaRequestHandler(handler: DisplayMediaHandler | null): void;
}

interface WebContents {
	mainFrame: Frame;
	session: DisplayMediaSession;
}

function displayMediaHost(): WebContents | undefined {
	if (!Platform?.isDesktopApp || !(Platform.isMacOS || Platform.isWin)) return;
	try {
		const electron = window.require?.('electron') as {
			remote?: { getCurrentWebContents(): WebContents };
		} | undefined;
		const host = electron?.remote?.getCurrentWebContents();
		if (typeof host?.session.setDisplayMediaRequestHandler === 'function') return host;
	} catch {
		return;
	}
}

export function canCaptureSystemAudio(): boolean {
	return !!displayMediaHost();
}

let requesting = false;

export async function captureSystemAudio(): Promise<MediaStream> {
	const host = displayMediaHost();
	if (!host || requesting) throw new Error(SYSTEM_AUDIO_UNAVAILABLE);
	const { session, mainFrame } = host;
	requesting = true;
	let stream: MediaStream | undefined;
	try {
		try {
			let granted = false;
			// This handler is session-wide and can collide with another plugin's handler.
			session.setDisplayMediaRequestHandler(({ frame, userGesture }, grant) => {
				if (granted || !userGesture || !frame ||
					frame.processId !== mainFrame.processId || frame.routingId !== mainFrame.routingId) {
					grant({});
					return;
				}
				granted = true;
				grant({ video: frame, audio: 'loopback' });
			});
			stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
		} finally {
			session.setDisplayMediaRequestHandler(null);
		}
		for (const track of stream.getVideoTracks()) {
			track.stop();
			stream.removeTrack(track);
		}
		if (stream.getAudioTracks()[0]?.readyState !== 'live') throw new Error('No live loopback track');
		return stream;
	} catch {
		stream?.getTracks().forEach(track => track.stop());
		throw new Error(SYSTEM_AUDIO_UNAVAILABLE);
	} finally {
		requesting = false;
	}
}
