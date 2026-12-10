// Bundles the room server into one file (build/server.mjs) with the build's commit baked in, so
// the image needs no node_modules. npm run build:server
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

function commit() {
  if (process.env.GIT_COMMIT) {
    return process.env.GIT_COMMIT.slice(0, 7);
  }
  try {
    // no shell: the arguments go to git as they are
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

await build({
  entryPoints: ['apps/server/server.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // optional native speed-ups of `ws`, and the development-only log formatter: it runs without them
  external: ['bufferutil', 'utf-8-validate', 'pino-pretty'],
  outfile: 'build/server.mjs',
  define: {
    __BUILD_HASH__: JSON.stringify(commit()),
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  // bundled CommonJS packages call require() for Node's own modules
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'info',
});
