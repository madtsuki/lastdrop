import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from './helpers.ts';

const simDir = path.join(repoRoot, 'src/sim');
const files = readdirSync(simDir).filter((name) => name.endsWith('.ts'));

const BANNED = [
  'Math.random',
  'Date.now',
  'new Date',
  'performance.',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'crypto.',
  'process.',
  'fetch(',
  'localStorage',
  'Math.sin',
  'Math.cos',
  'Math.sqrt',
  'Math.pow',
  'parseFloat',
];

test('sim/ uses no clock, platform RNG, I/O or library maths', () => {
  assert.ok(files.length >= 5);
  for (const name of files) {
    const source = readFileSync(path.join(simDir, name), 'utf8');
    for (const banned of BANNED) {
      assert.ok(!source.includes(banned), `${name} uses ${banned}`);
    }
  }
});

test('sim/ imports nothing from outside sim/, and no library', () => {
  for (const name of files) {
    const source = readFileSync(path.join(simDir, name), 'utf8');
    for (const match of source.matchAll(/from '([^']+)'/g)) {
      assert.match(match[1], /^\.\/[a-z-]+\.ts$/, `${name} imports ${match[1]}`);
    }
  }
});

test('layers depend downward only', () => {
  const allowed: Record<string, string[]> = {
    sim: [],
    input: ['sim'],
    net: ['sim'],
    audio: ['sim'],
    render: ['sim'],
    ai: ['sim'],
  };
  for (const [layer, lower] of Object.entries(allowed)) {
    const directory = path.join(repoRoot, 'src', layer);
    for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.ts'))) {
      const source = readFileSync(path.join(directory, name), 'utf8');
      for (const match of source.matchAll(/from '\.\.\/([a-z]+)\//g)) {
        assert.ok(lower.includes(match[1]), `src/${layer}/${name} imports from ${match[1]}/`);
      }
    }
  }
});
