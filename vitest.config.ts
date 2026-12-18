import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        alias: {
            obsidian: fileURLToPath(new URL('./test/mocks/obsidian.ts', import.meta.url)),
        },
    },
    test: {
        coverage: {
            provider: 'v8',
            include: ['src/recording-session.ts', 'src/adapters.ts', 'src/system-audio.ts'],
            thresholds: { perFile: true, statements: 88, branches: 83, functions: 92, lines: 88 },
            reporter: ['text', 'json-summary'],
        },
        environment: 'node',
        include: ['test/unit/*.test.ts'],
    },
});
