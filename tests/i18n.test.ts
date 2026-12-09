import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import en from '../data/strings/en.json' with { type: 'json' };
import pseudo from '../data/strings/en-XA.json' with { type: 'json' };
import { repoRoot } from './helpers.ts';

/** Keys built at run time from an id: `tId('bot', id)` and plural forms. */
const DYNAMIC_PREFIXES = [
  'bot.',
  'botBlurb.',
  'tier.',
  'table.',
  'reason.',
  'error.',
  'lang.',
  'result.rounds_',
  'hud.timeLeft_',
  'tableBlurb.',
  'role.',
  'trait.',
  'threat.',
  'tierBlurb.',
  'botTip.',
];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'components' ? [] : sources(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const files = sources(path.join(repoRoot, 'src')).map((file) => ({
  file,
  text: readFileSync(file, 'utf8'),
}));
const allText = files.map((entry) => entry.text).join('\n');
const keys = Object.keys(en);

test('every string key used in code exists', () => {
  const used = [...allText.matchAll(/'([a-zA-Z]+\.[a-zA-Z_]+)'/g)]
    .map((match) => match[1])
    .filter((key) =>
      /^(app|menu|setup|online|hud|scene|banner|alert|result|handoff|tip|howto|options|report|seat|home|demo|quit)\./.test(
        key,
      ),
    );
  assert.ok(used.length > 60);
  for (const key of used) {
    const plural = `${key}_one` in en && `${key}_other` in en;
    assert.ok(key in en || plural, `missing string: ${key}`);
  }
});

test('every string in the table is used', () => {
  for (const key of keys) {
    const dynamic = DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix));
    assert.ok(dynamic || allText.includes(`'${key}'`), `unused string: ${key}`);
  }
});

test('the pseudo-locale is current: same keys, same placeholders', () => {
  assert.deepEqual(Object.keys(pseudo).sort(), [...keys].sort());
  for (const key of keys) {
    const holes = (text: string): string[] => [...text.matchAll(/\{\{\w+\}\}/g)].map(String).sort();
    assert.deepEqual(
      holes((pseudo as Record<string, string>)[key]),
      holes((en as Record<string, string>)[key]),
      key,
    );
  }
});

test('no player-facing text is written into a component', () => {
  for (const { file, text } of files.filter((entry) => entry.file.endsWith('.tsx'))) {
    const literal = text.match(/>\s*[A-Za-z][A-Za-z ,.'!?]{2,}\s*</);
    assert.equal(literal, null, `${path.basename(file)}: ${literal?.[0]}`);
  }
});
