import { App, MarkdownView, Menu, Notice, TFile } from 'obsidian';
import { expect, it, vi } from 'vitest';
import { registerRecordingMenus } from '../../src/delete-recording';

const modal = vi.hoisted(() => ({
    buttons: new Map<string, () => Promise<void>>(),
    text: [] as string[],
}));

vi.mock('obsidian', async importOriginal => {
    const obsidian = await importOriginal<typeof import('obsidian')>();
    const content = {
        createEl(_tag: string, options?: { text: string }) {
            if (options) modal.text.push(options.text);
            return content;
        },
        empty() {},
    };
    return {
        ...obsidian,
        Modal: class {
            contentEl = content;
            setTitle() {}
            open() {
                modal.buttons.clear();
                modal.text.length = 0;
                (this as unknown as { onOpen(): void }).onOpen();
            }
            close() {}
        },
        Notice: vi.fn(class {}),
        Setting: class {
            addButton(callback: (button: unknown) => void) {
                let label: string;
                const button = {
                    setButtonText(text: string) { label = text; return button; },
                    setWarning() { return button; },
                    onClick(click: () => Promise<void>) { modal.buttons.set(label, click); return button; },
                };
                callback(button);
                return this;
            }
        },
    };
});

function openExplorerConfirmation() {
    const file = Object.assign(Object.create(TFile.prototype) as TFile, { path: 'Audio/clip.wav', extension: 'wav' });
    const note = { path: 'Open.md' };
    const editor = { getValue: () => '![[clip.wav]]', transaction: vi.fn() };
    const view = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { file: note, editor });
    const trash = vi.fn(async () => true);
    const busy = vi.fn(() => false);
    const events = new Map<string, (menu: Menu, file: TFile, source: string) => void>();
    const workspace = {
        getMostRecentLeaf: () => ({ view }),
        getActiveViewOfType: () => null,
        on: (name: string, callback: (menu: Menu, file: TFile, source: string) => void) => events.set(name, callback),
    };

    registerRecordingMenus({
        workspace,
        vault: { getAbstractFileByPath: () => file },
        fileManager: { trashFile: trash },
        metadataCache: {
            getFirstLinkpathDest: () => file,
            resolvedLinks: { 'Open.md': { [file.path]: 1 }, 'Other.md': { [file.path]: 1 } },
        },
    } as unknown as App, vi.fn(), busy);

    let click: (() => void) | undefined;
    const item = {
        setTitle: () => item,
        setIcon: () => item,
        onClick: (callback: () => void) => { click = callback; },
    };
    const menu = { addItem: (callback: (item: unknown) => void) => callback(item) };
    events.get('file-menu')?.(menu as unknown as Menu, file, 'file-explorer-context-menu');
    if (!click) throw new Error('Missing Delete recording menu item');
    click();
    const confirm = modal.buttons.get('Delete');
    if (!confirm) throw new Error('Missing Delete button');
    return { view, editor, busy, trash, confirm };
}

it('uses the recent note when the explorer is active and only warns about other notes', async () => {
    const { editor, trash, confirm } = openExplorerConfirmation();
    expect(modal.text).toContain('Delete "Audio/clip.wav"?');
    expect(modal.text).toContain('Other.md');
    expect(modal.text).not.toContain('Open.md');
    expect(modal.text).toContain('Embeds of this recording in "Open.md" will be removed.');
    await confirm();
    expect(trash).toHaveBeenCalledOnce();
    expect(editor.transaction).toHaveBeenCalledOnce();
});

it('checks again whether the recording is busy when confirming deletion', async () => {
    const { busy, trash, editor, confirm } = openExplorerConfirmation();
    busy.mockReturnValue(true);
    await confirm();
    expect(trash).not.toHaveBeenCalled();
    expect(editor.transaction).not.toHaveBeenCalled();
});

it('leaves the editor alone if its note changes while trashing the file', async () => {
    const { trash, view, editor, confirm } = openExplorerConfirmation();
    trash.mockImplementation(async () => {
        view.file = { path: 'Replacement.md' } as TFile;
        return true;
    });
    await confirm();
    expect(trash).toHaveBeenCalledOnce();
    expect(editor.transaction).not.toHaveBeenCalled();
});

it('reports when the file was deleted and the editor update failed', async () => {
    const { editor, confirm } = openExplorerConfirmation();
    editor.transaction.mockImplementation(() => { throw new Error('Editor failed'); });
    await confirm();
    expect(Notice).toHaveBeenLastCalledWith('Deleted "Audio/clip.wav", but could not remove its embeds: Editor failed');
});
