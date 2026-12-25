// Builds a synthetic run log in the exact format the TV uploads (uses tv/game.js's own recorder).
//   node proto/parent/replay/test/make-sample.js > sample.json
'use strict';
var path = require('path');
var G = require(path.join(__dirname, '..', '..', '..', 'tv', 'game.js'));
var R = require(path.join(__dirname, '..', '..', '..', 'shared', 'recipe.js'));

function build(opts) {
  opts = opts || {};
  var seed = 7;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  var settings = R.defaultSettings();
  settings.minutes = 1;
  var recipe = R.build(settings);
  var startedWall = opts.startedWall || 1798240000000;
  var log = G.createRunLog(recipe, {
    id: opts.id || G.makeRecId(startedWall, 0.5), build: 'g6',
    userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) synthetic sample',
    canvas: { width: 1920, height: 1080, cssWidth: 1920, cssHeight: 1080 }, dpr: 1,
    window: { width: 1920, height: 1080 }, screen: { width: 1920, height: 1080 },
    fullscreen: true, video: false, recStartedAt: startedWall
  });
  var at = 0, tMs = -1, state = 'ready', said = -1, i;
  G.recEvent(log, at, 'state', { state: 'ready', tMs: 0 });
  G.recEvent(log, at, 'warmStart', { total: 24 });
  var warmEnd = 2300, countStart = 2550, playStart = countStart + 4000, counted = -1;
  var warmDone = false;
  var end = playStart + recipe.durationMs;
  while (at < end) {
    var dt = 16.7 + (rnd() - 0.5) * 1.2;
    if (rnd() < 0.012) { dt += 20 + rnd() * 30; }               // small hitches
    if (Math.abs(at - (playStart + 21650)) < 9) { dt = 143; }    // one big hitch
    if (Math.abs(at - (playStart + 40200)) < 9) { dt = 78; }
    at += dt;
    if (!warmDone && at >= warmEnd) {
      warmDone = true;
      G.recEvent(log, at, 'warmEnd', { total: 24, ok: 23, failed: 1, ms: 2300, cut: false });
    }
    if (state === 'ready' && at >= countStart) {
      var step = Math.min(3, Math.floor((at - countStart) / 1000));
      if (step > counted) {
        counted = step;
        G.recEvent(log, at, 'count', { step: step, label: String([3, 2, 1, 'GO'][step]) });
        G.recEvent(log, at + 40, 'clipStart', { k: 'count', i: step, j: 0, src: 'count' });
      }
      if (at >= playStart) {
        state = 'playing'; tMs = 0;
        log.runStartMs = Math.round(at * 10) / 10; log.startedAt = startedWall + Math.round(at);
        G.recEvent(log, at, 'state', { state: 'playing', tMs: 0 });
      }
    } else if (state === 'playing') {
      tMs += Math.min(dt, 100);
      for (i = said + 1; i < recipe.events.length && recipe.events[i].t <= tMs; i++) {
        said = i;
        var late = i === 1 ? 620 : (i === 2 ? 260 : 30 + rnd() * 60);
        G.recEvent(log, at, 'callout', { i: i, t: recipe.events[i].t, tMs: Math.round(tMs * 10) / 10, clips: recipe.events[i].say.length });
        if (i === 4) {
          G.recEvent(log, at + 15, 'clipFail', { k: 'callout', i: i, j: 0, error: 'NotSupportedError: synthetic failure', src: 'x' });
        } else {
          G.recEvent(log, at + late, 'clipStart', { k: 'callout', i: i, j: 0, src: 'x' });
          G.recEvent(log, at + late + 1500, 'clipEnd', { k: 'callout', i: i, j: 0 });
        }
        if (i === 3) { G.recEvent(log, at + 2200, 'judge', { playerId: recipe.players[0].id, tMs: Math.round(tMs + 2200), applied: true }); }
        if (i === 5) { G.recEvent(log, at + 300, 'error', { where: 'window', message: 'Synthetic error for the viewer', source: 'game.js', line: 1 }); }
      }
    }
    G.recFrame(log, at, dt, 4 + rnd() * 3 + (dt > 60 ? dt * 0.8 : 0), 5 + rnd() * 3 + (dt > 60 ? dt * 0.85 : 0), tMs);
  }
  log.events.sort(function (a, b) { return a.at - b.at; });
  G.recEvent(log, at, 'state', { state: 'results', tMs: recipe.durationMs });
  G.recEvent(log, at, 'end', { endedBy: 'finished', tMs: recipe.durationMs });
  log.endedBy = 'finished';
  log.endTMs = recipe.durationMs;
  return G.serializeRunLog(log);
}

module.exports = { build: build };
if (require.main === module) { process.stdout.write(JSON.stringify(build())); }
