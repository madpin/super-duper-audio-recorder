import { App, EditorChange, EventRef, MarkdownFileInfo, MarkdownView, Menu, MetadataCache, Modal, Notice, Setting, TFile, parseLinktext } from 'obsidian';

const audioExtensions = new Set(['wav', 'webm', 'ogg', 'm4a', 'mp4', 'mp3']);

function isAudioFile(file: TFile): boolean {
	return audioExtensions.has(file.extension.toLowerCase());
}

function* embeds(line: string) {
	for (const match of line.matchAll(/!\[\[([^[\]\n]+)\]\]/g)) {
		const { path } = parseLinktext(match[1].split('|', 1)[0]);
		yield { path, from: match.index, to: match.index + match[0].length };
	}
}

export function audioEmbedAt(line: string, column: number, cache: MetadataCache, notePath: string): TFile | null {
	for (const { path, from, to } of embeds(line)) {
		if (from <= column && column < to) {
			const file = cache.getFirstLinkpathDest(path, notePath);
			return file && isAudioFile(file) ? file : null;
		}
	}
	return null;
}

export function otherLinkingNotes(links: MetadataCache['resolvedLinks'], filePath: string, notePath?: string): string[] {
	return Object.keys(links).filter(path => path !== notePath && links[path][filePath] > 0).sort();
}

export function embedChanges(lines: string[], matches: (linkpath: string) => boolean): EditorChange[] {
	const changes: EditorChange[] = [];
	let emptyFrom = -1;
	for (let line = 0; line <= lines.length; line++) {
		const original = lines[line];
		let text = original;
		for (const { path, from, to } of [...embeds(original ?? '')].reverse()) {
			if (matches(path)) text = text.slice(0, from) + text.slice(to);
		}
		if (text !== original && !text.trim()) {
			if (emptyFrom === -1) emptyFrom = line;
			continue;
		}
		if (emptyFrom !== -1) {
			const atEnd = line === lines.length;
			changes.push({
				from: atEnd && emptyFrom > 0
					? { line: emptyFrom - 1, ch: lines[emptyFrom - 1].length }
					: { line: emptyFrom, ch: 0 },
				to: atEnd ? { line: line - 1, ch: lines[line - 1].length } : { line, ch: 0 },
				text: '',
			});
			emptyFrom = -1;
		}
		if (text !== original) changes.push({ from: { line, ch: 0 }, to: { line, ch: original.length }, text });
	}
	return changes;
}

export function registerRecordingMenus(app: App, register: (event: EventRef) => void,
	isBusy: (file: TFile) => boolean) {
	const canDelete = (file: TFile) => typeof app.fileManager.trashFile === 'function'
		&& !isBusy(file) && app.vault.getAbstractFileByPath(file.path) === file;
	const deleting = new Set<TFile>();
	const addItem = (menu: Menu, file: TFile, info: MarkdownFileInfo | null, editor = info?.editor) => {
		if (deleting.has(file) || !canDelete(file)) return;
		const note = info?.file;
		menu.addItem(item => item.setTitle('Delete recording').setIcon('trash-2').onClick(() => {
			new DeleteRecordingModal(app, file, otherLinkingNotes(app.metadataCache.resolvedLinks, file.path, note?.path), async () => {
				if (deleting.has(file) || !canDelete(file)) {
					new Notice('This recording is no longer available for deletion');
					return;
				}
				deleting.add(file);
				try {
					const currentEditor = () => note && info?.file === note && info.editor === editor ? editor : undefined;
					// Obsidian may stop resolving these paths as soon as the file is trashed.
					const paths = new Set<string>();
					const source = currentEditor();
					if (source && note) {
						for (const { path } of embeds(source.getValue())) {
							if (app.metadataCache.getFirstLinkpathDest(path, note.path) === file) paths.add(path);
						}
					}
					if (await app.fileManager.trashFile(file) === false) throw new Error('The file could not be moved or deleted');
					const target = currentEditor();
					if (target && paths.size) {
						const changes = embedChanges(target.getValue().split('\n'), path => paths.has(path));
						if (changes.length) target.transaction({ changes });
					}
				} catch (error) {
					new Notice(`Could not finish deleting ${file.name}: ${error.message}`);
				} finally {
					deleting.delete(file);
				}
			}).open();
		}));
	};

	register(app.workspace.on('file-menu', (menu, file, source) => {
		if (source === 'file-explorer-context-menu' && file instanceof TFile && isAudioFile(file)) {
			addItem(menu, file, app.workspace.getActiveViewOfType(MarkdownView));
		}
	}));
	register(app.workspace.on('editor-menu', (menu, editor, info) => {
		if (!info.file) return;
		const { line, ch } = editor.getCursor();
		const file = audioEmbedAt(editor.getLine(line), ch, app.metadataCache, info.file.path);
		if (file) addItem(menu, file, info, editor);
	}));
}

class DeleteRecordingModal extends Modal {
	constructor(app: App, private file: TFile, private notes: string[], private confirm: () => Promise<void>) {
		super(app);
	}

	onOpen() {
		this.setTitle('Delete recording');
		this.contentEl.createEl('p', { text: `Delete "${this.file.name}"?` });
		if (this.notes.length) {
			this.contentEl.createEl('p', { text: 'These notes also link to this recording and will keep their links.' });
			const list = this.contentEl.createEl('ul');
			for (const note of this.notes) list.createEl('li', { text: note });
		}
		new Setting(this.contentEl)
			.addButton(button => button.setButtonText('Cancel').onClick(() => this.close()))
			.addButton(button => button.setButtonText('Delete').setWarning().onClick(() => {
				this.close();
				return this.confirm();
			}));
	}

	onClose() {
		this.contentEl.empty();
	}
}
