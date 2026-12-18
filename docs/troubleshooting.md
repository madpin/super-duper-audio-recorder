# Troubleshooting

## Obsidian can’t access my microphone

- **macOS**: Open **System Settings > Privacy & Security > Microphone** and allow **Obsidian**. [Apple’s microphone settings guide](https://support.apple.com/guide/mac-help/control-access-to-the-microphone-on-mac-mchla1b1e1fe/mac)
- **Windows 11**: Open **Settings > Privacy & security > Microphone** and allow microphone access for desktop apps. [Microsoft’s microphone privacy guide](https://support.microsoft.com/en-us/windows/privacy/windows-camera-microphone-and-privacy)
- **Linux**: Check that your input is enabled in your desktop’s sound settings and that your Obsidian package has access to the audio service if it runs in a sandbox.

## No devices are listed, or the names are missing

Obsidian may ask for microphone access when you open the input picker or multi-track settings, or when you start a multi-track recording. If devices are still missing, check microphone access in your system settings and reopen the picker or settings tab. Multi-track recording requires at least one available saved input.

## Long recordings take a lot of memory

WAV export decodes one track at a time and encodes PCM in chunks. Mixing still keeps a stereo buffer for the full segment, and saving requires the complete WAV in memory. Set [Split file duration](settings.md#split-file-duration) to save shorter segments. To save tracks directly in their capture container, use a format such as `webm` and choose **One file per track** if multi-track is on.

## Obsidian crashed during a recording

Look in **Save folder** (the vault root if blank) for files ending in `-autosave.<container>`. There can be one per track for each interrupted segment. Each contains the audio written at the last successful autosave, so the tail of the recording may be missing. There may be no backup if Obsidian crashed before the first successful autosave or before a deleted autosave could be recreated.

Copy the file, remove `-autosave` from the copy’s name, and keep the original extension, such as `.webm`. Open the copy in a player that supports that container, or try embedding the copy in an Obsidian note with `![[path/to/file.webm]]`.

## How do I record system audio or another app?

Route the sound through a virtual audio input. The [system audio guide](system-audio.md) walks through each platform and a two-track setup. On macOS, send playback to BlackHole. On Windows, send playback to VB-CABLE’s **CABLE Input** and record from **CABLE Output**. On Linux, use the PulseAudio or PipeWire monitor source for the playback device if it appears as an input. [BlackHole routing guide](https://github.com/ExistentialAudio/BlackHole/wiki/Getting-Started%3A-Sending-System-Audio-to-BlackHole) · [VB-CABLE](https://vb-audio.com/Cable/) · [PulseAudio monitor sources](https://wiki.freedesktop.org/Software/PulseAudio/FAQ/#how-do-i-record-other-programs-output) · [PipeWire monitor ports](https://pipewire.pages.freedesktop.org/wireplumber/daemon/configuration/settings.html)

Run **Super Duper Audio Recorder: Select Audio Input Device** in the command palette, pick the virtual input, and click **Select** before starting. If multi-track is on, choose it in an **Audio Source for Track** row instead.

![Select audio input device dialog showing Built-in Microphone, USB Podcast Mic, and BlackHole 2ch (Virtual) in the input list](images/select-input-device.png)

## Can I use the plugin on mobile?

The plugin is desktop-only and is unavailable in Obsidian on iOS and Android.

## The recording format doesn’t work

The dropdown shows the capture containers supported by MediaRecorder. If a saved format is unavailable, the plugin falls back to the default. If WAV conversion fails, the plugin shows a notice and saves the captured audio in its original container.

## Where do I report a problem?

Open an issue with your operating system, Obsidian version, recording settings, and any error message you saw. [GitHub issues](https://github.com/madpin/super-duper-audio-recorder/issues)
