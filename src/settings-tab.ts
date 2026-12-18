import { getSupportedFormats, resolveRecordingFormat } from './recording-format';
import { App, Platform, PluginSettingTab, Setting, TFolder, Vault } from 'obsidian';
import AudioRecorderPlugin from './main';
import { getSelectableTrackSources } from './adapters';

export class AudioRecorderSettingTab extends PluginSettingTab {
    plugin: AudioRecorderPlugin;

    constructor(app: App, plugin: AudioRecorderPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    getFolderOptions(): string[] {
        const folders: string[] = [];
        Vault.recurseChildren(this.app.vault.getRoot(), (file) => {
            if (file instanceof TFolder) {
                folders.push(file.path);
            }
        });
        return folders;
    }

    display(): void {
        const { containerEl } = this;

        containerEl.empty();

        new Setting(containerEl)
            .setName('Super Duper audio recorder')
            .setHeading();

        if (Platform.isMobile) {
            new Setting(containerEl)
                .setName('Mobile recording is experimental')
                .setDesc('Records one track from the default microphone and chooses the format automatically. Keep Obsidian open and the screen awake until the recording saves.');
        } else {
            const supportedFormats = getSupportedFormats(type => MediaRecorder.isTypeSupported(type));
            new Setting(containerEl)
                .setName('Recording format')
                .setDesc('Select the audio recording format.')
                .addDropdown(dropdown => {
                    supportedFormats.forEach(format => {
                        dropdown.addOption(format, format === 'wav' ? 'wav (converted after recording)' : format);
                    });
                    dropdown.setValue(resolveRecordingFormat(this.plugin.settings.recordingFormat, supportedFormats));
                    dropdown.onChange(async (value) => {
                        this.plugin.settings.recordingFormat = value;
                        await this.plugin.saveSettings();
                    });
                });
        }

        new Setting(containerEl)
            .setName('Sample rate')
            .setDesc('Select the audio sample rate.')
            .addDropdown(dropdown => {
                const sampleRates = [8000, 16000, 22050, 44100, 48000];
                sampleRates.forEach(rate => {
                    dropdown.addOption(rate.toString(), rate.toString());
                });
                dropdown.setValue(this.plugin.settings.sampleRate.toString());
                dropdown.onChange(async (value) => {
                    this.plugin.settings.sampleRate = parseInt(value);
                    await this.plugin.saveSettings();
                });
            });

        new Setting(containerEl)
            .setName('Save folder')
            .setDesc('Specify the folder to save recordings. Auto-complete enabled.')
            .addText(text => {
                const folderOptions = this.getFolderOptions();
                text.inputEl.setAttribute('list', 'folder-options');
                const datalist = document.createElement('datalist');
                datalist.id = 'folder-options';
                folderOptions.forEach(folder => {
                    const option = document.createElement('option');
                    option.value = folder;
                    datalist.appendChild(option);
                });
                text.inputEl.appendChild(datalist);
                text.setValue(this.plugin.settings.saveFolder);
                text.onChange(async (value) => {
                    this.plugin.settings.saveFolder = value;
                    await this.plugin.saveSettings();
                });
            });

        new Setting(containerEl)
            .setName('File naming')
            .setDesc('Use the File prefix setting to customize the naming of your audio files. ' +
                'The final file name will include this prefix followed by a timestamp.')
            .setHeading();

        new Setting(containerEl)
            .setName('File prefix')
            .setDesc('Set a prefix for the audio file names.')
            .addText(text => text
                .setPlaceholder('Enter file prefix')
                .setValue(this.plugin.settings.filePrefix)
                .onChange(async (value) => {
                    this.plugin.settings.filePrefix = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Safety & Duration')
            .setDesc('Settings for data safety and recording duration limits.')
            .setHeading();

        new Setting(containerEl)
            .setName('Auto-save interval')
            .setDesc('Update one backup file per track at this interval in minutes. Set to 0 to disable.')
            .addText(text => text
                .setPlaceholder('Minutes')
                .setValue(this.plugin.settings.autoSaveInterval.toString())
                .onChange(async (value) => {
                    this.plugin.settings.autoSaveInterval = parseFloat(value) || 0;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Split file duration')
            .setDesc('Automatically start a new file every X minutes. Set to 0 to disable.')
            .addText(text => text
                .setPlaceholder('Minutes')
                .setValue(this.plugin.settings.splitFileDuration.toString())
                .onChange(async (value) => {
                    this.plugin.settings.splitFileDuration = parseFloat(value) || 0;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Debug mode')
            .setDesc('Enable debug logging')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.debug)
                .onChange(async (value) => {
                    this.plugin.settings.debug = value;
                    await this.plugin.saveSettings();
                }));

        if (Platform.isMobile) return;

        new Setting(containerEl)
            .setName('Multi-track recording')
            .setDesc('Configure settings for multi-track recording.')
            .setHeading();

        new Setting(containerEl)
            .setName('Enable multi-track recording')
            .setDesc('Toggle to activate or deactivate multi-track recording.')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.enableMultiTrack)
                .onChange(async (value) => {
                    this.plugin.settings.enableMultiTrack = value;
                    await this.plugin.saveSettings();
                    this.display(); // Refresh the settings page
                }));

        if (this.plugin.settings.enableMultiTrack) {
            new Setting(containerEl)
                .setName('Maximum tracks')
                .setDesc('Set the number of simultaneous tracks (1-8).')
                .addSlider(slider => slider
                    .setLimits(1, 8, 1)
                    .setValue(this.plugin.settings.maxTracks)
                    .setDynamicTooltip()
                    .onChange(async (value) => {
                        this.plugin.settings.maxTracks = value;
                        await this.plugin.saveSettings();
                        this.display(); // Refresh the settings page
                    }));

            new Setting(containerEl)
                .setName('Output mode')
                .setDesc('Choose how to save recordings with two or more tracks.')
                .addDropdown(dropdown => dropdown
                    .addOption('single', 'Single file (WAV mix)')
                    .addOption('multiple', 'One file per track')
                    .setValue(this.plugin.settings.outputMode)
                    .onChange(async (value: 'single' | 'multiple') => {
                        this.plugin.settings.outputMode = value;
                        await this.plugin.saveSettings();
                    }));

            const devices = getSelectableTrackSources();
            for (let i = 1; i <= this.plugin.settings.maxTracks; i++) {
                const label = `Audio Source for Track ${i}`;
                new Setting(containerEl)
                    .setName(label)
                    .setDesc(`Select the audio input device for track ${i}`)
                    .addDropdown(async (dropdown) => {
                        dropdown.selectEl.setAttribute('aria-label', label);
                        dropdown.addOption('', 'None');
                        for (const device of await devices) {
                            dropdown.addOption(device.deviceId, device.label || `Audio Device ${device.deviceId}`);
                        }
                        dropdown.setValue(this.plugin.settings.trackAudioSources[i] || "");
                        dropdown.onChange(async (value) => {
                            this.plugin.settings.trackAudioSources[i] = value;
                            await this.plugin.saveSettings();
                        });
                    });
            }
        }
    }
}
