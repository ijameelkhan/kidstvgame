// Prototype convenience for TVs whose browser forces https and makes typing addresses painful.
//  - port 80:  redirect to the right page.
//  - port 443: self-signed https that serves the WHOLE prototype by passing requests through to the
//              main server on port 8080 (pages, messages, audio), so the TV never needs plain http.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const target = Number(process.env.TARGET_PORT || 8080);
// The real ports are 80 and 443. HTTP_PORT / HTTPS_PORT exist only so a test copy can run beside the real one.
const httpPort = Number(process.env.HTTP_PORT || 80);
const httpsPort = Number(process.env.HTTPS_PORT || 443);
const key = path.join(__dirname, '.cache', 'shortcut-key.pem'), cert = path.join(__dirname, '.cache', 'shortcut-cert.pem');
const haveHttps = fs.existsSync(key) && fs.existsSync(cert);
const tvIps = String(process.env.TV_IPS || '').split(',');
function who(req) {
  const from = String(req.socket.remoteAddress || '').replace('::ffff:', '');
  const ua = String(req.headers['user-agent'] || '');
  return { from: from, ua: ua, isTv: /Tizen|SMART-TV|SmartTV|Web0S|TV Safari/i.test(ua) || tvIps.indexOf(from) !== -1 };
}
function stamp() { return new Date().toISOString().slice(11, 19); }
http.createServer((req, res) => {
  const w = who(req);
  const host = String(req.headers.host || 'localhost').split(':')[0].replace(/[^0-9A-Za-z.\-]/g, '');
  // Phones go to the SECURE phone page (the camera only works there); without the certificate files
  // there is no https, so they go to the plain page as before. TVs are unchanged.
  const to = w.isTv ? 'https://' + host + '/tv/'
    : (haveHttps ? 'https://' + host + (httpsPort === 443 ? '' : ':' + httpsPort) + '/parent/' : 'http://' + host + ':' + target + '/parent/');
  if (w.isTv) console.log(stamp(), 'http TV', w.from, '->', to);
  res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
  res.end();
}).listen(httpPort, '0.0.0.0', () => console.log('shortcut on port ' + httpPort))
  .on('error', (e) => console.error('could not listen on port ' + httpPort + ': ' + e.message));

if (haveHttps) {
  const s = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const w = who(req);
    if (req.url === '/' || req.url === '') {
      console.log(stamp(), 'https', w.isTv ? 'TV' : 'other', w.from, '->', w.isTv ? '/tv/' : '/parent/');
      res.writeHead(302, { Location: w.isTv ? '/tv/' : '/parent/', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!/^\/api\/(events|say)/.test(req.url)) console.log(stamp(), 'https', w.from, req.method, req.url.slice(0, 60));
    const up = http.request({ host: '127.0.0.1', port: target, method: req.method, path: req.url, headers: req.headers }, (ur) => {
      res.writeHead(ur.statusCode, ur.headers);
      ur.pipe(res);
    });
    up.on('error', (e) => { if (!res.headersSent) res.writeHead(502); res.end('upstream error: ' + e.message); });
    req.on('aborted', () => up.destroy());
    res.on('close', () => up.destroy());
    req.pipe(up);
  });
  s.on('tlsClientError', (e) => console.log(stamp(), 'https handshake refused by client:', e.code || e.message));
  s.listen(httpsPort, '0.0.0.0', () => console.log('https pass-through on port ' + httpsPort + ' (self-signed) -> port ' + target))
    .on('error', (e) => console.error('could not listen on port ' + httpsPort + ': ' + e.message));
}
