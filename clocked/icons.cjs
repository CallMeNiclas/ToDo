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
  // kleines Bild für Live-Aktivität und Widgets, unter 30 Punkten ohne f7
  const mark = path.join(__dirname, 'Widgets/Assets.xcassets/'), svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  await p.setViewportSize({ width: 180, height: 180 });
  for (const [name, art] of [['Mark', svg], ['MarkSmall', svg.replace(/<g transform="translate\(69 73\).*?<\/g>/, '')]]) {
    fs.mkdirSync(mark + name + '.imageset', { recursive: true });
    fs.writeFileSync(mark + name + '.imageset/Contents.json', JSON.stringify({ images: [{ filename: 'mark.png', idiom: 'universal' }], info: { author: 'xcode', version: 1 } }, null, 2) + '\n');
    await p.setContent(`<style>body{margin:0}</style>${art.replace('<svg ', '<svg width="180" height="180" style="display:block" ')}`);
    await p.screenshot({ path: mark + name + '.imageset/mark.png' });
  }
  fs.writeFileSync(mark + 'Contents.json', JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2) + '\n');
  await b.close();
})();
