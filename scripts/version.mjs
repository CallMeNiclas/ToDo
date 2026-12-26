// One version for the whole web app: a hash over its files, written into index.html (style sheet, modules, import map)
// and sw.js. So a device never mixes files of two versions. Runs before every deploy (npm run deploy);
// `node scripts/version.mjs --check` only says whether it is up to date.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const dir = new URL('../public/', import.meta.url), read = (f) => readFileSync(new URL(f, dir), 'utf8');
const modules = readdirSync(new URL('js/', dir)).filter((f) => f.endsWith('.js')).sort();
const files = ['css/app.css', ...modules.map((f) => 'js/' + f), 'manifest.webmanifest'];
const plain = (html) => html.replace(/\?v=\w+/g, '').replace(/<!-- app -->[^]*<!-- \/app -->/, '');
const V = createHash('sha256').update([...files.map(read), plain(read('index.html')), read('sw.js').replace(/^const V = .*$/m, '')].join('\0')).digest('hex').slice(0, 10);

const js = (f) => `/js/${f}`, v = (u) => `${u}?v=${V}`;
const head = `<!-- app -->
  <script type="importmap">${JSON.stringify({ imports: Object.fromEntries(modules.map((f) => [js(f), v(js(f))])) })}</script>
  <link rel="stylesheet" href="${v('/css/app.css')}">
${['app.js', ...modules.filter((f) => f !== 'app.js')].map((f) => `  <link rel="modulepreload" href="${v(js(f))}">`).join('\n')}
  <!-- /app -->`;
for (const f of modules) if (!read('sw.js').includes(`'${js(f)}'`)) throw new Error(`${f} fehlt in der Liste FILES von sw.js`);
const next = {
  'index.html': read('index.html').replace(/<!-- app -->[^]*<!-- \/app -->/, head).replace(/src="\/js\/app\.js[^"]*"/, `src="${v('/js/app.js')}"`),
  'sw.js': read('sw.js').replace(/^const V = .*$/m, `const V = '${V}';`),
};
const old = Object.keys(next).filter((f) => next[f] !== read(f));
if (process.argv.includes('--check')) {
  if (old.length) { console.error(`✗ Version veraltet: node scripts/version.mjs ausführen (${old.join(', ')})`); process.exit(1); }
  console.log('✓ Version', V);
} else {
  for (const f of old) writeFileSync(new URL(f, dir), next[f]);
  console.log('Version', V, old.length ? 'geschrieben' : 'unverändert');
}
