// Supplies synthetic microphone inputs to the screenshot vault.
export const labels = ['Built-in Microphone', 'USB Podcast Mic', 'BlackHole 2ch (Virtual)'];

export async function installMedia(browser) {
    // The overrides live in the renderer and must be installed again after a reload.
    await browser.execute((names) => {
        const inputs = names.map((label, index) => ({
            kind: 'audioinput', deviceId: 'mic-' + index, label, groupId: 'studio',
        }));
        navigator.mediaDevices.enumerateDevices = async () => inputs;
        navigator.mediaDevices.getUserMedia = async constraints => {
            const device = constraints.audio?.deviceId?.exact ?? inputs[0].deviceId;
            if (!inputs.some(input => input.deviceId === device)) throw Error('Unknown fixture input: ' + device);
            const context = new AudioContext({ sinkId: { type: 'none' } });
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
            return destination.stream;
        };
    }, labels);
}
