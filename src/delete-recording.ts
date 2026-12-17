import { App, EditorChange, EventRef, MarkdownFileInfo, MarkdownView, Menu, MetadataCache, Modal, Notice, Setting, TFile, parseLinktext } from 'obsidian';

const audioExtensions = new Set(['wav', 'webm', 'ogg', 'm4a', 'mp4', 'mp3']);

function isAudioFile(file: TFile): boolean {
	return audioExtensions.has(file.extension.toLowerCase());
}

function escaped(text: string, index: number) {
	let start = index;
	while (text[start - 1] === '\\') start--;
	return (index - start) % 2 !== 0;
}

function embeds(lines: string[]) {
	const byLine = lines.map(() => [] as { path: string; from: number; to: number }[]);
	let fence: string | undefined;
	let start = 0;
	for (let line = 0; line <= lines.length; line++) {
		const text = lines[line] ?? '';
		const marker = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(text.replace(/^(?:[ \t]*>[ \t]?)+/, ''));
		if (fence) {
			if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
				fence = undefined;
			}
			start = line + 1;
			continue;
		}
		const opener = marker ?? /^(?:[ \t]*>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+(`{3,}|~{3,})(.*)$/.exec(text);
		if (opener && (opener[1][0] === '~' || !opener[2].includes('`'))) fence = opener[1];
		if (!fence && text.trim()) continue;

		const block = lines.slice(start, line).join('\n');
		const tokens = /`+|!\[\[([^[\]\n]+)\]\]/g;
		const backticks = /`+/g;
		let row = start;
		let offset = 0;
		for (let match = tokens.exec(block); match; match = tokens.exec(block)) {
			const isEscaped = escaped(block, match.index);
			if (!match[1]) {
				const length = match[0].length - Number(isEscaped);
				if (!length) continue;
				backticks.lastIndex = tokens.lastIndex;
				for (let end = backticks.exec(block); end; end = backticks.exec(block)) {
					if (end[0].length !== length) continue;
					tokens.lastIndex = backticks.lastIndex;
					break;
				}
				continue;
			}
			if (isEscaped) continue;
			for (let end = block.indexOf('\n', offset); end !== -1 && end < match.index; end = block.indexOf('\n', offset)) {
				row++;
				offset = end + 1;
			}
			const { path } = parseLinktext(match[1].split(/\\?\|/, 1)[0]);
			const from = match.index - offset;
			byLine[row].push({ path, from, to: from + match[0].length });
		}
		start = line + 1;
	}
	return byLine;
}

export function audioEmbedAt(text: string | string[], column: number, cache: MetadataCache, notePath: string, row = 0): TFile | null {
	for (const { path, from, to } of embeds(typeof text === 'string' ? [text] : text)[row] ?? []) {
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
	const byLine = embeds(lines);
	for (let line = 0; line <= lines.length; line++) {
		const original = lines[line];
		let text = original;
		for (const { path, from, to } of (byLine[line] ?? []).reverse()) {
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
			const currentEditor = () => note && info?.file === note && info.editor === editor ? editor : undefined;
			// Obsidian may stop resolving these paths as soon as the file is trashed.
			const embedPaths = () => {
				const paths = new Set<string>();
				const source = currentEditor();
				if (source && note) {
					for (const { path } of embeds(source.getValue().split('\n')).flat()) {
						if (app.metadataCache.getFirstLinkpathDest(path, note.path) === file) paths.add(path);
					}
				}
				return paths;
			};
			const editedNote = embedPaths().size ? note?.path : undefined;
			new DeleteRecordingModal(app, file, otherLinkingNotes(app.metadataCache.resolvedLinks, file.path, note?.path), editedNote, async () => {
				if (deleting.has(file) || !canDelete(file)) {
					new Notice('This recording is no longer available for deletion');
					return;
				}
				deleting.add(file);
				let deleted = false;
				try {
					const paths = embedPaths();
					if (await app.fileManager.trashFile(file) === false) throw new Error('The file could not be moved or deleted');
					deleted = true;
					const target = currentEditor();
					if (target && paths.size) {
						const changes = embedChanges(target.getValue().split('\n'), path => paths.has(path));
						if (changes.length) target.transaction({ changes });
					}
				} catch (error) {
					new Notice(deleted
						? `Deleted "${file.path}", but could not remove its embeds: ${error.message}`
						: `Could not delete "${file.path}": ${error.message}`);
				} finally {
					deleting.delete(file);
				}
			}).open();
		}));
	};

	register(app.workspace.on('file-menu', (menu, file, source) => {
		if (source === 'file-explorer-context-menu' && file instanceof TFile && isAudioFile(file)) {
			const recent = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
			addItem(menu, file, recent instanceof MarkdownView ? recent : app.workspace.getActiveViewOfType(MarkdownView));
		}
	}));
	register(app.workspace.on('editor-menu', (menu, editor, info) => {
		if (!info.file) return;
		const { line, ch } = editor.getCursor();
		const file = audioEmbedAt(editor.getValue().split('\n'), ch, app.metadataCache, info.file.path, line);
		if (file) addItem(menu, file, info, editor);
	}));
}

class DeleteRecordingModal extends Modal {
	constructor(app: App, private file: TFile, private notes: string[], private editedNote: string | undefined, private confirm: () => Promise<void>) {
		super(app);
	}

	onOpen() {
		this.setTitle('Delete recording');
		this.contentEl.createEl('p', { text: `Delete "${this.file.path}"?` });
		if (this.editedNote) this.contentEl.createEl('p', { text: `Embeds of this recording in "${this.editedNote}" will be removed.` });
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
