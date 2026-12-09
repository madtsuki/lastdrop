// Generate the pseudo-locale from the source strings. Usage: npm run strings:pseudo
// Placeholders are left alone so the generated text still interpolates.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pseudoLocalizeString } from 'pseudo-localization';
import source from '../data/strings/en.json' with { type: 'json' };

/** The source strings, pseudo-localized. */
export function pseudoStrings(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    result[key] = value
      .split(/(\{\{[^}]+\}\})/)
      .map((part, index) =>
        index % 2 === 1 ? part : pseudoLocalizeString(part, { strategy: 'accented' }),
      )
      .join('');
  }
  return result;
}

/** The generated file's text. */
export function pseudoFileText(): string {
  return JSON.stringify(pseudoStrings(), null, 2) + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = fileURLToPath(new URL('../data/strings/en-XA.json', import.meta.url));
  writeFileSync(target, pseudoFileText());
  console.log(`wrote ${target}`);
}
