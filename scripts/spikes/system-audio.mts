/**
 * System audio probe. Launches Obsidian with this plugin through wdio-obsidian-service and reports
 * which renderer and Electron APIs can capture playback audio: getUserMedia on virtual inputs,
 * getDisplayMedia, and desktopCapturer through the remote bridge. Device IDs are not printed, but device labels are, so review the output before sharing it.
 * It is a manual spike, so the unit and e2e suites do not run it.
 *
 * Run from the repository root after `npm ci` and `npm run build`:
 *   npx wdio run scripts/spikes/system-audio.conf.mts
 *
 * Optional environment variables:
 *   SDAR_OBSIDIAN_BINARY, SDAR_OBSIDIAN_ASAR  Use an installed Obsidian instead of the downloaded one.
 *   SDAR_SPIKE_TONE                            Path to an audio file that macOS plays with afplay during the probe.
 * To probe a virtual input, name it "Call Audio Feed" or install BlackHole and route playback to it.
 */
import { execFile, type ChildProcess } from 'node:child_process';
import { browser } from '@wdio/globals';

interface Capturer {
    getSources(options: { types: string[]; thumbnailSize: { width: number; height: number } }):
        Promise<{ id: string }[]>;
}

describe('System audio probe', () => {
    it('reports the renderer APIs and live devices', async () => {
        const externalTone = process.env.SDAR_SPIKE_TONE;
        await browser.execute(useExternalTone => {
            const button = document.createElement('button');
            button.id = 'system-audio-probe';
            button.textContent = 'Probe system audio';
            button.style.cssText = 'position:fixed;top:80px;left:100px;z-index:99999';
            document.body.append(button);

            button.onclick = async () => {
                const report: Record<string, unknown> = {
                    versions: process.versions,
                    userActivation: navigator.userActivation.isActive,
                };
                const inspect = async (label: string, operation: () => unknown) => {
                    try {
                        report[label] = await operation();
                    } catch (error) {
                        const { name, message, code } = error as Error & { code?: string };
                        report[label] = name || message ? { name, message, code } : { rejection: String(error) };
                    }
                    button.dataset.report = JSON.stringify(report);
                };
                const media = navigator.mediaDevices;
                const tracks = async (request: Promise<MediaStream>) => {
                    const stream = await request;
                    const active = stream.getTracks();
                    try {
                        return active.map(({ kind, label, muted, readyState }) => ({ kind, label, muted, readyState }));
                    } finally {
                        active.forEach(track => track.stop());
                    }
                };

                const measureTone = async (audio: MediaStreamTrack, sinkId?: string, external = false) => {
                    const context = new AudioContext();
                    try {
                        if (sinkId) {
                            await (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(sinkId);
                        }
                        const tone = context.createOscillator();
                        const gain = context.createGain();
                        tone.frequency.value = 1000;
                        gain.gain.value = 0.05;
                        tone.connect(gain).connect(context.destination);
                        const analyser = context.createAnalyser();
                        context.createMediaStreamSource(new MediaStream([audio])).connect(analyser);
                        const spectrum = new Float32Array(analyser.frequencyBinCount);
                        const bin = Math.round(tone.frequency.value * analyser.fftSize / context.sampleRate);
                        const read = () => {
                            analyser.getFloatFrequencyData(spectrum);
                            const peak = Math.max(spectrum[bin - 1], spectrum[bin], spectrum[bin + 1]);
                            return Math.round(peak);
                        };
                        await context.resume();
                        await new Promise(resolve => setTimeout(resolve, 300));
                        const baselineDb = read();
                        if (external) button.dataset.playTone = 'true';
                        else tone.start();
                        let toneDb = -Infinity;
                        for (let sample = 0; sample < (external ? 12 : 4); sample++) {
                            await new Promise(resolve => setTimeout(resolve, 200));
                            toneDb = Math.max(toneDb, read());
                        }
                        return {
                            baselineDb: Number.isFinite(baselineDb) ? baselineDb : '-Infinity',
                            toneDb: Number.isFinite(toneDb) ? toneDb : '-Infinity',
                            toneSource: external ? 'afplay' : 'Obsidian',
                        };
                    } finally {
                        await context.close();
                    }
                };

                // Run first so the WebDriver click still supplies transient activation.
                const display = inspect('getDisplayMedia', () =>
                    tracks(media.getDisplayMedia({ audio: true, video: true })));
                let screen: { id: string } | undefined;
                const inspectCapturer = async (api: { desktopCapturer?: Capturer } | undefined) => {
                    if (!api?.desktopCapturer) return { desktopCapturer: typeof api?.desktopCapturer };
                    const sources = await api.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
                    screen ??= sources[0];
                    return { sourceCount: sources.length };
                };
                await inspect('electron', () => {
                    const api = window.require('electron');
                    return {
                        exports: Object.keys(api).sort(),
                        remote: typeof api.remote,
                        session: typeof api.session,
                        ipcRenderer: typeof api.ipcRenderer,
                    };
                });
                await inspect('electron.desktopCapturer', () => inspectCapturer(window.require('electron')));
                await inspect('electron.remote.desktopCapturer', () => inspectCapturer(window.require('electron').remote));
                await inspect('electron.remote session', () => {
                    const remote = window.require('electron').remote;
                    const session = remote?.getCurrentWebContents?.()?.session;
                    return {
                        setDisplayMediaRequestHandler: typeof session?.setDisplayMediaRequestHandler,
                        screenPermission: process.platform === 'darwin'
                            ? remote?.systemPreferences?.getMediaAccessStatus('screen') : undefined,
                    };
                });
                await inspect('electron.remote.getBuiltin desktopCapturer', () =>
                    inspectCapturer({ desktopCapturer: window.require('electron').remote?.getBuiltin?.('desktopCapturer') }));
                await inspect('@electron/remote', () => {
                    const remote = window.require('@electron/remote');
                    return inspectCapturer(remote);
                });
                await inspect('desktop getUserMedia', async () => {
                    const mandatory = {
                        chromeMediaSource: 'desktop',
                        ...(screen ? { chromeMediaSourceId: screen.id } : {}),
                    };
                    const stream = media.getUserMedia({ audio: { mandatory }, video: { mandatory } } as MediaStreamConstraints);
                    if (process.platform !== 'linux' || !screen) return tracks(stream);
                    const desktop = await stream;
                    const [audio] = desktop.getAudioTracks();
                    try {
                        if (!audio) return { audioTrackCount: 0 };
                        const stateOnArrival = audio.readyState;
                        for (const video of desktop.getVideoTracks()) video.stop();
                        return {
                            stateOnArrival, stateAfterVideoStop: audio.readyState,
                            ...await measureTone(audio),
                        };
                    } finally {
                        desktop.getTracks().forEach(track => track.stop());
                    }
                });
                await inspect('microphone permission', () =>
                    navigator.permissions.query({ name: 'microphone' as PermissionName }).then(result => result.state));
                await inspect('microphone getUserMedia', () => tracks(media.getUserMedia({ audio: true })));
                await inspect('enumerateDevices', async () => (await media.enumerateDevices()).map(
                    ({ kind, label, deviceId }) => ({ kind, label, selectable: Boolean(deviceId) }),
                ));
                const devices = await media.enumerateDevices();
                const selectedInputs = devices.filter(device =>
                    device.kind === 'audioinput' && /^(Call[_ ]Audio[_ ]Feed|BlackHole|Desk Mic)/.test(device.label),
                );
                for (const { label, deviceId } of selectedInputs) {
                    await inspect(`Exact input: ${label}`, () => tracks(
                        media.getUserMedia({ audio: { deviceId: { exact: deviceId } } }),
                    ));
                }
                const playbackInput = selectedInputs.find(device => /^(Call|BlackHole)/.test(device.label));
                if (playbackInput) {
                    const output = devices.find(device =>
                        device.kind === 'audiooutput' && device.label === playbackInput.label,
                    );
                    if (process.platform === 'linux' || output) {
                        await inspect('Virtual input playback tone', async () => {
                            const stream = await media.getUserMedia({
                                audio: { deviceId: { exact: playbackInput.deviceId }, echoCancellation: false },
                            });
                            const [audio] = stream.getAudioTracks();
                            try {
                                return await measureTone(audio, output?.deviceId);
                            } finally {
                                audio.stop();
                            }
                        });
                    }
                }
                await display;
                const bare = report.getDisplayMedia as { name?: string };
                if (bare.name === 'NotSupportedError') {
                    const remote = window.require('electron').remote;
                    const session = remote?.getCurrentWebContents?.()?.session;
                    if (session?.setDisplayMediaRequestHandler) {
                        button.textContent = 'Probe remote loopback';
                        await new Promise<void>(resolve => {
                            button.onclick = () => resolve();
                            button.dataset.loopback = 'ready';
                        });
                        await inspect('remote loopback', async () => {
                            let stream: MediaStream | undefined;
                            try {
                                session.setDisplayMediaRequestHandler(
                                    (request: { frame: unknown }, grant: (streams: Record<string, unknown>) => void) =>
                                        grant({ video: screen ?? request.frame, audio: 'loopback' }),
                                );
                                stream = await media.getDisplayMedia({ audio: true, video: true });
                                const audio = stream.getAudioTracks()[0];
                                if (!audio) return { audioTrackCount: 0 };
                                const stateOnArrival = audio.readyState;
                                const videoSource = screen ? 'screen' : 'Obsidian frame';
                                for (const video of stream.getVideoTracks()) video.stop();
                                const stateAfterVideoStop = audio.readyState;
                                return {
                                    videoSource, stateOnArrival, stateAfterVideoStop,
                                    ...await measureTone(audio, undefined, useExternalTone),
                                };
                            } finally {
                                session.setDisplayMediaRequestHandler(null);
                                stream?.getTracks().forEach(track => track.stop());
                            }
                        });
                    }
                }
                button.dataset.done = 'true';
            };
        }, Boolean(externalTone));
        const button = await browser.$('#system-audio-probe');
        await button.click();
        let tone: ChildProcess | undefined;
        try {
            let loopbackClicked = false;
            let toneStarted = false;
            await browser.waitUntil(async () => {
                if (!loopbackClicked && await button.getAttribute('data-loopback') === 'ready') {
                    await button.click();
                    loopbackClicked = true;
                }
                if (externalTone && !toneStarted && await button.getAttribute('data-play-tone') === 'true') {
                    toneStarted = true;
                    tone = execFile('/usr/bin/afplay', ['-v', '0.4', externalTone], error => {
                        if (error) console.error('afplay:', error.message);
                    });
                }
                return await button.getAttribute('data-done') === 'true';
            }, {
                timeout: 35000,
                timeoutMsg: 'A capture request did not settle. See the partial report.',
            });
        } finally {
            tone?.kill();
            console.log('SYSTEM AUDIO PROBE', JSON.stringify(JSON.parse(
                await button.getAttribute('data-report') || '{}',
            ), null, 2));
            await browser.execute(() => document.getElementById('system-audio-probe')?.remove());
        }
    });
});
