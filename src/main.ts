// Plugin entry point: wires settings, commands, ribbon and status bar to the recording session.
import { App, Modal, Notice, Plugin, Setting, TFile, setIcon } from 'obsidian';
import { AudioRecorderSettingTab } from './settings-tab';
import { AudioRecorderSettings, getDefaultSettings } from './settings';
import { createRecordingPorts, getSelectableAudioInputDevices } from './adapters';
import { registerRecordingMenus } from './delete-recording';
import { RecordingSession } from './recording-session';
import { RecordingStatus } from './ports';
import { getRecordingRibbonAppearance } from './recording-ribbon';

class AudioRecorderPlugin extends Plugin {
	settings: AudioRecorderSettings;
	private session: RecordingSession<TFile>;
	private ribbonItem: HTMLElement | null = null;
	private ribbonStateClass = '';
	private statusBarItem: HTMLElement | null = null;

	async onload() {
		this.session = new RecordingSession(
			() => this.settings,
			createRecordingPorts(this.app, status => this.updateRecordingIndicators(status))
		);
		await this.loadSettings();
		this.addSettingTab(new AudioRecorderSettingTab(this.app, this));
		this.registerCommands();
		registerRecordingMenus(this.app, event => this.registerEvent(event), file => this.session.isFileBusy(file));
		const { icon, label } = getRecordingRibbonAppearance(RecordingStatus.Idle);
		this.ribbonItem = this.addRibbonIcon(icon, label, () => this.session.toggleRecording());
		this.ribbonItem.addClass('sdar-recording-ribbon');
		this.statusBarItem = this.addStatusBarItem();
		this.updateRecordingIndicators(RecordingStatus.Idle);
	}

	onunload() {
		this.updateRecordingIndicators(RecordingStatus.Idle);
		this.ribbonItem = null;
		this.statusBarItem = null;
		this.session?.unload();
	}

	async loadSettings() {
		const saved: Partial<AudioRecorderSettings> & Record<string, unknown> = (await this.loadData()) ?? {};
		for (const key of ['bitrate', 'startStopHotkey', 'pauseHotkey', 'resumeHotkey', 'useSourceNamesForTracks']) {
			delete saved[key];
		}
		this.settings = Object.assign(getDefaultSettings(), saved);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private registerCommands() {
		this.addCommand({
			id: 'start-stop-recording',
			name: 'Start/Stop Recording',
			callback: () => this.session.toggleRecording()
		});
		this.addCommand({
			id: 'pause-resume-recording',
			name: 'Pause/Resume Recording',
			callback: () => this.session.togglePauseResume()
		});
		this.addCommand({
			id: 'select-audio-input-device',
			name: 'Select Audio Input Device',
			callback: () => this.showDeviceSelectionModal()
		});
	}

	private updateRecordingIndicators(status: RecordingStatus) {
		const ribbon = this.ribbonItem;
		if (ribbon) {
			const { icon, label, className } = getRecordingRibbonAppearance(status);
			setIcon(ribbon, icon);
			ribbon.setAttribute('aria-label', label);
			if (this.ribbonStateClass) ribbon.removeClass(this.ribbonStateClass);
			if (className) ribbon.addClass(className);
			this.ribbonStateClass = className;
		}
		this.updateStatusBar(status);
	}

	private updateStatusBar(status: RecordingStatus) {
		if (!this.statusBarItem) return;

		switch (status) {
			case RecordingStatus.Recording:
				this.statusBarItem.setText('Recording 🎙️...');
				this.statusBarItem.addClass('is-recording');
				break;
			case RecordingStatus.Paused:
				this.statusBarItem.setText('Recording paused 🎙️');
				this.statusBarItem.addClass('is-recording');
				break;
			case RecordingStatus.Saving:
				this.statusBarItem.setText('Saving recording…');
				this.statusBarItem.removeClass('is-recording');
				break;
			case RecordingStatus.Idle:
			default:
				this.statusBarItem.setText('');
				this.statusBarItem.removeClass('is-recording');
				break;
		}
	}

	private async showDeviceSelectionModal() {
		const devices = await getSelectableAudioInputDevices();
		if (devices.length === 0) {
			new Notice('No audio input devices found');
			return;
		}
		new SelectInputDeviceModal(this.app, this, devices).open();
	}
}

class SelectInputDeviceModal extends Modal {
	constructor(app: App, private plugin: AudioRecorderPlugin, private devices: MediaDeviceInfo[]) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;

		new Setting(contentEl).setName('Select audio input device').setHeading();
		const dropdown = contentEl.createEl('select');
		this.devices.forEach(device => {
			const option = dropdown.createEl('option');
			option.value = device.deviceId;
			option.text = device.label || `Device ${device.deviceId}`;
			if (device.deviceId === this.plugin.settings.audioDeviceId) {
				option.selected = true;
			}
		});

		const button = contentEl.createEl('button', { text: 'Select' });
		button.onclick = async () => {
			const selectedDeviceId = dropdown.value;
			this.plugin.settings.audioDeviceId = selectedDeviceId;
			await this.plugin.saveSettings();
			new Notice(`Selected audio device: ${dropdown.selectedOptions[0].text}`);
			this.close();
		};
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}

export default AudioRecorderPlugin;
