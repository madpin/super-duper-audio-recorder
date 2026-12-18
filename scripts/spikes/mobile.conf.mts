// Runs the mobile probe with a temporary copy of the built plugin.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { config as e2e } from '../../wdio.conf.mts';

const stage = mkdtempSync(join(tmpdir(), 'sdar-mobile-'));
process.once('exit', () => rmSync(stage, { recursive: true, force: true }));
for (const name of ['main.js', 'styles.css']) copyFileSync(name, join(stage, name));
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
writeFileSync(join(stage, 'manifest.json'), JSON.stringify({ ...manifest, isDesktopOnly: false }));

export const config: WebdriverIO.Config = {
    ...e2e,
    specs: [resolve('scripts/spikes/mobile.mts')],
    capabilities: [{
        browserName: 'obsidian',
        'wdio:obsidianOptions': {
            appVersion: '1.15.1', installerVersion: '1.15.1',
            plugins: [stage], vault: resolve('test/vaults/e2e'), copy: true,
            emulateMobile: true,
        },
        'goog:chromeOptions': {
            mobileEmulation: { deviceMetrics: { width: 390, height: 844 } },
            args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
    }],
};
