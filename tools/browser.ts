// Run a TypeScript entry point inside headless Chromium: the second runtime for the determinism
// spike and the golden replays, and the host for headless renders.
import { build } from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';

/** Bundle an entry file into one script that assigns its exports to `globalThis[globalName]`. */
export async function bundleForBrowser(entry: string, globalName: string): Promise<string> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'iife',
    globalName,
    platform: 'browser',
    target: 'es2022',
    loader: { '.json': 'json' },
    define: { __BUILD_HASH__: 'undefined' },
    logLevel: 'silent',
  });
  return result.outputFiles[0].text;
}

export interface BrowserSession {
  browser: Browser;
  page: Page;
}

/** Open a blank page with the bundled script loaded. */
export async function openWithScript(
  script: string,
  viewport = { width: 1280, height: 720 },
): Promise<BrowserSession> {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport });
  await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
  await page.addScriptTag({ content: script });
  return { browser, page };
}
