// Auto mode (kids start a session with the TV remote): drives tv/game.js with a fake page, no browser.
//   node proto/tv/dev/auto.test.js
'use strict';
var assert = require('assert');
var path = require('path');

// ---- fake clock, timers, network, page
var now = 1000000;
Date.now = function () { return now; };
var timers = [];
global.setTimeout = function (fn, ms) { var t = { fn: fn, at: now + (ms || 0), dead: false }; timers.push(t); return t; };
global.clearTimeout = function (t) { if (t) { t.dead = true; } };
function runTimers() {
  for (var i = 0; i < timers.length; i++) { var t = timers[i]; if (!t.dead && t.at <= now) { t.dead = true; t.fn(); } }
  if (timers.length > 4000) { timers = timers.filter(function (x) { return !x.dead; }); }
}
function FakeAudio() { this.paused = true; this.volume = 1; }
FakeAudio.prototype.load = function () {};
FakeAudio.prototype.pause = function () {};
FakeAudio.prototype.play = function () { return Promise.reject({ name: 'NotAllowedError', message: 'no sound in this test' }); };
global.Audio = FakeAudio;

var FAMILY = {
  ok: true, rev: 3, savedAt: 1,
  family: [
    { id: 'a1', name: 'Ana', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2, lessons: ['letters'], avatar: 'doll' },
    { id: 'b2', name: 'Ben', color: '#4FB7FF', kind: 'kid', mode: 'play', level: 1, lessons: ['numbers'], avatar: 'prince' },
    { id: 'c3', name: 'Cleo', color: '#2ED3A6', kind: 'kid', mode: 'play', level: 1, lessons: ['colors'], avatar: 'princess' },
    { id: 'd4', name: 'Dad', color: '#6C4DF6', kind: 'grownup', mode: 'funny', level: 3, lessons: ['animals'], avatar: 'giant' },
    { id: 'e5', name: 'Bibi', color: '#FF8FC7', kind: 'kid', mode: 'play', level: 1, lessons: [], avatar: 'baby' }
  ],
  settings: { playerIds: ['b2'], lang: 'en', minutes: 2, record: false }
};
var familyAnswer = FAMILY;      // null: the request fails; 'hang': never answers
var sent = [], fetched = [], familyGets = 0;
function FakeXHR() {}
FakeXHR.prototype.open = function (m, url) { this.method = m; this.url = url; };
FakeXHR.prototype.setRequestHeader = function () {};
FakeXHR.prototype.send = function (body) {
  var x = this;
  function done(status, text) { x.readyState = 4; x.status = status; x.responseText = text || ''; if (x.onreadystatechange) { x.onreadystatechange(); } }
  if (x.url === '/api/send') { var m = JSON.parse(body); if (m.msg.type === 'status') { sent.push(m.msg); } return; }
  if (x.url === '/api/info') { return; }
  if (x.url === '/api/family') {
    familyGets++;
    if (familyAnswer === 'hang') { return; }
    setTimeout(function () { if (familyAnswer) { done(200, JSON.stringify(familyAnswer)); } else { done(500, ''); } }, 30);
    return;
  }
  fetched.push({ url: x.url, at: now });
  setTimeout(function () { done(200, ''); }, 5);
};
global.XMLHttpRequest = FakeXHR;
var es = null;
global.EventSource = function () { es = this; };

function nop() {}
var fakeCtx = { save: nop, restore: nop, setTransform: nop, fillRect: nop, beginPath: nop, moveTo: nop, lineTo: nop,
  quadraticCurveTo: nop, closePath: nop, fill: nop, stroke: nop, arc: nop, fillText: nop };
var rect = { left: 0, top: 0, width: 1920, height: 1080 };   // where the canvas is on the page (CSS px)
var canvas = { width: 1920, height: 1080, style: {}, getContext: function () { return fakeCtx; }, getBoundingClientRect: function () { return rect; } };
var listeners = {}, frameFn = null, reloads = 0;
global.document = {
  readyState: 'complete', fullscreenElement: null, documentElement: {}, body: { style: {}, appendChild: function () {} },
  getElementById: function (id) { return id === 'stage' ? canvas : null; },
  createElement: function () { return { style: {} }; },
  addEventListener: function (n, fn) { listeners[n] = fn; }
};
var Content = require(path.join(__dirname, '..', '..', 'shared', 'content.js'));
var ENV_IDS = Content.ENVS.map(function (e) { return e.id; });
var autoViews = [], idleDraws = 0, playFrames = [], readyDraws = [], resultsDraws = 0;
var RealRender = require('../render.js').RunPlayRender;
var render = {
  autoZones: RealRender.autoZones,
  init: nop,
  drawIdle: function () { idleDraws++; },
  drawAuto: function (v) { autoViews.push(v); if (autoViews.length > 2000) { autoViews.splice(0, 1500); } },
  drawReady: function (o) { readyDraws.push(o); if (readyDraws.length > 500) { readyDraws.splice(0, 400); } },
  drawPlay: function (f) { playFrames.push(f); if (playFrames.length > 500) { playFrames.splice(0, 400); } },
  drawResults: function () { resultsDraws++; },
  quality: function () { return { scale: 0.667 }; },
  setQuality: function () { return false; },
  AVATARS: Content.AVATARS,
  envIds: function () { return ENV_IDS; },
  // build g15: what a run needs is built before it starts
  prepareRun: function (recipe, frames) { prepCalls.push({ recipe: recipe, frames: frames ? frames.length : 0, state: global.window.RunPlayGame ? global.window.RunPlayGame._app.state : '' }); prepLeft = recipe ? 5 : 0; return prepLeft; },
  prepStep: function (budget) { prepSteps.push(budget); if (prepLeft > 0) { prepLeft--; } return prepLeft; },
  spriteBytes: function () { return 1234; }
};
var prepCalls = [], prepSteps = [], prepLeft = 0;
global.window = {
  location: { search: '', protocol: 'http:', host: 'tv.test', reload: function () { reloads++; } },
  requestAnimationFrame: function (fn) { frameFn = fn; },
  RunPlayRender: render,
  RunPlayContent: Content,
  RunPlayRecipe: require(path.join(__dirname, '..', '..', 'shared', 'recipe.js'))
};

var G = require('../game.js');
var app = G._app;
var STEP = 40;
function flush() { return new Promise(function (r) { setImmediate(r); }); }
async function advance(ms) {
  for (var i = 0, n = Math.ceil(ms / STEP); i < n; i++) { now += STEP; runTimers(); var f = frameFn; if (f) { f(); } if (i % 25 === 0) { await flush(); } }
  await flush();
}
async function until(fn, maxMs, what) {
  var left = maxMs || 20000;
  while (!fn() && left > 0) { await advance(STEP); left -= STEP; }
  assert.ok(fn(), 'not reached in time: ' + (what || fn));
}
var prevented = 0;
function key(code) { listeners.keydown({ keyCode: code, preventDefault: function () { prevented++; } }); }
var LEFT = 37, UP = 38, RIGHT = 39, DOWN = 40, OK = 13, BACK = 10009;
function msg(m) { es.onmessage({ data: JSON.stringify(m) }); }
function view() { return autoViews[autoViews.length - 1]; }
function status() { return sent[sent.length - 1]; }
var passed = 0;
function ok(name) { passed++; console.log('ok   - ' + name); }
function screen() { return app.auto ? app.auto.screen : (app.state === 'idle' ? 'home' : app.state); }

// ---- pure functions
(function () {
  var people = G.autoPeople(FAMILY, Content.AVATARS.map(function (a) { return a.id; }));
  assert.strictEqual(people.length, 5);
  assert.strictEqual(people[4].rider, true);
  assert.deepStrictEqual(G.autoPeople({ family: [{ id: 'x', name: '' }, null, { name: 'NoId' }, { id: 'y', name: 'Yo', color: 'red', avatar: 'dragon', level: 9 }] }, ['kid']),
    [{ id: 'y', name: 'Yo', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 1, lessons: [], rider: false }]);
  assert.deepStrictEqual(G.autoPeople(null), []);
  assert.deepStrictEqual(G.autoPeople({ family: null }), []);
  ok('family answer is cleaned (bad entries dropped, unknown avatar and colour replaced)');

  var A = G.autoCreate(people, FAMILY.settings);
  assert.deepStrictEqual(A.picked, ['b2'], 'the phone\'s last players are pre-selected');
  assert.strictEqual(A.focus, 1);
  assert.strictEqual(G.autoKey(A, 'left'), ''); assert.strictEqual(A.focus, 0);
  G.autoKey(A, 'left'); assert.strictEqual(A.focus, 0, 'stops at the left end');
  G.autoKey(A, 'ok'); assert.deepStrictEqual(A.picked, ['b2', 'a1']);
  G.autoKey(A, 'right'); G.autoKey(A, 'right'); G.autoKey(A, 'ok');
  assert.deepStrictEqual(A.picked, ['b2', 'a1', 'c3']);
  G.autoKey(A, 'right'); G.autoKey(A, 'ok');
  assert.deepStrictEqual(A.picked, ['b2', 'a1', 'c3'], 'a fourth pick is refused');
  var v = G.autoView(A, {});
  assert.strictEqual(v.people[3].dim, true); assert.strictEqual(v.people[3].focus, true); assert.strictEqual(v.count, 3);
  G.autoKey(A, 'ok'); G.autoKey(A, 'left'); G.autoKey(A, 'ok');
  assert.deepStrictEqual(A.picked, ['b2', 'a1'], 'OK on a picked face takes it out again');
  for (var i = 0; i < 9; i++) { G.autoKey(A, 'right'); }
  assert.strictEqual(A.focus, 4, 'stops at the right end');
  ok('picker: arrows move, OK toggles, never more than three');

  var B = G.autoCreate(people, null);
  assert.deepStrictEqual(B.picked, []);
  G.autoKey(B, 'down'); assert.strictEqual(B.onStart, true);
  assert.strictEqual(G.autoKey(B, 'ok'), ''); assert.strictEqual(B.screen, 'who', 'Start does nothing with nobody picked');
  G.autoKey(B, 'up'); assert.strictEqual(B.onStart, false);
  for (i = 0; i < 4; i++) { G.autoKey(B, 'right'); }
  G.autoKey(B, 'ok');
  assert.deepStrictEqual(B.picked, ['e5']);
  assert.strictEqual(G.autoCanStart(B), false, 'a baby alone cannot start a session');
  G.autoKey(B, 'left'); G.autoKey(B, 'ok');
  assert.strictEqual(G.autoCanStart(B), true);
  assert.strictEqual(G.autoView(B, {}).people[4].rider, true);
  G.autoKey(B, 'down'); G.autoKey(B, 'ok');
  assert.strictEqual(B.screen, 'long');
  assert.strictEqual(B.sizeFocus, 1, 'Normal is focused');
  G.autoKey(B, 'right'); G.autoKey(B, 'right'); assert.strictEqual(B.sizeFocus, 2);
  G.autoKey(B, 'back'); assert.strictEqual(B.screen, 'who');
  G.autoKey(B, 'ok'); G.autoKey(B, 'left'); G.autoKey(B, 'left'); G.autoKey(B, 'left');
  assert.strictEqual(B.sizeFocus, 0);
  assert.strictEqual(G.autoKey(B, 'ok'), 'begin');
  ok('picker -> Start -> How long?: disabled Start, baby rule, Back, sizes');

  var twelve = [];
  for (i = 0; i < 9; i++) { twelve.push({ id: 'p' + i, name: 'P' + i }); }
  var C = G.autoCreate(G.autoPeople({ family: twelve }), null);          // 9 people: rows of 5 and 4
  G.autoKey(C, 'right'); G.autoKey(C, 'down'); assert.strictEqual(C.focus, 6);
  G.autoKey(C, 'left'); G.autoKey(C, 'left'); assert.strictEqual(C.focus, 5, 'stays in its row');
  G.autoKey(C, 'up'); assert.strictEqual(C.focus, 0);
  for (i = 0; i < 9; i++) { G.autoKey(C, 'right'); }
  assert.strictEqual(C.focus, 4);
  G.autoKey(C, 'down'); assert.strictEqual(C.focus, 8, 'down from above a gap lands on the last face');
  G.autoKey(C, 'down'); assert.strictEqual(C.onStart, true);
  ok('two rows of faces: every face and Start can be reached with arrows');

  var seq = 0;
  function rnd() { seq = (seq * 9301 + 49297) % 233280; return seq / 233280; }
  var envs = Content.ENVS.map(function (e) { return { id: e.id, name: e.title.en }; });
  G.AUTO_SIZES.forEach(function (size, si) {
    var D = G.autoCreate(people, FAMILY.settings);
    D.sizeFocus = si;
    var runs = G.autoPlan(D, envs, rnd);
    assert.strictEqual(runs.length, [3, 5, 8][si]);
    var seenEnv = {}, seenSeed = {};
    runs.forEach(function (r) { assert.ok(!seenEnv[r.env], 'no place twice'); seenEnv[r.env] = 1; assert.ok(!seenSeed[r.seed]); seenSeed[r.seed] = 1; assert.ok(r.minutes === 1 || r.minutes === 2); });
    var st = G.autoSettings(D, 0);
    assert.deepStrictEqual(st.players, [{ id: 'b2', name: 'Ben', color: '#4FB7FF', kind: 'kid', mode: 'play', level: 1, lessons: ['numbers'], avatar: 'prince' }]);
    assert.strictEqual(st.lang, 'en');
    var recipe = window.RunPlayRecipe.build(st);
    assert.ok(G.isValidRecipe(recipe));
    assert.strictEqual(recipe.durationMs, runs[0].minutes * 60000);
    assert.strictEqual(recipe.env, runs[0].env);
  });
  assert.deepStrictEqual(G.autoStatus(null), { on: false, index: 0, total: 0, state: '' });
  ok('session plan: 3 / 5 / 8 runs, a different place and seed each, recipes build from the family');
})();

// ---- pointer mode: the remote moves a cursor and OK is a mouse press
// stage point (1920x1080) -> page point for the current rect, and back through the game's own maths
function page(x, y) {
  var k = Math.min(rect.width / 1920, rect.height / 1080);
  return { clientX: rect.left + (rect.width - 1920 * k) / 2 + x * k, clientY: rect.top + (rect.height - 1080 * k) / 2 + y * k };
}
function fire(type, x, y) { listeners[type](page(x, y)); }
// one physical press the way a desktop Chrome reports it
function press(x, y) { ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (t) { fire(t, x, y); }); }
function centre(z) { return { x: z.x + z.w / 2, y: z.y + z.h / 2 }; }
function zonesNow() {
  var A = app.auto;
  if (A && A.screen === 'run') { return render.autoZones({ screen: 'run', ready: app.state === 'ready', label: A.label }); }
  return render.autoZones(view());
}
function lastPlay() { return playFrames[playFrames.length - 1]; }
function zone(id, i) { return zonesNow().filter(function (z) { return z.id === id && (i === undefined || z.i === i); })[0]; }
async function pressZone(id, i) { var c = centre(zone(id, i)); press(c.x, c.y); await advance(400); }

async function pointerTests() {
  // maths: letterboxed rects, any quality scale (the scale changes canvas pixels, never the CSS rect)
  assert.deepStrictEqual(G.toLogical(960, 540, { left: 0, top: 0, width: 1920, height: 1080 }), { x: 960, y: 540 });
  var p = G.toLogical(100 + 640, 50 + 60 + 360, { left: 100, top: 50, width: 1280, height: 840 });   // 60 px bars above and below
  assert.ok(Math.abs(p.x - 960) < 1e-6 && Math.abs(p.y - 540) < 1e-6);
  p = G.toLogical(0, 0, { left: 0, top: 0, width: 1600, height: 720 });                             // bars left and right
  assert.ok(Math.abs(p.x + 240) < 1e-6 && Math.abs(p.y) < 1e-6, 'a point on a side bar is outside the stage');
  assert.strictEqual(G.toLogical(5, 5, { left: 0, top: 0, width: 0, height: 0 }), null);
  assert.strictEqual(G.zoneAt([{ id: 'a', x: 0, y: 0, w: 100, h: 100 }, { id: 'b', x: 50, y: 50, w: 100, h: 100 }], 60, 60).id, 'b', 'a later box wins');
  assert.strictEqual(G.zoneAt([{ id: 'a', x: 0, y: 0, w: 100, h: 100 }], 101, 50), null);
  ok('page point -> stage point with letterboxing; hit boxes');

  app.input.arrows = false;                       // the key tests above pressed arrows; a TV in pointer mode never does
  var rects = [
    { name: 'scale 1', r: { left: 0, top: 0, width: 1920, height: 1080 }, q: 1 },
    { name: 'scale 0.667, letterboxed', r: { left: 0, top: 0, width: 1280, height: 800 }, q: 0.667 },
    { name: 'offset and pillarboxed', r: { left: 30, top: 20, width: 1700, height: 720 }, q: 0.667 }
  ];
  for (var ri = 0; ri < rects.length; ri++) {
    rect = rects[ri].r;
    canvas.width = Math.round(rect.width * rects[ri].q); canvas.height = Math.round(rect.height * rects[ri].q);
    assert.strictEqual(screen(), 'home');
    press(300, 300); await advance(300);            // anywhere on the first screen
    assert.strictEqual(screen(), 'who', rects[ri].name + ': a press on the first screen opens the picker');
    assert.strictEqual(view().back, 'Home');
    assert.deepStrictEqual(view().hints, [['OK', 'Point and press OK']], 'pointer wording once a pointer was seen and no arrow key');
    assert.strictEqual(view().count, 1);
    // hover: the face under the pointer gets the focus ring, nothing is picked
    var c = centre(zone('face', 3));
    fire('mousemove', c.x, c.y); await advance(80);
    assert.strictEqual(view().people[3].focus, true, 'hover focuses');
    assert.strictEqual(view().count, 1);
    assert.ok(Math.abs(view().pointerAt.x - c.x) < 1 && Math.abs(view().pointerAt.y - c.y) < 1, 'our own pointer marker follows');
    // a press on a face toggles it - once, although five events arrive
    await pressZone('face', 0);
    assert.strictEqual(view().people[0].on, true); assert.strictEqual(view().count, 2);
    await pressZone('face', 0);
    assert.strictEqual(view().people[0].on, false, 'a second press takes it out again');
    await pressZone('face', 0); await pressZone('face', 2);
    assert.strictEqual(view().count, 3);
    await pressZone('face', 3);
    assert.strictEqual(view().count, 3, 'a fourth is refused');
    // the name under a face belongs to it; the gap between rows of controls does nothing
    var z4 = zone('face', 4);
    press(z4.x + z4.w / 2, z4.y + z4.h - 12); await advance(400);
    assert.strictEqual(app.auto.focus, 4, 'the name is part of the hit box');
    press(960, 1000); await advance(400);
    assert.strictEqual(screen(), 'who', 'a press on nothing does nothing');
    // Back button
    c = centre(zone('back'));
    fire('mousemove', c.x, c.y); await advance(80);
    assert.strictEqual(view().backFocus, true);
    assert.strictEqual(view().people.filter(function (x) { return x.focus; }).length, 0, 'only one focus ring');
    await pressZone('back');
    assert.strictEqual(screen(), 'home', 'the on-screen Home button');
    press(900, 700); await advance(300);
    await pressZone('face', 0);
    c = centre(zone('start'));
    fire('mousemove', c.x, c.y); await advance(80);
    assert.strictEqual(view().startFocus, true);
    await pressZone('start');
    assert.strictEqual(screen(), 'long');
    assert.strictEqual(view().back, 'Back');
    c = centre(zone('size', 2));
    fire('mousemove', c.x, c.y); await advance(80);
    assert.strictEqual(view().focus, 2, 'hover focuses a size card');
    await pressZone('back');
    assert.strictEqual(screen(), 'who');
    await pressZone('start');
    await pressZone('size', 0);                      // a press on the card starts
    assert.strictEqual(screen(), 'run', rects[ri].name);
    assert.strictEqual(app.auto.total, 3);
    await until(function () { return app.state === 'playing'; }, 20000, 'playing');
    await advance(3200);                             // the pointer has been still for 3 s
    assert.strictEqual(lastPlay().runStop, false, 'run screen: only the label');
    assert.strictEqual(canvas.style.cursor, 'none', 'cursor hidden during the run');
    assert.strictEqual(document.body.style.cursor, 'none');
    assert.deepStrictEqual(zonesNow().map(function (z) { return z.id; }), ['stop'], 'no Pause button any more');
    // a stray press does nothing - not even on the place where Stop would be
    var sz = centre(zone('stop'));
    press(960, 540); await advance(3200);
    press(sz.x, sz.y); await advance(100);
    assert.strictEqual(app.state, 'playing', 'a press on the hidden Stop only brings it up');
    assert.strictEqual(lastPlay().runStop, true);
    assert.strictEqual(canvas.style.cursor, 'pointer', 'cursor back while the pill is up');
    await advance(3200);
    assert.strictEqual(lastPlay().runStop, false, 'and it goes away again after 3 s');
    assert.strictEqual(canvas.style.cursor, 'none');
    // moving the pointer shows cursor + Stop for 3 s
    fire('mousemove', 800, 500); await advance(100);
    assert.strictEqual(lastPlay().runStop, true, 'a move shows the Stop pill');
    assert.strictEqual(canvas.style.cursor, 'pointer');
    fire('mousemove', 800, 500); await advance(2000);
    assert.strictEqual(lastPlay().runStop, true);
    await advance(1200);
    assert.strictEqual(lastPlay().runStop, false, 'an event without movement does not keep it up');
    fire('mousemove', 820, 500); await advance(2000); fire('mousemove', 840, 500); await advance(2000);
    assert.strictEqual(lastPlay().runStop, true, 'still moving: still shown');
    press(960, 540); press(1700, 900); await advance(400); press(200, 60); await advance(400);
    assert.strictEqual(app.state, 'playing', 'presses elsewhere do nothing while it is shown');
    key(OK); await advance(100);
    assert.strictEqual(app.state, 'paused', 'the OK key still pauses');
    await advance(4000);
    assert.strictEqual(lastPlay().runStop, true, 'paused: the pill and the cursor stay');
    assert.strictEqual(canvas.style.cursor, 'pointer');
    key(OK); await advance(400);                     // (a press within 0.3 s of an OK key counts as the same press)
    assert.strictEqual(app.state, 'playing');
    if (ri === 0) {
      await until(function () { return screen() === 'next'; }, 70000, 'break');
      await advance(500);
      assert.strictEqual(view().back, 'Stop');
      press(960, 1040); await advance(400);
      assert.strictEqual(screen(), 'next', 'outside the panel: nothing');
      c = centre(zone('panel'));
      fire('mousemove', c.x, c.y); await advance(80);
      assert.strictEqual(view().panelFocus, true);
      await pressZone('panel');
      assert.strictEqual(app.state, 'ready', 'a press on the break panel = go now');
      assert.strictEqual(app.auto.index, 1);
      assert.strictEqual(readyDraws[readyDraws.length - 1].runStop, true, 'the press just made keeps the pill up on the countdown');
      await pressZone('stop');                       // Stop while the countdown runs
      assert.strictEqual(screen(), 'end');
      assert.strictEqual(canvas.style.cursor, 'pointer', 'cursor shown on the final screen');
    } else if (ri === 1) {
      await until(function () { return screen() === 'next'; }, 70000, 'break');
      await advance(500);
      await pressZone('back');                       // Stop on the break
      assert.strictEqual(screen(), 'end');
    } else {
      fire('mousemove', 500, 500); await advance(100);
      await pressZone('stop');                       // Stop during the run, while the pill is up
      assert.strictEqual(screen(), 'end');
    }
    assert.strictEqual(view().back, undefined);
    press(1500, 200); await advance(400);
    assert.strictEqual(screen(), 'home', 'a press anywhere on the final screen = home');
  }
  ok('pointer only: every screen at scale 1, 0.667 letterboxed and offset; hover focus; Back button; run screen clean, Stop pill + cursor only for 3 s after a move');

  // one press = one action, whichever events the browser sends
  rect = { left: 0, top: 0, width: 1920, height: 1080 };
  press(500, 500); await advance(400);
  assert.strictEqual(screen(), 'who');
  var before = view().count;
  var f = centre(zone('face', 2));
  fire('touchstart', f.x, f.y); fire('touchend', f.x, f.y); await advance(40);
  fire('mousedown', f.x, f.y); fire('mouseup', f.x, f.y); fire('click', f.x, f.y); await advance(400);
  assert.strictEqual(view().count, before + 1, 'touch + the mouse events that follow it: one toggle');
  listeners.touchend({ changedTouches: [page(f.x, f.y)] }); await advance(400);
  assert.strictEqual(view().count, before, 'touchend alone (coordinates in changedTouches) acts');
  fire('click', f.x, f.y); await advance(400);
  assert.strictEqual(view().count, before + 1, 'click alone acts');
  fire('mouseup', f.x, f.y); fire('click', f.x, f.y); await advance(400);
  assert.strictEqual(view().count, before, 'mouseup + click: once');
  fire('pointerdown', f.x, f.y); fire('mousedown', f.x, f.y); await advance(1500);            // a long press
  assert.strictEqual(view().count, before + 1);
  fire('pointerup', f.x, f.y); fire('mouseup', f.x, f.y); fire('click', f.x, f.y); await advance(400);
  assert.strictEqual(view().count, before + 1, 'the release of a long press does not act again');
  press(f.x, f.y); await advance(400); press(f.x, f.y); await advance(400);
  assert.strictEqual(view().count, before + 1, 'two presses 0.4 s apart are two actions');
  ok('one press = one action: touch, click only, mouseup + click, long press');

  // telemetry for the Mac
  var st = status();
  assert.strictEqual(st.input.pointer, true);
  assert.ok(st.input.moves > 0, 'mouse moves are counted, not listed');
  assert.ok(st.input.last.length <= 12 && st.input.last.length >= 8, 'a ring of the last events');
  assert.ok(st.input.last.every(function (e) { return e.kind === 'click' || e.kind === 'key'; }));
  var lastIn = st.input.last[st.input.last.length - 1];
  assert.strictEqual(lastIn.kind, 'click'); assert.strictEqual(lastIn.via, 'pointerdown'); assert.strictEqual(lastIn.screen, 'who');
  assert.deepStrictEqual(lastIn.also, ['mousedown', 'pointerup', 'mouseup', 'click'], 'which event types arrived for the press');
  assert.ok(Math.abs(lastIn.x - Math.round(f.x)) <= 1 && Math.abs(lastIn.y - Math.round(f.y)) <= 1, 'in stage coordinates');
  sent.length = 0;
  key(RIGHT); await advance(100);
  st = status();
  assert.ok(st, 'a status follows a key in a menu');
  assert.deepStrictEqual([st.input.last[st.input.last.length - 1].kind, st.input.last[st.input.last.length - 1].code], ['key', 39]);
  assert.strictEqual(st.input.arrows, true);
  assert.deepStrictEqual(view().hints, [['<>', 'Move'], ['OK', 'Pick'], ['v', 'Start'], ['Back', 'Home']], 'arrow keys arrive: the arrow hints are back');
  assert.strictEqual(view().pointerAt, undefined);
  sent.length = 0;
  fire('mousemove', 700, 700); await advance(2500);
  assert.ok(sent.length >= 1 && status().input.moves > st.input.moves, 'pointer movement alone reaches the Mac within a few seconds');
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'home');
  ok('status.input: last events with type, place and screen; move count; hints follow what arrives');
}

// ---- the page
(async function () {
  await advance(200);
  assert.strictEqual(app.autoEnabled, true);
  assert.strictEqual(view().screen, 'home');
  assert.strictEqual(idleDraws, 0, 'the home screen replaces the old idle screen');
  assert.deepStrictEqual(view().hints, [['OK', 'Play']]);

  // family cannot be loaded -> friendly screen, OK tries again, Back goes home
  familyAnswer = null;
  key(OK);                                    // the very first key: unlocks sound AND opens the picker
  assert.strictEqual(screen(), 'wait');
  await advance(200);
  assert.strictEqual(screen(), 'nofamily');
  assert.strictEqual(view().screen, 'nofamily');
  assert.strictEqual(status().auto.state, 'nofamily');
  assert.strictEqual(status().state, 'idle');
  key(OK); await advance(200);
  assert.strictEqual(familyGets, 2, 'OK asks again');
  assert.strictEqual(screen(), 'nofamily');
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'home');
  assert.deepStrictEqual(status().auto, { on: false, index: 0, total: 0, state: '' });
  familyAnswer = { ok: true, family: null, settings: null, rev: 0 };
  key(OK); await advance(200);
  assert.strictEqual(screen(), 'nofamily', 'nothing saved yet counts as no family');
  key(BACK);
  familyAnswer = 'hang';
  key(OK); await advance(1000);
  assert.strictEqual(view().loading, true);
  await advance(4500);
  assert.strictEqual(screen(), 'nofamily', 'a request that never answers is given up after 5 s');
  key(BACK);
  familyAnswer = FAMILY;
  ok('family missing, empty or unreachable: friendly screen, never a dead end');

  // navigation through the menus
  key(OK); await advance(200);
  assert.strictEqual(screen(), 'who');
  assert.strictEqual(view().people.length, 5);
  assert.strictEqual(view().people[1].on, true, 'the phone\'s last player is pre-selected');
  assert.strictEqual(view().count, 1);
  key(LEFT); key(OK); await advance(80);       // + Ana
  assert.strictEqual(view().count, 2);
  key(RIGHT); key(RIGHT); key(RIGHT); key(RIGHT); key(OK); await advance(80);   // + the baby
  assert.strictEqual(view().count, 3);
  assert.strictEqual(view().people[4].rider, true);
  key(LEFT); key(OK); await advance(80);
  assert.strictEqual(view().count, 3, 'a fourth is refused');
  assert.strictEqual(view().people[3].dim, true);
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'home', 'Back on the picker goes home');
  key(OK); await advance(200);
  assert.strictEqual(view().count, 1, 'a new visit starts from the saved players again');
  key(LEFT); key(OK);
  key(DOWN); await advance(80);
  assert.strictEqual(view().startFocus, true);
  key(OK); await advance(80);
  assert.strictEqual(screen(), 'long');
  assert.strictEqual(view().focus, 1);
  assert.deepStrictEqual(view().sizes.map(function (s) { return s.sub; }), ['3 runs \u00B7 about 5 min', '5 runs \u00B7 about 10 min', '8 runs \u00B7 about 15 min']);
  key(27); await advance(80);                  // Escape = Back on a desktop
  assert.strictEqual(screen(), 'who');
  key(OK); key(LEFT); await advance(80);
  assert.strictEqual(view().focus, 0);
  assert.ok(prevented > 10, 'arrow keys are kept from the browser');
  ok('remote keys walk Home -> Who\'s playing? -> How long? and back');

  // a Quick session: three runs by themselves
  fetched.length = 0;
  key(OK);
  assert.strictEqual(app.state, 'ready');
  assert.strictEqual(screen(), 'run');
  assert.deepStrictEqual(status().auto, { on: true, index: 1, total: 3, state: 'run' });
  assert.strictEqual(app.auto.total, 3);
  var plan = app.auto.runs.map(function (r) { return r.env; });
  assert.strictEqual(plan.filter(function (e, i) { return plan.indexOf(e) === i; }).length, 3, 'three different places');
  assert.ok(fetched.length > 0, 'the run warms its clips through the normal loading path');
  assert.strictEqual(app.recipe.players.length, 2);
  assert.strictEqual(app.recipe.players[0].name, 'Ana');
  assert.strictEqual(app.camera, false);
  await until(function () { return app.state === 'playing'; }, 20000, 'first run playing');
  assert.ok(/^Run 1 of 3 \u00B7 /.test(readyDraws[readyDraws.length - 1].runLabel));
  await advance(400);
  var fr = playFrames[playFrames.length - 1];
  assert.strictEqual(fr.runLabel, 'Run 1 of 3 \u00B7 ' + app.recipe.title);
  assert.strictEqual(fr.runStop, false, 'nothing but the label on the run screen');
  assert.strictEqual(fr.runButtons, undefined);
  key(OK); assert.strictEqual(app.state, 'paused', 'OK pauses an auto run');
  await advance(400);
  key(OK); assert.strictEqual(app.state, 'playing');
  // build g15: the run was prepared before GO, and a build during play is counted and reported
  assert.strictEqual(prepCalls[prepCalls.length - 1].recipe, app.recipe, 'the renderer was told what this run needs');
  assert.strictEqual(prepCalls[prepCalls.length - 1].frames, G.prepFrames(app.recipe).length, 'with frames of every event to draw once');
  assert.ok(G.prepFrames(app.recipe).length >= app.recipe.events.length * 2, 'two per event, three for an action');
  assert.strictEqual(prepLeft, 0, 'and it was all done before GO');
  assert.strictEqual(typeof render.onBuild, 'function', 'the game listens for builds');
  assert.strictEqual(app.lateBuilds, 0);
  sent.length = 0;
  await advance(1600);
  assert.strictEqual(status().lateBuilds, 0, 'status carries lateBuilds');
  render.onBuild('sign:test:0.6', 12.3);
  assert.strictEqual(app.lateBuilds, 1, 'a build while the run plays is a late build');
  await advance(1600);
  assert.strictEqual(status().lateBuilds, 1);
  var titles = [app.recipe.title], seeds = [app.recipe.id];
  var beforeBreak = fetched.length;
  var stepsBefore = prepSteps.length;
  await until(function () { return screen() === 'next'; }, 70000, 'break after run 1');
  assert.strictEqual(app.state, 'results');
  assert.strictEqual(prepCalls[prepCalls.length - 1].recipe, app.auto.next, 'the next run is prepared during the break');
  prepSteps.length = 0;
  await advance(600);
  assert.ok(prepSteps.length >= 5 && prepLeft === 0, 'a little each frame of the break: ' + prepSteps.length);
  assert.ok(prepSteps.every(function (b) { return b > 0 && b <= 8; }), 'within the frame budget');
  var callsAtBreak = prepCalls.length;
  assert.strictEqual(resultsDraws, 0, 'the plain results screen is never shown in a session');
  await advance(1200);
  var v = view();
  assert.strictEqual(v.screen, 'next');
  assert.strictEqual(v.title, titles[0]);
  assert.strictEqual(v.total, 3); assert.strictEqual(v.done, 1);
  assert.strictEqual(v.players.length, 2);
  assert.ok(v.players[0].stars > 0, 'every call-out earns a star, as in a run without the camera');
  assert.ok(v.secs <= 9 && v.secs >= 8, 'countdown is running: ' + v.secs);
  assert.strictEqual(v.nextName, app.auto.runs[1].name);
  assert.ok(fetched.length > beforeBreak, 'the next run\'s clips are fetched during the break');
  assert.strictEqual(status().auto.state, 'next');
  var firstStars = v.players[0].stars;
  await until(function () { return app.state === 'ready'; }, 12000, 'run 2 starts by itself');
  assert.strictEqual(prepCalls.length, callsAtBreak, 'already prepared in the break: the renderer is not asked again');
  assert.strictEqual(app.lateBuilds, 0, 'the count starts again with each run');
  assert.ok(app.auto.breakMs >= G.AUTO_BREAK_MS - 100, 'after the full break');
  titles.push(app.recipe.title);
  assert.deepStrictEqual(status().auto, { on: true, index: 2, total: 3, state: 'run' });
  await until(function () { return screen() === 'next'; }, 80000, 'break after run 2');
  await advance(1000);
  assert.strictEqual(view().done, 2);
  key(OK);                                     // OK skips the wait
  assert.strictEqual(app.state, 'ready', 'OK starts the next run at once');
  assert.ok(app.auto.breakMs < 2000);
  titles.push(app.recipe.title);
  assert.strictEqual(titles.filter(function (t, i) { return titles.indexOf(t) === i; }).length, 3, 'three different runs: ' + titles.join(', '));
  await until(function () { return screen() === 'end'; }, 80000, 'final screen');
  await advance(200);
  v = view();
  assert.strictEqual(v.screen, 'end');
  assert.strictEqual(v.summary, '3 runs \u00B7 3 minutes of moving');
  assert.ok(v.players[0].stars > firstStars, 'totals add up over the session');
  assert.strictEqual(v.players.length, 2);
  assert.deepStrictEqual(v.hints, [['OK', 'Home']]);
  await advance(30000);
  assert.strictEqual(screen(), 'end', 'it does not start again by itself');
  key(OK); await advance(80);
  assert.strictEqual(screen(), 'home');
  assert.strictEqual(app.state, 'idle');
  assert.strictEqual(status().auto.on, false);
  ok('a session of 3 runs advances by itself, different place each, OK skips the wait, ends on the break screen');

  // Back stops the session
  async function startSession() {
    key(OK); await advance(200);
    assert.strictEqual(screen(), 'who');
    key(DOWN); key(OK); key(OK);
    assert.strictEqual(screen(), 'run');
  }
  await startSession();
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'home', 'Back before anything was played goes home');
  await startSession();
  await until(function () { return app.state === 'playing'; }, 20000);
  await advance(20000);
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'end', 'Back during a run shows the final screen');
  assert.strictEqual(view().summary, '1 run \u00B7 1 minute of moving');
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'home');
  await startSession();
  await until(function () { return screen() === 'next'; }, 90000);
  key(BACK); await advance(80);
  assert.strictEqual(screen(), 'end', 'Back in the break shows the final screen');
  await advance(15000);
  assert.strictEqual(screen(), 'end', 'and no further run starts');
  key(OK); await advance(80);
  ok('Back stops the session from a run and from the break');

  // the phone and the Mac
  var phoneRecipe = window.RunPlayRecipe.build(window.RunPlayRecipe.defaultSettings());
  key(OK); await advance(200);
  msg({ type: 'run', recipe: phoneRecipe });
  assert.strictEqual(app.auto, null);
  assert.strictEqual(app.state, 'ready');
  assert.strictEqual(app.recipe.title, phoneRecipe.title);
  await until(function () { return app.state === 'playing'; }, 20000);
  await advance(300);
  assert.strictEqual(playFrames[playFrames.length - 1].runLabel, undefined, 'a phone run has no session label');
  key(OK); assert.strictEqual(app.state, 'playing', 'OK does not pause a phone run (as before)');
  msg({ type: 'control', action: 'stop' }); await advance(80);
  assert.strictEqual(app.state, 'results');
  assert.ok(resultsDraws > 0, 'a phone run ends on the normal results screen');
  key(OK); await advance(80);
  assert.strictEqual(screen(), 'home');

  await startSession();
  await until(function () { return app.state === 'playing'; }, 20000);
  msg({ type: 'run', recipe: phoneRecipe });
  assert.strictEqual(app.auto, null, 'a phone run takes over in the middle of an auto run');
  assert.strictEqual(app.state, 'ready');
  assert.strictEqual(status().auto.on, false);
  await until(function () { return app.state === 'results'; }, 140000, 'phone run finishes normally');
  await advance(21000);
  assert.strictEqual(screen(), 'home', 'results go home after 20 s as before');

  await startSession();
  await until(function () { return screen() === 'next'; }, 90000);
  msg({ type: 'run', recipe: phoneRecipe });
  assert.strictEqual(app.auto, null);
  await advance(12000);
  assert.strictEqual(app.recipe.title, phoneRecipe.title, 'the break does not start an auto run over the phone\'s run');
  msg({ type: 'control', action: 'stop' }); await advance(80); key(OK); await advance(80);

  await startSession();
  await until(function () { return app.state === 'playing'; }, 20000);
  msg({ type: 'prepare', title: 'Camera Run', env: 'school', players: [{ name: 'Ana', color: '#FF6B6B' }] });
  assert.strictEqual(app.auto, null);
  assert.strictEqual(app.state, 'prepare', 'prepare takes over');
  msg({ type: 'control', action: 'stop' }); await advance(80);
  assert.strictEqual(screen(), 'home');

  await startSession();
  await until(function () { return app.state === 'playing'; }, 20000);
  msg({ type: 'control', action: 'pause' }); assert.strictEqual(app.state, 'paused');
  msg({ type: 'control', action: 'resume' }); assert.strictEqual(app.state, 'playing');
  msg({ type: 'control', action: 'stop' }); await advance(80);
  assert.strictEqual(screen(), 'home', 'control stop ends the session');
  await startSession();
  await until(function () { return app.state === 'playing'; }, 20000);
  msg({ type: 'auto', action: 'stop' }); await advance(80);
  assert.strictEqual(screen(), 'home', '{type:auto, action:stop} ends the session');
  msg({ type: 'auto', action: 'stop' });        // nothing to stop: no error
  msg({ type: 'auto', action: 'key', key: 'ok' }); await advance(200);
  assert.strictEqual(screen(), 'who', 'the Mac can press a remote key');
  msg({ type: 'auto', action: 'key', key: 'back' }); await advance(80);
  assert.strictEqual(screen(), 'home');
  key(OK); await advance(200);
  msg({ type: 'reload' });
  assert.strictEqual(reloads, 1);
  key(BACK);
  ok('phone run / prepare take over, control stop and the auto stop message end the session');

  // a menu left alone goes home
  key(OK); await advance(200);
  await advance(181000);
  assert.strictEqual(screen(), 'home');
  ok('a menu nobody touches goes back to the first screen');

  await pointerTests();

  assert.strictEqual(app.errorCount, 0, 'no frame errors');
  console.log('\n' + passed + ' passed, 0 failed');
})().catch(function (e) { console.error(e); process.exit(1); });
