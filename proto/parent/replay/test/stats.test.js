// node proto/parent/replay/test/stats.test.js
'use strict';
var assert = require('assert');
var S = require('../stats.js');
var sample = require('./make-sample.js');

var passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   - ' + name); }
  catch (e) { failed++; console.log('FAIL - ' + name + '\n       ' + (e && e.message)); }
}

function tiny() {
  // 10 frames: 3 before play, 7 in play; deltas chosen so the answers are obvious
  var dt = [0, 16, 16, 20, 20, 30, 60, 120, 20, 20];
  var at = [], t = 0, runT = [], draw = [], work = [];
  for (var i = 0; i < dt.length; i++) { t += dt[i]; at.push(t); runT.push(i < 3 ? -1 : (i - 3) * 20); draw.push(5); work.push(6); }
  return {
    id: 'run-20261225-120000-abcd', build: 'g6', recipe: { title: 'T', env: 'space', durationMs: 60000,
      events: [{ t: 40, type: 'move', target: 'all', banner: { main: 'JUMP!' } }, { t: 100, type: 'move', target: 'p1', banner: { main: 'DUCK!' } },
        { t: 120, type: 'move', target: 'p1', banner: { main: 'LEFT!' } }] },
    runStartMs: 52, startedAt: 1000052, recStartedAt: 1000000, video: false, endedBy: 'stopped',
    frames: { n: 10, cap: 100, dropped: 0, at: at, dt: dt, draw: draw, work: work, runT: runT },
    events: [
      { at: 0, type: 'state', state: 'ready' }, { at: 1, type: 'warmStart', total: 4 },
      { at: 10, type: 'warmEnd', total: 4, ok: 3, failed: 1, ms: 900, cut: false },
      { at: 12, type: 'count', step: 0, label: '3' }, { at: 30, type: 'count', step: 3, label: 'GO' },
      { at: 52, type: 'state', state: 'playing' },
      { at: 105, type: 'callout', i: 0, t: 40, tMs: 45, clips: 1 },
      { at: 180, type: 'clipStart', k: 'callout', i: 0, j: 0 }, { at: 250, type: 'clipEnd', k: 'callout', i: 0, j: 0 },
      { at: 260, type: 'callout', i: 1, t: 100, tMs: 100, clips: 2 },
      { at: 262, type: 'clipFail', k: 'callout', i: 1, j: 0, error: 'NotAllowedError: x' },
      { at: 270, type: 'error', where: 'window', message: 'boom' },
      { at: 300, type: 'callout', i: 2, t: 120, tMs: 120, clips: 1 },
      { at: 322, type: 'state', state: 'results' }
    ]
  };
}

test('id validation', function () {
  assert.strictEqual(S.isValidRecId('run-20261225-120000-abcd'), true);
  assert.strictEqual(S.isValidRecId('abc12'), false);
  assert.strictEqual(S.isValidRecId('../etc/passwd'), false);
  assert.strictEqual(S.isValidRecId('a.b.c.d.e'), false);
  assert.strictEqual(S.isValidRecId(new Array(66).join('a')), false);
  assert.strictEqual(S.isValidRecId(null), false);
});

test('summary stats from a small hand-made log', function () {
  var s = S.summarize(tiny());
  assert.strictEqual(s.title, 'T'); assert.strictEqual(s.env, 'space'); assert.strictEqual(s.build, 'g6');
  assert.strictEqual(s.frames, 10);
  assert.strictEqual(s.playFrames, 7);                       // 20,20,30,60,120,20,20
  assert.strictEqual(s.worstMs, 120);
  assert.strictEqual(s.worstIndex, 7);
  assert.deepStrictEqual([s.over25, s.over50, s.over100], [3, 2, 1]);
  assert.strictEqual(s.avgMs, 41.4);                         // 290 / 7
  assert.strictEqual(s.avgFps, 24.1);
  assert.strictEqual(s.warmMs, 900);
  assert.deepStrictEqual(s.warm, { total: 4, ok: 3, failed: 1, cut: false });
  assert.strictEqual(s.errors, 1);
  assert.strictEqual(s.video, false);
  assert.strictEqual(s.endedBy, 'stopped');
  assert.strictEqual(s.avgDrawMs, 5);
});

test('summary copes with empty and broken logs', function () {
  var s = S.summarize({});
  assert.strictEqual(s.frames, 0); assert.strictEqual(s.avgFps, 0); assert.strictEqual(s.worstMs, 0);
  assert.strictEqual(S.summarize(null).frames, 0);
  var noPlay = tiny(); noPlay.frames.runT = noPlay.frames.runT.map(function () { return -1; });
  assert.strictEqual(S.summarize(noPlay).playFrames, 9);     // falls back to every frame but the first
});

test('call-out table: lateness, failures, silence', function () {
  var rows = S.callouts(tiny());
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].main, 'JUMP!');
  assert.strictEqual(rows[0].schedAt, 100);                  // called at 105 with the clock 5 ms past t
  assert.strictEqual(rows[0].lateMs, 80);
  assert.strictEqual(rows[0].status, 'good');
  assert.strictEqual(rows[0].clips[0].endAt, 250);
  assert.strictEqual(rows[1].status, 'failed');
  assert.strictEqual(rows[1].error, 'NotAllowedError: x');
  assert.strictEqual(rows[1].lateMs, null);
  assert.strictEqual(rows[2].status, 'silent');
  assert.strictEqual(S.latenessClass(149), 'good');
  assert.strictEqual(S.latenessClass(150), 'warn');
  assert.strictEqual(S.latenessClass(400), 'bad');
  assert.strictEqual(S.latenessClass(null), 'silent');
});

test('time mapping between log time and run time', function () {
  var log = tiny();
  assert.strictEqual(S.frameIndexAt(log, -5), 0);
  assert.strictEqual(S.frameIndexAt(log, 16), 1);
  assert.strictEqual(S.frameIndexAt(log, 31), 1);
  assert.strictEqual(S.frameIndexAt(log, 99999), 9);
  assert.strictEqual(S.frameIndexAt({}, 5), -1);
  assert.strictEqual(S.runTimeAt(log, 20), -1);
  assert.strictEqual(S.runTimeAt(log, 52), 0);
  assert.strictEqual(S.logTimeAtRun(log, 40), 102);
  assert.strictEqual(S.logTimeAtRun(log, 99999), -1);
  assert.strictEqual(S.countAt(log, 5), 3);
  assert.strictEqual(S.countAt(log, 40), 'GO');
  assert.strictEqual(S.stateAt(log, 40), 'ready');
  assert.strictEqual(S.stateAt(log, 60), 'playing');
  assert.strictEqual(S.stateAt(log, 400), 'results');
});

test('columnMax keeps the worst frame visible when zoomed out', function () {
  var log = tiny();
  var cols = S.columnMax(log, 0, 330, 3);
  assert.strictEqual(Math.max.apply(null, cols), 120);
  assert.strictEqual(cols.length, 3);
  assert.deepStrictEqual(S.columnMax(log, 0, 0, 4), [0, 0, 0, 0]);
  assert.deepStrictEqual(S.columnMax({}, 0, 100, 2), [0, 0]);
});

test('synthetic sample (built with the TV recorder) summarizes sensibly', function () {
  var log = sample.build();
  var s = S.summarize(log);
  assert.ok(S.isValidRecId(log.id), log.id);
  assert.ok(s.frames > 3000, 'frames ' + s.frames);
  assert.ok(s.avgFps > 50 && s.avgFps < 61, 'fps ' + s.avgFps);
  assert.strictEqual(s.worstMs, 143);
  assert.ok(s.over100 >= 1 && s.over50 >= 2);
  var rows = S.callouts(log);
  assert.strictEqual(rows.length, log.recipe.events.length);
  assert.strictEqual(rows[1].status, 'bad');
  assert.strictEqual(rows[4].status, 'failed');
  assert.ok(Math.abs(rows[0].schedAt - (log.runStartMs + log.recipe.events[0].t)) < 40);
  JSON.parse(JSON.stringify(log));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
