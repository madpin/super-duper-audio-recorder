# Record system audio

Keep your microphone and computer playback on separate tracks so you can listen to each side separately.

## Native capture (experimental)

Enable multi-track recording and select **System audio (experimental)** as a track source. Start recording from the ribbon or command palette in the focused Obsidian window.

Native capture requires a compatible Obsidian desktop installer on recent macOS (14.2 or newer) or Windows. macOS may ask to let Obsidian capture system audio. If capture is unavailable, check the OS audio capture permission or use a virtual input below. Windows capture is untested by us. Feedback is welcome.

## Route playback to an input

**macOS.** Use BlackHole or Loopback to route playback to a virtual input.

- With BlackHole, create a Multi-Output Device in Audio MIDI Setup that includes BlackHole and your headphones or speakers, then choose it as the playback output. See the [BlackHole routing guide](https://github.com/ExistentialAudio/BlackHole/wiki/Getting-Started%3A-Sending-System-Audio-to-BlackHole).
- With Loopback, create a device with your meeting app as a source. Add your headphones as a monitor if you want to hear the call. See the [Loopback manual](https://rogueamoeba.com/support/manuals/loopback/).

**Windows.** If your sound driver offers Stereo Mix, enable it in the Recording tab of the Sound control panel and play the call through the output it monitors. With [VB-CABLE](https://vb-audio.com/Cable/), send the meeting app's playback to **CABLE Input** and choose **CABLE Output** as the recording input. Set up monitoring to your headphones if you also want to hear the call.

**Linux.** Look for a monitor of your playback device, such as **Monitor of Desk Headphones**. If it appears in the recorder's input list, select it. If your audio manager shows it but Obsidian does not, route the monitor into a virtual microphone that shows up as an ordinary input, such as **Call Audio Feed**, then reopen the recorder settings.

On PulseAudio, run `pactl list short sources` to find the monitor name. This example creates a selectable input for a monitor named `desk_headphones.monitor`:

```sh
pactl load-module module-remap-source master=desk_headphones.monitor source_name=call_audio_feed source_properties=device.description=Call_Audio_Feed
```

See the [PulseAudio monitor sources FAQ](https://wiki.freedesktop.org/Software/PulseAudio/FAQ/#how-do-i-record-other-programs-output).

## Record both sides on separate tracks

1. In Obsidian, open **Settings > Super Duper Audio Recorder** and turn on **Enable multi-track recording**.
2. Set **Maximum tracks** to 2 and set **Output mode** to **One file per track**.
3. Set **Audio Source for Track 1** to your microphone, for example **Desk Mic**. Set **Audio Source for Track 2** to the input that carries playback, for example **Call Audio Feed**, or **System audio (experimental)** if it is listed.
4. Record a short test while you speak and play a clip. Stop, then listen to both files before the real call.

If you would rather have one file, choose **Single file (WAV mix)**. It mixes both sides into one WAV file.

See the [settings reference](settings.md) for every option and [troubleshooting](troubleshooting.md) if an input is missing.
