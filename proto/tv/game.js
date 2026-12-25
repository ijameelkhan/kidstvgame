/* RunPlay prototype - TV game loop (Agent GAME).
 * Classic script, ES5-style on purpose (old Samsung TV Chromium).
 * Pure logic first (computeFrame / scoring / status), thin browser wiring at the bottom.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  var ACTIVE_TAIL_MS = 1200;   // banner stays this long after hitT
  var POSE_LEAD_MS = 350;      // default: pose starts this long before hitT
  var POSE_LEN_MS = 700;       // default: pose lasts about this long (also the cheer after a right door)
  // Per-move pose windows, tuned against the renderer so the obstacle never crosses a runner who is
  // still running: the jump peaks exactly at hitT (hurdle at the feet), and the duck / lean is fully
  // held from about 270 ms before hitT until about 320 ms after (the obstacle has gone by at +200).
  var POSE_TIMING = {
    jump:  { leadMs: 400, lenMs: 800 },
    duck:  { leadMs: 450, lenMs: 950 },
    left:  { leadMs: 450, lenMs: 950 },
    right: { leadMs: 450, lenMs: 950 }
  };
  var REVEAL_LEAD_MS = 1200;   // answer door glows this long before hitT
  var SLIDE_OUT_MS = 700;      // time to slide across to a door
  var SLIDE_HOLD_MS = 400;     // stay at the door this long after hitT
  var SLIDE_BACK_MS = 600;     // time to slide back to the lane
  var JUDGE_GRACE_MS = 3000;   // judge accepted up to this long after hitT
  var JUDGE_FLASH_MS = 1500;   // how long a judged "Oops!" mark stays up
  var MAX_HEARTS = 3;
  var READY_STEP_MS = 1000;
  var RESULTS_MS = 20000;
  var MAX_DT_MS = 100;
  var WARM_CAP_MS = 12000;     // longest the Ready screen waits for voice clips
  var WARM_PARALLEL = 4;
  var LOAD_SKIP_MS = 300;      // warm-up faster than this never shows the loading panel
  var LOAD_HOLD_MS = 250;      // full bar stays up this long before the countdown
  var AUDIO_BUILD = 'g6';      // bump when the audio code changes, so status shows which build the TV runs
  var UNLOCK_CLIP = '/api/say?lang=en&text=OK';
  var PURPLE = '#6C4DF6';

  var WRONG_MOVE = { jump: 'duck', duck: 'jump', left: 'right', right: 'left' };
  var OBSTACLE_FOR = { jump: 'hurdle', duck: 'bar', left: 'block-right', right: 'block-left' };

  // ---------------------------------------------------------------- helpers
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function ease(u) { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }
  function has(list, v) { return !!list && list.indexOf(v) !== -1; }

  function laneXs(n) {
    if (n <= 1) { return [0]; }
    if (n === 2) { return [-0.5, 0.5]; }
    return [-0.7, 0, 0.7];
  }

  function doorXs(n) {
    if (n <= 1) { return [0]; }
    if (n === 2) { return [-0.5, 0.5]; }
    var out = [];
    for (var i = 0; i < n; i++) { out.push(-1 + (2 * i) / (n - 1)); }
    return out;
  }

  function recipePlayers(recipe) { return (recipe && recipe.players) || []; }
  function recipeEvents(recipe) { return (recipe && recipe.events) || []; }

  function averageLevel(recipe) {
    var ps = recipePlayers(recipe);
    if (!ps.length) { return 2; }
    var sum = 0;
    for (var i = 0; i < ps.length; i++) { sum += (ps[i].level || 2); }
    return sum / ps.length;
  }

  // scroll units per second: level 1 -> 6, level 2 -> 8, level 3 -> 10
  function scrollSpeed(recipe) { return 4 + 2 * averageLevel(recipe); }

  function isTargeted(ev, pid) { return ev.target === 'all' || ev.target === pid; }
  function isFunnyOops(ev, pid) { return has(ev.funnyOops, pid); }

  // Index of the event whose banner is up at tMs (t <= tMs < hitT + 1200), or -1.
  function activeEventIndex(recipe, tMs) {
    var evs = recipeEvents(recipe);
    for (var i = 0; i < evs.length; i++) {
      if (tMs < evs[i].t) { return -1; }
      if (tMs < evs[i].hitT + ACTIVE_TAIL_MS) { return i; }
    }
    return -1;
  }

  // ---------------------------------------------------------------- scoring (pure, on a plain state object)
  function createState(recipe) {
    var st = {
      stars: {}, oops: {},
      hearts: MAX_HEARTS, heartsLost: 0,
      nextEvent: 0,          // first event not scored yet
      events: [],            // per event index: { pid: { result: 'star'|'oops'|null, judged: bool } }
      flash: {},             // pid -> { fromMs, untilMs } judged "Oops!" mark
      paused: false,
      wallMs: null
    };
    var ps = recipePlayers(recipe);
    for (var i = 0; i < ps.length; i++) { st.stars[ps[i].id] = 0; st.oops[ps[i].id] = 0; }
    return st;
  }

  function eventRecord(state, index, pid) {
    if (!state.events[index]) { state.events[index] = {}; }
    if (!state.events[index][pid]) { state.events[index][pid] = { result: null, judged: false }; }
    return state.events[index][pid];
  }

  function addOops(state, pid) {
    state.oops[pid] = (state.oops[pid] || 0) + 1;
    state.hearts = Math.max(0, state.hearts - 1);
    state.heartsLost = MAX_HEARTS - state.hearts;
  }

  // Awards stars / oops for every event whose hitT has been reached. Idempotent. Returns state.
  function scoreStep(recipe, state, tMs) {
    var evs = recipeEvents(recipe);
    var ps = recipePlayers(recipe);
    while (state.nextEvent < evs.length && evs[state.nextEvent].hitT <= tMs) {
      var idx = state.nextEvent;
      var ev = evs[idx];
      for (var i = 0; i < ps.length; i++) {
        var pid = ps[i].id;
        var funny = isFunnyOops(ev, pid);
        if (!funny && !isTargeted(ev, pid)) { continue; }
        var rec = eventRecord(state, idx, pid);
        if (funny || rec.judged) {
          rec.result = 'oops';
          addOops(state, pid);
        } else {
          rec.result = 'star';
          state.stars[pid] = (state.stars[pid] || 0) + 1;
        }
      }
      state.nextEvent = idx + 1;
    }
    return state;
  }

  // "This player got the current call-out wrong." Returns true if it changed anything.
  // Allowed from an event's t until hitT + 3000; once per player per event.
  // An event that has already hit wins over one that is still approaching.
  function applyJudge(recipe, state, playerId, tMs) {
    var evs = recipeEvents(recipe);
    var i, ev, rec;
    scoreStep(recipe, state, tMs);
    if (!(playerId in state.stars)) { return false; }
    for (i = evs.length - 1; i >= 0; i--) {         // already hit: turn the star into an oops
      ev = evs[i];
      if (ev.hitT > tMs || tMs > ev.hitT + JUDGE_GRACE_MS) { continue; }
      if (!isTargeted(ev, playerId)) { continue; }
      rec = eventRecord(state, i, playerId);
      if (rec.judged || rec.result !== 'star') { continue; }
      rec.judged = true;
      rec.result = 'oops';
      state.stars[playerId] = Math.max(0, (state.stars[playerId] || 0) - 1);
      addOops(state, playerId);
      state.flash[playerId] = { fromMs: tMs, untilMs: tMs + JUDGE_FLASH_MS };
      return true;
    }
    for (i = evs.length - 1; i >= 0; i--) {         // still approaching: no star will be given at hitT
      ev = evs[i];
      if (ev.t > tMs || ev.hitT <= tMs) { continue; }
      if (!isTargeted(ev, playerId) || isFunnyOops(ev, playerId)) { continue; }
      rec = eventRecord(state, i, playerId);
      if (rec.judged) { continue; }
      rec.judged = true;
      state.flash[playerId] = { fromMs: ev.hitT, untilMs: ev.hitT + JUDGE_FLASH_MS };
      return true;
    }
    return false;
  }

  function scoresOf(recipe, state) {
    var ps = recipePlayers(recipe);
    var out = [];
    for (var i = 0; i < ps.length; i++) {
      out.push({
        id: ps[i].id, name: ps[i].name,
        stars: (state && state.stars[ps[i].id]) || 0,
        oops: (state && state.oops[ps[i].id]) || 0
      });
    }
    return out;
  }

  function buildStatus(appState, recipe, tMs, state, extra) {
    var idx = -1;
    var banner = '';
    if (recipe && (appState === 'playing' || appState === 'paused')) {
      idx = activeEventIndex(recipe, tMs);
      if (idx >= 0 && recipe.events[idx].banner) { banner = recipe.events[idx].banner.main || ''; }
    }
    var showRun = !!recipe && appState !== 'idle';
    var out = {
      type: 'status',
      state: appState,
      title: showRun ? (recipe.title || '') : '',
      tMs: showRun ? Math.round(tMs || 0) : 0,
      durationMs: showRun ? (recipe.durationMs || 0) : 0,
      eventIndex: idx,
      banner: banner,
      scores: showRun ? scoresOf(recipe, state) : []
    };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- frame building (pure)
  function wrongDoor(ev) {
    var n = (ev.doors || []).length;
    if (n < 2) { return ev.answer || 0; }
    return ((ev.answer || 0) + 1) % n;
  }

  function applyMoveEvent(fp, ev, rel, targeted, funny) {
    var move = null;
    if (funny) {
      // trick call: moves anyway. Otherwise: does a different move.
      move = ev.trick ? ev.move : (WRONG_MOVE[ev.move] || 'jump');
    } else if (targeted && !ev.trick) {
      move = ev.move;
    }
    var pt = (move && POSE_TIMING[move]) || null;
    var lead = pt ? pt.leadMs : POSE_LEAD_MS;
    var len = pt ? pt.lenMs : POSE_LEN_MS;
    var inPose = rel >= -lead && rel < len - lead;
    var after = rel >= len - lead;
    var poseT = clamp((rel + lead) / len, 0, 1);
    var afterT = clamp((rel - (len - lead)) / Math.max(1, ACTIVE_TAIL_MS - (len - lead)), 0, 1);
    if (funny) {
      if (rel >= 0) { fp.mark = 'oops'; }
      if (after) { fp.pose = 'oops'; fp.poseT = afterT; }
    } else if (targeted) {
      if (rel >= 0) { fp.mark = 'ok'; }
    }
    if (move && inPose) {
      fp.pose = move;
      fp.poseT = poseT;
      if (move === 'left') { fp.x = clamp(fp.x - 0.3 * Math.sin(Math.PI * poseT), -1, 1); }
      if (move === 'right') { fp.x = clamp(fp.x + 0.3 * Math.sin(Math.PI * poseT), -1, 1); }
    }
  }

  function applyQuestionEvent(fp, ev, rel, targeted, funny) {
    if (!targeted && !funny) { return; }
    var xs = doorXs((ev.doors || []).length);
    var goalIndex = funny ? wrongDoor(ev) : (ev.answer || 0);
    var goalX = xs[goalIndex];
    if (typeof goalX !== 'number') { goalX = fp.x; }
    var u;
    if (rel < -REVEAL_LEAD_MS) { u = 0; }
    else if (rel < SLIDE_HOLD_MS) { u = ease((rel + REVEAL_LEAD_MS) / SLIDE_OUT_MS); }
    else { u = 1 - ease((rel - SLIDE_HOLD_MS) / SLIDE_BACK_MS); }
    fp.x = fp.x + (goalX - fp.x) * u;
    if (rel >= 0) {
      if (funny) {
        fp.mark = 'oops';
        fp.pose = 'oops';
        fp.poseT = clamp(rel / ACTIVE_TAIL_MS, 0, 1);
      } else {
        fp.mark = 'ok';
        if (rel < POSE_LEN_MS) { fp.pose = 'cheer'; fp.poseT = clamp(rel / POSE_LEN_MS, 0, 1); }
      }
    }
  }

  // recipe + un-paused clock + score state -> frame for RunPlayRender.drawPlay
  function computeFrame(recipe, tMs, state) {
    var ps = recipePlayers(recipe);
    var evs = recipeEvents(recipe);
    var lanes = laneXs(ps.length);
    var idx = activeEventIndex(recipe, tMs);
    var ev = idx >= 0 ? evs[idx] : null;
    var rel = ev ? tMs - ev.hitT : 0;
    var st = state || null;
    var i, p, fp;

    var players = [];
    for (i = 0; i < ps.length && i < 3; i++) {
      p = ps[i];
      fp = {
        id: p.id, name: p.name, color: p.color, kind: p.kind, avatar: p.avatar,
        x: lanes[i], pose: 'run', poseT: 0,
        stars: (st && st.stars[p.id]) || 0,
        level: p.level || 1,
        highlight: false, mark: null
      };
      if (ev) {
        var targeted = isTargeted(ev, p.id);
        var funny = isFunnyOops(ev, p.id);
        fp.highlight = ev.target === p.id;
        if (ev.type === 'question') { applyQuestionEvent(fp, ev, rel, targeted, funny); }
        else { applyMoveEvent(fp, ev, rel, targeted, funny); }
      }
      var fl = st && st.flash ? st.flash[p.id] : null;
      if (fl && tMs >= fl.fromMs && tMs < fl.untilMs) {
        fp.mark = 'oops';
        if (fp.pose === 'run' || fp.pose === 'cheer') {
          fp.pose = 'oops';
          fp.poseT = clamp((tMs - fl.fromMs) / (fl.untilMs - fl.fromMs), 0, 1);
        }
      }
      players.push(fp);
    }

    var obstacle = null;
    var doors = null;
    var banner = null;
    if (ev) {
      var lead = Math.max(1, ev.hitT - ev.t);
      var z = clamp(1 - (tMs - ev.t) / lead, 0, 1);
      var targetColor = PURPLE;
      var targetLane = null;
      for (i = 0; i < ps.length; i++) {
        if (ps[i].id === ev.target) { targetColor = ps[i].color || PURPLE; targetLane = lanes[i]; }
      }
      if (tMs < ev.hitT) {            // once it reaches the runners it is gone
        if (ev.type === 'question') {
          doors = {
            z: z,
            items: ev.doors || [],
            reveal: rel >= -REVEAL_LEAD_MS ? ev.answer : null
          };
        } else {
          obstacle = {
            kind: OBSTACLE_FOR[ev.move] || 'hurdle',
            z: z,
            x: ev.target === 'all' ? null : targetLane,
            muted: !!ev.trick
          };
        }
      }
      var b = ev.banner || {};
      banner = {
        top: b.top || '', main: b.main || '', sub: b.sub || '',
        muted: !!ev.trick,
        color: targetColor
      };
    }

    var duration = (recipe && recipe.durationMs) || 1;
    return {
      env: (recipe && recipe.env) || 'school',
      timeMs: (st && typeof st.wallMs === 'number') ? st.wallMs : tMs,
      scroll: (tMs / 1000) * scrollSpeed(recipe),
      paused: !!(st && st.paused),
      players: players,
      obstacle: obstacle,
      doors: doors,
      banner: banner,
      hud: {
        progress: clamp(tMs / duration, 0, 1),
        label: 'LEVEL ' + Math.round(averageLevel(recipe)),
        hearts: MAX_HEARTS - (st ? clamp(st.heartsLost, 0, MAX_HEARTS) : 0),
        heartsLost: st ? clamp(st.heartsLost, 0, MAX_HEARTS) : 0
      }
    };
  }

  function sayUrl(s) {
    return '/api/say?lang=' + encodeURIComponent(s.lang || 'en') +
      '&text=' + encodeURIComponent(String(s.text || '').slice(0, 200));
  }

  // Every distinct clip URL of a recipe, in the order the clips are first spoken.
  // Pip's "Three, Two, One, Go!" for the Ready screen. recipe.lang decides ('es' -> Spanish, 'en'/'both' -> English);
  // without it, Spanish only when every player is 'es'.
  function countdownSay(recipe) {
    var ps = recipePlayers(recipe);
    var es = ps.length > 0;
    for (var i = 0; i < ps.length; i++) { if (ps[i].lang !== 'es') { es = false; } }
    var rl = recipe ? recipe.lang : null;         // per-run language wins when the recipe carries it
    if (rl === 'es') { es = true; }
    else if (rl === 'en' || rl === 'both') { es = false; }
    var words = es ? ['Tres', 'Dos', 'Uno', '\u00a1Vamos!'] : ['Three', 'Two', 'One', 'Go!'];
    var out = [];
    for (var j = 0; j < words.length; j++) { out.push({ lang: es ? 'es' : 'en', text: words[j] }); }
    return out;
  }

  function sayUrls(recipe) {
    var urls = [];
    var seen = {};
    var evs = recipeEvents(recipe);
    var cd = recipe ? countdownSay(recipe) : [];   // countdown clips first: they are needed first
    for (var c = 0; c < cd.length; c++) {
      var cu = sayUrl(cd[c]);
      if (!seen[cu]) { seen[cu] = true; urls.push(cu); }
    }
    for (var i = 0; i < evs.length; i++) {
      var say = evs[i].say || [];
      for (var j = 0; j < say.length; j++) {
        var u = sayUrl(say[j]);
        if (!seen[u]) { seen[u] = true; urls.push(u); }
      }
    }
    return urls;
  }

  // ---- loading panel (voice clips warming up before the countdown)
  // Share of warm-up fetches that have finished, ok or not. Nothing to fetch counts as done.
  function warmFraction(w) {
    if (!w || !(w.total > 0)) { return 1; }
    return clamp(((w.ok || 0) + (w.failed || 0)) / w.total, 0, 1);
  }

  // Displayed bar value: eases toward the target and never moves backwards.
  // fast = the last stretch to a full bar once loading is done.
  function easeToward(shown, target, dtMs, fast) {
    shown = clamp(shown || 0, 0, 1);
    target = clamp(target || 0, 0, 1);
    if (target <= shown || !(dtMs > 0)) { return shown; }
    var next = fast ? shown + dtMs / 120 : shown + (target - shown) * (1 - Math.exp(-dtMs / 150));
    if (next > target || target - next < 0.002) { next = target; }
    return next;
  }

  // The panel appears only if warm-up is still going after 300 ms; once up it stays until loading ends.
  function loadingShown(elapsedMs, warming, already) {
    return !!already || (!!warming && elapsedMs >= LOAD_SKIP_MS);
  }

  function loadingText(recipe) {
    return recipe && recipe.lang === 'es' ? 'Preparando\u2026' : 'Getting ready\u2026';
  }

  function tail(str, n) {
    str = String(str === undefined || str === null ? '' : str);
    return str.length > n ? str.slice(str.length - n) : str;
  }

  // 'NotAllowedError: play() failed ...' from a rejected play(), or 'MediaError 4: ...' from an element error.
  function describeError(err) {
    if (!err) { return 'unknown error'; }
    if (typeof err === 'string') { return err.slice(0, 140); }
    var out;
    if (typeof err.code === 'number' && !err.name) { out = 'MediaError ' + err.code + (err.message ? ': ' + err.message : ''); }
    else { out = (err.name || 'Error') + (err.message ? ': ' + err.message : ''); }
    return String(out).slice(0, 140);
  }

  // Some TVs only ever play the first src put on an element: after 3 call-outs with nothing
  // started and something failed (while unlocked), switch to a fresh Audio per clip.
  function shouldUseFresh(a) {
    return !!a && !!a.unlocked && a.mode === 'shared' && a.callouts >= 3 && a.started === 0 && a.failed > 0;
  }

  // The `audio` field of a status message.
  function audioReport(a, nowMs, warming) {
    var w = a.warm || {};
    return {
      unlocked: !!a.unlocked,
      started: a.started || 0,
      ended: a.ended || 0,
      failed: a.failed || 0,
      lastError: a.lastError || '',
      lastSrc: tail(a.lastSrc || '', 60),
      warm: {
        total: w.total || 0, ok: w.ok || 0, failed: w.failed || 0,
        ms: warming ? Math.max(0, Math.round(nowMs - (a.warmStart || nowMs))) : (w.ms || 0)
      },
      build: AUDIO_BUILD,
      mode: a.mode || 'shared',
      callouts: a.callouts || 0,
      unlockTries: a.unlockTries || 0
    };
  }

  function isValidRecipe(r) {
    return !!r && typeof r === 'object' && r.events instanceof Array &&
      r.players instanceof Array && r.players.length > 0 && r.durationMs > 0;
  }

  // ---------------------------------------------------------------- run log ("Record this run")
  // Cheap by design: frame numbers go into preallocated typed arrays; nothing is allocated per frame
  // and nothing is sent until the run is over.
  var REC_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
  var REC_MAX_FRAMES = 400000;
  var REC_MAX_EVENTS = 4000;

  function isValidRecId(id) { return typeof id === 'string' && REC_ID_RE.test(id); }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // e.g. "run-20261225-231502-k3f9" (local time + 4 random characters)
  function makeRecId(nowMs, rnd) {
    var d = new Date(nowMs);
    var r = Math.floor((typeof rnd === 'number' ? rnd : Math.random()) * 1679616) % 1679616;
    var tailPart = ('0000' + r.toString(36)).slice(-4);
    return 'run-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' +
      pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + '-' + tailPart;
  }

  // Frames to preallocate: run length + 30 s of warm-up / countdown, with room for a 150 Hz screen
  // (a 60 Hz TV uses well under half). Five Float32 arrays: about 0.6 MB for a 3-minute run.
  function recCapacity(durationMs) {
    var n = Math.ceil((((durationMs > 0 ? durationMs : 0) + 30000) / 1000) * 150) + 600;
    return n > REC_MAX_FRAMES ? REC_MAX_FRAMES : n;
  }

  function recBuffer(n) {
    if (typeof Float32Array !== 'undefined') { return new Float32Array(n); }
    var a = new Array(n);
    for (var i = 0; i < n; i++) { a[i] = 0; }
    return a;
  }

  // meta: { id, build, userAgent, canvas, dpr, fullscreen, video, recStartedAt, ... } copied onto the log
  function createRunLog(recipe, meta) {
    var cap = recCapacity(recipe && recipe.durationMs);
    var log = {
      v: 1, id: '', build: AUDIO_BUILD, recipe: recipe || null,
      startedAt: 0,            // Date.now() at run t = 0 (to line a phone video up with the log)
      runStartMs: -1,          // log time (ms since recording began) at run t = 0
      endedBy: '',
      cap: cap, n: 0, dropped: 0,
      at: recBuffer(cap),      // ms since recording began
      dt: recBuffer(cap),      // ms since the previous frame
      draw: recBuffer(cap),    // ms spent inside the renderer call
      work: recBuffer(cap),    // ms spent in the whole frame callback
      runT: recBuffer(cap),    // run clock (ms), -1 outside play
      events: [], droppedEvents: 0
    };
    if (meta) {
      for (var k in meta) {
        if (Object.prototype.hasOwnProperty.call(meta, k)) { log[k] = meta[k]; }
      }
    }
    return log;
  }

  // Returns false (and counts a drop) once the preallocated space is used up; never throws.
  function recFrame(log, at, dt, draw, work, runT) {
    var i = log.n;
    if (i >= log.cap) { log.dropped++; return false; }
    log.at[i] = at; log.dt[i] = dt; log.draw[i] = draw; log.work[i] = work; log.runT[i] = runT;
    log.n = i + 1;
    return true;
  }

  function recEvent(log, at, type, data) {
    if (log.events.length >= REC_MAX_EVENTS) { log.droppedEvents++; return false; }
    var e = data || {};
    e.at = Math.round(at * 10) / 10;
    e.type = type;
    log.events.push(e);
    return true;
  }

  function roundedArray(buf, n) {
    var out = new Array(n);
    for (var i = 0; i < n; i++) { out[i] = Math.round(buf[i] * 10) / 10; }
    return out;
  }

  // Plain JSON-ready object: frame arrays become ordinary arrays rounded to 0.1 ms.
  function serializeRunLog(log) {
    var out = {};
    for (var k in log) {
      if (!Object.prototype.hasOwnProperty.call(log, k)) { continue; }
      if (k === 'at' || k === 'dt' || k === 'draw' || k === 'work' || k === 'runT' || k === 'n' || k === 'cap' || k === 'dropped') { continue; }
      if (k.charAt(0) === '_') { continue; }          // private bookkeeping
      out[k] = log[k];
    }
    out.frames = {
      n: log.n, cap: log.cap, dropped: log.dropped,
      at: roundedArray(log.at, log.n), dt: roundedArray(log.dt, log.n), draw: roundedArray(log.draw, log.n),
      work: roundedArray(log.work, log.n), runT: roundedArray(log.runT, log.n)
    };
    return out;
  }

  var RunPlayGame = {
    isValidRecId: isValidRecId,
    makeRecId: makeRecId,
    recCapacity: recCapacity,
    createRunLog: createRunLog,
    recFrame: recFrame,
    recEvent: recEvent,
    serializeRunLog: serializeRunLog,
    computeFrame: computeFrame,
    createState: createState,
    scoreStep: scoreStep,
    applyJudge: applyJudge,
    activeEventIndex: activeEventIndex,
    buildStatus: buildStatus,
    scoresOf: scoresOf,
    laneXs: laneXs,
    doorXs: doorXs,
    scrollSpeed: scrollSpeed,
    POSE_TIMING: POSE_TIMING,
    sayUrl: sayUrl,
    sayUrls: sayUrls,
    countdownSay: countdownSay,
    tail: tail,
    describeError: describeError,
    shouldUseFresh: shouldUseFresh,
    audioReport: audioReport,
    warmFraction: warmFraction,
    easeToward: easeToward,
    loadingShown: loadingShown,
    loadingText: loadingText,
    AUDIO_BUILD: AUDIO_BUILD,
    isValidRecipe: isValidRecipe
  };

  if (typeof module !== 'undefined') { module.exports = RunPlayGame; }
  if (typeof window === 'undefined' || typeof document === 'undefined') { return; }
  window.RunPlayGame = RunPlayGame;
  if (window.RUNPLAY_NO_BOOT) { return; }        // pure functions only (the replay viewer): never act as a TV

  // ================================================================ browser wiring
  var app = {
    state: 'idle',            // idle | ready | playing | paused | results
    recipe: null,             // current / last recipe (kept for replay)
    score: null,
    tMs: 0,                   // accumulated un-paused run time
    readyMs: 0,
    countSaid: -1,
    warming: false,
    warmMs: 0,
    parentCount: 0,
    recId: '', recSaved: null, recError: '', lastRecord: false, drawMs: 0,
    loading: false,           // ready state, before the countdown clock starts
    load: { shown: false, disp: 0, holdMs: 0 },
    resultsMs: 0,
    statusMs: 0,
    saidIndex: -1,
    lastNow: 0,
    parentUrl: '',
    phoneConnected: false,
    demoPending: false,
    errorCount: 0,
    debug: false
  };

  var Render = null;

  function showFatal(text) {
    try {
      var d = document.getElementById('rp-fatal');
      if (!d) {
        d = document.createElement('div');
        d.id = 'rp-fatal';
        d.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99;' +
          'background:#FFF8EC;color:#1F2140;padding:8vh 8vw;white-space:pre-wrap;' +
          'font:bold 4vh "Arial Rounded MT Bold","Trebuchet MS",Arial,sans-serif;';
        document.body.appendChild(d);
      }
      d.textContent = text;
    } catch (e) { /* nothing more we can do */ }
  }

  function noteError(e) {
    app.errorCount++;
    recNote('error', { where: 'frame', message: describeError(e) });
    if (typeof console !== 'undefined' && console.error && app.errorCount <= 20) { console.error(e); }
    if (app.debug) {
      try {
        var d = document.getElementById('rp-debug');
        if (!d) {
          d = document.createElement('div');
          d.id = 'rp-debug';
          d.style.cssText = 'position:fixed;left:0;bottom:0;z-index:98;background:#1F2140;color:#FFC93C;' +
            'padding:6px 10px;font:16px Arial,sans-serif;max-width:100%;';
          document.body.appendChild(d);
        }
        d.textContent = 'errors: ' + app.errorCount + ' - ' + (e && e.message ? e.message : String(e));
      } catch (e2) { /* ignore */ }
    }
  }

  // ---------------------------------------------------------------- network
  function xhrJson(method, url, body, cb) {
    try {
      var x = new XMLHttpRequest();
      x.open(method, url, true);
      if (body) { x.setRequestHeader('Content-Type', 'application/json'); }
      x.onreadystatechange = function () {
        if (x.readyState !== 4 || !cb) { return; }
        var data = null;
        try { data = JSON.parse(x.responseText); } catch (e) { data = null; }
        cb(x.status >= 200 && x.status < 300 ? data : null);
      };
      x.send(body ? JSON.stringify(body) : null);
    } catch (e) {
      if (cb) { cb(null); }
    }
  }

  function sendStatus() {
    app.statusMs = 0;
    var extra = null;
    try { extra = { audio: audioReport(audio, Date.now(), app.warming), fullscreen: isFullscreen() }; } catch (e) { extra = null; }
    if (extra && app.recId) {
      extra.recId = app.recId;                   // lets a phone video be matched to the saved log
      if (app.recSaved !== null) { extra.recSaved = app.recSaved; }
      if (app.recError) { extra.recError = app.recError; }
    }
    if (extra && app.state === 'ready' && app.loading) {
      extra.loading = { shown: !!app.load.shown, pct: Math.round(clamp(app.load.disp, 0, 1) * 100) };
    }
    var msg = buildStatus(app.state, app.recipe, app.tMs, app.score, extra);
    xhrJson('POST', '/api/send', { to: 'parent', msg: msg }, null);
  }

  // Tells parent pages (the camera scoring page) which run is on: sent at every run start, and
  // again when another parent page connects mid-run. A failed send never affects the run.
  function sendRunInfo() {
    try {
      if (!app.recipe) { return; }
      xhrJson('POST', '/api/send', { to: 'parent', msg: { type: 'runinfo', recipe: app.recipe, recId: app.recId || null } }, null);
    } catch (e) { /* ignore */ }
  }

  function setState(s) {
    app.state = s;
    recNote('state', { state: s, tMs: Math.round(app.tMs || 0) });
    sendStatus();
  }

  // ---------------------------------------------------------------- run recording (wiring)
  var rec = null;                                // the log of the run being recorded, or null

  function perfNow() {
    var p = window.performance;
    return p && typeof p.now === 'function' ? p.now() : Date.now();
  }

  function recNote(type, data) {
    if (!rec) { return; }
    try { recEvent(rec, perfNow() - rec._t0, type, data); } catch (e) { /* logging never breaks the run */ }
  }

  function beginRecording(recipe) {
    try {
      var c = badge.canvas || {};
      var sc = window.screen || {};
      var log = createRunLog(recipe, {
        id: makeRecId(Date.now()),
        build: AUDIO_BUILD,
        userAgent: String((window.navigator && window.navigator.userAgent) || ''),
        canvas: { width: c.width || 0, height: c.height || 0, cssWidth: c.clientWidth || 0, cssHeight: c.clientHeight || 0 },
        window: { width: window.innerWidth || 0, height: window.innerHeight || 0 },
        screen: { width: sc.width || 0, height: sc.height || 0 },
        dpr: window.devicePixelRatio || 1,
        fullscreen: isFullscreen(),
        video: false,                            // the TV picture is not captured; see CONTRACT.md
        recStartedAt: Date.now()
      });
      log._t0 = perfNow();
      log._lastP = log._t0;
      rec = log;
      app.recId = log.id;
      app.recSaved = null;
      app.recError = '';
    } catch (e) {
      rec = null;
      app.recId = '';
    }
  }

  function uploadLog(log) {
    function done(ok, why) {
      if (app.recId !== log.id) { return; }
      app.recSaved = ok;
      app.recError = ok ? '' : String(why || 'upload failed');
      statusSoon();
    }
    try {
      var body = JSON.stringify(serializeRunLog(log));
      var x = new XMLHttpRequest();
      x.open('POST', '/api/recordings?id=' + encodeURIComponent(log.id) + '&kind=log&ext=json', true);
      x.setRequestHeader('Content-Type', 'application/json');
      x.onreadystatechange = function () {
        if (x.readyState !== 4) { return; }
        if (x.status >= 200 && x.status < 300) { done(true, ''); }
        else { done(false, 'server answered ' + x.status); }
      };
      x.send(body);
    } catch (e) {
      done(false, describeError(e));
    }
  }

  // Closes the log and uploads it in one request, a moment later (after the next screen is up).
  function endRecording(endedBy) {
    if (!rec) { return; }
    var log = rec;
    try {
      recEvent(log, perfNow() - log._t0, 'end', { endedBy: endedBy, tMs: Math.round(app.tMs || 0) });
      log.endedBy = endedBy;
      log.endTMs = Math.round(app.tMs || 0);
      log.audio = audioReport(audio, Date.now(), false);
      log.fullscreenAtEnd = isFullscreen();
      log.errorCount = app.errorCount;
    } catch (e) { /* keep going: upload what we have */ }
    rec = null;
    setTimeout(function () { uploadLog(log); }, 600);
  }

  // Ask the browser for true full screen (no address bar). Only allowed inside a key press or click.
  function isFullscreen() {
    try { return !!(document.fullscreenElement || document.webkitFullscreenElement); } catch (e) { return false; }
  }

  function goFullscreen() {
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) { return; }
      var el = document.documentElement;
      var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen || el.mozRequestFullScreen;
      if (!fn) { return; }
      var p = fn.call(el);
      if (p && typeof p.then === 'function') { p.then(function () {}, function () {}); }
    } catch (err) { /* full screen is a nicety; never break the game over it */ }
  }

  function onMessage(msg) {
    if (!msg || typeof msg !== 'object') { return; }
    if (msg.type === 'presence') {
      var parents = Number(msg.parent) || 0;
      var grew = parents > app.parentCount;
      app.parentCount = parents;
      app.phoneConnected = parents > 0;
      if (grew && (app.state === 'ready' || app.state === 'playing' || app.state === 'paused')) { sendRunInfo(); }
    } else if (msg.type === 'run') {
      if (isValidRecipe(msg.recipe)) { startRun(msg.recipe, msg.record === true); }
    } else if (msg.type === 'control') {
      recNote('msg', { msg: 'control', action: String(msg.action || '') });
      if (msg.action === 'pause') { pauseRun(); }
      else if (msg.action === 'resume') { resumeRun(); }
      else if (msg.action === 'stop') { stopRun(); }
    } else if (msg.type === 'reload') {
      window.location.reload();
    } else if (msg.type === 'judge') {
      if ((app.state === 'playing' || app.state === 'paused') && app.recipe && app.score) {
        var applied = applyJudge(app.recipe, app.score, msg.playerId, app.tMs);
        recNote('judge', { playerId: String(msg.playerId || ''), tMs: Math.round(app.tMs), applied: applied });
        if (applied) { sendStatus(); }
      } else {
        recNote('judge', { playerId: String(msg.playerId || ''), tMs: Math.round(app.tMs || 0), applied: false, ignored: app.state });
      }
    }
  }

  function connectEvents() {
    if (typeof EventSource === 'undefined') { noteError(new Error('EventSource not supported')); return; }
    try {
      var es = new EventSource('/api/events?role=tv');
      es.onmessage = function (e) {
        var msg = null;
        try { msg = JSON.parse(e.data); } catch (err) { return; }
        try { onMessage(msg); } catch (err2) { noteError(err2); }
      };
      es.onerror = function () { /* the browser reconnects by itself */ };
    } catch (e) { noteError(e); }
  }

  // ---------------------------------------------------------------- audio
  // One shared <audio> element is started inside a key press and reused for every clip
  // (some TV browsers only allow elements that were started inside a key press).
  // "Unlocked" means a play() on it has really resolved (or 'playing' fired) - not just that
  // a key was pressed. If the shared element never plays, mode flips to 'fresh' (new Audio per clip).
  var audio = {
    el: null,                 // the shared element
    cur: null,                // element holding the current clip (shared, or a fresh one)
    unlocked: false, keySeen: false,
    queue: [], idx: 0, seq: 0,
    active: false, paused: false, timer: null, preloadToken: 0, warmTimer: null,
    clipKind: '', clipStarted: false,
    mode: 'shared', started: 0, ended: 0, failed: 0, callouts: 0,
    lastError: '', lastSrc: '', unlockTries: 0, unlockAt: 0,
    warm: { total: 0, ok: 0, failed: 0, ms: 0 }, warmStart: 0,
    runBase: { callouts: 0, started: 0, failed: 0 },
    tagK: '', tagI: -1         // what the current clip belongs to: 'count' step or 'callout' event index
  };

  function audioEl() {
    if (!audio.el && typeof Audio !== 'undefined') {
      try { audio.el = new Audio(); audio.el.preload = 'auto'; } catch (e) { audio.el = null; }
    }
    return audio.el;
  }

  function statusSoon() {
    try { sendStatus(); } catch (e) { /* ignore */ }
  }

  function setUnlocked(v) {
    if (audio.unlocked === v) { return; }
    audio.unlocked = v;
    statusSoon();                                // tell the phone / lead straight away
  }

  function clearAudioTimer() {
    if (audio.timer) { clearTimeout(audio.timer); audio.timer = null; }
  }

  function noteStarted(seq) {
    if (seq !== audio.seq || audio.clipStarted) { return; }
    audio.clipStarted = true;
    if (audio.clipKind === 'say') {
      audio.started++;
      recNote('clipStart', { k: audio.tagK, i: audio.tagI, j: audio.idx - 1, src: tail(audio.lastSrc, 40) });
    }
    setUnlocked(true);
  }

  // Returns true when it was a real failure of the current clip (not a stale or aborted one).
  function noteFailed(seq, err) {
    if (seq !== audio.seq) { return false; }
    var name = err && err.name ? String(err.name) : '';
    if (name === 'AbortError') { return false; }  // we changed src or paused; not a failure
    audio.lastError = describeError(err);
    if (audio.clipKind === 'say') {
      audio.failed++;
      recNote('clipFail', { k: audio.tagK, i: audio.tagI, j: audio.idx - 1, error: audio.lastError, src: tail(audio.lastSrc, 40) });
    }
    else { audio.unlockAt = 0; }                  // let the next key press retry at once
    if (name === 'NotAllowedError') { setUnlocked(false); }
    return true;
  }

  // Points an element at a clip and wires its events. Does not call play().
  function startClip(url, kind) {
    clearAudioTimer();
    audio.seq++;
    var seq = audio.seq;
    audio.clipKind = kind;
    audio.clipStarted = false;
    var el = null;
    if (audio.mode === 'fresh' && kind === 'say') {
      try { if (audio.cur) { audio.cur.pause(); } } catch (e0) { /* ignore */ }
      try { el = new Audio(); } catch (e1) { el = null; }
    } else {
      el = audioEl();
    }
    if (!el) { audio.cur = null; return null; }
    audio.cur = el;
    el.onended = function () {
      if (seq !== audio.seq) { return; }
      if (kind === 'say') {
        audio.ended++;
        recNote('clipEnd', { k: audio.tagK, i: audio.tagI, j: audio.idx - 1 });
      }
      clipDone(seq);
    };
    el.onerror = function () {
      var me = null;
      try { me = el.error; } catch (e2) { me = null; }
      if (noteFailed(seq, me || 'media element error')) { clipDone(seq); }
    };
    el.onplaying = function () {
      if (kind === 'unlock') { setUnlocked(true); }
      noteStarted(seq);
    };
    try { el.muted = false; el.volume = 1; el.preload = 'auto'; } catch (e3) { /* ignore */ }
    el.src = url;
    audio.lastSrc = tail(url, 60);
    try { el.load(); } catch (e4) { /* ignore */ }
    return el;
  }

  function playEl(el, seq) {
    try {
      var p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(function () { noteStarted(seq); }, function (err) {
          if (noteFailed(seq, err) && !audio.paused) { clipDone(seq); }
        });
      }
    } catch (e) {
      if (noteFailed(seq, e)) { clipDone(seq); }
    }
  }

  function armWatchdog(seq) {
    clearAudioTimer();
    audio.timer = setTimeout(function () {
      if (seq === audio.seq) { recNote('clipTimeout', { k: audio.tagK, i: audio.tagI, j: audio.idx - 1 }); }
      clipDone(seq);
    }, 9000);   // a stuck clip never blocks the next one
  }

  function clipDone(seq) {
    if (seq !== audio.seq) { return; }          // stale callback from an older clip
    playNextClip();
  }

  function playNextClip() {
    clearAudioTimer();
    if (audio.idx >= audio.queue.length) { audio.seq++; audio.active = false; return; }
    var s = audio.queue[audio.idx++];
    var el = null;
    try { el = startClip(sayUrl(s), 'say'); } catch (e) { audio.lastError = describeError(e); el = null; }
    if (!el) { audio.active = false; return; }
    audio.active = true;
    var seq = audio.seq;
    if (audio.paused) { return; }               // resumeAudio() starts it
    playEl(el, seq);
    armWatchdog(seq);
  }

  function playSay(list, notCallout) {
    stopAudio();
    var b = audio.runBase;                       // counted per run
    if (shouldUseFresh({
      unlocked: audio.unlocked, mode: audio.mode, callouts: audio.callouts - b.callouts,
      started: audio.started - b.started, failed: audio.failed - b.failed
    })) {
      audio.mode = 'fresh';
      audio.lastError = 'switched to fresh after: ' + audio.lastError;
    }
    if (!notCallout) { audio.callouts++; }
    audio.queue = (list || []).slice();
    audio.idx = 0;
    playNextClip();
  }

  function stopAudio() {
    clearAudioTimer();
    var unlockInFlight = audio.clipKind === 'unlock' && (Date.now() - audio.unlockAt) < 3000;
    audio.queue = [];
    audio.idx = 0;
    audio.active = false;
    audio.paused = false;
    if (unlockInFlight) { return; }              // let the "OK" unlock clip finish
    audio.seq++;
    try { if (audio.cur) { audio.cur.pause(); } } catch (e) { /* ignore */ }
  }

  function pauseAudio() {
    audio.paused = true;
    clearAudioTimer();
    try { if (audio.cur) { audio.cur.pause(); } } catch (e) { /* ignore */ }
  }

  function resumeAudio() {
    if (!audio.paused) { return; }
    audio.paused = false;
    if (!audio.active || !audio.cur) { return; }
    var seq = audio.seq;
    playEl(audio.cur, seq);
    armWatchdog(seq);
  }

  // Called inside EVERY key press / click until a play() has really worked.
  function tryUnlock() {
    if (audio.unlocked) { return; }
    var el = audioEl();
    if (!el) { audio.lastError = 'no Audio support in this browser'; return; }
    audio.unlockTries++;
    if (audio.active && audio.cur) {
      // a call-out is waiting: start it inside this key press
      if (!audio.paused) { playEl(audio.cur, audio.seq); armWatchdog(audio.seq); }
      return;
    }
    var now = Date.now();
    if (now - audio.unlockAt < 1500) { return; } // the previous attempt is still in flight
    audio.unlockAt = now;
    var mine = startClip(UNLOCK_CLIP, 'unlock');
    if (!mine) { return; }
    var seq = audio.seq;
    try {
      var p = mine.play();
      if (p && typeof p.then === 'function') {
        p.then(function () { setUnlocked(true); }, function (err) {
          if (err && err.name === 'AbortError') { return; }
          audio.lastError = 'unlock: ' + describeError(err);
          audio.unlockAt = 0;
          statusSoon();
        });
      }
    } catch (e) {
      audio.lastError = 'unlock: ' + describeError(e);
      audio.unlockAt = 0;
    }
    if (seq === audio.seq) { armWatchdog(seq); }
  }

  // "Sound is off" badge, drawn over the renderer's picture in the canvas's own pixels.
  var badge = { canvas: null, ctx: null, text: 'Sound is off \u2014 press OK on the remote' };

  function drawSoundBadge() {
    if (audio.unlocked) { return; }
    if (app.state !== 'ready' && app.state !== 'playing' && app.state !== 'paused') { return; }
    var c = badge.canvas;
    if (!c) { return; }
    if (!badge.ctx) { badge.ctx = c.getContext('2d'); }
    var g = badge.ctx;
    if (!g) { return; }
    var cw = c.width, ch = c.height;
    var k = Math.min(cw / 1920, ch / 1080);      // same letterbox maths as the renderer
    var cx = cw / 2;
    var cy = (ch - 1080 * k) / 2 + 926 * k;      // just above the score pills
    var fs = Math.max(12, Math.round(40 * k));
    var w = 900 * k, h = 68 * k;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#1F2140';
    g.fillRect(cx - w / 2 - 6 * k, cy - h / 2 - 6 * k, w + 12 * k, h + 12 * k);
    g.fillStyle = '#FFC93C';
    g.fillRect(cx - w / 2, cy - h / 2, w, h);
    g.fillStyle = '#1F2140';
    g.font = 'bold ' + fs + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(badge.text, cx, cy);
    g.restore();
  }

  function roundRectPath(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  // "Getting ready..." panel with a progress bar, over the countdown bubble (logical 960,360).
  function drawLoadingPanel() {
    if (app.state !== 'ready' || !app.loading || !app.load.shown) { return; }
    var c = badge.canvas;
    if (!c) { return; }
    if (!badge.ctx) { badge.ctx = c.getContext('2d'); }
    var g = badge.ctx;
    if (!g) { return; }
    var k = Math.min(c.width / 1920, c.height / 1080);
    var ox = (c.width - 1920 * k) / 2, oy = (c.height - 1080 * k) / 2;
    function X(v) { return ox + v * k; }
    function Y(v) { return oy + v * k; }
    var pct = clamp(app.load.disp, 0, 1);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.lineJoin = 'round';
    // panel: ink drop, cream face, thick ink outline
    roundRectPath(g, X(580), Y(244), 760 * k, 270 * k, 48 * k);
    g.fillStyle = '#1F2140';
    g.fill();
    roundRectPath(g, X(580), Y(230), 760 * k, 270 * k, 48 * k);
    g.fillStyle = '#FFF8EC';
    g.fill();
    g.strokeStyle = '#1F2140';
    g.lineWidth = Math.max(2, 9 * k);
    g.stroke();
    g.fillStyle = '#1F2140';
    g.font = 'bold ' + Math.max(12, Math.round(66 * k)) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(loadingText(app.recipe), X(960), Y(312));
    // bar: track, purple fill, yellow knob at the leading edge
    var bx = 650, by = 392, bw = 620, bh = 62;
    roundRectPath(g, X(bx), Y(by), bw * k, bh * k, (bh / 2) * k);
    g.fillStyle = '#E7DFCF';
    g.fill();
    var fw = Math.max(bh, bw * pct);
    if (pct > 0.005) {
      roundRectPath(g, X(bx), Y(by), fw * k, bh * k, (bh / 2) * k);
      g.fillStyle = '#6C4DF6';
      g.fill();
    }
    roundRectPath(g, X(bx), Y(by), bw * k, bh * k, (bh / 2) * k);
    g.lineWidth = Math.max(2, 8 * k);
    g.stroke();
    if (pct > 0.005) {
      g.beginPath();
      g.arc(X(bx + fw - bh / 2), Y(by + bh / 2), (bh / 2 + 8) * k, 0, Math.PI * 2);
      g.fillStyle = '#FFC93C';
      g.fill();
      g.lineWidth = Math.max(2, 7 * k);
      g.stroke();
    }
    g.restore();
  }

  // Warm the server cache and the browser cache for every clip before the countdown:
  // plain XHR GETs, 4 at a time, in play order. The countdown waits for app.warming to
  // clear; a failed or slow clip never holds it beyond WARM_CAP_MS.
  function finishWarm(token) {
    if (token !== audio.preloadToken) { return; }
    if (audio.warmTimer) { clearTimeout(audio.warmTimer); audio.warmTimer = null; }
    if (app.warming) { audio.warm.ms = Date.now() - audio.warmStart; noteWarmEnd(); }
    app.warming = false;
  }

  function noteWarmEnd() {
    var w = audio.warm;                           // cut: stopped before every clip had answered (12 s cap, stop, new run)
    recNote('warmEnd', { total: w.total, ok: w.ok, failed: w.failed, ms: w.ms, cut: w.ok + w.failed < w.total });
  }

  function cancelWarm() {
    audio.preloadToken++;
    if (audio.warmTimer) { clearTimeout(audio.warmTimer); audio.warmTimer = null; }
    if (app.warming) { audio.warm.ms = Date.now() - audio.warmStart; noteWarmEnd(); }
    app.warming = false;
  }

  function warmAudio(recipe) {
    cancelWarm();
    var token = audio.preloadToken;
    var urls = sayUrls(recipe);
    var stats = { total: urls.length, ok: 0, failed: 0, ms: 0 };
    audio.warm = stats;
    audio.warmStart = Date.now();
    recNote('warmStart', { total: urls.length });
    if (!urls.length || typeof XMLHttpRequest === 'undefined') { return; }
    app.warming = true;
    app.warmMs = 0;
    var next = 0;
    var left = urls.length;
    function pump() {
      if (token !== audio.preloadToken || next >= urls.length) { return; }
      var url = urls[next++];
      var done = false;
      function finish(ok) {
        if (done) { return; }
        done = true;
        if (ok === true) { stats.ok++; } else { stats.failed++; }
        left--;
        if (left <= 0) { finishWarm(token); }
        else { setTimeout(pump, 0); }
      }
      try {
        var x = new XMLHttpRequest();
        x.open('GET', url, true);
        x.onerror = function () { finish(false); };
        x.onabort = function () { finish(false); };
        x.ontimeout = function () { finish(false); };
        x.onreadystatechange = function () {
          if (x.readyState === 4) { finish(x.status >= 200 && x.status < 300); }
        };
        x.send(null);
      } catch (e) { finish(false); }
    }
    audio.warmTimer = setTimeout(function () { finishWarm(token); }, WARM_CAP_MS);
    for (var k = 0; k < WARM_PARALLEL; k++) { pump(); }
  }

  function startRun(recipe, record) {
    stopAudio();
    if (rec) { endRecording('replaced'); }
    app.lastRecord = !!record;
    if (record) { beginRecording(recipe); } else { app.recId = ''; app.recSaved = null; app.recError = ''; }
    app.recipe = recipe;
    app.score = createState(recipe);
    app.tMs = 0;
    app.readyMs = 0;
    app.saidIndex = -1;
    app.countSaid = -1;
    audio.runBase = { callouts: audio.callouts, started: audio.started, failed: audio.failed };
    warmAudio(recipe);
    app.loading = true;
    app.load = { shown: false, disp: 0, holdMs: 0 };
    setState('ready');
    sendRunInfo();
  }

  function startDemo() {
    try {
      var R = window.RunPlayRecipe;
      var recipe = R.build(R.defaultSettings());
      if (isValidRecipe(recipe)) { startRun(recipe, false); }
    } catch (e) { noteError(e); }
  }

  function pauseRun() {
    if (app.state !== 'playing') { return; }
    recNote('control', { action: 'pause' });
    pauseAudio();
    setState('paused');
  }

  function resumeRun() {
    if (app.state !== 'paused') { return; }
    recNote('control', { action: 'resume' });
    resumeAudio();
    setState('playing');
  }

  function finishRun(endedBy) {
    stopAudio();
    app.resultsMs = 0;
    setState('results');
    endRecording(endedBy || 'finished');           // uploads after the results screen is up
  }

  function stopRun() {
    if (app.state === 'playing' || app.state === 'paused') {
      recNote('control', { action: 'stop' });
      finishRun('stopped');
    } else if (app.state === 'ready') {
      recNote('control', { action: 'stop' });
      goIdle();
      endRecording('stopped');
    }
  }

  function goIdle() {
    cancelWarm();
    app.loading = false;
    stopAudio();
    setState('idle');
  }

  // ---------------------------------------------------------------- input
  function onEnter() {
    if (app.state === 'idle') {
      if (app.recipe) { startRun(app.recipe, app.lastRecord); }
      else { startDemo(); }
    } else if (app.state === 'results') {
      goIdle();
    }
  }

  function onKeyDown(e) {
    var code = e.keyCode || e.which || 0;
    var firstKey = !audio.keySeen;
    audio.keySeen = true;
    try { tryUnlock(); } catch (err) { audio.lastError = 'unlock: ' + describeError(err); }
    var inRun = app.state === 'ready' || app.state === 'playing' || app.state === 'paused';
    if (firstKey) {
      // the first key press only turns sound on (plus the ?demo=1 shortcut)
      if (app.demoPending && app.state === 'idle') { app.demoPending = false; startDemo(); }
      if (code === 10009 && inRun) { if (e.preventDefault) { e.preventDefault(); } stopRun(); }
      return;
    }
    if (code === 13) {
      onEnter();
    } else if (code === 10009) {
      if (inRun) { if (e.preventDefault) { e.preventDefault(); } stopRun(); }
    } else if (code === 32 || code === 80) {
      if (e.preventDefault) { e.preventDefault(); }
      if (app.state === 'playing') { pauseRun(); }
      else if (app.state === 'paused') { resumeRun(); }
    }
  }

  function onClick() {
    var firstKey = !audio.keySeen;
    audio.keySeen = true;
    try { tryUnlock(); } catch (err) { audio.lastError = 'unlock: ' + describeError(err); }
    if (firstKey && app.demoPending && app.state === 'idle') { app.demoPending = false; startDemo(); }
  }

  // ---------------------------------------------------------------- loop
  function tick(now) {
    var dt = now - app.lastNow;
    app.lastNow = now;
    if (!(dt > 0)) { dt = 0; }
    if (dt > MAX_DT_MS) { dt = MAX_DT_MS; }

    if (app.state === 'ready') {
      if (app.loading) {
        // clips still loading: keep the countdown clock at zero (the panel covers the "3")
        var L = app.load;
        var wasShown = L.shown;
        if (app.warming) {
          app.warmMs += dt;
          if (app.warmMs >= WARM_CAP_MS) { cancelWarm(); }
        }
        L.shown = loadingShown(now - audio.warmStart, app.warming, L.shown);
        if (app.warming) {
          L.disp = easeToward(L.disp, warmFraction(audio.warm), dt, false);
        } else if (L.shown) {
          L.disp = easeToward(L.disp, 1, dt, true);        // full bar, held briefly
          L.holdMs += dt;
          if (L.holdMs >= LOAD_HOLD_MS) { app.loading = false; }
        } else {
          app.loading = false;                             // clips were cached: no panel at all
        }
        app.statusMs += dt;
        if (L.shown !== wasShown || app.statusMs >= 1000 || (!app.loading && L.shown)) { sendStatus(); }
      } else {
        app.readyMs += dt;
      }
      var step = Math.floor(app.readyMs / READY_STEP_MS);
      if (step >= 4) {
        app.tMs = 0;
        if (rec) { rec.runStartMs = Math.round((perfNow() - rec._t0) * 10) / 10; rec.startedAt = Date.now(); }
        setState('playing');
      } else {
        if (!app.loading && step > app.countSaid) {
          // say the number on the frame it appears; a new number cuts off a late one
          app.countSaid = step;
          audio.tagK = 'count'; audio.tagI = step;
          recNote('count', { step: step, label: String([3, 2, 1, 'GO'][step]) });
          try { playSay([countdownSay(app.recipe)[step]], true); } catch (eSay) { noteError(eSay); }
        }
        var r0 = rec ? perfNow() : 0;
        Render.drawReady({
          title: app.recipe.title || '', env: app.recipe.env,
          players: app.recipe.players, count: [3, 2, 1, 'GO'][step]
        });
        if (rec) { app.drawMs = perfNow() - r0; }
        return;
      }
    }

    if (app.state === 'playing') {
      app.tMs += dt;
      scoreStep(app.recipe, app.score, app.tMs);
      var evs = app.recipe.events;
      var latest = -1;
      for (var i = app.saidIndex + 1; i < evs.length && evs[i].t <= app.tMs; i++) { latest = i; }
      if (latest >= 0) {
        app.saidIndex = latest;
        audio.tagK = 'callout'; audio.tagI = latest;
        recNote('callout', { i: latest, t: evs[latest].t, tMs: Math.round(app.tMs * 10) / 10, clips: (evs[latest].say || []).length });
        try { playSay(evs[latest].say); } catch (e) { noteError(e); }
      }
      if (app.tMs >= app.recipe.durationMs) {
        app.tMs = app.recipe.durationMs;
        finishRun('finished');
      } else {
        app.statusMs += dt;
        if (app.statusMs >= 1000) { sendStatus(); }
      }
    }

    if (app.state === 'playing' || app.state === 'paused') {
      app.score.paused = app.state === 'paused';
      app.score.wallMs = now;
      var fr = computeFrame(app.recipe, app.tMs, app.score);
      var d0 = rec ? perfNow() : 0;
      Render.drawPlay(fr);
      if (rec) { app.drawMs = perfNow() - d0; }
    } else if (app.state === 'results') {
      app.resultsMs += dt;
      if (app.resultsMs >= RESULTS_MS) { goIdle(); }
      else {
        var ps = app.recipe.players;
        var list = [];
        for (var k = 0; k < ps.length; k++) {
          list.push({
            name: ps[k].name, color: ps[k].color, kind: ps[k].kind, avatar: ps[k].avatar,
            stars: app.score.stars[ps[k].id] || 0, oops: app.score.oops[ps[k].id] || 0
          });
        }
        Render.drawResults({ title: app.recipe.title || '', players: list });
      }
    }

    if (app.state === 'idle') {
      Render.drawIdle({
        parentUrl: app.parentUrl,
        phoneConnected: app.phoneConnected,
        needsTap: !audio.unlocked
      });
    }
  }

  function scheduleFrame() {
    if (typeof window.requestAnimationFrame === 'function') { window.requestAnimationFrame(loop); }
    else { setTimeout(loop, 33); }
  }

  function loop() {
    scheduleFrame();                             // first, so one bad frame never ends the loop
    var p0 = rec ? perfNow() : 0;
    app.drawMs = 0;
    try { tick(Date.now()); } catch (e) { noteError(e); }
    try { drawLoadingPanel(); } catch (e3) { /* never break the loop over the overlay */ }
    try { drawSoundBadge(); } catch (e2) { /* the badge is a nicety */ }
    if (rec && p0) {                             // one row of numbers per frame, no allocation
      recFrame(rec, p0 - rec._t0, p0 - rec._lastP, app.drawMs, perfNow() - p0,
        (app.state === 'playing' || app.state === 'paused') ? app.tMs : -1);
      rec._lastP = p0;
    }
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    var missing = [];
    if (typeof window.RunPlayRender === 'undefined') { missing.push('RunPlayRender (/tv/render.js)'); }
    if (typeof window.RunPlayRecipe === 'undefined') { missing.push('RunPlayRecipe (/shared/recipe.js)'); }
    if (missing.length) {
      showFatal('RunPlay could not start.\n\nMissing: ' + missing.join(', ') +
        '\n\nCheck that the server is running, then reload this page.');
      return;
    }
    Render = window.RunPlayRender;
    var search = String(window.location.search || '');
    app.demoPending = /[?&]demo=1(&|$)/.test(search);
    app.debug = /[?&]debug=1(&|$)/.test(search);
    app.parentUrl = window.location.protocol + '//' + window.location.host + '/parent/';

    var canvas = document.getElementById('stage');
    badge.canvas = canvas;
    try { Render.init(canvas); } catch (e) {
      showFatal('RunPlay could not start.\n\nThe drawing code failed: ' + (e && e.message ? e.message : e));
      return;
    }

    document.addEventListener('keydown', function (e) {
      goFullscreen();
      try { onKeyDown(e); } catch (err) { noteError(err); }
    }, false);
    document.addEventListener('click', function () {
      goFullscreen();
      try { onClick(); } catch (err) { noteError(err); }
    }, false);

    xhrJson('GET', '/api/info', null, function (info) {
      if (info && info.parentUrl) { app.parentUrl = info.parentUrl; }
    });
    // page-level errors go into the run log while a run is being recorded
    try {
      window.addEventListener('error', function (ev) {
        recNote('error', {
          where: 'window', message: String((ev && ev.message) || 'error').slice(0, 200),
          source: tail((ev && ev.filename) || '', 60), line: (ev && ev.lineno) || 0
        });
      }, false);
      window.addEventListener('unhandledrejection', function (ev) {
        recNote('error', { where: 'promise', message: describeError(ev && ev.reason) });
      }, false);
    } catch (eListen) { /* ignore */ }
    connectEvents();
    sendStatus();
    app.lastNow = Date.now();
    scheduleFrame();
  }

  RunPlayGame._app = app;                        // for debugging from the console
  RunPlayGame._onMessage = onMessage;

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot, false); }
  else { boot(); }
})();
