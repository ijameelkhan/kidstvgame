/* RunPlay prototype - TV game loop (Agent GAME).
 * Classic script, ES5-style on purpose (old Samsung TV Chromium).
 * Pure logic first (computeFrame / scoring / status), thin browser wiring at the bottom.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  var ACTIVE_TAIL_MS = 1200;   // banner stays this long after hitT
  var POSE_LEAD_MS = 350;      // pose starts this long before hitT
  var POSE_LEN_MS = 700;       // pose lasts about this long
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

  function buildStatus(appState, recipe, tMs, state) {
    var idx = -1;
    var banner = '';
    if (recipe && (appState === 'playing' || appState === 'paused')) {
      idx = activeEventIndex(recipe, tMs);
      if (idx >= 0 && recipe.events[idx].banner) { banner = recipe.events[idx].banner.main || ''; }
    }
    var showRun = !!recipe && appState !== 'idle';
    return {
      type: 'status',
      state: appState,
      title: showRun ? (recipe.title || '') : '',
      tMs: showRun ? Math.round(tMs || 0) : 0,
      durationMs: showRun ? (recipe.durationMs || 0) : 0,
      eventIndex: idx,
      banner: banner,
      scores: showRun ? scoresOf(recipe, state) : []
    };
  }

  // ---------------------------------------------------------------- frame building (pure)
  function wrongDoor(ev) {
    var n = (ev.doors || []).length;
    if (n < 2) { return ev.answer || 0; }
    return ((ev.answer || 0) + 1) % n;
  }

  function applyMoveEvent(fp, ev, rel, targeted, funny) {
    var inPose = rel >= -POSE_LEAD_MS && rel < POSE_LEN_MS - POSE_LEAD_MS;
    var after = rel >= POSE_LEN_MS - POSE_LEAD_MS;
    var poseT = clamp((rel + POSE_LEAD_MS) / POSE_LEN_MS, 0, 1);
    var afterT = clamp((rel - (POSE_LEN_MS - POSE_LEAD_MS)) / (ACTIVE_TAIL_MS - (POSE_LEN_MS - POSE_LEAD_MS)), 0, 1);
    var move = null;
    if (funny) {
      // trick call: moves anyway. Otherwise: does a different move.
      move = ev.trick ? ev.move : (WRONG_MOVE[ev.move] || 'jump');
      if (rel >= 0) { fp.mark = 'oops'; }
      if (after) { fp.pose = 'oops'; fp.poseT = afterT; }
    } else if (targeted) {
      if (!ev.trick) { move = ev.move; }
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
        id: p.id, name: p.name, color: p.color, kind: p.kind,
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
  function sayUrls(recipe) {
    var urls = [];
    var seen = {};
    var evs = recipeEvents(recipe);
    for (var i = 0; i < evs.length; i++) {
      var say = evs[i].say || [];
      for (var j = 0; j < say.length; j++) {
        var u = sayUrl(say[j]);
        if (!seen[u]) { seen[u] = true; urls.push(u); }
      }
    }
    return urls;
  }

  function isValidRecipe(r) {
    return !!r && typeof r === 'object' && r.events instanceof Array &&
      r.players instanceof Array && r.players.length > 0 && r.durationMs > 0;
  }

  var RunPlayGame = {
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
    sayUrl: sayUrl,
    sayUrls: sayUrls,
    isValidRecipe: isValidRecipe
  };

  if (typeof module !== 'undefined') { module.exports = RunPlayGame; }
  if (typeof window === 'undefined' || typeof document === 'undefined') { return; }
  window.RunPlayGame = RunPlayGame;

  // ================================================================ browser wiring
  var app = {
    state: 'idle',            // idle | ready | playing | paused | results
    recipe: null,             // current / last recipe (kept for replay)
    score: null,
    tMs: 0,                   // accumulated un-paused run time
    readyMs: 0,
    warming: false,
    warmMs: 0,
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
    var msg = buildStatus(app.state, app.recipe, app.tMs, app.score);
    xhrJson('POST', '/api/send', { to: 'parent', msg: msg }, null);
  }

  function setState(s) {
    app.state = s;
    sendStatus();
  }

  // Ask the browser for true full screen (no address bar). Only allowed inside a key press or click.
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
      app.phoneConnected = (msg.parent || 0) > 0;
    } else if (msg.type === 'run') {
      if (isValidRecipe(msg.recipe)) { startRun(msg.recipe); }
    } else if (msg.type === 'control') {
      if (msg.action === 'pause') { pauseRun(); }
      else if (msg.action === 'resume') { resumeRun(); }
      else if (msg.action === 'stop') { stopRun(); }
    } else if (msg.type === 'reload') {
      window.location.reload();
    } else if (msg.type === 'judge') {
      if ((app.state === 'playing' || app.state === 'paused') && app.recipe && app.score) {
        if (applyJudge(app.recipe, app.score, msg.playerId, app.tMs)) { sendStatus(); }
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
  // One <audio> element is unlocked by the first key press and reused for every clip
  // (some TV browsers only allow elements that were started inside a key press).
  var audio = {
    el: null, unlocked: false, queue: [], idx: 0, seq: 0,
    active: false, paused: false, timer: null, preloadToken: 0, warmTimer: null
  };

  function silentClipUrl() {
    // 0.1 s of 8 kHz 8-bit mono silence as a WAV data URI
    var n = 800;
    var bytes = [];
    function str(s) { for (var i = 0; i < s.length; i++) { bytes.push(s.charCodeAt(i)); } }
    function u32(v) { bytes.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255); }
    function u16(v) { bytes.push(v & 255, (v >> 8) & 255); }
    str('RIFF'); u32(36 + n); str('WAVE'); str('fmt '); u32(16); u16(1); u16(1);
    u32(8000); u32(8000); u16(1); u16(8); str('data'); u32(n);
    for (var i = 0; i < n; i++) { bytes.push(128); }
    var bin = '';
    for (var j = 0; j < bytes.length; j++) { bin += String.fromCharCode(bytes[j]); }
    return 'data:audio/wav;base64,' + btoa(bin);
  }

  function audioEl() {
    if (!audio.el && typeof Audio !== 'undefined') {
      try { audio.el = new Audio(); audio.el.preload = 'auto'; } catch (e) { audio.el = null; }
    }
    return audio.el;
  }

  function clearAudioTimer() {
    if (audio.timer) { clearTimeout(audio.timer); audio.timer = null; }
  }

  function safePlay(el, onFail) {
    try {
      var p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(function () {}, function () { if (onFail) { onFail(); } });
      }
    } catch (e) {
      if (onFail) { onFail(); }
    }
  }

  function armWatchdog(seq) {
    clearAudioTimer();
    audio.timer = setTimeout(function () { clipDone(seq); }, 9000);   // a stuck clip never blocks the next one
  }

  function clipDone(seq) {
    if (seq !== audio.seq) { return; }          // stale callback from an older clip
    playNextClip();
  }

  function playNextClip() {
    clearAudioTimer();
    var el = audioEl();
    audio.seq++;
    var seq = audio.seq;
    if (!el || audio.idx >= audio.queue.length) { audio.active = false; return; }
    var s = audio.queue[audio.idx++];
    audio.active = true;
    try {
      el.onended = function () { clipDone(seq); };
      el.onerror = function () { clipDone(seq); };
      el.src = sayUrl(s);
      if (audio.paused) { return; }             // resumeAudio() starts it
      safePlay(el, function () { if (!audio.paused) { clipDone(seq); } });
      armWatchdog(seq);
    } catch (e) {
      clipDone(seq);
    }
  }

  function playSay(list) {
    stopAudio();
    audio.queue = (list || []).slice();
    audio.idx = 0;
    playNextClip();
  }

  function stopAudio() {
    clearAudioTimer();
    audio.seq++;
    audio.queue = [];
    audio.idx = 0;
    audio.active = false;
    audio.paused = false;
    try { if (audio.el) { audio.el.onended = null; audio.el.onerror = null; audio.el.pause(); } } catch (e) { /* ignore */ }
  }

  function pauseAudio() {
    audio.paused = true;
    clearAudioTimer();
    try { if (audio.el) { audio.el.pause(); } } catch (e) { /* ignore */ }
  }

  function resumeAudio() {
    if (!audio.paused) { return; }
    audio.paused = false;
    if (!audio.active || !audio.el) { return; }
    var seq = audio.seq;
    safePlay(audio.el, function () { if (!audio.paused) { clipDone(seq); } });
    armWatchdog(seq);
  }

  function unlockAudio() {
    if (audio.unlocked) { return; }
    audio.unlocked = true;                       // the key press happened; never ask twice
    var el = audioEl();
    if (!el) { return; }
    try {
      if (audio.active) {
        if (!audio.paused) { safePlay(el, null); }   // a run is already going: start its clip now
      } else {
        el.src = silentClipUrl();
        el.volume = 1;
        safePlay(el, null);
      }
    } catch (e) { /* sound stays off; the game still runs */ }
  }

  // Warm the server cache and the browser cache for every clip before the countdown:
  // plain XHR GETs, 4 at a time, in play order. The countdown waits for app.warming to
  // clear; a failed or slow clip never holds it beyond WARM_CAP_MS.
  function finishWarm(token) {
    if (token !== audio.preloadToken) { return; }
    if (audio.warmTimer) { clearTimeout(audio.warmTimer); audio.warmTimer = null; }
    app.warming = false;
  }

  function cancelWarm() {
    audio.preloadToken++;
    if (audio.warmTimer) { clearTimeout(audio.warmTimer); audio.warmTimer = null; }
    app.warming = false;
  }

  function warmAudio(recipe) {
    cancelWarm();
    var token = audio.preloadToken;
    var urls = sayUrls(recipe);
    if (!urls.length || typeof XMLHttpRequest === 'undefined') { return; }
    app.warming = true;
    app.warmMs = 0;
    var next = 0;
    var left = urls.length;
    function pump() {
      if (token !== audio.preloadToken || next >= urls.length) { return; }
      var url = urls[next++];
      var done = false;
      function finish() {
        if (done) { return; }
        done = true;
        left--;
        if (left <= 0) { finishWarm(token); }
        else { setTimeout(pump, 0); }
      }
      try {
        var x = new XMLHttpRequest();
        x.open('GET', url, true);
        x.onload = finish;
        x.onerror = finish;
        x.onabort = finish;
        x.ontimeout = finish;
        x.onreadystatechange = function () { if (x.readyState === 4) { finish(); } };
        x.send(null);
      } catch (e) { finish(); }
    }
    audio.warmTimer = setTimeout(function () { finishWarm(token); }, WARM_CAP_MS);
    for (var k = 0; k < WARM_PARALLEL; k++) { pump(); }
  }

  function startRun(recipe) {
    stopAudio();
    app.recipe = recipe;
    app.score = createState(recipe);
    app.tMs = 0;
    app.readyMs = 0;
    app.saidIndex = -1;
    warmAudio(recipe);
    setState('ready');
  }

  function startDemo() {
    try {
      var R = window.RunPlayRecipe;
      var recipe = R.build(R.defaultSettings());
      if (isValidRecipe(recipe)) { startRun(recipe); }
    } catch (e) { noteError(e); }
  }

  function pauseRun() {
    if (app.state !== 'playing') { return; }
    pauseAudio();
    setState('paused');
  }

  function resumeRun() {
    if (app.state !== 'paused') { return; }
    resumeAudio();
    setState('playing');
  }

  function finishRun() {
    stopAudio();
    app.resultsMs = 0;
    setState('results');
  }

  function stopRun() {
    if (app.state === 'playing' || app.state === 'paused') { finishRun(); }
    else if (app.state === 'ready') { goIdle(); }
  }

  function goIdle() {
    cancelWarm();
    stopAudio();
    setState('idle');
  }

  // ---------------------------------------------------------------- input
  function onEnter() {
    if (app.state === 'idle') {
      if (app.recipe) { startRun(app.recipe); }
      else { startDemo(); }
    } else if (app.state === 'results') {
      goIdle();
    }
  }

  function onKeyDown(e) {
    var code = e.keyCode || e.which || 0;
    var wasUnlocked = audio.unlocked;
    unlockAudio();
    var inRun = app.state === 'ready' || app.state === 'playing' || app.state === 'paused';
    if (!wasUnlocked) {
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
    var wasUnlocked = audio.unlocked;
    unlockAudio();
    if (!wasUnlocked && app.demoPending && app.state === 'idle') { app.demoPending = false; startDemo(); }
  }

  // ---------------------------------------------------------------- loop
  function tick(now) {
    var dt = now - app.lastNow;
    app.lastNow = now;
    if (!(dt > 0)) { dt = 0; }
    if (dt > MAX_DT_MS) { dt = MAX_DT_MS; }

    if (app.state === 'ready') {
      if (app.warming) {
        // clips still loading: hold on "3" and keep the countdown clock at zero
        app.warmMs += dt;
        if (app.warmMs >= WARM_CAP_MS) { cancelWarm(); }
      } else {
        app.readyMs += dt;
      }
      var step = Math.floor(app.readyMs / READY_STEP_MS);
      if (step >= 4) {
        app.tMs = 0;
        setState('playing');
      } else {
        Render.drawReady({
          title: app.recipe.title || '', env: app.recipe.env,
          players: app.recipe.players, count: [3, 2, 1, 'GO'][step]
        });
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
        try { playSay(evs[latest].say); } catch (e) { noteError(e); }
      }
      if (app.tMs >= app.recipe.durationMs) {
        app.tMs = app.recipe.durationMs;
        finishRun();
      } else {
        app.statusMs += dt;
        if (app.statusMs >= 1000) { sendStatus(); }
      }
    }

    if (app.state === 'playing' || app.state === 'paused') {
      app.score.paused = app.state === 'paused';
      app.score.wallMs = now;
      Render.drawPlay(computeFrame(app.recipe, app.tMs, app.score));
    } else if (app.state === 'results') {
      app.resultsMs += dt;
      if (app.resultsMs >= RESULTS_MS) { goIdle(); }
      else {
        var ps = app.recipe.players;
        var list = [];
        for (var k = 0; k < ps.length; k++) {
          list.push({
            name: ps[k].name, color: ps[k].color, kind: ps[k].kind,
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
    try { tick(Date.now()); } catch (e) { noteError(e); }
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
