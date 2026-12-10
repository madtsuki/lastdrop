import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from './helpers.ts';

function source(file: string): string {
  return readFileSync(path.join(repoRoot, file), 'utf8');
}

test('the page shows the release version, never the sim version', () => {
  const home = source('src/client/Home.tsx');
  assert.match(home, /t\('home\.version', \{ version: APP_VERSION \}\)/);
  assert.ok(!home.includes('SIM_VERSION'), 'the home page names SIM_VERSION');
});

test('both bundlers inject the release version from package.json', () => {
  for (const file of ['vite.config.ts', 'tools/build-server.mjs']) {
    assert.match(source(file), /__APP_VERSION__: JSON\.stringify\(\w+(\(\)|\.version)\)/, file);
  }
});
