// Helper for make-run-video.sh: a throwaway local server (127.0.0.1 only) for one video render.
//   node run-video-server.js <run-log.json> <work-dir> <port>
// - serves the prototype's own files, so the page can load the TV drawing code
// - /run-log.json is the run log to render
// - /api/* is passed on to a private copy of ../server.js on <port>+1 (voice clips come from its cache)
// - POST /save/<name> writes the body into <work-dir>; POST /done writes done.json there
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const logPath = path.resolve(process.argv[2] || '');
const workDir = path.resolve(process.argv[3] || '');
const port = Number(process.argv[4]) || 8095;
const root = path.resolve(__dirname, '..');
if (!fs.existsSync(logPath) || !fs.existsSync(workDir)) { console.error('usage: run-video-server.js <run-log.json> <work-dir> <port>'); process.exit(2); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const child = spawn(process.execPath, [path.join(root, 'server.js')], { cwd: root, env: Object.assign({}, process.env, { PORT: String(port + 1), HTTPS_PORT: '0' }), stdio: 'ignore' });
function stop() { try { child.kill(); } catch (e) { /* gone */ } process.exit(0); }
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

function proxy(req, res) {
  const p = http.request({ host: '127.0.0.1', port: port + 1, path: req.url, method: 'GET' }, (r) => {
    res.writeHead(r.statusCode || 502, { 'content-type': r.headers['content-type'] || 'application/octet-stream' });
    r.pipe(res);
  });
  p.on('error', () => { res.writeHead(502); res.end('voice server not reachable'); });
  p.end();
}

http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (req.method === 'POST') {
    const m = /^\/save\/([A-Za-z0-9_.-]{1,60})$/.exec(url);
    const name = url === '/done' ? 'done.json' : (m ? m[1] : null);
    if (!name) { res.writeHead(404); res.end(); return; }
    const tmp = path.join(workDir, name + '.part');
    const out = fs.createWriteStream(tmp);
    req.pipe(out);
    out.on('finish', () => { fs.renameSync(tmp, path.join(workDir, name)); res.writeHead(200); res.end('ok'); });
    out.on('error', () => { res.writeHead(500); res.end(); });
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
  if (url === '/run-log.json') { res.writeHead(200, { 'content-type': 'application/json' }); fs.createReadStream(logPath).pipe(res); return; }
  if (url.indexOf('/api/') === 0) { proxy(req, res); return; }
  const file = path.normalize(path.join(root, url));
  if (file.indexOf(root + path.sep) !== 0 || /(^|\/)\./.test(url) || /\/(recordings|data|certs)\//.test(url)) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
}).listen(port, '127.0.0.1', () => { console.log('run-video server on http://127.0.0.1:' + port); });
