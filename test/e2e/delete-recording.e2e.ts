import assert from 'node:assert/strict';
import { browser } from '@wdio/globals';
import { files, noteText, prepare, start, stop } from './helpers';

describe('Delete a recording', () => {
    it('warns about another note and removes the recording and active embed after confirmation', async () => {
        await prepare();
        const original = 'Session heading\n';
        await browser.executeObsidian(({ app, obsidian }, text) => {
            const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor;
            if (!editor) throw new Error('Session.md has no active editor');
            const vault = app.vault as typeof app.vault & { setConfig(key: string, value: string | boolean): void };
            vault.setConfig('trashOption', 'local');
            vault.setConfig('nativeMenus', false);
            editor.setValue(text);
            editor.setCursor({ line: 1, ch: 0 });
        }, original);
        await start();
        await stop();
        const [recording] = await files();
        assert.ok(recording);
        const embed = `![[${recording.path}]]`;
        const other = 'Other session.md';

        await browser.executeObsidian(async ({ app, obsidian }, other, embed) => {
            await app.vault.create(other, embed);
            const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
            if (!view) throw new Error('Session.md has no active view');
            const state = view.leaf.getViewState();
            await view.leaf.setViewState({ ...state, state: { ...state.state, source: true } });
        }, other, embed);
        await browser.waitUntil(() => browser.executeObsidian(({ app }, other, path) =>
            app.metadataCache.resolvedLinks[other]?.[path] === 1, other, recording.path));

        async function openConfirmation() {
            const line = browser.$('.cm-line*=' + recording.path);
            await line.waitForDisplayed();
            await browser.executeObsidian(({ app, obsidian }, embed) => {
                const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor;
                if (!editor) throw new Error('Session.md has no active editor');
                const line = editor.getValue().split('\n').findIndex(line => line.includes(embed));
                editor.setCursor({ line, ch: editor.getLine(line).indexOf(embed) + 4 });
                editor.focus();
            }, embed);
            await line.click({ button: 'right' });
            await browser.$('.menu-item-title=Delete recording').click();
            await browser.$('.modal-title=Delete recording').waitForDisplayed();
        }

        await openConfirmation();
        const modal = browser.$('.modal');
        assert.ok((await modal.getText()).includes(recording.path.slice(recording.path.lastIndexOf('/') + 1)));
        assert.deepEqual(await modal.$$('li').map(item => item.getText()), [other]);
        await modal.$('button=Cancel').click();
        assert.deepEqual(await files(), [recording]);
        assert.ok((await noteText())?.includes(embed));

        await openConfirmation();
        await modal.$('button=Delete').click();
        await browser.waitUntil(async () => (await files()).length === 0 && await noteText() === original);
        assert.equal(await browser.executeObsidian(({ app }, other) => {
            const note = app.vault.getFileByPath(other);
            return note && app.vault.read(note);
        }, other), embed);
    });
});
