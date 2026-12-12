import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const processEnvironment = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined> };
}).process?.env ?? {};
const apiProxyTarget = processEnvironment.TAKECASH_VITE_API_TARGET || 'http://127.0.0.1:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    allowedHosts: ['.e2b.app'],
    proxy: {
      '/api': { target: apiProxyTarget, changeOrigin: false },
    },
  },
  preview: {
    host: '127.0.0.1',
    allowedHosts: ['.e2b.app'],
    proxy: {
      '/api': { target: apiProxyTarget, changeOrigin: false },
    },
  },
  build: {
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
