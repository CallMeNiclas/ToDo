// Draws the app's illustrated icons (public/js/icons.js) as PNGs for the native widgets.
//   node scripts/ios-icons.mjs        (needs Playwright; run again after changing an icon)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { art } from '../public/js/icons.js';
import { HABIT_ICONS } from '../public/js/rules.js';
const { chromium } = createRequire(import.meta.url)('playwright');

const NAMES = [...new Set(['mission', 'dayplan', 'target', 'focus', 'cup', 'lockpin', 'clip', ...HABIT_ICONS])].filter((n) => n !== 'glass');
const GLASS = [34, 27.4, 21.8, 16.2, 10.5]; // the water glass in five heights: glass0 (empty) … glass4 (goal reached)
const PT = 40;
const dir = new URL('../ios/Widgets/Assets.xcassets/', import.meta.url);
const info = { author: 'xcode', version: 1 };
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL('Contents.json', dir), JSON.stringify({ info }, null, 2) + '\n');
const browser = await chromium.launch();
for (const name of [...NAMES, ...GLASS.map((_, i) => 'glass' + i)]) {
  const glass = /^glass(\d)$/.exec(name);
  const set = new URL(`ic-${name}.imageset/`, dir);
  fs.mkdirSync(set, { recursive: true });
  for (const scale of [2, 3]) {
    const page = await browser.newPage({ viewport: { width: PT, height: PT }, deviceScaleFactor: scale });
    await page.setContent(`<style>body{margin:0}svg{display:block;width:${PT}px;height:${PT}px}</style>${glass ? art('glass', '2026-01-01', GLASS[glass[1]]) : art(name, '2026-01-01')}`);
    await page.screenshot({ path: new URL(`ic-${name}@${scale}x.png`, set).pathname, omitBackground: true });
    await page.close();
  }
  fs.writeFileSync(new URL('Contents.json', set), JSON.stringify({
    images: [2, 3].map((s) => ({ filename: `ic-${name}@${s}x.png`, idiom: 'universal', scale: `${s}x` })), info,
  }, null, 2) + '\n');
}
await browser.close();
