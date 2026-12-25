// Drives the browser wiring of tv/game.js with fake DOM / Audio / XHR objects (no browser, no server).
//   node proto/tv/dev/wiring.test.js
'use strict';
var assert = require('assert');
var path = require('path');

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
}

var policy = 'deny';            // deny | allow | broken
var players = [];
function FakeAudio() { this.src = ''; this.paused = true; this.plays = 0; players.push(this); }
FakeAudio.prototype.load = function () {};
FakeAudio.prototype.pause = function () { this.paused = true; };
FakeAudio.prototype.play = function () {
  this.plays++;
  var self = this;
  if (policy === 'allow') { self.paused = false; return Promise.resolve(); }
  if (policy === 'broken') { return Promise.reject({ name: 'NotSupportedError', message: 'no decoder' }); }
  return Promise.reject({ name: 'NotAllowedError', message: 'needs a key press' });
};
global.Audio = FakeAudio;

var infos = [];              // runinfo messages for parent pages
var infoThrows = false;
var uploads = [];            // run logs posted to /api/recordings
var uploadStatus = 200;
var sent = [];                  // status messages posted to /api/send
var warmUrls = [];
var warmHold = [];              // pending warm requests when holdWarm is on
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

var calls = { idle: [], ready: [], play: [], results: [] };
var badgeDraws = 0;
var panelDraws = 0;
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
global.window = {
  location: { search: '', protocol: 'http:', host: 'tv.test', reload: function () {} },
  requestAnimationFrame: function (fn) { frameFn = fn; },
  RunPlayRender: {
    init: function () {},
    drawIdle: function (o) { calls.idle.push(o); },
    drawReady: function (o) { calls.ready.push(o); },
    drawPlay: function (f) { calls.play.push(f); },
    drawResults: function (o) { calls.results.push(o); }
  },
  RunPlayRecipe: require(path.join(__dirname, '..', '..', 'shared', 'recipe.js'))
};

var G = require('../game.js');
var app = G._app;

function flush() { return new Promise(function (r) { setImmediate(r); }); }
async function advance(ms) {                 // run frames + timers for ms of fake time
  var steps = Math.ceil(ms / 50);
  for (var i = 0; i < steps; i++) {
    now += 50;
    runTimers();
    var f = frameFn; if (f) { f(); }
    await flush();
  }
}
function key(code) { listeners.keydown({ keyCode: code, preventDefault: function () {} }); }
function lastStatus() { return sent[sent.length - 1]; }
function last(a) { return a[a.length - 1]; }

function recipe() {
  function mv(t, text) {
    return { t: t, hitT: t + 2000, type: 'move', target: 'all', banner: { top: 'PIP SAYS', main: text, sub: '' },
      say: [{ lang: 'en', text: text }], funnyOops: [], move: 'jump', trick: false };
  }
  return { v: 1, id: 'r-9', title: 'Test Run', env: 'school', durationMs: 26000,
    players: [{ id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', mode: 'play', lang: 'en', level: 2, lessons: [] }],
    events: [mv(4000, 'one'), mv(8000, 'two'), mv(12000, 'three'), mv(16000, 'four'), mv(20000, 'five')] };
}

(async function () {
  // ---- boot: idle, locked, status carries the audio block
  await advance(100);
  assert.strictEqual(app.state, 'idle');
  assert.strictEqual(last(calls.idle).needsTap, true);
  assert.strictEqual(lastStatus().state, 'idle');
  assert.strictEqual(lastStatus().audio.unlocked, false);
  assert.strictEqual(lastStatus().audio.build, G.AUDIO_BUILD);
  assert.strictEqual(lastStatus().fullscreen, false);
  console.log('ok   - boot sends status with audio diagnostics');

  // ---- key press while the browser refuses: stays locked, error reported, retried on every press
  policy = 'deny';
  key(13); await advance(100);
  assert.strictEqual(lastStatus().audio.unlocked, false);
  assert.ok(/^unlock: NotAllowedError/.test(lastStatus().audio.lastError), lastStatus().audio.lastError);
  assert.ok(/text=OK$/.test(lastStatus().audio.lastSrc));
  assert.strictEqual(last(calls.idle).needsTap, true);
  key(13); await advance(100);
  assert.strictEqual(app.state, 'ready', 'second Enter starts the demo even though sound is still locked');
  assert.strictEqual(lastStatus().audio.unlockTries, 2);
  console.log('ok   - refused unlock stays locked, reports the error, is retried');

  // ---- badge while locked in a run; warm-up holds the countdown at 3
  var b0 = badgeDraws;
  await advance(200);
  assert.ok(badgeDraws > b0, 'badge drawn while locked');
  key(10009); await advance(100);
  assert.strictEqual(app.state, 'idle');

  holdWarm = true; warmUrls.length = 0;
  es.onmessage({ data: JSON.stringify({ type: 'run', recipe: recipe() }) });
  await advance(3000);
  assert.strictEqual(app.state, 'ready');
  assert.strictEqual(last(calls.ready).count, 3);
  assert.strictEqual(warmUrls.length, 4, '4 at a time');
  assert.strictEqual(lastStatus().state, 'ready');
  assert.deepStrictEqual(lastStatus().loading, { shown: true, pct: 0 });
  assert.ok(panelDraws > 0, 'loading panel drawn');
  var bd = badgeDraws, pd = panelDraws;
  await advance(100);
  assert.ok(badgeDraws > bd && panelDraws > pd, 'badge and panel on the same frames');
  holdWarm = false;
  while (warmHold.length) { warmHold.shift()(); }
  var seenPct = [], prevDisp = 0, guard = 0;
  while (app.loading && guard++ < 100) {
    await advance(50);
    assert.ok(app.load.disp >= prevDisp, 'bar never goes backwards');
    prevDisp = app.load.disp;
    seenPct.push(Math.round(prevDisp * 100));
    assert.strictEqual(last(calls.ready).count, 3);
  }
  assert.strictEqual(prevDisp, 1, 'bar full before the countdown');
  assert.ok(seenPct.filter(function (p) { return p > 0 && p < 100; }).length >= 3, 'eases, no jump: ' + seenPct.join(','));
  assert.ok(seenPct.filter(function (p) { return p === 100; }).length >= 3, 'full bar is held: ' + seenPct.join(','));
  assert.ok(!('loading' in lastStatus()), 'loading leaves the status when the countdown starts');
  var panelTotal = panelDraws;
  assert.strictEqual(warmUrls.length, 9);
  assert.deepStrictEqual(warmUrls.slice(0, 4), ['Three', 'Two', 'One', 'Go!'].map(function (w) { return '/api/say?lang=en&text=' + encodeURIComponent(w); }));
  assert.deepStrictEqual([app.warming, last(calls.ready).count], [false, 3]);
  assert.ok(/text=Three$/.test(players[0].src), 'says Three on the first countdown frame: ' + players[0].src);
  var callouts0 = lastStatus().audio.callouts;
  console.log('ok   - warm-up: 4 at a time, loading panel with eased bar, then the countdown');

  // ---- unlock for real during the countdown: badge goes, status flips
  policy = 'allow';
  key(13); await advance(100);
  assert.strictEqual(lastStatus().audio.unlocked, true);
  var b1 = badgeDraws;
  var heard = {};
  for (var q = 0; q < 40; q++) {
    await advance(100);
    var m = /text=([A-Za-z]+)/.exec(players[0].src);
    if (m && !heard[m[1]]) { heard[m[1]] = String(last(calls.ready).count); }
  }
  assert.strictEqual(badgeDraws, b1, 'badge gone once unlocked');
  assert.strictEqual(app.state, 'playing');
  assert.strictEqual(heard.Two, '2'); assert.strictEqual(heard.One, '1'); assert.strictEqual(heard.Go, 'GO');
  assert.strictEqual(lastStatus().audio.callouts, callouts0, 'countdown clips are not call-outs');
  var started0 = lastStatus().audio.started;
  assert.ok(started0 >= 3, 'countdown clips count as started');
  var w = lastStatus().audio.warm;
  assert.deepStrictEqual([w.total, w.ok, w.failed], [9, 9, 0]);
  assert.ok(w.ms >= 3000);
  console.log('ok   - real unlock removes the badge; warm stats reported');

  // ---- clips: started / ended counted
  await advance(5100);                         // first call-out at t=4000
  assert.strictEqual(lastStatus().audio.started, started0 + 1);
  assert.strictEqual(lastStatus().audio.callouts, callouts0 + 1);
  var failed0 = lastStatus().audio.failed;
  assert.ok(/text=one$/.test(lastStatus().audio.lastSrc));
  var shared = players[0];
  shared.onended(); await advance(1000);
  assert.strictEqual(lastStatus().audio.ended, 1);
  console.log('ok   - started / ended counters');

  // ---- NotAllowedError in a run flips back to locked and the badge returns
  policy = 'deny';
  await advance(3000);                         // second call-out at t=8000
  assert.strictEqual(lastStatus().audio.unlocked, false);
  assert.strictEqual(lastStatus().audio.failed, failed0 + 1);
  assert.ok(/^NotAllowedError/.test(lastStatus().audio.lastError));
  var b2 = badgeDraws;
  await advance(200);
  assert.ok(badgeDraws > b2, 'badge back');
  console.log('ok   - NotAllowedError mid-run relocks and shows the badge again');

  // ---- stop -> results; frame loop survived everything
  es.onmessage({ data: JSON.stringify({ type: 'control', action: 'stop' }) });
  await advance(100);
  assert.strictEqual(app.state, 'results');
  assert.strictEqual(app.errorCount, 0);

  // ---- stop during the countdown silences Pip
  policy = 'allow';
  key(13); await advance(100);                 // results -> idle
  key(13); await advance(1300);                // idle -> ready, warm, "Three" playing
  assert.strictEqual(app.state, 'ready');
  assert.strictEqual(players[0].paused, false);
  key(10009); await advance(100);
  assert.strictEqual(app.state, 'idle');
  assert.strictEqual(players[0].paused, true, 'countdown voice stopped');
  var src0 = players[0].src;
  await advance(2500);
  assert.strictEqual(players[0].src, src0, 'no more countdown clips after stop');
  console.log('ok   - stop during the countdown silences it');

  // ---- fresh-element fallback: unlocked, but the shared element fails every say clip
  policy = 'allow';
  assert.strictEqual(app.state, 'idle');
  key(13); await advance(100);                 // unlock clip plays; idle -> ready
  assert.strictEqual(lastStatus().audio.unlocked, true);
  policy = 'broken';
  var count0 = players.length;
  await advance(500 + 4000 + 4300);            // warm, countdown, call-out 1
  await advance(4000); await advance(4000);    // call-outs 2 and 3
  await advance(700);
  assert.strictEqual(lastStatus().audio.mode, 'shared');
  assert.strictEqual(lastStatus().audio.unlocked, true, 'NotSupportedError does not relock');
  assert.strictEqual(players.length, count0, 'still the one shared element');
  policy = 'allow';
  await advance(4000);                         // call-out 4: fresh element
  assert.strictEqual(lastStatus().audio.mode, 'fresh');
  assert.ok(/^switched to fresh after: NotSupportedError/.test(lastStatus().audio.lastError), lastStatus().audio.lastError);
  assert.strictEqual(players.length, count0 + 1, 'a new Audio for the clip');
  assert.ok(/text=four$/.test(players[players.length - 1].src));
  console.log('ok   - falls back to a fresh Audio per clip after 3 failed call-outs');
  assert.strictEqual(app.errorCount, 0);
  assert.strictEqual(panelDraws, panelTotal, 'quick warm-ups never showed the panel');
  console.log('ok   - broken clips never throw into the frame loop; cached runs skip the loading panel');

  // ---- "Record this run": log built during the run, uploaded once after results
  key(10009); await advance(100);              // stop whatever is running
  if (app.state === 'results') { key(13); await advance(100); }
  assert.strictEqual(app.state, 'idle');
  policy = 'allow';
  uploads.length = 0;
  infos.length = 0;
  es.onmessage({ data: JSON.stringify({ type: 'presence', tv: 1, parent: 1 }) });
  assert.strictEqual(infos.length, 0, 'no runinfo while idle');
  es.onmessage({ data: JSON.stringify({ type: 'run', recipe: recipe() }) });
  await advance(300);
  assert.ok(!('recId' in lastStatus()), 'no recId when record is off');
  assert.strictEqual(infos.length, 1, 'runinfo at run start');
  assert.strictEqual(infos[0].to, 'parent');
  assert.deepStrictEqual([infos[0].msg.type, infos[0].msg.recipe.title, infos[0].msg.recId], ['runinfo', 'Test Run', null]);
  es.onmessage({ data: JSON.stringify({ type: 'presence', tv: 1, parent: 2 }) });   // camera page opens mid-run
  assert.strictEqual(infos.length, 2, 'runinfo again when another parent connects');
  es.onmessage({ data: JSON.stringify({ type: 'presence', tv: 1, parent: 1 }) });   // one leaves: nothing
  es.onmessage({ data: JSON.stringify({ type: 'presence', tv: 2, parent: 1 }) });
  assert.strictEqual(infos.length, 2);
  infoThrows = true;                           // a failing send must not stop the run from starting
  es.onmessage({ data: JSON.stringify({ type: 'run', recipe: recipe(), record: true }) });
  await advance(200);
  infoThrows = false;
  var recId = lastStatus().recId;
  assert.ok(G.isValidRecId(recId), 'status carries a valid recId: ' + recId);
  assert.strictEqual(app.state, 'ready', 'run started although the runinfo send threw');
  assert.strictEqual(infos[infos.length - 1].msg.recId, recId, 'runinfo carries the recording id');
  console.log('ok   - runinfo: sent at run start and when a parent joins mid-run; failures ignored');
  await advance(4000 + 4400);                  // countdown, first call-out
  players[players.length - 1].onended && players[players.length - 1].onended();
  es.onmessage({ data: JSON.stringify({ type: 'judge', playerId: 'p1' }) });
  es.onmessage({ data: JSON.stringify({ type: 'control', action: 'pause' }) });
  await advance(300);
  es.onmessage({ data: JSON.stringify({ type: 'control', action: 'resume' }) });
  await advance(1200);
  assert.strictEqual(lastStatus().recId, recId);
  assert.strictEqual(uploads.length, 0, 'nothing is sent during the run');
  es.onmessage({ data: JSON.stringify({ type: 'control', action: 'stop' }) });
  await advance(100);
  assert.strictEqual(app.state, 'results');
  assert.strictEqual(uploads.length, 0, 'upload waits until the results screen is up');
  await advance(800);
  assert.strictEqual(uploads.length, 1, 'exactly one upload');
  assert.strictEqual(uploads[0].url, '/api/recordings?id=' + recId + '&kind=log&ext=json');
  var saved = JSON.parse(uploads[0].body);
  assert.strictEqual(saved.id, recId);
  assert.strictEqual(saved.build, G.AUDIO_BUILD);
  assert.strictEqual(saved.video, false);
  assert.strictEqual(saved.endedBy, 'stopped');
  assert.strictEqual(saved.recipe.title, 'Test Run');
  assert.ok(saved.startedAt > 0 && saved.runStartMs > 3900, 'run start recorded: ' + saved.runStartMs);
  assert.ok(saved.frames.n > 150 && saved.frames.at.length === saved.frames.n && saved.frames.runT.length === saved.frames.n);
  assert.ok(saved.frames.runT[0] === -1 && saved.frames.runT[saved.frames.n - 1] > 5000);
  var types = {};
  saved.events.forEach(function (e) { types[e.type] = (types[e.type] || 0) + 1; });
  ['state', 'warmStart', 'warmEnd', 'count', 'callout', 'clipStart', 'clipEnd', 'judge', 'control', 'msg', 'end'].forEach(function (t) {
    assert.ok(types[t] > 0, 'log has a "' + t + '" event: ' + JSON.stringify(types));
  });
  assert.strictEqual(types.count, 4);
  var co = saved.events.filter(function (e) { return e.type === 'callout'; })[0];
  assert.strictEqual(co.t, 4000);
  var cs = saved.events.filter(function (e) { return e.type === 'clipStart' && e.k === 'callout'; })[0];
  assert.ok(cs.at >= co.at && cs.at - co.at < 200, 'clip start is timed against its call-out');
  assert.strictEqual(lastStatus().recSaved, true, 'status reports the saved log');
  console.log('ok   - recorded run: one log upload after results, with frames, events and run start (' + saved.frames.n + ' frames, ' + uploads[0].body.length + ' bytes)');

  // a failed upload is reported, and never breaks anything
  key(13); await advance(100);
  uploadStatus = 500;
  es.onmessage({ data: JSON.stringify({ type: 'run', recipe: recipe(), record: true }) });
  await advance(300);
  key(10009); await advance(900);              // stop during the countdown still saves the log
  assert.strictEqual(app.state, 'idle');
  assert.strictEqual(uploads.length, 2);
  assert.strictEqual(JSON.parse(uploads[1].body).endedBy, 'stopped');
  assert.strictEqual(lastStatus().recSaved, false);
  assert.ok(/500/.test(lastStatus().recError));
  assert.strictEqual(app.errorCount, 0);
  console.log('ok   - stop during the countdown still uploads; a failed upload is reported in status');

  console.log('\nwiring test passed');
  process.exit(0);
})().catch(function (e) { console.log('FAIL - ' + (e && e.stack || e)); process.exit(1); });
