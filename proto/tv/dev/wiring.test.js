// Drives the browser wiring of tv/game.js with fake DOM / Audio / XHR objects (no browser, no server).
//   node proto/tv/dev/wiring.test.js
// First the <audio> fallback path (no AudioContext in the page), with a fake element that only becomes
// 'playing' after a start-up latency; then the Web Audio path with a fake AudioContext.
'use strict';
var assert = require('assert');
var path = require('path');

// ------------------------------------------------------------------ fake clock + timers
var now = 1000000;
Date.now = function () { return now; };
var timers = [];
global.setTimeout = function (fn, ms) { var t = { fn: fn, at: now + (ms || 0), dead: false }; timers.push(t); return t; };
global.clearTimeout = function (t) { if (t) { t.dead = true; } };
function runTimers() {
  for (var i = 0; i < timers.length; i++) {
    var t = timers[i];
    if (!t.dead && t.at <= now) { t.dead = true; t.fn(); }
  }
  if (timers.length > 4000) { timers = timers.filter(function (x) { return !x.dead; }); }
}

// ------------------------------------------------------------------ fake audio
var policy = 'deny';            // deny | allow | broken
var latencyMs = 0;              // play() -> 'playing'
var loadMs = 120;               // load() -> canplaythrough
var els = [];                   // every Audio ever created
var alog = [];                  // { id, type: src|load|play|playing|pause|ended, at, src, volume }
function clipLen(src) { return /text=OK$/.test(src) ? 300 : (/text=(Three|Two|One|Go!|Go%21)$/.test(src) ? 500 : 1800); }
function FakeAudio() { this.id = els.length; this._src = ''; this._gen = 0; this.paused = true; this.volume = 1; this._rej = null; els.push(this); }
Object.defineProperty(FakeAudio.prototype, 'src', {
  get: function () { return this._src; },
  set: function (v) { this._src = v; this._gen++; this.paused = true; this._rej = null; alog.push({ id: this.id, type: 'src', at: now, src: v }); }
});
FakeAudio.prototype.load = function () {
  var self = this, g = this._gen;
  alog.push({ id: this.id, type: 'load', at: now, src: this._src });
  setTimeout(function () { if (g === self._gen && self.oncanplaythrough) { self.oncanplaythrough(); } }, loadMs);
};
FakeAudio.prototype.pause = function () {
  if (this.paused) { return; }
  this.paused = true;
  alog.push({ id: this.id, type: 'pause', at: now, src: this._src });
  if (this._rej) { var r = this._rej; this._rej = null; r({ name: 'AbortError', message: 'interrupted by pause()' }); }
};
FakeAudio.prototype.play = function () {
  var self = this, g = this._gen;
  alog.push({ id: this.id, type: 'play', at: now, src: this._src, volume: this.volume });
  if (policy === 'broken') { return Promise.reject({ name: 'NotSupportedError', message: 'no decoder' }); }
  if (policy !== 'allow') { return Promise.reject({ name: 'NotAllowedError', message: 'needs a key press' }); }
  self.paused = false;
  self._playTok = (self._playTok || 0) + 1;
  var tok = self._playTok;
  return new Promise(function (resolve, reject) {
    self._rej = reject;
    setTimeout(function () {
      if (g !== self._gen || self.paused || tok !== self._playTok) { return; }
      self._rej = null;
      alog.push({ id: self.id, type: 'playing', at: now, src: self._src, volume: self.volume });
      resolve();
      if (self.onplaying) { self.onplaying(); }
      setTimeout(function () {
        if (g !== self._gen || self.paused || tok !== self._playTok) { return; }
        self.paused = true;
        alog.push({ id: self.id, type: 'ended', at: now, src: self._src });
        if (self.onended) { self.onended(); }
      }, clipLen(self._src));
    }, latencyMs);
  });
};
global.Audio = FakeAudio;
function logOf(type, from) { return alog.filter(function (e) { return e.type === type && e.at >= (from || 0); }); }
function word(src) { return decodeURIComponent(String(src).split('text=')[1] || ''); }

// ------------------------------------------------------------------ fake AudioContext
var stepHooks = [];
var ctxs = [];
var walog = [];                 // { type: 'heard'|'ended'|'stopped', url, wall }
var decodeMs = 40, decodeNow = 0, decodeMax = 0, decodeCalls = 0;
var ctxOutLat = 0.05;
function FakeCtx() {
  var self = this;
  this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 48000; this.baseLatency = 0.01; this.outputLatency = ctxOutLat;
  this.destination = {}; this.sources = []; this.onstatechange = null; this.resumeCalls = 0;
  ctxs.push(this);
  stepHooks.push(function () {
    if (self.state !== 'running') { return; }
    self.currentTime += STEP / 1000;
    self.sources.slice().forEach(function (s) {
      if (s.over || s.when === null) { return; }
      if (s.loop) {                             // a looping source only ends when stopped
        if (s.stopAt !== null && self.currentTime >= s.stopAt - 1e-9) { s.over = true; walog.push({ type: 'ended', url: s.buffer.url, wall: now }); }
        return;
      }
      if (!s.heard && self.currentTime >= s.when - 1e-9) { s.heard = true; walog.push({ type: 'heard', url: s.buffer.url, wall: now + self.outputLatency * 1000 }); }
      var end = s.when + s.buffer.duration;
      if (s.stopAt !== null && s.stopAt < end) { end = s.stopAt; }
      if (self.currentTime >= end - 1e-9) {
        s.over = true;
        walog.push({ type: 'ended', url: s.buffer.url, wall: now });
        if (s.onended) { s.onended(); }
      }
    });
  });
}
FakeCtx.prototype._set = function (st) { if (this.state !== st) { this.state = st; if (this.onstatechange) { this.onstatechange(); } } };
FakeCtx.prototype.resume = function () { var self = this; this.resumeCalls++; return new Promise(function (r) { setTimeout(function () { self._set('running'); r(); }, 0); }); };
FakeCtx.prototype.suspend = function () { this._set('suspended'); return Promise.resolve(); };
FakeCtx.prototype.decodeAudioData = function (buf, ok, err) {
  decodeCalls++; decodeNow++; if (decodeNow > decodeMax) { decodeMax = decodeNow; }
  return new Promise(function (resolve, reject) {
    setTimeout(function () {
      decodeNow--;
      if (/text=five$/.test(buf.url)) { var e = { name: 'EncodingError', message: 'bad data' }; err(e); reject(e); return; }
      var b = { duration: clipLen(buf.url) / 1000, url: buf.url };
      ok(b); resolve(b);                       // both forms answer, like a modern browser
    }, decodeMs);
  });
};
var gains = [];                 // every gain node: { log: [{ at, v, tau }] }
FakeCtx.prototype.createGain = function () {
  var ctx = this;
  var node = { log: [], connect: function () {}, disconnect: function () { node.gone = true; }, gain: {
    value: 1,
    cancelScheduledValues: function () {},
    setTargetAtTime: function (v, at, tau) { node.log.push({ v: v, at: at, tau: tau, wall: now }); node.gain.value = v; }
  } };
  node.ctx = ctx;
  gains.push(node);
  return node;
};
FakeCtx.prototype.createBuffer = function (ch, len, sr) {
  var data = new Float32Array(len);
  return { music: true, url: 'music', duration: len / sr, length: len, sampleRate: sr, getChannelData: function () { return data; }, copyToChannel: function (d) { data.set(d); } };
};
FakeCtx.prototype.createBufferSource = function () {
  var ctx = this;
  var s = { buffer: null, when: null, stopAt: null, over: false, heard: false, onended: null, bornAt: now,
    connect: function () {}, disconnect: function () {},
    start: function (when) { s.when = Math.max(when || 0, ctx.currentTime); },
    stop: function (when) {
      if (s.over) { return; }
      if (when && when > ctx.currentTime) { s.stopAt = when; return; }
      s.over = true; walog.push({ type: 'stopped', url: s.buffer.url, wall: now });
      if (s.onended) { s.onended(); }
    } };
  ctx.sources.push(s);
  return s;
};

// ------------------------------------------------------------------ fake network
var infos = [];              // runinfo messages for parent pages
var infoThrows = false;
var uploads = [];            // run logs posted to /api/recordings
var uploadStatus = 200;
var sent = [];               // status messages posted to /api/send
var warmUrls = [];
var warmHold = [];           // pending warm requests when holdWarm is on
var holdWarm = false;
function FakeXHR() {}
FakeXHR.prototype.open = function (m, url) { this.method = m; this.url = url; };
FakeXHR.prototype.setRequestHeader = function () {};
FakeXHR.prototype.send = function (body) {
  var x = this;
  if (x.url === '/api/send') {
    var m = JSON.parse(body);
    if (m.msg.type === 'runinfo') { infos.push(m); if (infoThrows) { throw new Error('send failed'); } return; }
    sent.push(m.msg); return;
  }
  if (x.url.indexOf('/api/recordings') === 0) {
    uploads.push({ url: x.url, body: body });
    x.readyState = 4; x.status = uploadStatus;
    setTimeout(function () { if (x.onreadystatechange) { x.onreadystatechange(); } }, 5);
    return;
  }
  if (x.url === '/api/info') { return; }
  warmUrls.push(x.url);
  if (x.responseType === 'arraybuffer') { x.response = { url: x.url }; }
  function done() { x.readyState = 4; x.status = 200; if (x.onreadystatechange) { x.onreadystatechange(); } }
  if (holdWarm) { warmHold.push(done); } else { setTimeout(done, 5); }
};
global.XMLHttpRequest = FakeXHR;

var es = null;
global.EventSource = function () { es = this; };

// ------------------------------------------------------------------ fake page
var calls = { idle: [], ready: [], play: [], results: [] };
var badgeDraws = 0, panelDraws = 0, prepDraws = 0, reloads = 0;
function nop() {}
var fakeCtx = {
  save: nop, restore: nop, setTransform: nop, fillRect: nop, beginPath: nop, moveTo: nop, lineTo: nop,
  quadraticCurveTo: nop, closePath: nop, fill: nop, stroke: nop, arc: nop,
  fillText: function (t) {
    if (/Sound is off/.test(t)) { badgeDraws++; }
    if (/Getting ready/.test(t)) { panelDraws++; }
    if (/grown-up presses GO/.test(t)) { prepDraws++; }
  }
};
var canvas = { width: 1920, height: 1080, getContext: function () { return fakeCtx; } };
var listeners = {};
var frameFn = null;
global.document = {
  readyState: 'complete', fullscreenElement: null, documentElement: {}, body: { appendChild: function () {} },
  getElementById: function (id) { return id === 'stage' ? canvas : null; },
  createElement: function () { return { style: {} }; },
  addEventListener: function (n, fn) { listeners[n] = fn; }
};
var qualityCalls = [];
var render = {
  init: function () {},
  drawIdle: function (o) { calls.idle.push(o); },
  drawReady: function (o) { calls.ready.push(o); if (calls.ready.length > 3000) { calls.ready.splice(0, 2000); } },
  drawPlay: function (f) { calls.play.push(f); if (calls.play.length > 3000) { calls.play.splice(0, 2000); } },
  drawResults: function (o) { calls.results.push(o); if (calls.results.length > 3000) { calls.results.splice(0, 2000); } },
  quality: function () { return { scale: 0.75, width: 1440, height: 810, desync: false, opaque: true }; },
  setQuality: function (o) { qualityCalls.push(o); return o.scale !== 0.75; },
  AVATARS: [{ id: 'kid' }, { id: 'robot' }, { id: 'hero' }],
  envIds: function () { return ['school', 'jungle', 'space']; }
};
global.window = {
  location: { search: '', protocol: 'http:', host: 'tv.test', reload: function () { reloads++; } },
  requestAnimationFrame: function (fn) { frameFn = fn; },
  RunPlayRender: render,
  RunPlayRecipe: require(path.join(__dirname, '..', '..', 'shared', 'recipe.js'))
};

var G = require('../game.js');
var app = G._app;

var STEP = 20;                               // one frame of fake time
function flush() { return new Promise(function (r) { setImmediate(r); }); }
async function advance(ms) {
  var steps = Math.ceil(ms / STEP);
  for (var i = 0; i < steps; i++) {
    now += STEP;
    runTimers();
    for (var h = 0; h < stepHooks.length; h++) { stepHooks[h](); }
    var f = frameFn; if (f) { f(); }
    await flush();
  }
}
async function until(fn, maxMs) {
  var left = maxMs || 20000;
  while (!fn() && left > 0) { await advance(STEP); left -= STEP; }
  assert.ok(fn(), 'condition not reached in time: ' + fn);
}
function key(code) { listeners.keydown({ keyCode: code, preventDefault: function () {} }); }
function msg(m) { es.onmessage({ data: JSON.stringify(m) }); }
function lastStatus() { return sent[sent.length - 1]; }
function last(a) { return a[a.length - 1]; }
function ok(name) { console.log('ok   - ' + name); }

// call-outs every 5.5 s, hit 3 s later; #2 and #4 are two-language call-outs
function recipe() {
  function mv(t, text, both) {
    var say = [{ lang: 'en', text: text }];
    if (both) { say.push({ lang: 'es', text: text + ' es' }); }
    return { t: t, hitT: t + 3000, type: 'move', target: 'all', banner: { top: 'PIP SAYS', main: text, sub: '' },
      say: say, funnyOops: [], move: 'jump', trick: false };
  }
  return { v: 1, id: 'r-9', title: 'Test Run', env: 'school', durationMs: 40000,
    players: [{ id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', mode: 'play', lang: 'en', level: 2, lessons: [] }],
    events: [mv(4000, 'one'), mv(9500, 'two', true), mv(15000, 'three'), mv(20500, 'four', true), mv(26000, 'five'), mv(31500, 'six')] };
}
async function toIdle() {
  if (app.state === 'ready' || app.state === 'playing' || app.state === 'paused') { key(10009); await advance(100); }
  if (app.state === 'results') { key(13); await advance(100); }
  assert.strictEqual(app.state, 'idle');
}

(async function () {
  // ---- boot: idle, locked, status carries the audio block and the picture quality
  await advance(100);
  assert.strictEqual(app.state, 'idle');
  assert.strictEqual(last(calls.idle).needsTap, true);
  assert.strictEqual(lastStatus().state, 'idle');
  assert.strictEqual(lastStatus().audio.unlocked, false);
  assert.strictEqual(lastStatus().audio.build, G.AUDIO_BUILD);
  assert.strictEqual(lastStatus().audio.latency, 60);
  assert.strictEqual(lastStatus().audio.path, 'element');
  assert.strictEqual(lastStatus().audio.ctxState, 'none');
  assert.strictEqual(lastStatus().fullscreen, false);
  assert.strictEqual(lastStatus().quality, 0.75);
  ok('boot sends status with audio diagnostics and quality');

  // ---- key press while the browser refuses: stays locked, error reported, retried on every press
  policy = 'deny';
  key(13); await advance(100);
    assert.strictEqual(els.length, 1, 'ONE fallback element');
  assert.strictEqual(logOf('play').length, 1, 'it is started inside the key press');
  assert.strictEqual(lastStatus().audio.unlocked, false);
  assert.ok(/^unlock: NotAllowedError/.test(lastStatus().audio.lastError), lastStatus().audio.lastError);
  assert.strictEqual(last(calls.idle).needsTap, true);
  key(13); await advance(100);
  assert.strictEqual(app.state, 'ready', 'second Enter starts the demo even though sound is still locked');
  assert.strictEqual(lastStatus().audio.unlockTries, 2);
  assert.strictEqual(logOf('play').filter(function (e) { return /text=OK$/.test(e.src); }).length, 2, 'unlock retried on the next key press');
  ok('element path: refused unlock stays locked, reports the error, is retried on every key press');

  // ---- badge while locked in a run
  var b0 = badgeDraws;
  await advance(200);
  assert.ok(badgeDraws > b0, 'badge drawn while locked');
  await toIdle();

  // ---- warm-up: 4 at a time, loading panel with an eased bar, countdown held
  holdWarm = true; warmUrls.length = 0;
  msg({ type: 'run', recipe: recipe() });
  await advance(3000);
  assert.strictEqual(app.state, 'ready');
  assert.strictEqual(last(calls.ready).count, 3);
  assert.strictEqual(warmUrls.length, 4, '4 at a time');
  assert.deepStrictEqual(lastStatus().loading, { shown: true, pct: 0 });
  assert.ok(panelDraws > 0, 'loading panel drawn');
  var bd = badgeDraws, pd = panelDraws;
  await advance(100);
  assert.ok(badgeDraws > bd && panelDraws > pd, 'badge and panel on the same frames');
  holdWarm = false;
  while (warmHold.length) { warmHold.shift()(); }
  var seenPct = [], prevDisp = 0, guard = 0;
  while (app.loading && guard++ < 300) {
    await advance(STEP);
    assert.ok(app.load.disp >= prevDisp, 'bar never goes backwards');
    prevDisp = app.load.disp;
    seenPct.push(Math.round(prevDisp * 100));
  }
  assert.strictEqual(prevDisp, 1, 'bar full before the countdown');
  assert.ok(seenPct.filter(function (p) { return p > 0 && p < 100; }).length >= 3, 'eases, no jump');
  assert.ok(seenPct.filter(function (p) { return p === 100; }).length >= 3, 'full bar is held');
  assert.strictEqual(warmUrls.length, 12);
  assert.deepStrictEqual(warmUrls.slice(0, 4), ['Three', 'Two', 'One', 'Go!'].map(function (w) { return '/api/say?lang=en&text=' + encodeURIComponent(w); }));
  assert.ok(!('loading' in lastStatus()), 'loading leaves the status when the countdown starts');
  var panelTotal = panelDraws;
  ok('warm-up: 4 at a time, loading panel with eased bar, then the countdown');
  await toIdle();

  // ---- real unlock: all three elements play "OK" inside the key press, only one of them audibly
  policy = 'allow'; latencyMs = 0;
  var t0 = now;
  key(40); await advance(60);
  var okPlays = logOf('playing', t0).filter(function (e) { return /text=OK$/.test(e.src); });
  assert.strictEqual(okPlays.length, 1);
  assert.strictEqual(okPlays[0].volume, 1, 'an audible "OK"');
  assert.strictEqual(lastStatus().audio.unlocked, true);
  await advance(500);
  var playsBefore = logOf('play').length;
  key(39); await advance(60);
  assert.strictEqual(logOf('play').length, playsBefore, 'once every element is unlocked, key presses start nothing');
  ok('element path: real unlock inside the key press');

  // ---- a recorded run on a "slow TV": 500 ms from play() to sound
  latencyMs = 500; loadMs = 150;
  uploads.length = 0; infos.length = 0;
  msg({ type: 'presence', tv: 1, parent: 1 });
  assert.strictEqual(infos.length, 0, 'no runinfo while idle');
  var runFrom = now;
  var b1 = badgeDraws;
  msg({ type: 'run', recipe: recipe(), record: true });
  await advance(200);
  var recId = lastStatus().recId;
  assert.ok(G.isValidRecId(recId), 'status carries a valid recId: ' + recId);
  assert.strictEqual(infos.length, 1, 'runinfo at run start');
  assert.deepStrictEqual([infos[0].to, infos[0].msg.type, infos[0].msg.recipe.title, infos[0].msg.recId], ['parent', 'runinfo', 'Test Run', recId]);
  msg({ type: 'presence', tv: 1, parent: 2 });   // camera page opens mid-run
  assert.strictEqual(infos.length, 2, 'runinfo again when another parent connects');
  msg({ type: 'presence', tv: 1, parent: 1 });
  msg({ type: 'presence', tv: 2, parent: 1 });
  assert.strictEqual(infos.length, 2);
  await until(function () { return app.state === 'playing'; }, 8000);
  assert.strictEqual(badgeDraws, b1, 'no badge once unlocked');

  // pause while call-out 1 is called-but-not-yet-heard, then while call-out 2 is merely armed
  await until(function () { return app.tMs >= 4000 - 30; });            // play() for "one" went out 60 ms early; not heard yet
  var startedBefore = logOf('playing', runFrom).length;
  msg({ type: 'control', action: 'pause' });
  var pausedAt = now;
  await advance(3000);
  assert.strictEqual(app.state, 'paused');
  assert.strictEqual(logOf('playing', pausedAt).length, 0, 'nothing becomes audible while paused');
  assert.strictEqual(logOf('play', pausedAt + 1).length, 0, 'no play() while paused');
  assert.strictEqual(logOf('playing', runFrom).length, startedBefore);
  msg({ type: 'control', action: 'resume' });
  await until(function () { return app.tMs >= 9500 - 1200; });           // "two" is armed, not yet called
  var armed = alog.filter(function (e) { return e.type === 'src' && /text=two$/.test(e.src); });
  assert.strictEqual(armed.length, 1, '"two" is pre-armed');
  assert.strictEqual(logOf('play').filter(function (e) { return /text=two$/.test(e.src); }).length, 0, 'armed, not played yet');
  msg({ type: 'control', action: 'pause' });
  pausedAt = now;
  await advance(4000);
  assert.strictEqual(logOf('play', pausedAt + 1).length, 0, 'an armed clip never fires during a pause');
  assert.strictEqual(logOf('playing', pausedAt + 1).length, 0);
  msg({ type: 'control', action: 'resume' });
  msg({ type: 'judge', playerId: 'p1' });
  await until(function () { return app.state === 'results'; }, 60000);
  assert.strictEqual(uploads.length, 0, 'upload waits until the results screen is up');
  await advance(800);
  assert.strictEqual(uploads.length, 1, 'exactly one upload');
  assert.strictEqual(uploads[0].url, '/api/recordings?id=' + recId + '&kind=log&ext=json');
  var saved = JSON.parse(uploads[0].body);
  assert.strictEqual(saved.id, recId);
  assert.strictEqual(saved.build, G.AUDIO_BUILD);
  assert.strictEqual(saved.endedBy, 'finished');
  assert.deepStrictEqual(saved.quality, { scale: 0.75, width: 1440, height: 810, desync: false, opaque: true });
  assert.ok(saved.startedAt > 0 && saved.runStartMs > 3900);
  assert.ok(saved.frames.n > 1000 && saved.frames.at.length === saved.frames.n);
  assert.strictEqual(lastStatus().recSaved, true);
  var types = {};
  saved.events.forEach(function (e) { types[e.type] = (types[e.type] || 0) + 1; });
  ['state', 'warmStart', 'warmEnd', 'count', 'callout', 'clipArm', 'clipReady', 'clipPlayCall', 'clipStart', 'clipEnd', 'judge', 'control', 'msg', 'end'].forEach(function (t) {
    assert.ok(types[t] > 0, 'log has a "' + t + '" event: ' + JSON.stringify(types));
  });
  assert.strictEqual(types.count, 4);
  assert.strictEqual(types.callout, 6);
  ok('recorded run: one upload after results with arm / ready / playCall / start / end events');

  // ---- timing from the log: the voice lands on its moment once the latency has been measured
  function ev(type, k, i, j) {
    return saved.events.filter(function (e) { return e.type === type && (k === undefined || e.k === k) && (i === undefined || e.i === i) && (j === undefined || e.j === j); });
  }
  var lines = [];
  for (var s = 0; s < 4; s++) {
    var cAt = ev('count').filter(function (e) { return e.step === s; })[0].at;
    var cs = ev('clipStart', 'count', s, 0)[0];
    lines.push('count ' + s + ': ' + Math.round(cs.at - cAt) + ' ms (lat ' + cs.lat + ')');
    assert.ok(cs.at - cAt >= -60 && cs.at - cAt <= 700, 'countdown word ' + s + ' is spoken (fallback path: uncompensated): ' + (cs.at - cAt));
    assert.strictEqual(cs.src, '/api/say?lang=en&text=' + encodeURIComponent(['Three', 'Two', 'One', 'Go!'][s]), 'clipStart logs its own clip');
    assert.strictEqual(cs.slot, 0);
  }
  var hitTs = saved.recipe.events.map(function (e) { return saved.runStartMs + e.hitT; });
  for (var c = 0; c < 6; c++) {
    var co = ev('callout').filter(function (e) { return e.i === c; })[0];
    var sched = co.at - (co.tMs - co.t);
    var st = ev('clipStart', 'callout', c, 0)[0];
    var arm = ev('clipArm', 'callout', c, 0)[0];
    var call = ev('clipPlayCall', 'callout', c, 0)[0];
    lines.push('call-out ' + (c + 1) + ': voice ' + Math.round(st.at - sched) + ' ms from its moment, armed ' + Math.round(sched - arm.at) + ' ms before, play() ' + Math.round(sched - call.at) + ' ms before (late field ' + st.late + ')');
    if (c === 0 || c === 1) { continue; }       // these two were interrupted by the pauses above
    assert.ok(Math.abs(st.at - sched) <= 60, 'call-out ' + (c + 1) + ' voice within 60 ms of its moment: ' + (st.at - sched));
    assert.ok(Math.abs(st.late) <= 60, 'late field agrees: ' + st.late);
    assert.ok(sched - arm.at >= 800, 'armed well before: ' + (sched - arm.at));
    assert.ok(call.ready === true, 'loaded before play()');
    assert.ok(sched - call.at >= 400 && sched - call.at <= 560, 'play() goes out early by the latency: ' + (sched - call.at));
    assert.ok(st.lat >= 480 && st.lat <= 540, 'latency measured: ' + st.lat);
  }
  // no src / load on a call-out frame, a pose start or a hitT
  var busy = [];
  ev('callout').forEach(function (e) { busy.push(e.at); });
  hitTs.forEach(function (h) { busy.push(h); busy.push(h - 400); });      // jump: pose starts 400 ms before hitT
  ev('clipArm', 'callout').forEach(function (a) {
    busy.forEach(function (bAt) { assert.ok(Math.abs(a.at - bAt) >= 140, 'clip armed in a quiet moment (' + a.at + ' vs ' + bAt + ')'); });
  });
  // two-language call-out: second clip armed on another element while the first plays, then played
  var a0 = ev('clipArm', 'callout', 3, 0)[0], a1 = ev('clipArm', 'callout', 3, 1)[0];
  var s0 = ev('clipStart', 'callout', 3, 0)[0], e0 = ev('clipEnd', 'callout', 3, 0)[0], s1 = ev('clipStart', 'callout', 3, 1)[0];
  assert.ok(a1 && s1, 'second-language clip armed and played');
  assert.strictEqual(a1.slot, a0.slot, 'on the same single element');
  assert.ok(a1.at >= e0.at, 'loaded only after the first clip ended: never two at once');
  assert.ok(s1.at >= e0.at && s1.at - e0.at <= 700, 'starts soon after the first ends');
  assert.strictEqual(ev('clipFail').length, 0);
  assert.ok(lastStatus().audio.latency >= 480 && lastStatus().audio.latency <= 540, 'status shows the running latency: ' + lastStatus().audio.latency);
  assert.strictEqual(lastStatus().audio.callouts, 6);
  assert.ok(lastStatus().audio.armedInTime >= 5, 'armedInTime ' + lastStatus().audio.armedInTime);
  assert.strictEqual(saved.audioPath, 'element');
  var plays = logOf('play', runFrom).filter(function (e) { return !/text=OK$/.test(e.src); });
  assert.ok(plays.length >= 10 && plays.every(function (e) { return e.volume === 1; }), 'every clip is played at full volume');
  lines.forEach(function (l) { console.log('       ' + l); });
  ok('element path: call-outs land within 60 ms after the first two; one element, one clip at a time');

  // ---- stop during the countdown silences Pip and cancels armed clips; a failed upload is reported
  await toIdle();
  uploadStatus = 500;
  msg({ type: 'run', recipe: recipe(), record: true });
  await until(function () { return logOf('playing').some(function (e) { return e.at > now - 100 && /text=Three$/.test(e.src); }); }, 6000);
  var stopAt = now;
  key(10009); await advance(60);
  assert.strictEqual(app.state, 'idle');
  assert.ok(els.every(function (e) { return e.paused; }), 'every element is silent after stop');
  await advance(3000);
  assert.strictEqual(logOf('play', stopAt + 1).length, 0, 'no armed countdown word fires after stop');
  assert.strictEqual(logOf('src', stopAt + 1).length, 0);
  assert.strictEqual(uploads.length, 2, 'stop during the countdown still uploads');
  assert.strictEqual(JSON.parse(uploads[1].body).endedBy, 'stopped');
  assert.strictEqual(lastStatus().recSaved, false);
  assert.ok(/500/.test(lastStatus().recError));
  uploadStatus = 200;
  ok('stop during the countdown silences and cancels everything; failed upload is reported');

  // ---- a new run replaces a running one: old armed clips never play
  msg({ type: 'run', recipe: recipe() });
  await until(function () { return app.state === 'playing' && app.tMs >= 9500 - 1000; }, 20000);
  var swapAt = now;
  var r2 = recipe(); r2.events.forEach(function (e) { e.say[0].text = 'new ' + e.say[0].text; });
  infoThrows = true;                           // a failing runinfo send must not stop the run from starting
  msg({ type: 'run', recipe: r2 });
  infoThrows = false;
  assert.strictEqual(app.state, 'ready', 'run started although the runinfo send threw');
  assert.ok(!('recId' in lastStatus()), 'no recId when record is off');
  await until(function () { return app.state === 'playing' && app.tMs >= 5000; }, 20000);
  var stale = logOf('playing', swapAt + 1).filter(function (e) { return /text=(two|three)/.test(e.src) && !/new/.test(e.src); });
  assert.strictEqual(stale.length, 0, 'clips of the replaced run never play');
  assert.ok(logOf('playing', swapAt).some(function (e) { return /text=new%20one$/.test(e.src); }), 'the new run speaks');
  ok('a new run cancels the old run\'s armed clips');

  // ---- NotAllowedError mid-run relocks, shows the badge; the next key press retries
  policy = 'deny';
  await until(function () { return lastStatus().audio.unlocked === false; }, 12000);
  assert.ok(/^NotAllowedError/.test(lastStatus().audio.lastError));
  var b2 = badgeDraws;
  await advance(200);
  assert.ok(badgeDraws > b2, 'badge back');
  policy = 'allow';
  key(32); key(32); await advance(700);         // (space twice: pause + resume) - any key press retries the unlock
  assert.strictEqual(lastStatus().audio.unlocked, true);
  ok('NotAllowedError mid-run relocks and shows the badge; a key press unlocks again');

  // ---- fresh-element fallback: unlocked, but the pooled elements fail every clip
  await toIdle();
  var count0 = els.length;
  policy = 'broken';
  msg({ type: 'run', recipe: recipe() });
  await until(function () { return app.state === 'playing' && app.tMs >= 15000 + 800; }, 40000);
  assert.strictEqual(lastStatus().audio.unlocked, true, 'NotSupportedError does not relock');
  assert.strictEqual(els.length, count0, 'still only the pooled elements after three failed call-outs');
  policy = 'allow';
  await until(function () { return app.tMs >= 20500 + 800; }, 20000);
  assert.strictEqual(lastStatus().audio.mode, 'fresh');
  assert.ok(/^switched to fresh after: NotSupportedError/.test(lastStatus().audio.lastError) || lastStatus().audio.lastError === '', lastStatus().audio.lastError);
  assert.ok(els.length > count0, 'new Audio elements for the clips');
  assert.ok(logOf('playing').some(function (e) { return e.id >= count0 && /text=four$/.test(e.src); }), 'call-out 4 plays on a fresh element');
  assert.strictEqual(app.errorCount, 0);
  ok('falls back to a fresh Audio per clip after 3 failed call-outs; nothing throws into the frame loop');

  // ---- quality message from the Mac
  await toIdle();
  qualityCalls.length = 0; reloads = 0;
  msg({ type: 'quality', scale: 0.75, desync: false });
  assert.deepStrictEqual(qualityCalls[0], { scale: 0.75, desync: false, save: true });
  assert.strictEqual(reloads, 0, 'no reload when nothing changed');
  msg({ type: 'quality', scale: 0.5, desync: true });
  assert.deepStrictEqual(qualityCalls[1], { scale: 0.5, desync: true, save: true });
  assert.strictEqual(reloads, 1, 'reload when the renderer says the setting changed');
  var keep = render.setQuality;
  render.setQuality = function () { throw new Error('boom'); };
  msg({ type: 'quality', scale: 0.5 });
  delete render.setQuality;
  msg({ type: 'quality', scale: 0.5 });
  render.setQuality = keep;
  delete render.quality;
  await advance(100);
  assert.strictEqual(reloads, 1, 'a throwing or missing setQuality never reloads or breaks the page');
  assert.strictEqual(app.state, 'idle');
  msg({ type: 'run', recipe: recipe(), record: true });
  await advance(200);
  assert.strictEqual(lastStatus().quality, null, 'a renderer without quality() reports null');
  await toIdle();
  await advance(800);
  assert.strictEqual(JSON.parse(last(uploads).body).quality, null);
  assert.strictEqual(panelDraws, panelTotal, 'quick warm-ups never showed the loading panel');
  ok('quality message: saved through the renderer, reload only on change, failures ignored');

  assert.strictEqual(gains.length, 0, 'element path (no AudioContext): no music at all');
  assert.strictEqual(lastStatus().audio.music.playing, false);
  // =================================================================== Web Audio path
  global.window.AudioContext = FakeCtx;
  msg({ type: 'music', on: false });            // the voice tests below run without music; it has its own section
  var A = G._audio;
  policy = 'allow'; latencyMs = 500; loadMs = 150;

  // ---- the context is resumed inside the key press; that is the unlock
  await toIdle();
  key(40); await advance(60);
  assert.strictEqual(ctxs.length, 1, 'one AudioContext');
  assert.strictEqual(ctxs[0].state, 'running');
  assert.strictEqual(lastStatus().audio.path, 'webaudio');
  assert.strictEqual(lastStatus().audio.ctxState, 'running');
  assert.strictEqual(lastStatus().audio.unlocked, true);
  var rc = ctxs[0].resumeCalls;
  key(39); await advance(60);
  assert.strictEqual(ctxs[0].resumeCalls, rc, 'a running context is left alone on later key presses');
  ok('web audio: the context is created and resumed inside the key press');

  // ---- recorded run: clips fetched as arraybuffers and decoded two at a time behind the loading bar
  uploads.length = 0; walog.length = 0; decodeCalls = 0; decodeMax = 0; decodeMs = 400;
  var fetchFrom = warmUrls.length;
  var elFrom = now;
  msg({ type: 'run', recipe: recipe(), record: true });
  await advance(100);
  assert.strictEqual(app.loading, true, 'the countdown waits for decoding');
  await advance(400);
  assert.ok(app.load.shown, 'loading panel is up while clips decode');
  var half = app.load.disp;
  assert.ok(half > 0.2 && half < 0.9, 'bar counts fetched + decoded: ' + half);
  await until(function () { return !app.loading; }, 8000);
  assert.strictEqual(warmUrls.length - fetchFrom, 12);
  assert.strictEqual(decodeCalls, 12, 'every clip decoded once');
  assert.strictEqual(decodeMax, 2, 'two decodes at a time');
  assert.strictEqual(Object.keys(A.wa.buffers).length, 11, 'eleven buffers; one clip failed to decode');
  decodeMs = 40;
  await until(function () { return app.state === 'playing'; }, 8000);

  // pause while call-out 1 is scheduled but not heard yet
  await until(function () { return app.tMs >= 4000 - 100; });
  var heardBefore = walog.filter(function (e) { return e.type === 'heard'; }).length;
  msg({ type: 'control', action: 'pause' });
  pausedAt = now;
  await advance(3000);
  assert.strictEqual(ctxs[0].state, 'suspended', 'pause suspends the context');
  assert.strictEqual(lastStatus().audio.unlocked, true, 'a paused context is not "sound off"');
  assert.strictEqual(walog.filter(function (e) { return e.type === 'heard'; }).length, heardBefore, 'nothing is heard while paused');
  var badgeP = badgeDraws;
  key(39); await advance(100);                  // a key press during the pause must not restart the context
  assert.strictEqual(ctxs[0].state, 'suspended');
  assert.strictEqual(badgeDraws, badgeP, 'no badge during a pause');
  msg({ type: 'control', action: 'resume' });
  await advance(60);
  assert.strictEqual(ctxs[0].state, 'running');
  await until(function () { return app.state === 'results'; }, 60000);
  await advance(800);
  assert.strictEqual(uploads.length, 1);
  saved = JSON.parse(uploads[0].body);
  assert.strictEqual(saved.build, G.AUDIO_BUILD);
  assert.strictEqual(saved.audioPath, 'webaudio');
  assert.deepStrictEqual([saved.audioCtx.state, saved.audioCtx.sampleRate, saved.audioCtx.baseLatency, saved.audioCtx.outputLatency], ['running', 48000, 10, 50]);
  var dec = saved.events.filter(function (e) { return e.type === 'decode'; });
  assert.strictEqual(dec.length, 12);
  assert.strictEqual(dec.filter(function (e) { return e.ok; }).length, 11);
  assert.ok(dec.every(function (e) { return e.ms >= 380 && e.ms <= 460; }), 'decodeMs logged per clip');
  assert.ok(/EncodingError/.test(dec.filter(function (e) { return !e.ok; })[0].error));
  var we = saved.events.filter(function (e) { return e.type === 'warmEnd'; })[0];
  assert.deepStrictEqual([we.ok, we.failed, we.decoded, we.decodeFails, we.cut], [12, 0, 11, 1, false]);
  assert.ok(saved.events.some(function (e) { return e.type === 'audioCtx' && e.path === 'webaudio'; }));

  var t0log = saved.recStartedAt;
  function heardOf(text) {
    return walog.filter(function (e) { return e.type === 'heard' && word(e.url) === text; }).map(function (e) { return e.wall - t0log; });
  }
  lines = [];
  ['Three', 'Two', 'One', 'Go!'].forEach(function (w, sIdx) {
    var cAt = ev('count').filter(function (e) { return e.step === sIdx; })[0].at;
    var cs = ev('clipStart', 'count', sIdx, 0)[0];
    var real = heardOf(w)[0];
    lines.push('count ' + sIdx + ': heard ' + Math.round(real - cAt) + ' ms from its number (log says ' + Math.round(cs.heardAt - cAt) + ', late ' + cs.late + ')');
    assert.strictEqual(cs.path, 'webaudio');
    assert.ok(Math.abs(real - cAt) <= 30, 'countdown word ' + w + ' is heard on its number: ' + (real - cAt));
    assert.ok(Math.abs(cs.heardAt - real) <= 25, 'the log\'s heardAt matches when it was really heard');
    assert.strictEqual(ev('clipEnd', 'count', sIdx, 0).length, 1, 'every countdown word has a clipEnd');
    assert.strictEqual(cs.src, '/api/say?lang=en&text=' + encodeURIComponent(w));
  });
  ['one', 'two', 'three', 'four', 'five', 'six'].forEach(function (w, c) {
    var co = ev('callout').filter(function (e) { return e.i === c; })[0];
    var sched = co.at - (co.tMs - co.t);
    var st = ev('clipStart', 'callout', c, 0)[0];
    if (w === 'five') {
      // decode failed for this one clip: it goes through the <audio> element, the others stay on Web Audio
      assert.strictEqual(st.path, 'element');
      assert.strictEqual(heardOf(w).length, 0);
      assert.ok(logOf('playing', elFrom).some(function (e) { return /text=five$/.test(e.src) && e.volume === 1; }), 'per-clip fallback really plays');
      lines.push('call-out 5: through <audio> (decode failed), ' + Math.round(st.at - sched) + ' ms from its moment');
      return;
    }
    var real = heardOf(w)[0];
    var sc = ev('clipSched', 'callout', c, 0)[0];
    lines.push('call-out ' + (c + 1) + ': heard ' + Math.round(real - sched) + ' ms from its moment, scheduled ' + sc.lead + ' ms ahead at ctx ' + sc.when + ' (late ' + st.late + ')');
    assert.strictEqual(st.path, 'webaudio');
    assert.ok(Math.abs(real - sched) <= 30, 'call-out ' + (c + 1) + ' is heard on its moment, even the first and across a pause: ' + (real - sched));
    assert.ok(Math.abs(st.heardAt - real) <= 25 && Math.abs(st.late) <= 30, 'log agrees: ' + st.heardAt + ' vs ' + real + ', late ' + st.late);
    assert.ok(sc.lead > 100 && sc.lead <= 200 && sc.outLat === 50 && sc.dur === 1800 && sc.path === 'webaudio', JSON.stringify(sc));
    assert.ok(Math.abs((sc.when - sc.ctxNow) * 1000 - (sc.lead - sc.outLat)) < 2, 'start(when) = now + lead - output latency');
  });
  // two-language call-outs: the second buffer follows the first
  var e2a = ev('clipEnd', 'callout', 1, 0)[0], s2b = ev('clipStart', 'callout', 1, 1)[0];
  assert.ok(s2b && s2b.path === 'webaudio' && s2b.heardAt >= e2a.at - 25 && s2b.heardAt - e2a.at <= 120, 'second language right after the first');
  assert.strictEqual(heardOf('two es').length, 1);
  assert.strictEqual(heardOf('four es').length, 1);
  assert.strictEqual(logOf('src', elFrom).filter(function (e) { return !/text=five$/.test(e.src); }).length, 0, 'no <audio> element is loaded for decoded clips');
  assert.strictEqual(Object.keys(A.wa.buffers).length, 0, 'buffers are released when the run ends');
  lines.forEach(function (l) { console.log('       ' + l); });
  ok('web audio: every word and call-out is heard within 30 ms of its moment; decode failure falls back per clip');

  // ---- stop and replace: scheduled and playing sources are stopped
  await toIdle();
  walog.length = 0;
  msg({ type: 'run', recipe: recipe() });
  await until(function () { return app.state === 'playing' && app.tMs >= 4000 + 300; }, 20000);
  assert.strictEqual(walog.filter(function (e) { return e.type === 'heard' && word(e.url) === 'one'; }).length, 1);
  r2 = recipe(); r2.events.forEach(function (e) { e.say[0].text = 'new ' + e.say[0].text; });
  msg({ type: 'run', recipe: r2 });
  assert.ok(walog.some(function (e) { return e.type === 'stopped' && word(e.url) === 'one'; }), 'the talking call-out is cut when a new run arrives');
  assert.ok(ctxs[0].sources.every(function (x) { return x.over; }), 'no source left alive');
  await until(function () { return app.state === 'playing' && app.tMs >= 9500 - 120; }, 20000);
  var live = ctxs[0].sources.filter(function (x) { return !x.over; });
  assert.ok(live.length >= 1 && !live[live.length - 1].heard, 'the next call-out is scheduled, not heard yet');
  stopAt = now;
  key(10009); await advance(60);
  assert.strictEqual(app.state, 'results');
  assert.ok(ctxs[0].sources.every(function (x) { return x.over; }), 'stop cancels scheduled sources');
  await advance(3000);
  assert.strictEqual(walog.filter(function (e) { return e.type === 'heard' && e.wall > stopAt + 60; }).length, 0, 'nothing is heard after stop');
  assert.strictEqual(walog.filter(function (e) { return e.type === 'heard' && /^(two|three)/.test(word(e.url)); }).length, 0, 'clips of the replaced run never play');
  ok('web audio: stop and a new run cancel every scheduled and playing source');

  // ---- stop while paused leaves the context running for the next run
  await toIdle();
  msg({ type: 'run', recipe: recipe() });
  await until(function () { return app.state === 'playing' && app.tMs >= 1000; }, 20000);
  msg({ type: 'control', action: 'pause' }); await advance(100);
  assert.strictEqual(ctxs[0].state, 'suspended');
  msg({ type: 'control', action: 'stop' }); await advance(100);
  assert.strictEqual(ctxs[0].state, 'running', 'context running again after stop-while-paused');
  assert.strictEqual(lastStatus().audio.unlocked, true);

  // ---- the browser suspends the context mid-run: clips go through the element; a key press brings it back
  await toIdle();
  var elAt = now;
  msg({ type: 'run', recipe: recipe() });
  await until(function () { return app.state === 'playing' && app.tMs >= 1000; }, 20000);
  ctxs[0]._set('suspended');
  await until(function () { return app.tMs >= 4000 + 700; });
  assert.strictEqual(lastStatus().audio.ctxState, 'suspended');
  assert.strictEqual(lastStatus().audio.path, 'element');
  assert.ok(logOf('playing', elAt).some(function (e) { return /text=one$/.test(e.src); }), 'call-out spoken through the element while the context is down');
  key(39); await advance(100);
  assert.strictEqual(ctxs[0].state, 'running', 'the next key press resumes the context');
  assert.strictEqual(lastStatus().audio.path, 'webaudio');
  ok('web audio: a context the browser suspended falls back to the element until a key press');

  // ---- neither path can play: locked, badge
  await toIdle();
  policy = 'deny';
  A.elUnlocked = false; A.slots[0].unlocked = false;
  ctxs[0]._set('suspended');
  await advance(100);
  assert.strictEqual(lastStatus().audio.unlocked, false, 'suspended context and no usable element = sound off');
  assert.strictEqual(last(calls.idle).needsTap, true);
  policy = 'allow';
  key(39); await advance(100);
  assert.strictEqual(lastStatus().audio.unlocked, true);
  ok('web audio: suspended with no fallback shows "sound off" until the next key press');

  // =================================================================== prepare (camera scoring)
  await toIdle();
  var prepMsg = { type: 'prepare', title: 'Jungle Dash', env: 'jungle', players: [
    { id: 'p1', name: 'Aisha', color: '#FF6B6B', avatar: 'robot', kind: 'kid' },
    { id: 'p2', name: 'Grandpa', color: '#4FB7FF', avatar: 'hero', kind: 'grownup' }] };
  calls.ready.length = 0; prepDraws = 0;
  var playsAt = logOf('play').length, heardAt = walog.length;
  msg(prepMsg);
  await advance(200);
  assert.strictEqual(app.state, 'prepare');
  assert.deepStrictEqual([lastStatus().state, lastStatus().title, lastStatus().scores.length, lastStatus().durationMs], ['prepare', 'Jungle Dash', 0, 0]);
  assert.deepStrictEqual(last(calls.ready), { title: 'Jungle Dash', env: 'jungle', count: '', players: [
    { id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', avatar: 'robot' },
    { id: 'p2', name: 'Grandpa', color: '#4FB7FF', kind: 'grownup', avatar: 'hero' }] });
  assert.ok(prepDraws > 0, 'the "Starting when your grown-up presses GO" panel is drawn');
  key(13); await advance(100);
  assert.strictEqual(app.state, 'prepare', 'OK on the remote does not start anything');
  msg({ type: 'run', recipe: recipe() });
  assert.strictEqual(app.state, 'ready', 'a run replaces the waiting screen at once');
  var pd0 = prepDraws;
  await advance(200);
  assert.strictEqual(prepDraws, pd0, 'panel gone');
  ok('prepare: waiting screen with the runners, then the run takes over');

  // a prepare during a run is ignored
  await until(function () { return app.state === 'playing'; }, 8000);
  msg(prepMsg); await advance(60);
  assert.strictEqual(app.state, 'playing');
  msg({ type: 'control', action: 'pause' }); msg(prepMsg); await advance(60);
  assert.strictEqual(app.state, 'paused');
  ok('prepare during a run is ignored');

  // from the results screen; then 3 minutes without a run goes home
  key(10009); await advance(60);
  assert.strictEqual(app.state, 'results');
  msg(prepMsg); await advance(60);
  assert.strictEqual(app.state, 'prepare');
  var prepFrom = now;
  await advance(179000);
  assert.strictEqual(app.state, 'prepare', 'still waiting just before 3 minutes');
  await advance(1500);
  assert.strictEqual(app.state, 'idle', 'home after 3 minutes without a run');
  assert.strictEqual(lastStatus().state, 'idle');
  assert.strictEqual(logOf('play', prepFrom).length, 0, 'no voice on the waiting screen');
  assert.strictEqual(walog.filter(function (e) { return e.type === 'heard' && e.wall > prepFrom; }).length, 0);
  msg(prepMsg); await advance(60);
  msg({ type: 'control', action: 'stop' }); await advance(60);
  assert.strictEqual(app.state, 'idle', 'control stop returns home');
  msg(prepMsg); await advance(60);
  key(10009); await advance(60);
  assert.strictEqual(app.state, 'idle', 'Back on the remote returns home');
  ok('prepare: times out after 3 minutes; stop or Back returns home');

  // hostile fields
  var many = [];
  for (var hp = 0; hp < 20; hp++) { many.push({ id: 'x' + hp, name: 'Kid' + hp, color: '#00FF00', avatar: 'kid', kind: 'kid' }); }
  many[0] = { id: { a: 1 }, name: '  <script>alert(1)</script>' + new Array(500).join('z'), color: 'red; background:url(x)', avatar: '__proto__', kind: 'boss' };
  many[1] = null; many[2] = 'p'; many[3] = { name: '' }; many[4] = { name: { toString: function () { throw new Error('no'); } } };
  msg({ type: 'prepare', title: new Array(300).join('T') + '\n\u0000', env: '../../etc/passwd', players: many });
  await advance(60);
  assert.strictEqual(app.state, 'prepare');
  var shown = last(calls.ready);
  assert.strictEqual(shown.env, 'school', 'unknown env falls back to school');
  assert.strictEqual(shown.title.length, 40);
  assert.strictEqual(shown.players.length, 6, 'at most six runners');
  assert.deepStrictEqual(shown.players[0], { id: 'p1', name: '<script>aler', color: '#FF6B6B', kind: 'kid' });
  assert.ok(shown.players.every(function (q) { return /^#[0-9a-fA-F]{6}$/.test(q.color) && q.name.length <= 12 && typeof q.id === 'string'; }));
  key(10009); await advance(60);
  [null, 7, 'x', {}, { players: 'no' }, { players: [] }, { players: [{ name: '   ' }] }, { players: { length: 3 } }].forEach(function (bad) {
    var m = { type: 'prepare' };
    if (bad && typeof bad === 'object') { for (var kk in bad) { m[kk] = bad[kk]; } }
    msg(m);
    assert.strictEqual(app.state, 'idle', 'junk prepare is ignored: ' + JSON.stringify(bad));
  });
  assert.strictEqual(app.errorCount, 1, 'nothing thrown into the frame loop (the one error is the deliberate setQuality throw)');
  ok('prepare: hostile fields are clamped, replaced or ignored');

  // =================================================================== cheer (camera saw a real move)
  await toIdle();
  function recipe2() {
    var r = recipe();
    r.players.push({ id: 'p2', name: 'Zayn', color: '#4FB7FF', kind: 'kid', mode: 'play', lang: 'en', level: 2, lessons: [] });
    return r;
  }
  function cheerOf(id) { var f = last(calls.play); var q = f.players.filter(function (x) { return x.id === id; })[0]; return q ? q.cheer : undefined; }
  function praiseHeard(from) { return walog.filter(function (e) { return e.type === 'heard' && e.wall >= from && /^Great job/.test(word(e.url)); }); }
  function praiseSched(from) { return ctxs[0].sources.filter(function (x) { return /Great%20job/.test(x.buffer.url) && x.bornAt >= from; }); }

  // a normal run loads nothing extra and never praises
  fetchFrom = warmUrls.length;
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' });
  assert.strictEqual(app.state, 'idle', 'a cheer outside a run is ignored');
  msg({ type: 'run', recipe: recipe2() });
  await until(function () { return app.state === 'playing' && app.tMs >= 6000; }, 20000);
  assert.strictEqual(warmUrls.length - fetchFrom, 12, 'no praise clips fetched when camera is false');
  var noCam = now;
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' });
  await advance(300);
  assert.ok(cheerOf('p1'), 'the visual still shows');
  assert.ok(!('cheers' in lastStatus().scores[0]));
  await advance(1500);
  assert.strictEqual(praiseHeard(noCam).length, 0, 'no voice praise without camera scoring');
  ok('cheer: a run without camera scoring loads nothing extra');

  // camera run, recorded
  await toIdle();
  uploads.length = 0; fetchFrom = warmUrls.length; walog.length = 0;
  var camFrom = now;
  msg({ type: 'run', recipe: recipe2(), record: true, camera: true });
  await until(function () { return app.state === 'playing' && app.tMs >= 3000; }, 20000);
  assert.strictEqual(warmUrls.length - fetchFrom, 14, 'one praise clip per player');
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' }); await advance(60);
  assert.strictEqual(cheerOf('p1'), undefined, 'no call-out on screen: ignored');
  await until(function () { return app.tMs >= 6000; });               // call-out 1 has finished talking (4000..5800)
  var callsBefore = walog.filter(function (e) { return e.type === 'stopped'; }).length;
  msg({ type: 'cheer', playerId: 'nobody', move: 'jump' });
  msg({ type: 'cheer', playerId: 'p1', move: 'somersault' });
  msg({ type: 'cheer', playerId: { toString: function () { throw new Error('x'); } }, move: 'jump' });
  msg({ type: 'cheer' });
  await advance(60);
  assert.strictEqual(cheerOf('p1'), undefined, 'unknown player / move ignored');
  var c1 = now;
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' });
  await advance(100);
  assert.deepStrictEqual([cheerOf('p1').text, cheerOf('p1').t > 0 && cheerOf('p1').t < 0.3], ['Great jump!', true]);
  assert.strictEqual(cheerOf('p2'), undefined, 'only that runner celebrates');
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' });               // same call-out again: ignored
  await advance(1000);
  assert.strictEqual(cheerOf('p1'), undefined, 'celebration over after 900 ms, the repeat did not restart it');
  assert.strictEqual(praiseHeard(c1).length, 1, '"Great job, Aisha!" is spoken');
  assert.strictEqual(word(praiseHeard(c1)[0].url), 'Great job, Aisha!');
  assert.ok(praiseHeard(c1)[0].wall - c1 <= 120, 'at once');
  await until(function () { return lastStatus().scores[0].cheers === 1; }, 2000);
  assert.deepStrictEqual(lastStatus().scores.map(function (x) { return x.cheers; }), [1, 0]);
  // p2 cheers 1 s later: visual yes, voice no (last praise < 6 s ago)
  var c2 = now;
  msg({ type: 'cheer', playerId: 'p2', move: 'jump' }); await advance(200);
  assert.ok(cheerOf('p2'));
  await advance(1200);
  assert.strictEqual(praiseHeard(c2).length, 0, 'not two praises within 6 s');
  // 1 s before the next call-out (t = 15000): visual yes, voice no
  await until(function () { return app.tMs >= 14000; });
  var c3 = now;
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' }); await advance(200);
  assert.ok(cheerOf('p1'));
  // while that call-out is talking: voice no
  await until(function () { return app.tMs >= 15300; });
  msg({ type: 'cheer', playerId: 'p2', move: 'jump' }); await advance(200);
  assert.ok(cheerOf('p2'));
  await until(function () { return app.tMs >= 17200; });
  assert.strictEqual(praiseHeard(c3).length, 0, 'never just before or over a call-out');
  assert.strictEqual(walog.filter(function (e) { return e.type === 'stopped'; }).length, callsBefore, 'no call-out was cut');
  var heard3 = walog.filter(function (e) { return e.type === 'heard' && word(e.url) === 'three'; });
  assert.strictEqual(heard3.length, 1, 'the call-out itself was spoken');
  // paused: ignored
  msg({ type: 'control', action: 'pause' }); await advance(60);
  var cheersNow = app.score.cheers.p1;
  msg({ type: 'cheer', playerId: 'p1', move: 'jump' }); await advance(60);
  assert.strictEqual(app.score.cheers.p1, cheersNow, 'ignored while paused');
  msg({ type: 'control', action: 'resume' });
  await until(function () { return app.state === 'results'; }, 60000);
  await advance(800);
  saved = JSON.parse(uploads[0].body);
  var ch = saved.events.filter(function (e) { return e.type === 'cheer'; });
  assert.deepStrictEqual(ch.filter(function (e) { return e.applied; }).map(function (e) { return [e.playerId, e.move, Math.round(e.runT / 1000)]; }),
    [['p1', 'jump', 6], ['p2', 'jump', 7], ['p1', 'jump', 14], ['p2', 'jump', 15]]);
  assert.ok(ch.filter(function (e) { return !e.applied; }).length >= 5, 'ignored cheers are logged as not applied');
  assert.strictEqual(saved.events.filter(function (e) { return e.type === 'clipSched' && e.k === 'praise'; }).length, 1);
  assert.deepStrictEqual(lastStatus().scores.map(function (x) { return x.cheers; }), [2, 2], 'results status carries the real moves');
  assert.strictEqual(app.errorCount, 1);
  ok('cheer: celebration on that runner, one praise at a quiet moment, never over a call-out, logged and counted');

  // =================================================================== background music
  await toIdle();
  function musicSrcs() { return ctxs[0].sources.filter(function (x) { return x.buffer && x.buffer.music; }); }
  assert.strictEqual(musicSrcs().length, 0, 'no music was ever started while it was switched off');
  assert.strictEqual(lastStatus().audio.music.on, false);
  msg({ type: 'music', on: true });
  await advance(60);
  assert.deepStrictEqual([lastStatus().audio.music.on, lastStatus().audio.music.volume, lastStatus().audio.music.playing], [true, 0.5, false]);
  assert.strictEqual(musicSrcs().length, 0, 'no music on the home screen');
  msg(prepMsg); await advance(300);
  assert.strictEqual(musicSrcs().length, 0, 'no music on the prepare screen');
  uploads.length = 0; walog.length = 0;
  var worstStep = 0;
  msg({ type: 'run', recipe: recipe2(), record: true });          // music flag missing = on
  await until(function () { return app.state === 'ready' && app.readyMs >= 3500; }, 20000);
  assert.strictEqual(musicSrcs().length, 0, 'not during the countdown');
  await until(function () { return app.state === 'playing'; }, 20000);
  await advance(100);
  assert.strictEqual(lastStatus().audio.music.ready, true, 'the loop was rendered behind the loading bar / countdown');
  var ms1 = musicSrcs();
  assert.strictEqual(ms1.length, 1, 'starts right after GO');
  assert.ok(ms1[0].loop === true && ms1[0].buffer.sampleRate === 22050 && Math.abs(ms1[0].buffer.duration - 29.54) < 0.01);
  var mg = last(gains);
  assert.deepStrictEqual([mg.log[0].v, mg.log[0].tau], [0.125, 0.25], 'fades in to the quiet level');
  assert.ok(ms1[0].buffer.getChannelData(0).some(function (v) { return Math.abs(v) > 0.2; }), 'the buffer carries the rendered loop');
  // ducks while Pip talks (call-out 1: scheduled at 3800, heard 4000..5800), back up afterwards
  await until(function () { return app.tMs >= 3900; });
  assert.ok(Math.abs(mg.gain.value - 0.125 / 3) < 1e-9, 'ducked to a third as soon as the call-out is scheduled');
  assert.strictEqual(last(mg.log).tau, 0.05, 'about 150 ms fade');
  await until(function () { return app.tMs >= 5000; });
  assert.ok(Math.abs(mg.gain.value - 0.125 / 3) < 1e-9, 'stays down while the voice talks');
  await until(function () { return app.tMs >= 6000; });
  assert.strictEqual(mg.gain.value, 0.125, 'back up when the voice has finished');
  // volume and off / on from the Mac, mid-run
  msg({ type: 'music', volume: 1 }); await advance(40);
  assert.strictEqual(mg.gain.value, 0.25);
  msg({ type: 'music', volume: 7 }); msg({ type: 'music', volume: 'loud' }); await advance(40);
  assert.strictEqual(mg.gain.value, 0.25, 'junk volume ignored');
  msg({ type: 'music', on: false }); await advance(600);
  assert.ok(ms1[0].over, 'switched off mid-run: faded out and stopped');
  assert.strictEqual(mg.gain.value, 0);
  assert.strictEqual(lastStatus().audio.music.on, false);
  msg({ type: 'music', on: true, volume: 0.5 }); await advance(100);
  assert.strictEqual(musicSrcs().filter(function (x) { return !x.over; }).length, 1, 'switched on again mid-run');
  mg = last(gains);
  // pause freezes it with the context; nothing new is created
  msg({ type: 'control', action: 'pause' }); await advance(500);
  assert.strictEqual(ctxs[0].state, 'suspended');
  assert.strictEqual(musicSrcs().filter(function (x) { return !x.over; }).length, 1);
  msg({ type: 'control', action: 'resume' }); await advance(100);
  assert.strictEqual(musicSrcs().length, 2, 'resume does not start a second copy');
  // voice timing is untouched by the music
  await until(function () { return app.tMs >= 16000; });
  var heardThree = walog.filter(function (e) { return e.type === 'heard' && word(e.url) === 'three'; });
  assert.strictEqual(heardThree.length, 1);
  // stop: fades out, and the log has the music events
  key(10009); await advance(600);
  assert.strictEqual(app.state, 'results');
  assert.ok(musicSrcs().every(function (x) { return x.over; }), 'stopped with the run');
  await advance(800);
  saved = JSON.parse(uploads[0].body);
  var co3 = saved.events.filter(function (e) { return e.type === 'callout' && e.i === 2; })[0];
  var st3 = saved.events.filter(function (e) { return e.type === 'clipStart' && e.k === 'callout' && e.i === 2; })[0];
  assert.ok(Math.abs(st3.heardAt - (co3.at - (co3.tMs - co3.t))) <= 30, 'call-out still lands on its moment with music playing');
  var mus = saved.events.filter(function (e) { return e.type === 'music'; }).map(function (e) { return e.action; });
  assert.deepStrictEqual(mus, ['rendered', 'start', 'stop', 'start', 'stop']);
  var rend = saved.events.filter(function (e) { return e.type === 'music' && e.action === 'rendered'; })[0];
  assert.ok(rend.seconds === 29.5 && rend.steps >= 1 && rend.ms >= 0, JSON.stringify(rend));
  // the next run reuses the rendered loop; run.music false keeps this one silent
  var bufBefore = musicSrcs()[0].buffer;
  await toIdle();
  msg({ type: 'run', recipe: recipe(), music: false });
  await until(function () { return app.state === 'playing' && app.tMs >= 1000; }, 20000);
  assert.strictEqual(musicSrcs().filter(function (x) { return !x.over; }).length, 0, 'run.music false: no music');
  assert.strictEqual(lastStatus().audio.music.on, false);
  r2 = recipe();
  msg({ type: 'run', recipe: r2 });
  await until(function () { return app.state === 'playing' && app.tMs >= 500; }, 20000);
  var again = musicSrcs().filter(function (x) { return !x.over; });
  assert.strictEqual(again.length, 1);
  assert.strictEqual(again[0].buffer, bufBefore, 'the loop is rendered once and reused');
  // the browser suspends the context: no element-path music, nothing breaks
  await toIdle();
  assert.strictEqual(app.errorCount, 1);
  ok('music: starts after GO, ducks under the voice, follows pause / stop / the off switch, rendered once');

  // no Web Audio at all: no music, no errors
  (function () {
    var info = lastStatus().audio.music;
    assert.strictEqual(info.error, '');
  })();

  console.log('\nwiring test passed');
  process.exit(0);
})().catch(function (e) { console.log('FAIL - ' + (e && e.stack || e)); process.exit(1); });
