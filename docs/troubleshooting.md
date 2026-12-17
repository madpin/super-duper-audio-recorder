# Troubleshooting

## Obsidian can’t access my microphone

- **macOS**: Open **System Settings > Privacy & Security > Microphone** and allow **Obsidian**. [Apple’s microphone settings guide](https://support.apple.com/guide/mac-help/control-access-to-the-microphone-on-mac-mchla1b1e1fe/mac)
- **Windows 11**: Open **Settings > Privacy & security > Microphone** and allow microphone access for desktop apps. [Microsoft’s microphone privacy guide](https://support.microsoft.com/en-us/windows/privacy/windows-camera-microphone-and-privacy)
- **Linux**: Check that your input is enabled in your desktop’s sound settings and that your Obsidian package has access to the audio service if it runs in a sandbox.

## No devices are listed, or the names are missing

The picker and the multi-track rows list the audio inputs returned by the platform. They don’t request microphone permission themselves. If the picker finds no inputs, Obsidian shows **No audio input devices found**. If an input has no label, the picker shows `Device <deviceId>` and the settings rows show `Audio Device <deviceId>`.

Check microphone access first. You can try starting and stopping a short recording with multi-track off to request access, then reopen the picker or settings tab. With multi-track on, at least one saved input must still be available.

## Long recordings take a lot of memory

**Single File** decodes and mixes audio in memory, so a very long session can run out of memory. Set [Split file duration](settings.md#split-file-duration) to save shorter segments, or choose **Multiple Files** to skip the mix. **Output mode** only shows up while multi-track is on, so turn multi-track on, pick **Multiple Files**, and turn multi-track off again if you only need one input. The choice is kept.

## Obsidian crashed during a recording

Look in **Save folder** (the vault root if blank) for files ending in `-autosave.<container>`. There can be one per track for each interrupted segment. Each contains the audio written at the last successful autosave, so the tail of the recording may be missing. There may be no backup if Obsidian crashed before the first successful autosave or before a deleted autosave could be recreated.

Copy the file, remove `-autosave` from the copy’s name, and keep the original extension, such as `.webm`. Open the copy in a player that supports that container, or try embedding the copy in an Obsidian note with `![[path/to/file.webm]]`.

## How do I record system audio or another app?

Route the sound through a virtual audio input. On macOS, send playback to BlackHole. On Windows, send playback to VB-CABLE’s **CABLE Input** and record from **CABLE Output**. On Linux, use the PulseAudio or PipeWire monitor source for the playback device if it appears as an input. [BlackHole routing guide](https://github.com/ExistentialAudio/BlackHole/wiki/Getting-Started%3A-Sending-System-Audio-to-BlackHole) · [VB-CABLE](https://vb-audio.com/Cable/) · [PulseAudio monitor sources](https://wiki.freedesktop.org/Software/PulseAudio/FAQ/#how-do-i-record-other-programs-output) · [PipeWire monitor ports](https://pipewire.pages.freedesktop.org/wireplumber/daemon/configuration/settings.html)

Run **Super Duper Audio Recorder: Select Audio Input Device** in the command palette, pick the virtual input, and click **Select** before starting. If multi-track is on, choose it in an **Audio Source for Track** row instead.

![Select audio input device dialog showing Built-in Microphone, USB Podcast Mic, and BlackHole 2ch (Virtual) in the input list](images/select-input-device.png)

## Can I use the plugin on mobile?

The plugin is desktop-only and is unavailable in Obsidian on iOS and Android.

## The recording format doesn’t work

The settings dropdown checks MediaRecorder support for the base MIME type (for example, `audio/webm`). Starting a recording also checks for Opus in the selected container (for example, `audio/webm;codecs=opus`). If that check fails for a non-WAV format, the plugin shows an **Error starting recording** notice. Try another offered format.

For `wav`, the plugin captures WebM/Opus if supported and lets MediaRecorder choose its default MIME type otherwise. **Single File** converts the captured audio to WAV when the mix succeeds. Separate files use their capture container extension. See [Output mode](settings.md#output-mode).

## Where do I report a problem?

Open an issue with your operating system, Obsidian version, recording settings, and any error message you saw. [GitHub issues](https://github.com/madpin/super-duper-audio-recorder/issues)
