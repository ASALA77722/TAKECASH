import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { handleApiRequest } from './worker/api.mjs';

const demoDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(demoDirectory, '..');

function syntheticPreviewApi() {
  return {
    name: 'takecash-synthetic-preview-api',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (!request.url?.startsWith('/api')) return next();

        try {
          const apiRequest = new Request(new URL(request.url, 'http://localhost'), {
            method: request.method || 'GET',
          });
          const apiResponse = await handleApiRequest(apiRequest);
          response.statusCode = apiResponse.status;
          apiResponse.headers.forEach((value, name) => response.setHeader(name, value));
          const body = Buffer.from(await apiResponse.arrayBuffer());
          response.end(request.method === 'HEAD' ? undefined : body);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig({
  root: repositoryRoot,
  // Do not read the repository .env files or expose inherited VITE_* values.
  envDir: resolve(demoDirectory, 'env'),
  envPrefix: [],
  define: {
    'import.meta.env.VITE_SYNTHETIC_PREVIEW': JSON.stringify('true'),
  },
  plugins: [react(), syntheticPreviewApi()],
  publicDir: resolve(demoDirectory, 'public'),
  server: {
    host: '0.0.0.0',
    allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'],
  },
  build: {
    outDir: resolve(demoDirectory, 'site'),
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-vendor', test: /[\\/]node_modules[\\/]three[\\/]/, priority: 20, maxSize: 480 * 1024 },
            { name: 'react-vendor', test: /[\\/]node_modules[\\/](?:react(?:-dom)?|react-router(?:-dom)?|scheduler|@remix-run)[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
});
