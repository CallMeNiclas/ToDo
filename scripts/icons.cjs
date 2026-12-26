// Renders the app icons from scripts/logo.svg, for the web app and the iOS app (run: node scripts/icons.cjs)
(async () => {
const { chromium } = require('playwright');
const fs = require('node:fs');
const web = 'public/icons/', ios = 'ios/NTD/Assets.xcassets/';
const logo = fs.readFileSync('scripts/logo.svg', 'utf8');
const badge = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><path d="M20 37l10 10 22-24" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const b = await chromium.launch();
const p = await b.newPage();
// round = corners cut off (shown inside the app and in the browser tab); the others get their corners from iOS/Android
for (const [file, size, src, round] of [
  [web + 'icon-v5-192.png', 192, logo], [web + 'icon-v5-512.png', 512, logo], [web + 'apple-touch-icon-v5.png', 180, logo], [web + 'logo-v5.png', 192, logo, true], [web + 'badge-72.png', 72, badge],
  [ios + 'AppIcon.appiconset/icon-1024.png', 1024, logo], [ios + 'Logo.imageset/logo.png', 512, logo, true],
]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>html,body{margin:0;background:transparent}div{width:${size}px;height:${size}px;overflow:hidden;isolation:isolate;${round ? 'border-radius:21.9%' : ''}}</style><div>${src.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</div>`);
  await p.screenshot({ path: file, omitBackground: round || src === badge });
}
await b.close();
})();
