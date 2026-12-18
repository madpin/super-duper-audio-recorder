import { resolve } from 'node:path';
import { config as desktop } from '../../wdio.conf.mts';

export const config: WebdriverIO.Config = {
    ...desktop,
    specs: [resolve('test/e2e/mobile/*.e2e.ts')],
    capabilities: [{
        browserName: 'obsidian',
        'wdio:obsidianOptions': {
            appVersion: '1.15.1', installerVersion: '1.15.1',
            plugins: [resolve('.')], vault: resolve('test/vaults/e2e'), copy: true,
            emulateMobile: true,
        },
        'goog:chromeOptions': {
            mobileEmulation: { deviceMetrics: { width: 390, height: 844 } },
            args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
    }],
};
