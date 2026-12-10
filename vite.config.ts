import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function gitHash(): string {
  // a Docker build has no .git: CI passes the commit in
  if (process.env.GIT_COMMIT) {
    return process.env.GIT_COMMIT.slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

// The room server (npm run server) listens on 3210; the dev server proxies the socket to it.
export default defineConfig({
  // rooms have addresses of their own (/room/ABCD), so files are named from the site root
  base: '/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { __BUILD_HASH__: JSON.stringify(gitHash()) },
  server: { port: 5310, proxy: { '/ws': { target: 'ws://localhost:3210', ws: true } } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500 },
});
