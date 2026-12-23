import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Compress text assets once at build time so a small server never spends CPU on it. */
function brotliAssets(): Plugin {
  return {
    name: 'brotli-assets',
    apply: 'build',
    closeBundle() {
      const dir = path.resolve(process.env.OUT_DIR || 'dist', 'assets');
      for (const f of fs.readdirSync(dir)) {
        if (!/\.(js|mjs|css)$/.test(f)) continue;
        const src = fs.readFileSync(path.join(dir, f));
        fs.writeFileSync(path.join(dir, `${f}.br`), zlib.brotliCompressSync(src, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10 } }));
      }
    },
  };
}

const API = process.env.API_URL || 'http://127.0.0.1:8787';
export default defineConfig({
  plugins: [react(), brotliAssets()],
  server: { port: 5173, host: '0.0.0.0', proxy: { '/api': API, '/og.png': API } },
  build: { outDir: process.env.OUT_DIR || 'dist', sourcemap: false, chunkSizeWarningLimit: 1200 },
});
