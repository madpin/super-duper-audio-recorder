// Captures the documentation scenes in a disposable Obsidian vault.
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startWdioSession } from 'wdio-obsidian-service';
import { installMedia, labels } from '../../test/support/media.mts';

const version = '1.15.1';
const pluginId = 'super-duper-audio-recorder';
const note = 'Weekly sync.md';
const expectedWordCount = '16 words 111 characters';
const fixture = 'test/vaults/screenshots';

async function prepareWindow(browser, width, height, css = '') {
    await browser.execute((width, height, css) => {
        window.electron.remote.getCurrentWindow().setSize(width, height);
        // Unfocused windows render dimmed tab titles and inactive selections. Mark the body focused
        // and reapply on focuschange so captures are independent of OS window focus.
        const applyFocusedStyle = () => document.body.classList.add('is-focused');
        window.addEventListener('focuschange', applyFocusedStyle);
        applyFocusedStyle();
        const style = document.createElement('style');
        style.textContent = `
            *, *::before, *::after {
                animation: none !important;
                transition: none !important;
                caret-color: transparent !important;
            }
            .notice-container { visibility: hidden; }
            ${css}
        `;
        document.head.append(style);
    }, width, height, css);
    await browser.waitUntil(() => browser.execute((width, height) =>
        outerWidth === width && outerHeight === height && devicePixelRatio === 1, width, height));
}

async function capture(browser, directory, recordedNote) {
    const shot = async name => {
        if (!name.startsWith('settings')) {
            await browser.waitUntil(() => browser.execute(expected => {
                const count = document.querySelector('.status-bar-item.plugin-word-count');
                return count?.innerText.replace(/\s+/g, ' ').trim() === expected;
            }, expectedWordCount), {
                timeout: 15000,
                timeoutMsg: `The status bar did not show "${expectedWordCount}" before capturing ${name}`,
            });
        }
        // Xvfb can place the pointer over a note heading and reveal its fold control.
        const height = await browser.execute(() => innerHeight);
        await browser.action('pointer').move({ x: 1, y: height - 2 }).perform();
        await browser.execute(async () => {
            await document.fonts.ready;
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        await browser.saveScreenshot(join(directory, name + '.png'));
    };
    const command = name => browser.executeObsidianCommand(pluginId + ':' + name);
    await installMedia(browser);
    await prepareWindow(browser, 1200, 800);
    await browser.getObsidianPage().openFile(note);
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.setViewState({
        type: 'markdown', state: { file: 'Weekly sync.md', mode: 'preview' },
    }));
    await browser.$('.markdown-preview-view').waitForDisplayed();

    await browser.executeObsidianCommand('command-palette:open');
    await browser.$('.prompt-input').setValue('super duper');
    await browser.waitUntil(async () => (await browser.$$('.prompt .suggestion-item')).length === 3);
    await shot('command-palette');
    await browser.keys('Escape');

    await command('start-stop-recording');
    await browser.$('.is-recording').waitForDisplayed();
    await shot('recording');
    // Give MediaRecorder time to collect audio before exercising the stop and save command.
    await delay(700);
    await command('start-stop-recording');
    await browser.waitUntil(() => browser.executeObsidian(({ app }) =>
        app.vault.getFiles().some(file => file.path.startsWith('Recordings/recording-'))));
    await browser.$('.is-recording').waitForExist({ reverse: true });

    // Show the seeded clip so the demo filename and player duration are fixed.
    await browser.executeObsidian(async ({ app }, note, content) => {
        await app.vault.modify(app.vault.getFileByPath(note), content);
        for (const file of app.vault.getFiles().filter(file => file.path.startsWith('Recordings/recording-'))) {
            await app.vault.delete(file);
        }
    }, note, recordedNote);
    await browser.waitUntil(() => browser.execute(() =>
        Math.round(document.querySelector('.markdown-preview-view audio')?.duration) === 45));
    await shot('note-with-recording');

    await command('select-audio-input-device');
    const picker = browser.$('.modal select');
    await picker.waitForDisplayed();
    assert.deepEqual(await picker.$$('option').map(option => option.getProperty('text')), labels);
    // Show the options in the renderer because the native popup is outside WebDriver's screenshot.
    await browser.execute(() => {
        const select = document.querySelector('.modal select');
        select.size = select.options.length;
        select.style.height = 'auto';
        select.style.marginRight = '8px';
        select.style.verticalAlign = 'middle';
    });
    await shot('select-input-device');
    await browser.keys('Escape');

    const mainWindow = await browser.getWindowHandle();
    await browser.executeObsidian(({ app }, id) => {
        app.setting.open();
        app.setting.openTabById(id);
    }, pluginId);
    await browser.waitUntil(async () => (await browser.getWindowHandles()).length === 2);
    await browser.switchToWindow((await browser.getWindowHandles()).find(handle => handle !== mainWindow));
    await installMedia(browser);
    const content = browser.$('.vertical-tab-content');
    await content.waitForDisplayed();
    await prepareWindow(browser, 1100, 950, '.vertical-tab-content { zoom: 0.95; }');
    const multiTrack = content.$('.setting-item*=Enable multi-track recording').$('.checkbox-container');
    await multiTrack.waitForDisplayed();
    await browser.execute(() => document.activeElement?.blur());
    await shot('settings');
    await multiTrack.click();
    // Fit the extra track controls in the settings window.
    await browser.execute(() => { document.querySelector('.vertical-tab-content').style.zoom = '0.68'; });
    await browser.waitUntil(() => browser.execute(() => {
        const sources = [...document.querySelectorAll('.vertical-tab-content select')]
            .filter(select => select.querySelector('option[value="mic-0"]'));
        return sources.map(select => select.value).join(',') === 'mic-0,mic-2'
            && sources[1].closest('.setting-item').getBoundingClientRect().bottom < innerHeight;
    }));
    await shot('settings-multitrack');
    await browser.switchToWindow(mainWindow);
}

const temporary = await mkdtemp(join(tmpdir(), 'sdar-screenshots-'));
try {
    // Keep the launcher's temporary browser profile under the same cleanup directory.
    process.env.TMPDIR = temporary;
    const vault = join(temporary, 'Demo Vault');
    await cp(fixture, vault, { recursive: true });
    const recordedNote = await readFile(join(vault, note), 'utf8');
    await writeFile(join(vault, note), recordedNote.replace('![[Recordings/Weekly sync.webm]]\n', ''));
    const browser = await startWdioSession({
        logLevel: 'warn',
        cacheDir: '.obsidian-cache',
        capabilities: {
            browserName: 'obsidian',
            'wdio:obsidianOptions': {
                appVersion: version, installerVersion: version, plugins: ['.'], vault, copy: false,
            },
            // Capture at 1x so Retina and standard displays use the same pixel dimensions.
            'goog:chromeOptions': { args: ['--force-device-scale-factor=1', '--force-color-profile=srgb'] },
        },
    });
    try {
        await capture(browser, temporary, recordedNote);
    } finally {
        await browser.deleteSession();
    }
    await Promise.all(['settings', 'settings-multitrack', 'command-palette', 'recording',
        'note-with-recording', 'select-input-device'].map(name =>
        cp(join(temporary, name + '.png'), join('docs/images', name + '.png'))));
} finally {
    await rm(temporary, { recursive: true, force: true });
}
