import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** `dev` and `build` are the playground. The module itself is used as source, by the app that plugs it in. */
export default defineConfig({
    plugins: [react(), tailwindcss()],
    test: {
        projects: [
            { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
            { test: { name: 'databases', include: ['tests/databases/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 120_000 } },
        ],
    },
});
