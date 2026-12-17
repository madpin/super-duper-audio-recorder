import { resolve } from 'node:path';
import { browser } from '@wdio/globals';

export const config: WebdriverIO.Config = {
    specs: ['./test/e2e/*.e2e.ts'],
    maxInstances: 1,
    services: ['obsidian'],
    capabilities: [{
        browserName: 'obsidian',
        'wdio:obsidianOptions': {
            appVersion: '1.15.1', installerVersion: '1.15.1',
            plugins: ['.'], vault: 'test/vaults/e2e', copy: true,
        },
    }],
    cacheDir: resolve('.obsidian-cache'),
    outputDir: 'wdio-results',
    framework: 'mocha',
    reporters: ['spec'],
    mochaOpts: { ui: 'bdd', timeout: 60000 },
    async afterTest(test, _context, { passed }) {
        if (!passed) await browser.saveScreenshot(resolve('wdio-results', test.title.replace(/\W+/g, '-') + '.png'));
    },
};
