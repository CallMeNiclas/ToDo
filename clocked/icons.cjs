// Zeichnet die App-Icons aus icon.svg und icon-dark.svg: node clocked/icons.cjs
(async () => {
  const { chromium } = require('playwright'), fs = require('node:fs'), path = require('node:path');
  const out = path.join(__dirname, 'App/Assets.xcassets/AppIcon.appiconset/');
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  for (const name of ['icon', 'icon-dark']) {
    const svg = fs.readFileSync(path.join(__dirname, name + '.svg'), 'utf8').replace('<svg ', '<svg width="1024" height="1024" style="display:block" ');
    await p.setContent(`<style>body{margin:0}</style>${svg}`);
    await p.screenshot({ path: out + name + '.png' });
  }
  await b.close();
})();
