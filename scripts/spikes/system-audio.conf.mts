// wdio config for scripts/spikes/system-audio.mts. See the header of that file for how to run it.
import { resolve } from 'node:path';
import { config as e2e } from '../../wdio.conf.mts';

export const config: WebdriverIO.Config = {
    ...e2e,
    specs: [resolve('scripts/spikes/system-audio.mts')],
    capabilities: e2e.capabilities.map(capability => ({
        ...capability,
        'wdio:obsidianOptions': {
            appVersion: '1.15.1',
            installerVersion: '1.15.1',
            copy: true,
            plugins: [resolve('.')],
            vault: resolve('test/vaults/e2e'),
            binaryPath: process.env.SDAR_OBSIDIAN_BINARY,
            appPath: process.env.SDAR_OBSIDIAN_ASAR,
        },
    })),
};
