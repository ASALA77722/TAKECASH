import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import baseConfig from '../vite.config.mjs';

const pagesDirectory = dirname(fileURLToPath(import.meta.url));

// Keep the Pages artifact separate from the existing Workers Static Assets build.
export default defineConfig({
  ...baseConfig,
  build: {
    ...baseConfig.build,
    outDir: resolve(pagesDirectory, 'site'),
    // The shared Pages CSP only allows same-origin fonts, so keep every font as a file.
    assetsInlineLimit: 0,
  },
});
