// Minimal stand-in for api.pushover.net used in local tests.
import http from 'http';
const log = [];
let fail = 0;
http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(body));
    const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url === '/_log') return send(200, log);
    if (req.url.startsWith('/_fail')) { fail = +req.url.split('=')[1] || 0; return send(200, { fail }); }
    log.push({ path: req.url, ...f });
    if (req.url === '/1/users/validate.json') {
      if (f.user === 'x'.repeat(30)) return send(400, { status: 0, errors: ['user key is invalid'] });
      return send(200, { status: 1, devices: ['iphone', 'ipad'] });
    }
    if (req.url === '/1/messages.json') {
      if (fail) return send(fail, { status: 0, errors: ['server error'] });
      return send(200, { status: 1, request: 'r' + log.length, ...(f.priority === '2' ? { receipt: 'rcpt' + log.length } : {}) });
    }
    if (/^\/1\/receipts\/.+\/cancel\.json$/.test(req.url)) return send(200, { status: 1 });
    send(404, { status: 0, errors: ['not found'] });
  });
}).listen(8799, () => console.log('mock on 8799'));
