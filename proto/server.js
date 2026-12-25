'use strict';
// RunPlay prototype server. Zero dependencies. See CONTRACT.md.
//   node server.js            (port 8080, or env PORT)

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const ROOT = __dirname;
const CACHE_DIR = path.join(ROOT, '.cache');
const MAX_BODY = 1024 * 1024;
const MAX_SAY_CHARS = 200;
const SAY_RATE = '165';
const VOICES = { en: 'Samantha', es: 'Paulina' };
const SAY_BIN = '/usr/bin/say';
const FFMPEG_BIN = fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const LAME_BIN = fs.existsSync('/opt/homebrew/bin/lame') ? '/opt/homebrew/bin/lame' : 'lame';
let ffmpegBroken = false; // set when ffmpeg cannot run at all; we then go straight to lame
const AUDIO_CACHE = 'public, max-age=86400';
const REC_DIR = path.join(ROOT, 'recordings');
const REC_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const REC_FILE_RE = /^([A-Za-z0-9_-]{6,64})\.json$/;
const MAX_LOG_BODY = 20 * 1024 * 1024;

const STATIC_ROOTS = {
  tv: path.join(ROOT, 'tv'),
  parent: path.join(ROOT, 'parent'),
  shared: path.join(ROOT, 'shared')
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.crt': 'application/x-x509-ca-cert',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav'
};

// ---------- helpers ----------

function localIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const a of ifaces[name] || []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return '127.0.0.1';
}

function info() {
  const ip = localIp();
  return {
    ip,
    port: PORT,
    tvUrl: `http://${ip}:${PORT}/tv/`,
    // Secure address when the https shortcut has a certificate: the iPhone camera only works on https.
    parentUrl: process.env.PARENT_URL || (fs.existsSync(path.join(__dirname, '.cache', 'shortcut-cert.pem')) ? `https://${ip}/parent/` : `http://${ip}:${PORT}/parent/`)
  };
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, X-Cache');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res, status, obj) {
  if (res.headersSent) { res.end(); return; }
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(res.req && res.req.method === 'HEAD' ? undefined : body);
}

function sendError(res, status, message) {
  sendJson(res, status, { ok: false, error: message });
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Serve a file from disk with optional single byte-range (media elements ask for ranges).
async function sendFile(req, res, file, type, cacheControl, extraHeaders) {
  let st;
  try {
    st = await fsp.stat(file);
  } catch (e) {
    return sendError(res, 404, 'Not found');
  }
  if (!st.isFile()) return sendError(res, 404, 'Not found');

  const size = st.size;
  const headers = Object.assign({
    'Content-Type': type,
    'Cache-Control': cacheControl,
    'Accept-Ranges': 'bytes'
  }, extraHeaders || {});

  let start = 0;
  let end = size - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && size > 0 && (m[1] !== '' || m[2] !== '')) {
    if (m[1] === '') {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
    }
    if (start > end || start >= size) {
      headers['Content-Range'] = `bytes */${size}`;
      headers['Content-Type'] = 'application/json; charset=utf-8';
      res.writeHead(416, headers);
      return res.end(JSON.stringify({ ok: false, error: 'Range not satisfiable' }));
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_BODY) {
      req.resume();
      return reject(httpError(413, 'Body too large (limit 1 MB)'));
    }
    const chunks = [];
    let total = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      total += c.length;
      if (total > MAX_BODY) {
        done = true;
        chunks.length = 0;
        reject(httpError(413, 'Body too large (limit 1 MB)'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(httpError(400, 'Body is not valid JSON'));
      }
    });
    req.on('error', (e) => {
      if (done) return;
      done = true;
      reject(httpError(400, 'Could not read body'));
    });
  });
}

// ---------- static ----------

const HOME_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RunPlay prototype</title>
<style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;
background:#FFF8EC;color:#1F2140;font-family:"Arial Rounded MT Bold","Trebuchet MS",Arial,sans-serif}
h1{font-size:48px;margin:0 0 32px}
a{display:block;margin:16px;padding:32px 64px;border-radius:32px;font-size:48px;text-decoration:none;color:#fff;background:#6C4DF6}
a.p{background:#FF6B6B}
</style></head><body>
<h1>RunPlay</h1>
<a href="/tv/">TV screen</a>
<a class="p" href="/parent/">Parent phone</a>
</body></html>
`;

async function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch (e) {
    return sendError(res, 400, 'Bad URL encoding');
  }
  if (decoded.indexOf('\0') !== -1 || decoded.indexOf('\\') !== -1) return sendError(res, 400, 'Bad path');

  const parts = decoded.split('/'); // ['', 'tv', 'game.js']
  const mount = parts[1];
  const base = Object.prototype.hasOwnProperty.call(STATIC_ROOTS, mount) ? STATIC_ROOTS[mount] : null;
  if (!base) return sendError(res, 404, 'Not found');

  if (parts.length === 2) { // "/tv" -> "/tv/" so relative links work
    res.writeHead(302, { Location: `/${mount}/`, 'Cache-Control': 'no-store' });
    return res.end();
  }

  const rel = parts.slice(2);
  // Path-traversal protection: no dot-dot / dot-file segments, and the resolved path must stay inside the mount.
  for (const seg of rel) {
    if (seg === '..' || seg === '.' || (seg.length > 0 && seg[0] === '.')) return sendError(res, 403, 'Forbidden');
  }
  let file = path.resolve(base, rel.join('/'));
  if (file !== base && !file.startsWith(base + path.sep)) return sendError(res, 403, 'Forbidden');

  if (decoded.endsWith('/')) {
    file = path.join(file, 'index.html');
  } else {
    let st = null;
    try { st = await fsp.stat(file); } catch (e) { /* 404 below */ }
    if (st && st.isDirectory()) {
      res.writeHead(302, { Location: pathname + '/', 'Cache-Control': 'no-store' });
      return res.end();
    }
  }

  // Refuse symlinks that point outside the mount.
  try {
    const real = await fsp.realpath(file);
    const realBase = await fsp.realpath(base);
    if (real !== realBase && !real.startsWith(realBase + path.sep)) return sendError(res, 403, 'Forbidden');
  } catch (e) {
    return sendError(res, 404, 'Not found');
  }

  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  const cache = type.startsWith('audio/') ? AUDIO_CACHE : 'no-store';
  return sendFile(req, res, file, type, cache);
}

// ---------- SSE relay ----------

const clients = { tv: new Set(), parent: new Set() };
const last = { run: null, status: null };

function writeEvent(res, msg) {
  try {
    res.write(`data: ${JSON.stringify(msg)}\n\n`);
    return true;
  } catch (e) {
    return false;
  }
}

function deliver(to, msg) {
  const roles = to === 'all' ? ['tv', 'parent'] : [to];
  let n = 0;
  for (const role of roles) {
    for (const res of clients[role]) {
      if (writeEvent(res, msg)) n++;
    }
  }
  return n;
}

function broadcastPresence() {
  deliver('all', { type: 'presence', tv: clients.tv.size, parent: clients.parent.size });
}

function handleEvents(req, res, url) {
  const role = url.searchParams.get('role');
  if (role !== 'tv' && role !== 'parent') return sendError(res, 400, 'role must be "tv" or "parent"');

  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);
  req.socket.setKeepAlive(true);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 2000\n: connected\n\n');

  clients[role].add(res);
  broadcastPresence();
  if (role === 'parent' && last.status) writeEvent(res, last.status);

  let closed = false;
  const onClose = () => {
    if (closed) return;
    closed = true;
    clients[role].delete(res);
    broadcastPresence();
  };
  req.on('close', onClose);
  res.on('close', onClose);
  res.on('error', onClose);
}

setInterval(() => {
  for (const role of ['tv', 'parent']) {
    for (const res of clients[role]) {
      try { res.write(': ping\n\n'); } catch (e) { /* closed; the close handler cleans up */ }
    }
  }
}, 15000).unref();

async function handleSend(req, res) {
  const body = await readJsonBody(req);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw httpError(400, 'Body must be a JSON object');
  const to = body.to;
  if (to !== 'tv' && to !== 'parent' && to !== 'all') throw httpError(400, '"to" must be "tv", "parent" or "all"');
  const msg = body.msg;
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) throw httpError(400, '"msg" must be a JSON object');
  if (msg.type === 'run') last.run = msg;
  if (msg.type === 'status') last.status = msg;
  sendJson(res, 200, { ok: true, delivered: deliver(to, msg) });
}

// ---------- speech ----------

const inFlight = new Map(); // sha1 -> Promise<mp3 path>

function run(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 30000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.message = `${path.basename(bin)} failed: ${String(stderr || err.message).trim().slice(0, 300)}`;
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

// AIFF -> mono mp3 64k. ffmpeg per the contract; if ffmpeg cannot run on this Mac
// (missing binary or broken Homebrew libraries) fall back to lame with the same settings.
async function encodeMp3(aiff, out) {
  if (!ffmpegBroken) {
    try {
      await run(FFMPEG_BIN, ['-y', '-hide_banner', '-loglevel', 'error', '-i', aiff,
        '-vn', '-ac', '1', '-b:a', '64k', '-f', 'mp3', out]);
      return;
    } catch (e) {
      ffmpegBroken = true;
      console.error('[say] ffmpeg is not usable, falling back to lame from now on.');
      console.error('[say] ' + e.message.split('\n')[0]);
    }
  }
  await run(LAME_BIN, ['--quiet', '-m', 'm', '-b', '64', aiff, out]);
}

async function synthesize(key, lang, text, mp3) {
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  const tag = `${key}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  const txt = path.join(CACHE_DIR, `${tag}.txt`);
  const aiff = path.join(CACHE_DIR, `${tag}.aiff`);
  const tmp = path.join(CACHE_DIR, `${tag}.tmp`);
  try {
    // Text goes in through a file, so it can never be read as a command-line option.
    await fsp.writeFile(txt, text, 'utf8');
    await run(SAY_BIN, ['-v', VOICES[lang], '-r', SAY_RATE, '-o', aiff, '-f', txt]);
    await encodeMp3(aiff, tmp);
    const st = await fsp.stat(tmp);
    if (st.size === 0) throw new Error('ffmpeg produced an empty file');
    await fsp.rename(tmp, mp3); // atomic: readers never see a half-written mp3
  } finally {
    for (const f of [txt, aiff, tmp]) fsp.rm(f, { force: true }).catch(() => {});
  }
  return mp3;
}

// Returns { file, cached }. Concurrent calls for the same phrase share one promise.
async function sayFile(lang, text) {
  const key = crypto.createHash('sha1').update(`${lang}|${VOICES[lang]}|${SAY_RATE}|${text}`).digest('hex');
  const mp3 = path.join(CACHE_DIR, `${key}.mp3`);
  let p = inFlight.get(key);
  if (p) return { file: await p, cached: false };
  try {
    const st = await fsp.stat(mp3);
    if (st.isFile() && st.size > 0) return { file: mp3, cached: true };
  } catch (e) { /* not cached yet */ }
  p = inFlight.get(key); // another request may have started while we were checking the disk
  if (!p) {
    p = synthesize(key, lang, text, mp3);
    inFlight.set(key, p);
    const clear = () => { if (inFlight.get(key) === p) inFlight.delete(key); };
    p.then(clear, clear);
  }
  return { file: await p, cached: false };
}

async function handleSay(req, res, url) {
  const lang = url.searchParams.get('lang') || 'en';
  if (!Object.prototype.hasOwnProperty.call(VOICES, lang)) throw httpError(400, 'lang must be "en" or "es"');
  let text = (url.searchParams.get('text') || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) throw httpError(400, 'text is required');
  text = Array.from(text).slice(0, MAX_SAY_CHARS).join('').trim();
  let out;
  try {
    out = await sayFile(lang, text);
  } catch (e) {
    console.error('[say]', e.message);
    throw httpError(500, 'Speech generation failed: ' + e.message);
  }
  await sendFile(req, res, out.file, 'audio/mpeg', AUDIO_CACHE, { 'X-Cache': out.cached ? 'HIT' : 'MISS' });
}

// ---------- run recordings (logs uploaded by the TV page; see CONTRACT.md) ----------

// POST /api/recordings?id=<id>&kind=log&ext=json  -> streams the raw body to recordings/<id>.json
function handleRecordingUpload(req, res, url) {
  const id = url.searchParams.get('id') || '';
  const kind = url.searchParams.get('kind') || 'log';
  const ext = url.searchParams.get('ext') || 'json';
  if (!REC_ID_RE.test(id)) throw httpError(400, 'id must match [A-Za-z0-9_-]{6,64}');
  if (kind !== 'log' || ext !== 'json') throw httpError(400, 'only kind=log with ext=json is supported');
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_LOG_BODY) throw httpError(413, 'Recording log is too large (20 MB max)');

  return new Promise((resolve, reject) => {
    fs.mkdirSync(REC_DIR, { recursive: true });
    const tmp = path.join(REC_DIR, `.${id}.${crypto.randomBytes(4).toString('hex')}.tmp`);
    const out = fs.createWriteStream(tmp);
    let total = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      req.unpipe(out);
      out.destroy();
      fsp.rm(tmp, { force: true }).catch(() => {});
      reject(err);
    };
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_LOG_BODY) fail(httpError(413, 'Recording log is too large (20 MB max)'));
    });
    req.on('error', () => fail(httpError(400, 'Upload was interrupted')));
    req.on('aborted', () => fail(httpError(400, 'Upload was interrupted')));
    out.on('error', (e) => fail(httpError(500, 'Could not save the recording: ' + e.message)));
    out.on('finish', () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        fsp.rm(tmp, { force: true }).catch(() => {});
        return reject(httpError(400, 'Empty body'));
      }
      fsp.rename(tmp, path.join(REC_DIR, `${id}.json`)).then(() => {
        recMetaCache.delete(id);
        console.log(`[rec] saved ${id}.json (${total} bytes)`);
        sendJson(res, 200, { ok: true, id, bytes: total, file: `/recordings/${id}.json` });
        resolve();
      }, (e) => reject(httpError(500, 'Could not save the recording: ' + e.message)));
    });
    req.pipe(out);
  });
}

const recMetaCache = new Map(); // id -> { key: 'mtime:size', meta }

async function recordingMeta(id, file, st) {
  const key = `${st.mtimeMs}:${st.size}`;
  const hit = recMetaCache.get(id);
  if (hit && hit.key === key) return hit.meta;
  const meta = { id, file: `/recordings/${id}.json`, bytes: st.size, time: Math.round(st.mtimeMs), title: '', env: '', durationMs: 0, frames: 0, build: '', endedBy: '', ok: false };
  try {
    const log = JSON.parse(await fsp.readFile(file, 'utf8'));
    const recipe = (log && log.recipe) || {};
    meta.title = String(recipe.title || '').slice(0, 80);
    meta.env = String(recipe.env || '').slice(0, 40);
    meta.durationMs = Number(recipe.durationMs) || 0;
    meta.frames = Number(log && log.frames && log.frames.n) || 0;
    meta.build = String((log && log.build) || '').slice(0, 20);
    meta.endedBy = String((log && log.endedBy) || '').slice(0, 20);
    if (Number(log && log.startedAt) > 0) meta.time = Number(log.startedAt);
    else if (Number(log && log.recStartedAt) > 0) meta.time = Number(log.recStartedAt);
    meta.ok = true;
  } catch (e) { /* unreadable log: still listed, marked ok:false */ }
  recMetaCache.set(id, { key, meta });
  return meta;
}

// GET /api/recordings -> { ok, recordings: [ { id, file, bytes, time, title, env, durationMs, frames, build, endedBy, ok } ] } newest first
async function handleRecordingList(res) {
  let names = [];
  try { names = await fsp.readdir(REC_DIR); } catch (e) { names = []; }
  const list = [];
  for (const name of names) {
    const m = REC_FILE_RE.exec(name);
    if (!m) continue;
    const file = path.join(REC_DIR, name);
    let st;
    try { st = await fsp.stat(file); } catch (e) { continue; }
    if (!st.isFile()) continue;
    list.push(await recordingMeta(m[1], file, st));
  }
  list.sort((a, b) => b.time - a.time);
  sendJson(res, 200, { ok: true, recordings: list });
}

// GET /recordings/<id>.json
async function serveRecording(req, res, rawPath) {
  const name = rawPath.slice('/recordings/'.length);
  if (!REC_FILE_RE.test(name)) return sendError(res, 404, 'Not found');
  const file = path.join(REC_DIR, name);
  try {
    const st = await fsp.lstat(file);
    if (!st.isFile()) return sendError(res, 404, 'Not found');
  } catch (e) {
    return sendError(res, 404, 'Not found');
  }
  return sendFile(req, res, file, 'application/json; charset=utf-8', 'no-store');
}

// ---------- router ----------

async function route(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Content-Length': 0 });
    return res.end();
  }

  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    return sendError(res, 400, 'Bad URL');
  }
  // new URL() collapses "/../" segments; look at the raw path too so traversal attempts are refused, not rewritten.
  const rawPath = req.url.split('?')[0];
  const pathname = url.pathname;
  const isGet = req.method === 'GET' || req.method === 'HEAD';

  if (pathname.startsWith('/api/')) {
    if (pathname === '/api/info') {
      if (!isGet) return sendError(res, 405, 'Use GET');
      return sendJson(res, 200, info());
    }
    if (pathname === '/api/events') {
      if (req.method !== 'GET') return sendError(res, 405, 'Use GET');
      return handleEvents(req, res, url);
    }
    if (pathname === '/api/send') {
      if (req.method !== 'POST') return sendError(res, 405, 'Use POST');
      return handleSend(req, res);
    }
    if (pathname === '/api/say') {
      if (!isGet) return sendError(res, 405, 'Use GET');
      return handleSay(req, res, url);
    }
    if (pathname === '/api/recordings') {
      if (req.method === 'POST') return handleRecordingUpload(req, res, url);
      if (!isGet) return sendError(res, 405, 'Use GET or POST');
      return handleRecordingList(res);
    }
    return sendError(res, 404, 'Unknown API endpoint');
  }

  if (!isGet) return sendError(res, 405, 'Method not allowed');

  if (/(^|\/)(\.\.|%2e%2e|\.%2e|%2e\.)(\/|$)/i.test(rawPath) || /%2f|%5c|%00/i.test(rawPath)) {
    return sendError(res, 403, 'Forbidden');
  }

  if (pathname === '/' || pathname === '/index.html') {
    const body = Buffer.from(HOME_PAGE);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store'
    });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  if (pathname === '/favicon.ico') {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (rawPath.startsWith('/recordings/')) return serveRecording(req, res, rawPath);
  return serveStatic(req, res, rawPath);
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    const status = e && e.status ? e.status : 500;
    if (status === 500) console.error('[error]', req.method, req.url, e && e.message);
    if (res.headersSent) return res.destroy();
    if (status === 413) res.setHeader('Connection', 'close');
    sendError(res, status, (e && e.message) || 'Server error');
  });
});

server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{"ok":false,"error":"Bad request"}');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Try: PORT=8081 node server.js`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const i = info();
  const line = '='.repeat(60);
  console.log(line);
  console.log('  RunPlay prototype server is running');
  console.log('');
  console.log(`  On the TV browser open:   ${i.tvUrl}`);
  console.log(`  On the phone open:        ${i.parentUrl}`);
  console.log('');
  console.log(`  (this Mac: http://localhost:${PORT}/ )`);
  console.log(`  ffmpeg: ${FFMPEG_BIN}`);
  console.log(line);
});
