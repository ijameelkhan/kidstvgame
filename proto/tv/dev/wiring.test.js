// Drives the browser wiring of tv/game.js with fake DOM / Audio / XHR objects (no browser, no server).
//   node proto/tv/dev/wiring.test.js
// The fake <audio> behaves like the TV: play() only becomes 'playing' after a start-up latency.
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
  function done() { x.readyState = 4; x.status = 200; if (x.onreadystatechange) { x.onreadystatechange(); } }
  if (holdWarm) { warmHold.push(done); } else { setTimeout(done, 5); }
};
global.XMLHttpRequest = FakeXHR;

var es = null;
global.EventSource = function () { es = this; };

// ------------------------------------------------------------------ fake page
var calls = { idle: [], ready: [], play: [], results: [] };
var badgeDraws = 0, panelDraws = 0, reloads = 0;
function nop() {}
var fakeCtx = {
  save: nop, restore: nop, setTransform: nop, fillRect: nop, beginPath: nop, moveTo: nop, lineTo: nop,
  quadraticCurveTo: nop, closePath: nop, fill: nop, stroke: nop, arc: nop,
  fillText: function (t) {
    if (/Sound is off/.test(t)) { badgeDraws++; }
    if (/Getting ready/.test(t)) { panelDraws++; }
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
  setQuality: function (o) { qualityCalls.push(o); return o.scale !== 0.75; }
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
  assert.strictEqual(lastStatus().audio.latency, 250);
  assert.strictEqual(lastStatus().fullscreen, false);
  assert.strictEqual(lastStatus().quality, 0.75);
  ok('boot sends status with audio diagnostics and quality');

  // ---- key press while the browser refuses: stays locked, error reported, retried on every press
  policy = 'deny';
  key(13); await advance(100);
    assert.strictEqual(els.length, 3, 'a pool of three elements');
  assert.strictEqual(logOf('play').length, 3, 'every pooled element is started inside the key press');
  assert.strictEqual(lastStatus().audio.unlocked, false);
  assert.ok(/^unlock: NotAllowedError/.test(lastStatus().audio.lastError), lastStatus().audio.lastError);
  assert.strictEqual(last(calls.idle).needsTap, true);
  key(13); await advance(100);
  assert.strictEqual(app.state, 'ready', 'second Enter starts the demo even though sound is still locked');
  assert.strictEqual(lastStatus().audio.unlockTries, 2);
  assert.strictEqual(logOf('play').filter(function (e) { return /text=OK$/.test(e.src); }).length, 6, 'unlock retried on all three');
  ok('refused unlock stays locked, reports the error, is retried on every element');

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
  assert.strictEqual(okPlays.length, 3, 'all three pooled elements really played');
  assert.deepStrictEqual(okPlays.map(function (e) { return e.volume; }).sort(), [0, 0, 1], 'one audible "OK", two silent');
  assert.strictEqual(lastStatus().audio.unlocked, true);
  await advance(500);
  var playsBefore = logOf('play').length;
  key(39); await advance(60);
  assert.strictEqual(logOf('play').length, playsBefore, 'once every element is unlocked, key presses start nothing');
  ok('real unlock starts every pooled element inside the key press');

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
  await until(function () { return app.tMs >= 4000 - 300; });           // play() for "one" went out ~250-500 ms early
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
    if (s >= 1) { assert.ok(Math.abs(cs.at - cAt) <= 60, 'countdown word ' + s + ' is on its number: ' + (cs.at - cAt)); }
    else { assert.ok(cs.at - cAt <= 300, 'first word at most the unmeasured part late: ' + (cs.at - cAt)); }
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
  assert.notStrictEqual(a1.slot, a0.slot, 'on a different element');
  assert.ok(a1.at >= s0.at && a1.at < e0.at, 'armed while the first clip plays');
  assert.ok(s1.at >= e0.at && s1.at - e0.at <= 560, 'starts right after the first ends');
  assert.strictEqual(ev('clipFail').length, 0);
  assert.ok(lastStatus().audio.latency >= 480 && lastStatus().audio.latency <= 540, 'status shows the running latency: ' + lastStatus().audio.latency);
  assert.strictEqual(lastStatus().audio.callouts, 6);
  assert.ok(lastStatus().audio.armedInTime >= 10, 'armedInTime ' + lastStatus().audio.armedInTime);
  lines.forEach(function (l) { console.log('       ' + l); });
  ok('voice lands within 60 ms of its moment after the first clips; nothing is loaded on busy frames');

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

  console.log('\nwiring test passed');
  process.exit(0);
})().catch(function (e) { console.log('FAIL - ' + (e && e.stack || e)); process.exit(1); });
