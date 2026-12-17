// Supplies synthetic microphone inputs to Obsidian.
export const labels = ['Built-in Microphone', 'USB Podcast Mic', 'BlackHole 2ch (Virtual)'];

export async function installMedia(browser: WebdriverIO.Browser, hideUntilCapture = false) {
    // The overrides live in the renderer and must be installed again after a reload.
    await browser.execute((names, hidden) => {
        const inputs = names.map((label, index) => ({
            kind: 'audioinput' as const, toJSON: () => ({}), deviceId: 'mic-' + index, label, groupId: 'studio',
        }));
        navigator.mediaDevices.enumerateDevices = async () => hidden
            ? [{ ...inputs[0], deviceId: '', label: '', groupId: '' }]
            : inputs;
        navigator.mediaDevices.getUserMedia = async constraints => {
            const audio = constraints?.audio;
            const requested = typeof audio === 'object' ? audio.deviceId : undefined;
            const constraint = typeof requested === 'string' || Array.isArray(requested) ? { exact: requested } : requested;
            // Plain, array, and exact ids must name a known input. An unknown ideal id falls back to the first input.
            const exact = ([] as string[]).concat(constraint?.exact ?? []);
            const unknown = exact.find(id => !inputs.some(input => input.deviceId === id));
            if (unknown) throw Error('Unknown fixture input: ' + unknown);
            const context = new AudioContext({ sinkId: { type: 'none' } } as AudioContextOptions);
            const destination = context.createMediaStreamDestination();
            const tone = context.createOscillator();
            tone.connect(destination);
            tone.start();
            const track = destination.stream.getAudioTracks()[0];
            const stop = track.stop.bind(track);
            track.stop = () => {
                stop();
                tone.stop();
                if (context.state !== 'closed') void context.close();
            };
            await context.resume();
            hidden = false;
            return destination.stream;
        };
    }, labels, hideUntilCapture);
}
