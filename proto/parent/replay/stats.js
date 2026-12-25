/* RunPlay replay viewer - pure helpers over a saved run log (see CONTRACT.md "Run recordings").
 * Loads in the browser (global RunPlayReplayStats) and in Node for tests.
 */
(function () {
  'use strict';

  var REC_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
  function isValidRecId(id) { return typeof id === 'string' && REC_ID_RE.test(id); }

  function framesOf(log) {
    var f = (log && log.frames) || {};
    return {
      n: Math.max(0, Math.min(f.n || 0, (f.at || []).length)),
      at: f.at || [], dt: f.dt || [], draw: f.draw || [], work: f.work || [], runT: f.runT || [],
      dropped: f.dropped || 0
    };
  }

  function eventsOf(log) { return (log && log.events) || []; }

  // Index of the last frame whose time is <= at (0 when at is before the first frame; -1 when there are none).
  function frameIndexAt(log, at) {
    var f = framesOf(log);
    if (!f.n) { return -1; }
    var lo = 0, hi = f.n - 1;
    if (at <= f.at[0]) { return 0; }
    if (at >= f.at[hi]) { return hi; }
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (f.at[mid] <= at) { lo = mid; } else { hi = mid - 1; }
    }
    return lo;
  }

  // Run clock (ms) at a log time; -1 outside play.
  function runTimeAt(log, at) {
    var i = frameIndexAt(log, at);
    if (i < 0) { return -1; }
    var f = framesOf(log);
    return f.runT[i];
  }

  // Log time at which the run clock first reached tMs (for seeking from a call-out), or -1.
  function logTimeAtRun(log, tMs) {
    var f = framesOf(log);
    for (var i = 0; i < f.n; i++) {
      if (f.runT[i] >= tMs && f.runT[i] >= 0) { return f.at[i]; }
    }
    return -1;
  }

  function percentile(sorted, p) {
    if (!sorted.length) { return 0; }
    var i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
    return sorted[i];
  }

  function round1(v) { return Math.round(v * 10) / 10; }

  // Headline numbers. Frame statistics cover play frames only (runT >= 0); if the run never
  // reached play they cover every frame. The very first frame is skipped (its delta is meaningless).
  function summarize(log) {
    var f = framesOf(log);
    var recipe = (log && log.recipe) || {};
    var evs = eventsOf(log);
    var dts = [];
    var sum = 0, worst = 0, worstAt = -1, worstIndex = -1, over25 = 0, over50 = 0, over100 = 0;
    var drawSum = 0, drawMax = 0, workMax = 0, playFrames = 0, i;
    var anyPlay = false;
    for (i = 0; i < f.n; i++) { if (f.runT[i] >= 0) { anyPlay = true; break; } }
    for (i = 1; i < f.n; i++) {
      if (anyPlay && f.runT[i] < 0) { continue; }
      var d = f.dt[i];
      playFrames++;
      dts.push(d);
      sum += d;
      if (d > worst) { worst = d; worstAt = f.at[i]; worstIndex = i; }
      if (d > 25) { over25++; }
      if (d > 50) { over50++; }
      if (d > 100) { over100++; }
      drawSum += f.draw[i] || 0;
      if ((f.draw[i] || 0) > drawMax) { drawMax = f.draw[i]; }
      if ((f.work[i] || 0) > workMax) { workMax = f.work[i]; }
    }
    dts.sort(function (a, b) { return a - b; });
    var warm = null, errors = 0;
    for (i = 0; i < evs.length; i++) {
      if (evs[i].type === 'warmEnd') { warm = evs[i]; }
      if (evs[i].type === 'error') { errors++; }
    }
    return {
      id: (log && log.id) || '',
      title: recipe.title || '', env: recipe.env || '', lang: recipe.lang || '',
      durationMs: recipe.durationMs || 0,
      build: (log && log.build) || '',
      endedBy: (log && log.endedBy) || '',
      startedAt: (log && log.startedAt) || 0,
      recStartedAt: (log && log.recStartedAt) || 0,
      runStartMs: log && typeof log.runStartMs === 'number' ? log.runStartMs : -1,
      recordedMs: f.n ? f.at[f.n - 1] : 0,
      frames: f.n, playFrames: playFrames, dropped: f.dropped,
      avgFps: sum > 0 ? round1(1000 * playFrames / sum) : 0,
      avgMs: playFrames ? round1(sum / playFrames) : 0,
      p95Ms: round1(percentile(dts, 0.95)), p99Ms: round1(percentile(dts, 0.99)),
      worstMs: round1(worst), worstAt: worstAt, worstIndex: worstIndex,
      over25: over25, over50: over50, over100: over100,
      avgDrawMs: playFrames ? round1(drawSum / playFrames) : 0, maxDrawMs: round1(drawMax), maxWorkMs: round1(workMax),
      warmMs: warm ? (warm.ms || 0) : 0,
      warm: warm ? { total: warm.total || 0, ok: warm.ok || 0, failed: warm.failed || 0, cut: !!warm.cut } : null,
      video: !!(log && log.video),
      errors: errors,
      fullscreen: !!(log && log.fullscreen),
      canvas: (log && log.canvas) || null, dpr: (log && log.dpr) || 0,
      userAgent: (log && log.userAgent) || ''
    };
  }

  // good < 150 ms, warn < 400 ms, bad beyond; 'failed' / 'silent' when no clip ever started.
  function latenessClass(ms) {
    if (typeof ms !== 'number' || isNaN(ms)) { return 'silent'; }
    var a = Math.abs(ms);                        // g7 starts clips early on purpose: early counts like late
    if (a < 150) { return 'good'; }
    if (a < 400) { return 'warn'; }
    return 'bad';
  }

  // One row per call-out: when it was due (log time), when its first clip really started, how late.
  function callouts(log) {
    var evs = eventsOf(log);
    var recipe = (log && log.recipe) || {};
    var revs = recipe.events || [];
    var rows = [];
    var byI = {};
    var i, e, cur;
    // Since build g7 a clip is armed and started BEFORE its call-out's moment, so its events can
    // come before the 'callout' event: collect the call-outs first, then attach clips by index.
    for (i = 0; i < evs.length; i++) {
      e = evs[i];
      if (e.type !== 'callout') { continue; }
      var rev = revs[e.i] || {};
      cur = {
        i: e.i, t: e.t, tMs: e.tMs,
        main: (rev.banner && rev.banner.main) || '', target: rev.target || '', kind: rev.type || '',
        trick: !!rev.trick,
        schedAt: round1(e.at - ((e.tMs || 0) - (e.t || 0))),   // when the run clock crossed t
        calledAt: e.at,
        startAt: null, lateMs: null, clips: [], expected: e.clips || 0,
        path: null, armedMs: null, leadMs: null, latMs: null, ready: null,   // g7: pre-arm and latency figures
        started: 0, ended: 0, failed: 0, error: '', status: 'silent'
      };
      rows.push(cur);
      byI[e.i] = cur;
    }
    for (i = 0; i < evs.length; i++) {
      e = evs[i];
      if (e.k !== 'callout') { continue; }
      cur = byI[e.i];
      if (!cur) { continue; }
      if (e.type === 'clipStart') {
        cur.started++;
        // Web Audio clips (build g8) log when the sound was really due out of the speakers
        var heard = typeof e.heardAt === 'number' ? e.heardAt : e.at;
        cur.clips.push({ j: e.j, startAt: heard, endAt: null });
        if (cur.path === null) { cur.path = e.path || 'element'; }
        if (cur.startAt === null) {
          cur.startAt = heard; cur.lateMs = round1(heard - cur.schedAt);
          if (typeof e.lat === 'number') { cur.latMs = e.lat; }
        }
      } else if (e.type === 'clipEnd') {
        cur.ended++;
        for (var c = cur.clips.length - 1; c >= 0; c--) {
          if (cur.clips[c].j === e.j && cur.clips[c].endAt === null) { cur.clips[c].endAt = e.at; break; }
        }
      } else if (e.type === 'clipFail' || e.type === 'clipTimeout') {
        cur.failed++;
        if (e.error) { cur.error = e.error; } else if (!cur.error) { cur.error = 'timed out'; }
      } else if (e.type === 'clipArm' && !e.j && cur.armedMs === null) {
        cur.armedMs = round1(cur.schedAt - e.at);              // loaded this long before its moment
      } else if (e.type === 'clipSched' && !e.j && cur.leadMs === null) {
        cur.leadMs = round1(cur.schedAt - e.at);               // put on the audio clock this early
        cur.ready = true;
      } else if (e.type === 'clipPlayCall' && !e.j && cur.leadMs === null) {
        cur.leadMs = round1(cur.schedAt - e.at);               // play() went out this early
        cur.ready = e.ready === true;
      }
    }
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      if (row.startAt !== null) { row.status = latenessClass(row.lateMs); }
      else if (row.failed > 0) { row.status = 'failed'; }
      else { row.status = 'silent'; }
    }
    return rows;
  }

  // Largest frame delta in each of `cols` equal slices of [t0, t1): what the timeline draws when zoomed out.
  function columnMax(log, t0, t1, cols) {
    var out = new Array(cols);
    var k;
    for (k = 0; k < cols; k++) { out[k] = 0; }
    var f = framesOf(log);
    if (!f.n || !(t1 > t0) || cols < 1) { return out; }
    var span = t1 - t0;
    var i = frameIndexAt(log, t0);
    if (i < 0) { i = 0; }
    for (; i < f.n; i++) {
      var a = f.at[i];
      if (a < t0) { continue; }
      if (a >= t1) { break; }
      k = Math.min(cols - 1, Math.floor(((a - t0) / span) * cols));
      // a long frame covers every column it lasted through, so a hitch reads as a block, not a gap
      var k0 = Math.max(0, Math.min(k, Math.floor(((a - f.dt[i] - t0) / span) * cols) + 1));
      for (var c = k0; c <= k; c++) { if (f.dt[i] > out[c]) { out[c] = f.dt[i]; } }
    }
    return out;
  }

  // Which countdown number is on screen at a log time (3 before the first one).
  function countAt(log, at) {
    var evs = eventsOf(log);
    var label = '3';
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].at > at) { break; }
      if (evs[i].type === 'count') { label = String(evs[i].label); }
    }
    return label === 'GO' ? 'GO' : (Number(label) || 3);
  }

  // The state the TV was in at a log time.
  function stateAt(log, at) {
    var evs = eventsOf(log);
    var st = 'ready';
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].at > at) { break; }
      if (evs[i].type === 'state') { st = evs[i].state; }
    }
    return st;
  }

  function fmtClock(ms) {
    if (!(ms >= 0)) { return '–'; }
    var s = ms / 1000;
    var m = Math.floor(s / 60);
    var rest = s - m * 60;
    return m + ':' + (rest < 10 ? '0' : '') + rest.toFixed(1);
  }

  var api = {
    isValidRecId: isValidRecId, framesOf: framesOf, frameIndexAt: frameIndexAt, runTimeAt: runTimeAt,
    logTimeAtRun: logTimeAtRun, summarize: summarize, latenessClass: latenessClass, callouts: callouts,
    columnMax: columnMax, countAt: countAt, stateAt: stateAt, fmtClock: fmtClock
  };
  if (typeof module !== 'undefined') { module.exports = api; }
  else { window.RunPlayReplayStats = api; }
})();
