// Plugin entry point: wires settings, commands, ribbon and status bar to the recording session.
import { App, Modal, Notice, Platform, Plugin, Setting, TFile, setIcon } from 'obsidian';
import { AudioRecorderSettingTab } from './settings-tab';
import { AudioRecorderSettings, getDefaultSettings } from './settings';
import { createRecordingPorts, getSelectableAudioInputDevices, getSelectableTrackSources } from './adapters';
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
		if (!Platform.isMobile) this.statusBarItem = this.addStatusBarItem();
		else {
			this.registerDomEvent(document, 'visibilitychange', () => {
				if (document.hidden) void this.session.stopWhenHidden();
			});
		}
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
		if (Platform.isMobile) return;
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
		const multiTrack = this.settings.enableMultiTrack;
		const devices = await (multiTrack ? getSelectableTrackSources() : getSelectableAudioInputDevices());
		if (devices.length === 0) {
			new Notice('No audio input devices found');
			return;
		}
		new SelectInputDeviceModal(this.app, this, devices, multiTrack).open();
	}
}

class SelectInputDeviceModal extends Modal {
	constructor(app: App, private plugin: AudioRecorderPlugin, private devices: Pick<MediaDeviceInfo, 'deviceId' | 'label'>[], private multiTrack: boolean) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;

		new Setting(contentEl).setName('Select audio input device').setHeading();
		const settings = this.plugin.settings;
		const trackPicker = this.multiTrack ? contentEl.createEl('select', { attr: { 'aria-label': 'Track' } }) : null;
		let trackNumber = 1;
		if (trackPicker) {
			for (let i = 1; i <= settings.maxTracks; i++) {
				trackPicker.createEl('option', { value: String(i), text: `Track ${i}` });
			}
		}

		const dropdown = contentEl.createEl('select', { attr: { 'aria-label': 'Audio source' } });
		if (this.multiTrack) dropdown.createEl('option', { value: '', text: 'None' });
		for (const device of this.devices) {
			dropdown.createEl('option', { value: device.deviceId, text: device.label || `Device ${device.deviceId}` });
		}
		const selectSavedSource = () => {
			const saved = this.multiTrack ? settings.trackAudioSources[trackNumber] : settings.audioDeviceId;
			if (Array.from(dropdown.options).some(option => option.value === saved)) dropdown.value = saved;
			else dropdown.selectedIndex = 0;
		};
		selectSavedSource();
		if (trackPicker) trackPicker.onchange = () => {
			trackNumber = Number(trackPicker.value);
			selectSavedSource();
		};

		const button = contentEl.createEl('button', { text: 'Select' });
		button.onclick = async () => {
			if (this.multiTrack) settings.trackAudioSources[trackNumber] = dropdown.value;
			else settings.audioDeviceId = dropdown.value;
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
