// Player-facing text. Every word a player reads comes from data/strings/<locale>.json through
// `t`; code holds keys, never sentences. Client-only: the language never enters the sim, a
// header or a log. The lookup, plural forms and fallback are i18next's.
import i18next from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import en from '../../data/strings/en.json' with { type: 'json' };
import shipped from '../../data/strings/locales.json' with { type: 'json' };

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
    keySeparator: false;
    nsSeparator: false;
  }
}

export type StringKey = keyof typeof en;
export type Vars = Record<string, string | number>;

/** The language the game is written in, and the fallback for any key another language lacks. */
export const SOURCE_LOCALE = 'en';
/** The generated test language, reached with `?lang=en-XA`. */
export const PSEUDO_LOCALE = 'en-XA';
/** The languages this build ships, the source first. */
export const LOCALES: string[] = shipped;
/** Where the player's own choice of language is saved ('' or missing: follow the device). */
export const LOCALE_STORAGE_KEY = 'lastdrop.lang';

const i18n = i18next.createInstance();
const inBrowser = typeof document !== 'undefined';

if (inBrowser) {
  i18n.use(LanguageDetector);
}

void i18n.init({
  // synchronous: the strings are bundled, so `t` works from the first line, headless too
  initAsync: false,
  resources: {
    [SOURCE_LOCALE]: { translation: en },
  },
  ...(inBrowser ? {} : { lng: SOURCE_LOCALE }),
  fallbackLng: SOURCE_LOCALE,
  supportedLngs: [...LOCALES, PSEUDO_LOCALE],
  keySeparator: false,
  nsSeparator: false,
  // text goes into the page with textContent and into the renderer as plain text
  interpolation: { escapeValue: false },
  detection: {
    order: ['querystring', 'localStorage', 'navigator'],
    lookupQuerystring: 'lang',
    lookupLocalStorage: LOCALE_STORAGE_KEY,
    caches: [],
  },
});

// The generated test language ships only in development: a real build never carries it.
if (import.meta.env?.DEV === true) {
  void import('../../data/strings/en-XA.json').then((pseudo) => {
    i18n.addResourceBundle(PSEUDO_LOCALE, 'translation', pseudo.default);
    if (i18n.language === PSEUDO_LOCALE) {
      void i18n.changeLanguage(PSEUDO_LOCALE);
    }
  });
}

/** The text for a key in the current language. `count` among the values picks the plural. */
export function t(key: StringKey, vars?: Vars): string {
  return i18n.t(key, vars ?? {});
}

/** A counted message: `base` is the key without its `_one` / `_other` plural suffix. */
export function tCount(base: string, count: number, vars?: Vars): string {
  return i18n.t(base as StringKey, { ...vars, count });
}

/** True when `key` is in the source strings. For keys built from data ids. */
export function isStringKey(key: string): key is StringKey {
  return Object.hasOwn(en, key);
}

/** Text for a key built from a data id (`bot.<id>`); the bare id if the key is missing. */
export function tId(prefix: string, id: string, vars?: Vars): string {
  const key = `${prefix}.${id}`;
  return isStringKey(key) ? t(key, vars) : id;
}

/** The language in use. */
export function currentLocale(): string {
  return i18n.resolvedLanguage ?? SOURCE_LOCALE;
}

/** Switch language. An empty tag goes back to following the device. */
export async function setLocale(tag: string): Promise<void> {
  await i18n.changeLanguage(tag === '' ? undefined : tag);
}

/** A whole number of millilitres from sim units, in the current language's digits. */
export function mlNumber(units: number): string {
  return new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 0 }).format(
    Math.round(units / 100),
  );
}
