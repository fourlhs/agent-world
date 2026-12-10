import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: {
    // `npm run dev` proxies to a relay running on :4545
    proxy: {
      '/state': 'http://localhost:4545',
      '/ws': { target: 'ws://localhost:4545', ws: true },
    },
  },
});
