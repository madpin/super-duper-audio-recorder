# Settings reference

Open **Settings > Super Duper Audio Recorder**. The screenshot shows a demo vault with **Save folder** set to `Recordings`.

![Plugin settings showing the recording format, sample rate, save folder, file prefix, autosave and split intervals, and the debug and multi-track toggles](images/settings.png)

On iOS and Android, the recording format, multi-track controls, and input picker are hidden. Mobile records one track from the default microphone and picks a supported format automatically. System audio and WAV conversion are desktop-only. The autosave interval still applies while recording in the foreground.

## Recording format

The default is `webm`. The dropdown lists the capture containers supported by MediaRecorder and always offers **wav (converted after recording)**. A single track saves in its capture container unless you select WAV. MP4 audio uses the `.m4a` extension. WAV uses the default capture format and converts the audio after recording.

## Sample rate

The default is **44100 Hz**. Choose **8000**, **16000**, **22050**, **44100**, or **48000** Hz. The plugin requests this rate when opening each input. A combined WAV uses the Web Audio context’s sample rate.

## Save folder

Enter a path relative to the vault root, or leave it blank (the default) to save at the root. The field suggests existing vault folders as you type. If you enter a new path, the plugin creates any missing folders when it first writes audio there. This applies to final recordings and autosaves.

## File prefix

The prefix is free text and defaults to `recording`. Final file names follow these patterns.

| Output | Filename |
| --- | --- |
| Combined WAV | `<prefix>-combined-<timestamp>.wav` |
| Multi-track off | `<prefix>-<source>-<timestamp>.<format>` |
| Multi-track on, per-track file | `<prefix>-track-<n>-<source>-<timestamp>.<format>` |

The timestamp is generated at save time in UTC, with colons and the decimal point replaced by hyphens, as in `2026-12-17T18-33-00-000Z`. The source is the device label with non-alphanumeric characters removed, or `SystemAudio` for native playback capture. An empty cleaned label falls back to `Device<deviceId>`. If the device can’t be found, the name is `DefaultDevice`. The plugin replaces characters such as slashes with hyphens and adds a numeric suffix if the filename already exists.

## Auto-save interval

The default is **5 minutes**. Enter a positive number of minutes (decimals are allowed) or **0** to turn it off. A timer tick writes one rolling backup per track per segment when there’s new audio to save or a backup is missing. Each update saves all audio captured so far in the segment.

Backups are stored in **Save folder** as `<prefix>-track-<n>-<source>-<segment-start-timestamp>-autosave.<container>`. The `track-<n>-` portion appears only when multi-track is on. The timestamp uses the same UTC format as final files, and the extension comes from the actual recording MIME type. A backup can be `.webm` even when the final file is `.wav`.

After a complete final save, the plugin deletes the segment’s autosaves. An incomplete save keeps any remaining autosaves and lists them in a notice. If Obsidian crashes, any remaining autosaves can be used to [recover captured audio](troubleshooting.md#obsidian-crashed-during-a-recording).

## Split file duration

The default is **0**, which turns off timed splitting. Enter a positive number of minutes (decimals are allowed) to start a new segment on the same inputs and save the previous segment. Timed splits only happen while recording is active, and the interval starts again with each new segment. The plugin also attempts a split if any track’s captured data exceeds 500 MiB, even with timed splitting off. If that split fails, it stops and tries to save the captured audio.

## Debug mode

Off by default. Turn it on to see `[AudioRecorder Debug]` messages in Obsidian’s developer tools console. The plugin logs `[AudioRecorder ERROR]` messages there with debug mode off, too.

## Enable multi-track recording

Off by default. With multi-track off, the plugin uses the input saved by **Select Audio Input Device**, or the system’s default input if you haven’t picked one. Turn multi-track on to select inputs per track and see the following settings.

![Multi-track enabled with 2 tracks in Single file (WAV mix) mode with Track 1 on Built-in Microphone and Track 2 on BlackHole 2ch (Virtual)](images/settings-multitrack.png)

### Maximum tracks

The default is **2**. The slider accepts whole numbers from **1 to 8** and controls how many input rows appear.

### Output mode

- **Single file (WAV mix)** (default) mixes two or more captured tracks in memory into a stereo WAV. If mixing fails, the plugin saves the tracks separately in their capture containers.
- **One file per track** saves each captured track separately in its capture container, or converts each track to WAV if you selected `wav`.

When only one track captures audio, the plugin follows **Recording format** in either output mode.

### Audio Source for Track N

Scroll below **Output mode** for **Audio Source for Track 1**, **Audio Source for Track 2**, and so on. Each row lists the audio inputs Obsidian can see. An unlabeled input appears as `Audio Device <deviceId>`. No sources are configured by default. Choose at least one available source to start recording. The plugin skips rows without an available saved input. On supported macOS and Windows installations, choose **System audio (experimental)** to [capture playback](system-audio.md). In the screenshot above, Track 1 is the microphone and Track 2 is BlackHole, a virtual input that carries system audio (see [How do I record system audio or another app?](troubleshooting.md#how-do-i-record-system-audio-or-another-app)).
