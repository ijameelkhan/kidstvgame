/* node tv/dev/prep.test.js
   The rule of build g15: everything a run draws is built BEFORE it starts. The real renderer (tv/render.js)
   runs here against a stand-in canvas; every build it reports is counted, and a whole run with every kind of
   event must report none after GO. */
'use strict';
var assert = require('assert');
var path = require('path');

var canvases = 0;
function fakeCtx() {
  var store = {};
  return new Proxy(store, {
    get: function (o, k) {
      if (k === 'measureText') { return function (t) { return { width: String(t).length * 50 }; }; }
      if (k === 'getContextAttributes') { return function () { return {}; }; }
      if (k in o) { return o[k]; }
      return function () { return undefined; };
    },
    set: function (o, k, v) { o[k] = v; return true; }
  });
}
function fakeCanvas() {
  canvases++;
  var c = { width: 300, height: 150, style: {}, _ctx: null };
  c.getContext = function () { if (!c._ctx) { c._ctx = fakeCtx(); } return c._ctx; };
  c.getBoundingClientRect = function () { return { left: 0, top: 0, width: 1920, height: 1080 }; };
  return c;
}
var listeners = {};
global.window = global;
global.innerWidth = 1920; global.innerHeight = 1080; global.devicePixelRatio = 1;
global.addEventListener = function (t, f) { listeners[t] = f; };
global.document = { createElement: function () { return fakeCanvas(); } };
global.RUNPLAY_NO_BOOT = true;

require(path.join(__dirname, '..', 'render.js'));
var R = global.RunPlayRender;
var G = require(path.join(__dirname, '..', 'game.js'));
G = G.RunPlayGame || G;

var passed = 0;
function ok(name) { passed++; console.log('ok   - ' + name); }

var players = [
  { id: 'a', name: 'Ana', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 1, lessons: [], avatar: 'doll', lang: 'en' },
  { id: 'b', name: 'Ben', color: '#4FB7FF', kind: 'kid', mode: 'play', level: 1, lessons: [], avatar: 'prince', lang: 'en' },
  { id: 'c', name: 'Cleo', color: '#2ED3A6', kind: 'kid', mode: 'play', level: 1, lessons: [], avatar: 'princess', lang: 'en' }
];
var T = 0;
function ev(type, extra) {
  var e = { t: T + 1500, hitT: T + 6000, type: type, target: 'all', banner: { top: 'PIP SAYS', main: 'GO!', sub: '' }, say: [], funnyOops: [], trick: false };
  for (var k in extra) { e[k] = extra[k]; }
  T += 6500;
  return e;
}
function q(target, doors, answer, sub) {
  return ev('question', { target: target, banner: { top: 'PIP SAYS', main: 'WHICH ONE?', sub: sub || '' }, lesson: 'x', doors: doors, answer: answer || 0 });
}
function makeRecipe(id) {
  T = 0;
  var events = [
    ev('move', { move: 'jump' }),
    ev('move', { move: 'duck', target: 'a', banner: { top: 'PIP SAYS', main: 'ANA, DUCK!', sub: '' } }),
    ev('move', { move: 'left' }),
    ev('move', { move: 'right', target: 'b', funnyOops: ['c'] }),
    ev('move', { move: 'jump', trick: true, banner: { top: '', main: 'JUMP!', sub: '' } }),
    q('a', [{ kind: 'emoji', emoji: '\uD83D\uDC1F', label: 'fish' }, { kind: 'emoji', emoji: '\uD83D\uDC35', label: 'monkey' }, { kind: 'emoji', emoji: '\uD83D\uDC37', label: 'pig' }]),
    q('all', [{ kind: 'emoji', emoji: '\uD83D\uDC1F', label: 'fish \u00B7 pez' }, { kind: 'emoji', emoji: '\uD83D\uDC35', label: 'monkey \u00B7 mono' }], 1, '\u00A1TODOS!'),
    q('b', [{ kind: 'emoji', emoji: '\uD83C\uDF4E' }, { kind: 'emoji', emoji: '\uD83C\uDF4C' }]),
    q('b', [{ kind: 'count', n: 1, item: 'lemon' }, { kind: 'count', n: 6, item: 'lemon' }, { kind: 'count', n: 9, item: 'apple' }], 1),
    q('a', [{ kind: 'text', text: 'K' }, { kind: 'text', text: 'G' }, { kind: 'text', text: 'A' }], 2),
    q('all', [{ kind: 'text', text: '10' }, { kind: 'text', text: '7' }]),
    q('c', [{ kind: 'shape', shape: 'triangle', color: '#FF6B6B' }, { kind: 'shape', shape: 'circle', color: '#4FB7FF' }, { kind: 'shape', shape: 'square', color: '#2ED3A6' }]),
    q('a', [{ kind: 'color', color: '#6C4DF6' }, { kind: 'color', color: '#FFC93C' }, { kind: 'color', color: '#8B5A2B' }]),
    q('b', [{ kind: 'emoji', emoji: '\uD83D\uDC1F', label: 'fish' }, { kind: 'emoji', emoji: '\uD83D\uDC37', label: 'pig' }], 1)   // signs seen before
  ];
  return { v: 1, id: id, title: 'Test Run', env: 'school', durationMs: T + 3000, players: players, events: events };
}

var builds = [];
R.onBuild = function (what, ms) { builds.push(what); };
var screen = fakeCanvas();
R.init(screen);

function countdown(recipe, prepared) {
  var left = prepared ? R.prepareRun(recipe, G.prepFrames(recipe)) : 0, frames = 0;
  for (var f = 0; f < 120 || left > 0; f++) {
    if (left > 0) { left = R.prepStep(0); frames++; }                    // budget 0: one job a frame, the slowest case
    R.drawReady({ title: recipe.title, env: recipe.env, players: recipe.players, count: [3, 2, 1, 'GO'][Math.min(3, f >> 5)] });
    assert.ok(f < 5000, 'preparation ends');
  }
  return frames;
}
function play(recipe, hook) {
  var st = G.createState(recipe), n = 0;
  for (var t = 0; t < recipe.durationMs; t += 23) {
    G.scoreStep(recipe, st, t);
    st.wallMs = t;
    R.drawPlay(G.computeFrame(recipe, t, st));
    if (hook) { hook(t); }
    n++;
  }
  return n;
}

// 1. the old way (nothing prepared) builds during the run - the check below can see builds at all
var r0 = makeRecipe('r0');
countdown(r0, false);
builds.length = 0;
play(r0);
assert.ok(builds.length > 0, 'unprepared: signs are built when first drawn');
assert.ok(builds.every(function (b) { return /^sign:/.test(b); }), 'and only signs: ' + builds.join(','));
ok('nothing prepared: ' + builds.length + ' builds during the run (the control)');

// 2. prepared: nothing after GO
R.prepareRun(null);
assert.strictEqual(R.spriteBytes() > 0, true, 'the backgrounds stay');
var r1 = makeRecipe('r1');
builds.length = 0; canvases = 0;
var prepFramesUsed = countdown(r1, true);
var before = builds.length, canvasesBefore = canvases;
assert.ok(before >= 21 * 3, 'every sign in three sizes was built before GO: ' + before);
var lazy0 = R._signStats.lazy;
builds.length = 0; canvases = 0;
var frames = play(r1);
assert.deepStrictEqual(builds, [], 'no build after GO');
assert.strictEqual(canvases, 0, 'no canvas created after GO');
assert.strictEqual(R._signStats.lazy, lazy0, 'no sign built when drawn');
ok('prepared: ' + before + ' builds and ' + canvasesBefore + ' canvases before GO (over ' + prepFramesUsed + ' frames), 0 during ' + frames + ' frames of play');

// 3. the next run of a session is prepared during the break: nothing new at its countdown or in its play
var r2 = makeRecipe('r2');
r2.env = 'sea';                                                           // not registered here: falls back, as on the TV
var left = R.prepareRun(r2, G.prepFrames(r2));
assert.strictEqual(left, r2.events.length * 2, 'same signs as the last run: only the frames to warm are queued');
while (left > 0) { left = R.prepStep(8); }
builds.length = 0; canvases = 0;
assert.strictEqual(R.prepareRun(r2, null), 0, 'asked again at the countdown: nothing to do');
countdown(r2, false);
play(r2);
assert.deepStrictEqual(builds, []);
assert.strictEqual(canvases, 0);
ok('a run prepared during the break: 0 builds in its countdown and play');

// 4. a resize that changes nothing does nothing; a real one rebuilds before the next frame needs it
builds.length = 0;
listeners.resize();
assert.deepStrictEqual(builds, [], 'same size: canvas and caches untouched');
global.innerWidth = 1280; global.innerHeight = 720;
listeners.resize();
assert.ok(/^resize:/.test(builds[0]), 'a real resize is reported: ' + builds[0]);
left = R.prepStep(0);
assert.ok(left > 0, 'the wanted signs are queued again at the new size');
while (left > 0) { left = R.prepStep(8); }
builds.length = 0;
play(r2);
assert.deepStrictEqual(builds, [], 'and the run goes on without building');
global.innerWidth = 1920; global.innerHeight = 1080;
listeners.resize();
ok('resize: nothing when the size is unchanged; rebuilt off the run after a real one');

// 5. the budget is kept: a step stops once the time is used up, and frees are complete
var r3 = makeRecipe('r3');
r3.events = r3.events.concat([q('a', [{ kind: 'text', text: 'Z' }, { kind: 'text', text: 'Y' }])].map(function (e) { e.t = r3.durationMs - 2000; e.hitT = r3.durationMs - 500; return e; }));
R.prepareRun(null);
left = R.prepareRun(r3, null);
assert.strictEqual(left, 23 * 3, '23 different signs, three sizes each');
assert.strictEqual(R.prepStep(0), left - 1, 'budget 0: one job');
R.prepareRun(null);
var bg = R.spriteBytes();
assert.ok(bg > 0 && bg <= 4 * 1920 * 1080 * 4, 'only backgrounds and the spare canvas are left: ' + bg);
ok('prepStep(0) does one job; prepareRun(null) frees every sign');

// 6. part timings for the log
R.timeParts = true;
play(makeRecipe('r4'), null);
var P = R.parts;
['env', 'doors', 'ob', 'run', 'hud', 'banner', 'end'].forEach(function (k) { assert.strictEqual(typeof P[k], 'number', k); assert.ok(P[k] >= 0); });
ok('drawPlay reports where its time went');

console.log('\n' + passed + ' passed, 0 failed');
