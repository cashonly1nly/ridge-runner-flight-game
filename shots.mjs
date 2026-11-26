// Take the four entry screenshots in headless Chromium (Playwright).
// Usage: node shots.mjs [outDir] — reads shots.json from the repo root.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] ?? join(here, 'screenshots');
mkdirSync(outDir, { recursive: true });
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
page.on('pageerror', (e) => console.log('page error:', String(e)));

for (const shot of shots) {
  const url = `http://localhost:8080/${shot.query}`;
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  const buf = await page.screenshot({ type: 'jpeg', quality: 88 });
  writeFileSync(join(outDir, shot.name), buf);
  console.log(shot.name, buf.length, 'bytes');
}
await browser.close();
console.log('done');
