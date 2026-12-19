// Renders the app icons from public/icons/icon-v4.svg (run: node scripts/icons.cjs)
(async () => {
const { chromium } = require('playwright');
const fs = require('node:fs');
const out = process.argv[2] || 'public/icons';
const svg = fs.readFileSync('public/icons/icon-v4.svg', 'utf8');
const full = svg.replace('rx="112"', 'rx="0"'); // iOS/Android round the corners themselves
const badge = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><path d="M20 37l10 10 22-24" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const b = await chromium.launch();
const p = await b.newPage();
for (const [file, size, src, transparent] of [
  ['icon-v4-192.png', 192, full], ['icon-v4-512.png', 512, full], ['apple-touch-icon-v4.png', 180, full], ['badge-72.png', 72, badge, true],
]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${src.replace('<svg ', `<svg width="${size}" height="${size}" `)}`);
  await p.screenshot({ path: out + '/' + file, omitBackground: !!transparent });
}
await b.close();
})();
