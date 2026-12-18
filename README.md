# Super Duper Audio Recorder

Record audio right in Obsidian and play it back from your notes. The plugin supports Obsidian desktop and has experimental recording on iOS and Android.

## Features

- Start and stop from the microphone ribbon icon. Pause and resume from the command palette.
- Choose your audio input, recording format, sample rate, and vault folder.
- Capture up to eight tracks and save them as a combined WAV or separate files.
- Capture computer playback as a track with [experimental system audio](docs/system-audio.md) on macOS and Windows.
- Keep rolling autosaves and split long sessions into shorter files.

## Installation

In Obsidian, open **Settings > Community plugins > Browse**, search for **Super Duper Audio Recorder**, then select **Install** and **Enable**. If prompted, select **Turn on community plugins** first. [Community plugin listing](https://community.obsidian.md/plugins/super-duper-audio-recorder)

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [GitHub releases](https://github.com/madpin/super-duper-audio-recorder/releases). The stylesheet makes the recording indicator red and bold.
2. Place the three files in `<vault>/.obsidian/plugins/super-duper-audio-recorder/`.
3. Reload Obsidian and enable **Super Duper Audio Recorder** under **Settings > Community plugins**.

## Usage

Click the microphone icon in the left ribbon to start. The bottom-right status bar shows a red **Recording** indicator while you record.
The ribbon icon shows a red stop square while recording, a pause icon while paused (click to stop), and dims while saving.

![Weekly sync note with a red Recording indicator at the bottom right of Obsidian](docs/images/recording.png)

Click the microphone icon again to stop. The status bar shows **Saving recording…** while the files finish saving, then clears. For each file saved, the plugin inserts an Obsidian audio embed (one per line) at the cursor in the Markdown editor that's active at save time. If text is selected, the embeds replace it. With no active Markdown editor, the files are still saved and no embeds are inserted.

![Weekly sync note after stopping, with a 45-second audio player below its Recording heading](docs/images/note-with-recording.png)

Choose **Delete recording** from an audio file's explorer context menu or from the editor context menu with the cursor inside a `![[...]]` embed. Confirmation names the note whose embeds will be removed and lists other notes linking to the file. Deletion removes matching `![[...]]` embeds from the most recently used open note (the one under the cursor for the editor menu) and leaves Markdown-style `![](...)` embeds and plain `[[...]]` links alone. The menu hides deletion for recordings being recorded, autosaved, or saved.

### Command palette

Search for **Super Duper Audio Recorder** to find these commands.

| Command | What it does |
| --- | --- |
| **Start/Stop Recording** (`start-stop-recording`) | Starts or stops recording, just like the ribbon icon. |
| **Pause/Resume Recording** (`pause-resume-recording`) | Pauses all active tracks or resumes them. While paused, the status bar shows **Recording paused** in red. |
| **Select Audio Input Device** (`select-audio-input-device`) | Opens the input picker. Choose a device and click **Select** to use it for subsequent recordings with multi-track off. With multi-track on, choose a track and its source. |

![Command palette filtered to “super duper,” showing the start/stop, pause/resume, and input device commands](docs/images/command-palette.png)

### Where recordings go

The plugin saves to **Save folder** in your vault. If it’s blank (the default), files go in the vault root. The default **File prefix** is `recording`.

A single track saves in the chosen format as `<prefix>-<source>-<timestamp>.<format>`. With multi-track enabled, per-track files include `track-<n>-` before the source. When two or more tracks capture audio, **Single file (WAV mix)** saves `<prefix>-combined-<timestamp>.wav`. Final filenames use a UTC timestamp taken at save time, for example `2026-12-17T18-33-00-000Z`.

### Mobile recording (experimental)

Open a note, run **Start/Stop Recording**, and allow microphone access if prompted. The plugin records one track using the default microphone and picks a format your device supports. Use the same command or the microphone ribbon icon to stop.

Keep Obsidian open and the screen awake until the recording has saved. If you switch apps or lock the screen, the plugin tries to stop and save before the device suspends it. Multi-track and system audio are desktop-only.

If anything goes wrong, please include your OS version and Obsidian version when [reporting the issue](https://github.com/madpin/super-duper-audio-recorder/issues).

## Documentation

Open **Settings > Super Duper Audio Recorder** to configure the plugin. The screenshot uses a demo save folder called `Recordings`.

![Plugin settings showing WebM, 44100 Hz, the demo Recordings folder, and multi-track turned off](docs/images/settings.png)

- [Settings reference](docs/settings.md)
- [Record system audio](docs/system-audio.md)
- [Troubleshooting](docs/troubleshooting.md)

## Development

Use Node.js 20.19 or later on Node 20, Node.js 22.13 or later on Node 22, or Node.js 24 and newer.

- `npm ci` installs dependencies from the lockfile.
- `npm run dev` rebuilds the plugin as files change.
- `npm run build` type-checks the plugin and builds the production bundle.
- `npm run lint` checks source, tests, and screenshot scripts.
- `npm run typecheck:test` type-checks the tests.

### Testing

Run `npm test` for the Vitest unit tests. They are already headless. Use `npm run test:watch` to rerun them as files change.

Docker is the default way to run the Obsidian e2e tests locally. With Docker running, `npm run test:e2e:docker` builds the plugin and tests Obsidian desktop and mobile emulation without opening windows on your Mac. The tests use disposable vaults and synthetic microphones.

### Screenshots

Docker is also the default for screenshots. Run `npm run screenshots:docker` to regenerate the six Linux captures in `docs/images/`, then commit the updated PNGs. CI runs the same command and uploads the captures as an artifact.

Both Docker commands use an amd64 Linux container with Xvfb. They cache dependencies and the Obsidian 1.15.1 download in Docker volumes.

To run on a machine with a display instead, use `npm run test:e2e` or `npm run screenshots`. The screenshot command needs Node.js 22.23.4+, 24.22.1+, or 26.12.1+ on those release lines.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Support

If you love this plugin as much as we do, consider buying us a coffee! ☕
[Buy Me A Coffee](https://buymeacoffee.com/madpin)

Remember, with great power comes great responsibility. Use this plugin wisely, and may your recordings be ever crisp, your pauses strategic, and your tracks perfectly balanced!

Happy Recording! 🎉
