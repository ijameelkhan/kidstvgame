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
  var CHEER_MS = 900;          // length of a "real move" celebration
  var CHEER_PER_SEC = 3;       // at most this many cheers in any second, all players together
  var CHEER_MOVES = { jump: 1, duck: 1, left: 1, right: 1 };
  var CHEER_TEXT = {
    en: { jump: 'Great jump!', duck: 'Great duck!', left: 'Great move!', right: 'Great move!' },
    es: { jump: '\u00A1Gran salto!', duck: '\u00A1Bien abajo!', left: '\u00A1Muy bien!', right: '\u00A1Muy bien!' }
  };
  var PRAISE_GAP_MS = 6000;    // at least this long between two spoken praises
  var PRAISE_CLEAR_MS = 1500;  // and never within this long of the next call-out
  var PREPARE_MS = 180000;     // a 'prepare' screen with no run goes home after this long
  var PREPARE_MAX_PLAYERS = 6;
  var PREPARE_NAME_MAX = 12;   // same limit as the phone and the recipe
  var PREPARE_COLORS = ['#FF6B6B', '#4FB7FF', '#2ED3A6', '#FFC93C', '#6C4DF6', '#FF6B6B'];
  var MAX_DT_MS = 100;
  var WARM_CAP_MS = 12000;     // longest the Ready screen waits for voice clips
  var WARM_PARALLEL = 4;
  var LOAD_SKIP_MS = 300;      // warm-up faster than this never shows the loading panel
  var LOAD_HOLD_MS = 250;      // full bar stays up this long before the countdown
  var AUDIO_BUILD = 'g16';      // bump when the audio code changes, so status shows which build the TV runs
  var UNLOCK_CLIP = '/api/say?lang=en&text=OK';
  var WA_AHEAD_MS = 200;       // Web Audio: a clip is scheduled this long before it is to be heard
  var WA_MAX_OUT_LAT_S = 0.3;  // longest output latency compensated for
  var DECODE_PARALLEL = 2;     // clips decoded at once during the loading bar
  var DECODE_CAP_MS = 5000;    // a decode that takes longer counts as failed (the clip plays through <audio>)
  var MUSIC_VOLUME = 0.5;      // default music volume setting (0..1)
  var MUSIC_GAIN_MAX = 0.25;   // gain at volume 1; the default 0.5 gives 0.125, about 18 dB under the voice
  var AUDIO_POOL = 1;          // fallback <audio> elements: ONE - this TV stalls when two load or play at once
  var ARM_AHEAD_MS = 1500;     // set src + load() this long before a clip is due
  var QUIET_MS = 150;          // never arm this close to a call-out, a pose start or a hitT
  var LATENCY_START_MS = 60;   // fallback path: assumed play() -> sound delay of a loaded clip until measured
  var LATENCY_MAX_MS = 800;
  var FIRST_WORD_WAIT_MS = 700; // the countdown waits at most this long for its first word to load
  var LATENCY_KEEP = 7;        // running median over this many clips
  var PURPLE = '#6C4DF6';

  var WRONG_MOVE = { jump: 'duck', duck: 'jump', left: 'right', right: 'left' };
  var OBSTACLE_FOR = { jump: 'hurdle', duck: 'bar', left: 'block-right', right: 'block-left' };

  // Action moves (build g16): no obstacle in the lanes, a sign over the track says what is coming, and at
  // hitT every targeted runner does the action. They never cost a heart and the camera's judge is ignored.
  // leadMs / lenMs as in POSE_TIMING; freeze and tiptoe last the event's holdMs instead of lenMs.
  var ACTION_TIMING = {
    clap:   { leadMs: 150, lenMs: 1650 },
    spin:   { leadMs: 150, lenMs: 1300 },
    stomp:  { leadMs: 150, lenMs: 1700 },
    star:   { leadMs: 200, lenMs: 1600 },
    touch:  { leadMs: 250, lenMs: 1800 },
    freeze: { leadMs: 100, lenMs: 0, hold: true },
    tiptoe: { leadMs: 100, lenMs: 0, hold: true }
  };
  var HOLD_DEFAULT_MS = 2500;
  var TOUCH_PARTS = { head: 1, shoulders: 1, knees: 1, toes: 1, ears: 1, tummy: 1 };
  var DOOR_KINDS = { count: 1, text: 1, emoji: 1, shape: 1, color: 1, art: 1 };
  var ART_IDS = { big: 1, small: 1, up: 1, down: 1, open: 1, closed: 1, full: 1, empty: 1, happy: 1, sad: 1, day: 1, night: 1,
                  hot: 1, cold: 1, fast: 1, slow: 1, 'long': 1, 'short': 1 };

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  // What a move event is on the TV: 'obstacle' (jump, duck, left, right), 'action', or 'cue' - a move this
  // build does not know: it gets a plain star sign, a cheer at hitT and the star, and never throws.
  function moveClass(ev) {
    var m = ev ? ev.move : null;
    if (typeof m === 'string' && own(ACTION_TIMING, m)) { return 'action'; }
    if (typeof m === 'string' && own(OBSTACLE_FOR, m) && !ev.action) { return 'obstacle'; }
    return 'cue';
  }
  function isActionEvent(ev) { return !!ev && ev.type !== 'question' && moveClass(ev) !== 'obstacle'; }
  function holdOf(ev) {
    var h = Number(ev.holdMs);
    return clamp(h === h && h > 0 ? h : HOLD_DEFAULT_MS, 600, 8000);
  }
  // { leadMs, lenMs } of the pose a move event asks for.
  function poseTimingOf(ev, move) {
    var mv = move || ev.move;
    if (typeof mv === 'string' && own(POSE_TIMING, mv)) { return POSE_TIMING[mv]; }
    if (typeof mv === 'string' && own(ACTION_TIMING, mv)) {
      var a = ACTION_TIMING[mv];
      if (!a.hold) { return a; }
      TIMING_TMP.leadMs = a.leadMs; TIMING_TMP.lenMs = holdOf(ev) + a.leadMs;
      return TIMING_TMP;
    }
    return null;
  }
  var TIMING_TMP = { leadMs: 0, lenMs: 0 };
  // How long after hitT an event stays the active one (banner up, pose running).
  function tailOf(ev) {
    if (!isActionEvent(ev) || ev.trick) { return ACTIVE_TAIL_MS; }
    var pt = poseTimingOf(ev);
    return pt ? Math.max(ACTIVE_TAIL_MS, pt.lenMs - pt.leadMs + 150) : ACTIVE_TAIL_MS;
  }
  // The world stands still while EVERYBODY is frozen: ms of run time not scrolled up to tMs.
  function frozenMs(recipe, tMs) {
    var evs = recipeEvents(recipe), sum = 0;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (e.hitT > tMs) { break; }
      if (e.move === 'freeze' && e.type !== 'question' && e.target === 'all' && !e.trick) { sum += clamp(tMs - e.hitT, 0, holdOf(e)); }
    }
    return sum;
  }
  // Things in a recipe this build does not know (each named once): 'move:x', 'part:x', 'door:x', 'art:x'.
  function unknownThings(recipe) {
    var evs = recipeEvents(recipe), seen = {}, out = [];
    function add(w) { if (!seen[w]) { seen[w] = 1; out.push(w); } }
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i] || {};
      if (e.type === 'question') {
        var ds = e.doors || [];
        for (var j = 0; j < ds.length; j++) {
          var d = ds[j] || {};
          if (!own(DOOR_KINDS, String(d.kind))) { add('door:' + String(d.kind)); }
          else if (d.kind === 'art' && !own(ART_IDS, String(d.art))) { add('art:' + String(d.art)); }
        }
      } else if (moveClass(e) === 'cue') { add('move:' + String(e.move)); }
      else if (e.move === 'touch' && !own(TOUCH_PARTS, String(e.part))) { add('part:' + String(e.part)); }
    }
    return out;
  }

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
  // A rider (the baby in her pram) rolls along with everybody but is never scored, judged or cheered.
  function isRider(p) { return !!p && (p.rider === true || p.avatar === 'baby'); }
  function isRiderId(recipe, pid) {
    var ps = recipePlayers(recipe);
    for (var i = 0; i < ps.length; i++) { if (ps[i].id === pid) { return isRider(ps[i]); } }
    return false;
  }

  // Index of the event whose banner is up at tMs (t <= tMs < hitT + 1200), or -1.
  function activeEventIndex(recipe, tMs) {
    var evs = recipeEvents(recipe);
    for (var i = 0; i < evs.length; i++) {
      if (tMs < evs[i].t) { return -1; }
      if (tMs < evs[i].hitT + ACTIVE_TAIL_MS) { return i; }
      // an action still being held - but never into the next call-out
      if (isActionEvent(evs[i]) && tMs < evs[i].hitT + tailOf(evs[i]) && (i + 1 >= evs.length || tMs < evs[i + 1].t)) { return i; }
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
      camera: false,         // run started with camera scoring: scores carry `cheers`
      cheers: {},            // pid -> real moves seen by the phone camera
      cheerEv: {},           // pid -> index of the call-out last cheered (one cheer per call-out)
      cheerFx: {},           // pid -> { fromMs, untilMs, text } celebration being shown
      cheerTimes: [],        // run times of the latest cheers (rate cap)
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
        if (isRider(ps[i])) { continue; }
        var action = isActionEvent(ev);
        var funny = !action && isFunnyOops(ev, pid);
        if (!funny && !isTargeted(ev, pid)) { continue; }
        var rec = eventRecord(state, idx, pid);
        if (!action && (funny || rec.judged)) {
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
    if (!(playerId in state.stars) || isRiderId(recipe, playerId)) { return false; }
    for (i = evs.length - 1; i >= 0; i--) {         // already hit: turn the star into an oops
      ev = evs[i];
      if (ev.hitT > tMs || tMs > ev.hitT + JUDGE_GRACE_MS) { continue; }
      if (!isTargeted(ev, playerId) || isActionEvent(ev)) { continue; }   // an action can never be lost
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
      if (!isTargeted(ev, playerId) || isFunnyOops(ev, playerId) || isActionEvent(ev)) { continue; }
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
      if (isRider(ps[i])) { continue; }          // not a scored player
      var row = {
        id: ps[i].id, name: ps[i].name,
        stars: (state && state.stars[ps[i].id]) || 0,
        oops: (state && state.oops[ps[i].id]) || 0
      };
      if (state && state.camera) { row.cheers = (state.cheers && state.cheers[ps[i].id]) || 0; }
      out.push(row);
    }
    return out;
  }

  function runLang(recipe) {
    var cd = countdownSay(recipe);
    return cd.length && cd[0].lang === 'es' ? 'es' : 'en';
  }

  // The spoken praise for one player, in the run's language.
  function praiseSay(recipe, player) {
    var es = runLang(recipe) === 'es';
    var name = String((player && player.name) || '');
    return { lang: es ? 'es' : 'en', text: es ? '\u00A1Muy bien, ' + name + '!' : 'Great job, ' + name + '!' };
  }

  // Index of the latest call-out that has started by tMs, or -1.
  function lastCalledIndex(recipe, tMs) {
    var evs = recipeEvents(recipe);
    var idx = -1;
    for (var i = 0; i < evs.length && evs[i].t <= tMs; i++) { idx = i; }
    return idx;
  }

  // The phone camera saw `playerId` really do `move`. Pure: returns true when it counts (and marks the
  // celebration in `state`); false for an unknown player or move, a second cheer for the same player on
  // the same call-out, no call-out yet, or more than CHEER_PER_SEC cheers within a second.
  function applyCheer(recipe, state, playerId, move, tMs) {
    if (!state || typeof playerId !== 'string' || typeof move !== 'string') { return false; }
    if (!Object.prototype.hasOwnProperty.call(CHEER_MOVES, move)) { return false; }
    var ps = recipePlayers(recipe);
    var found = false;
    for (var i = 0; i < ps.length; i++) { if (ps[i].id === playerId && !isRider(ps[i])) { found = true; } }
    if (!found) { return false; }
    var idx = lastCalledIndex(recipe, tMs);      // the phone's message may arrive a little after the move
    if (idx < 0) { return false; }
    if (state.cheerEv[playerId] === idx) { return false; }
    var times = state.cheerTimes;
    while (times.length && (tMs - times[0] >= 1000 || times[0] > tMs)) { times.shift(); }
    if (times.length >= CHEER_PER_SEC) { return false; }
    times.push(tMs);
    state.cheerEv[playerId] = idx;
    state.cheers[playerId] = (state.cheers[playerId] || 0) + 1;
    state.cheerFx[playerId] = { fromMs: tMs, untilMs: tMs + CHEER_MS, text: CHEER_TEXT[runLang(recipe)][move] };
    return true;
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
    var cls = moveClass(ev);
    if (cls !== 'obstacle') {                  // an action: nobody gets it wrong
      funny = false;
      if (targeted && !ev.trick) { move = cls === 'action' ? ev.move : 'cheer'; }
    } else if (funny) {
      // trick call: moves anyway. Otherwise: does a different move.
      move = ev.trick ? ev.move : (WRONG_MOVE[ev.move] || 'jump');
    } else if (targeted && !ev.trick) {
      move = ev.move;
    }
    var pt = move ? poseTimingOf(ev, move) : null;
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
      if (move === 'touch') { fp.part = own(TOUCH_PARTS, String(ev.part)) ? ev.part : 'head'; }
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
        var rider = isRider(p);
        var targeted = rider ? (ev.target === 'all' || isActionEvent(ev)) : isTargeted(ev, p.id);   // the pram joins in every action with a wiggle
        var funny = !rider && isFunnyOops(ev, p.id);
        fp.highlight = !rider && ev.target === p.id;
        if (ev.type === 'question') { applyQuestionEvent(fp, ev, rel, targeted, funny); }
        else { applyMoveEvent(fp, ev, rel, targeted, funny); }
      }
      var cf = st && st.cheerFx ? st.cheerFx[p.id] : null;
      if (cf && tMs >= cf.fromMs && tMs < cf.untilMs) {
        fp.cheer = { t: (tMs - cf.fromMs) / (cf.untilMs - cf.fromMs), text: cf.text };
      }
      var fl = st && st.flash ? st.flash[p.id] : null;
      if (fl && tMs >= fl.fromMs && tMs < fl.untilMs) {
        fp.mark = 'oops';
        if (fp.pose === 'run' || fp.pose === 'cheer') {
          fp.pose = 'oops';
          fp.poseT = clamp((tMs - fl.fromMs) / (fl.untilMs - fl.fromMs), 0, 1);
        }
      }
      if (isRider(p)) {                       // rolls along: no marks, never an oops
        fp.mark = null;
        if (fp.pose === 'oops') { fp.pose = 'run'; fp.poseT = 0; }
      }
      players.push(fp);
    }

    var obstacle = null;
    var cue = null;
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
          var mcls = moveClass(ev);
          if (mcls === 'obstacle') {
            obstacle = {
              kind: OBSTACLE_FOR[ev.move],
              z: z,
              x: ev.target === 'all' ? null : targetLane,
              muted: !!ev.trick
            };
          } else {                        // an action: a sign over the track instead of an obstacle
            cue = {
              kind: mcls === 'action' ? ev.move : 'plain',     // 'plain': a move this build does not know - a star
              part: ev.move === 'touch' ? (own(TOUCH_PARTS, String(ev.part)) ? ev.part : 'head') : '',
              z: z,
              x: ev.target === 'all' ? null : targetLane,
              muted: !!ev.trick,
              color: targetColor
            };
          }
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
      scroll: ((tMs - frozenMs(recipe, tMs)) / 1000) * scrollSpeed(recipe),
      paused: !!(st && st.paused),
      players: players,
      obstacle: obstacle,
      cue: cue,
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

  function sayUrls(recipe, camera) {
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
    if (camera === true) {                         // praise clips: only for runs with camera scoring
      var ps = recipePlayers(recipe);
      for (var k = 0; k < ps.length && k < 3; k++) {
        if (isRider(ps[k])) { continue; }
        var pu = sayUrl(praiseSay(recipe, ps[k]));
        if (!seen[pu]) { seen[pu] = true; urls.push(pu); }
      }
    }
    return urls;
  }

  // ---- loading panel (voice clips warming up before the countdown)
  // Share of warm-up fetches that have finished, ok or not. Nothing to fetch counts as done.
  // Each clip counts twice: once fetched, once finished (decoded, or failed).
  function warmFraction(w) {
    if (!w || !(w.total > 0)) { return 1; }
    var done = (w.ok || 0) + (w.failed || 0);
    var fetched = typeof w.fetched === 'number' ? Math.max(w.fetched, done) : done;
    return clamp((done + fetched) / (2 * w.total), 0, 1);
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

  // Running median of the last few play() -> 'playing' delays, clamped to 0..800 ms.
  // Mutates `samples` (keeps the newest LATENCY_KEEP) and returns the new median.
  function pushLatency(samples, ms) {
    if (typeof ms === 'number' && ms >= 0 && ms < 5000) {
      samples.push(ms);
      while (samples.length > LATENCY_KEEP) { samples.shift(); }
    }
    return medianLatency(samples);
  }

  function medianLatency(samples) {
    if (!samples || !samples.length) { return LATENCY_START_MS; }
    var s = samples.slice().sort(function (a, b) { return a - b; });
    var mid = s.length >> 1;
    var m = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    return clamp(m, 0, LATENCY_MAX_MS);
  }

  function poseLeadOf(ev) {
    if (ev.type === 'question') { return REVEAL_LEAD_MS; }
    var pt = poseTimingOf(ev);
    return pt ? pt.leadMs : POSE_LEAD_MS;
  }

  // False within 150 ms of a call-out (banner appears), a pose / reveal start or a hitT:
  // the moments when the picture changes most. Audio is loaded outside them.
  function isQuietMoment(recipe, tMs) {
    var evs = recipeEvents(recipe);
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (e.t - QUIET_MS > tMs) { break; }
      if (tMs > e.hitT + QUIET_MS) { continue; }
      if (Math.abs(tMs - e.t) < QUIET_MS) { return false; }
      if (Math.abs(tMs - e.hitT) < QUIET_MS) { return false; }
      if (Math.abs(tMs - (e.hitT - poseLeadOf(e))) < QUIET_MS) { return false; }
    }
    return true;
  }

  // ---------------------------------------------------------------- background music (pure part)
  // An original 16-bar loop in C major at 130 bpm, made here from scratch: a bouncing triangle bass,
  // a plucky sine lead, a soft kick, a soft off-beat shaker and a light back-beat. It is rendered ONCE
  // into a mono Float32Array (22.05 kHz) in small time slices, then played as one looping buffer,
  // so it costs nothing per frame.
  var MUSIC_SR = 22050;
  var MUSIC_BPM = 130;
  var MUSIC_BARS = 16;
  // chords, one per bar (root as a MIDI note in the bass octave, and its fifth): C G Am F | C G F G
  var MUSIC_ROOTS = [36, 43, 45, 41, 36, 43, 41, 43];
  // lead: eight eighth-notes per bar, MIDI note or 0 for a rest. Bars 1-8, then a variation for 9-16.
  var MUSIC_LEAD = [
    [76, 0, 79, 0, 76, 72, 0, 0], [74, 0, 79, 0, 74, 71, 0, 0], [72, 0, 76, 0, 72, 69, 0, 0], [69, 72, 0, 77, 0, 76, 74, 0],
    [76, 0, 79, 0, 84, 0, 79, 0], [74, 0, 79, 0, 83, 0, 79, 0], [81, 0, 77, 0, 81, 79, 77, 0], [79, 0, 74, 0, 79, 0, 0, 0],
    [0, 0, 72, 76, 79, 76, 72, 0], [0, 0, 71, 74, 79, 74, 71, 0], [0, 0, 69, 72, 76, 72, 69, 0], [77, 0, 81, 0, 84, 0, 81, 0],
    [76, 0, 79, 0, 84, 0, 79, 0], [74, 0, 79, 0, 83, 0, 79, 0], [81, 0, 77, 0, 81, 79, 77, 0], [79, 0, 83, 0, 86, 0, 0, 0]
  ];

  function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  // The whole loop as a list of notes: { kind, at (sample), len (samples), hz, amp }.
  function musicPlan(sr) {
    sr = sr || MUSIC_SR;
    var eighth = 60 / MUSIC_BPM / 2 * sr;          // samples per eighth note
    var total = Math.round(eighth * 8 * MUSIC_BARS);
    var notes = [];
    function add(kind, bar, step, lenS, hz, amp) {
      notes.push({ kind: kind, at: Math.round((bar * 8 + step) * eighth), len: Math.round(lenS * sr), hz: hz, amp: amp });
    }
    for (var bar = 0; bar < MUSIC_BARS; bar++) {
      var root = MUSIC_ROOTS[bar % 8];
      for (var s = 0; s < 8; s++) {
        // bass: root, octave, root, octave, fifth, octave, root, octave
        var bn = s === 4 ? root + 7 : (s % 2 ? root + 12 : root);
        add('bass', bar, s, 0.21, midiHz(bn), 0.24);
        if (MUSIC_LEAD[bar][s]) { add('lead', bar, s, 0.34, midiHz(MUSIC_LEAD[bar][s]), 0.17); }
        if (s === 0 || s === 4) { add('kick', bar, s, 0.14, 0, 0.3); }
        if (s === 2 || s === 6) { add('snap', bar, s, 0.07, 0, 0.07); }
        if (s % 2 === 1) { add('shake', bar, s, 0.035, 0, bar >= 8 ? 0.045 : 0.03); }
      }
    }
    return { sr: sr, length: total, notes: notes, bpm: MUSIC_BPM, bars: MUSIC_BARS };
  }

  // A render job: step it until done. Returns null where typed arrays are missing.
  function createMusicJob(sr) {
    if (typeof Float32Array === 'undefined') { return null; }
    var plan = musicPlan(sr);
    return { sr: plan.sr, data: new Float32Array(plan.length), notes: plan.notes, next: 0, done: false, ms: 0, steps: 0, seed: 12345 };
  }

  function musicNote(job, n) {
    var d = job.data, L = d.length, sr = job.sr;
    var at = n.at, len = n.len, amp = n.amp, i, t, e, ph, v, seed, prev, r;
    if (n.kind === 'bass') {                       // triangle with a quick pluck envelope
      var inc = n.hz / sr; ph = 0;
      for (i = 0; i < len; i++) {
        e = (i < 110 ? i / 110 : 1) * Math.exp(-i / (sr * 0.085)) ;
        v = 4 * Math.abs(ph - Math.floor(ph + 0.5)) - 1;
        d[(at + i) % L] += v * e * amp;
        ph += inc;
      }
    } else if (n.kind === 'lead') {                // sine with a soft second partial: a round pluck
      var w = 2 * Math.PI * n.hz / sr;
      for (i = 0; i < len; i++) {
        e = (i < 90 ? i / 90 : 1) * Math.exp(-i / (sr * 0.11));
        d[(at + i) % L] += (Math.sin(w * i) + 0.28 * Math.sin(2 * w * i)) * e * amp;
      }
    } else if (n.kind === 'kick') {                // soft thump: a sine falling from 115 to 48 Hz
      ph = 0;
      for (i = 0; i < len; i++) {
        t = i / sr;
        ph += 2 * Math.PI * (48 + 67 * Math.exp(-t / 0.03)) / sr;
        d[(at + i) % L] += Math.sin(ph) * Math.exp(-t / 0.05) * amp;
      }
    } else {                                       // shaker / snap: a short puff of brightened noise
      seed = job.seed; prev = 0;
      var tau = n.kind === 'snap' ? sr * 0.02 : sr * 0.009;
      for (i = 0; i < len; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        r = seed / 0x40000000 - 1;
        d[(at + i) % L] += (r - prev) * 0.6 * Math.exp(-i / tau) * amp;
        prev = r;
      }
      job.seed = seed;
    }
  }

  // Renders notes for at most budgetMs (clock = a function returning ms). Returns true when finished.
  function musicJobStep(job, budgetMs, clock) {
    if (!job || job.done) { return true; }
    var t0 = clock ? clock() : 0;
    var notes = job.notes;
    job.steps++;
    while (job.next < notes.length) {
      musicNote(job, notes[job.next++]);
      if (clock && (job.next & 3) === 0 && clock() - t0 >= budgetMs) { break; }
    }
    if (clock) { job.ms += clock() - t0; }
    if (job.next >= notes.length) { job.done = true; }
    return job.done;
  }

  // What the music gain should be: 0 when off, a third while a voice is talking.
  function musicLevel(volume, talking) {
    var v = clamp(typeof volume === 'number' && volume === volume ? volume : MUSIC_VOLUME, 0, 1) * MUSIC_GAIN_MAX;
    return talking ? v / 3 : v;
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
      unlockTries: a.unlockTries || 0,
      latency: Math.round(typeof a.latency === 'number' ? a.latency : LATENCY_START_MS),   // play() is called this early
      armedInTime: a.armedInTime || 0,          // clips that were loaded before their moment
      fallbacks: a.fallbacks || 0,              // clips that had to be loaded at their moment
      path: a.path || 'element',                // 'webaudio' (decoded buffers on an AudioContext) or 'element'
      ctxState: a.ctxState || 'none',
      music: a.musicInfo || null                // { on, volume, ready, playing, renderMs, error }
    };
  }

  function cleanText(v, max) {
    if (typeof v !== 'string' && typeof v !== 'number') { return ''; }
    // control characters out, runs of space folded
    return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '').slice(0, max).replace(/ $/, '');
  }

  // A 'prepare' message from the phone, with every field checked. Returns { title, env, players } or
  // null when there is nobody to show. envIds / avatarIds: the ids the renderer knows.
  function sanitizePrepare(msg, envIds, avatarIds) {
    if (!msg || typeof msg !== 'object' || !(msg.players instanceof Array)) { return null; }
    function known(list, v) {
      if (typeof v !== 'string' || !(list instanceof Array)) { return false; }
      for (var i = 0; i < list.length; i++) { if (list[i] === v) { return true; } }
      return false;
    }
    var players = [];
    for (var i = 0; i < msg.players.length && players.length < PREPARE_MAX_PLAYERS; i++) {
      var p = msg.players[i];
      if (!p || typeof p !== 'object') { continue; }
      var name = cleanText(p.name, PREPARE_NAME_MAX);
      if (!name) { continue; }
      var out = {
        id: cleanText(p.id, 24) || ('p' + (players.length + 1)),
        name: name,
        color: typeof p.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : PREPARE_COLORS[players.length % PREPARE_COLORS.length],
        kind: p.kind === 'grownup' ? 'grownup' : 'kid'
      };
      if (known(avatarIds, p.avatar)) { out.avatar = p.avatar; }
      players.push(out);
    }
    if (!players.length) { return null; }
    return {
      title: cleanText(msg.title, 40),
      env: known(envIds, msg.env) ? msg.env : 'school',
      players: players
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

  // ---------------------------------------------------------------- auto mode (pure part)
  // Kids start a session of several runs with the TV remote only: Home -> Who's playing? -> How long?
  // -> runs with a short break between them -> a final "time for a drink" screen. The session object
  // below holds all of it; autoKey() is the whole remote logic, the wiring only acts on what it returns.
  var AUTO_MAX_PICK = 3;           // the recipe has three lanes; a baby (rider) takes one of them
  var AUTO_MAX_PEOPLE = 12;
  var AUTO_ROW = 6;                // more people than this are shown in two rows
  var AUTO_BREAK_MS = 10000;       // between runs: scores + "Next: ..." countdown
  var AUTO_END_MS = 180000;        // the final screen goes home by itself after this long
  var AUTO_MENU_MS = 180000;       // so does a menu nobody touches
  var AUTO_FAMILY_WAIT_MS = 5000;  // longest wait for GET /api/family
  // Run lengths in minutes (the recipe knows 1, 2 or 3). With loading, countdowns and breaks the
  // sessions come to about 5, 10 and 15 minutes. Short first run to warm up, short last run(s) to cool down.
  var AUTO_SIZES = [
    { id: 'quick', label: 'Quick', minutes: [1, 1, 1], about: 5 },
    { id: 'normal', label: 'Normal', minutes: [1, 2, 2, 2, 1], about: 10 },
    { id: 'big', label: 'Big', minutes: [1, 2, 2, 2, 2, 2, 1, 1], about: 15 }
  ];
  var AUTO_COLORS = ['#FF6B6B', '#4FB7FF', '#2ED3A6', '#6C4DF6', '#FF9A3C', '#FF8FC7'];
  var AUTO_HINTS = {
    home: [['OK', 'Play']],
    wait: [['Back', 'Home']],
    who: [['<>', 'Move'], ['OK', 'Pick'], ['v', 'Start'], ['Back', 'Home']],
    'long': [['<>', 'Move'], ['OK', 'Go'], ['Back', 'Who\u2019s playing']],
    run: [['OK', 'Pause'], ['Back', 'Stop']],
    next: [['OK', 'Go now'], ['Back', 'Stop']],
    end: [['OK', 'Home']],
    nofamily: [['OK', 'Try again'], ['Back', 'Home']]
  };

  // Pointer mode (the Samsung browser turns the remote into an on-screen cursor: arrows move it and
  // OK arrives as a mouse press, no key codes): one wording for every menu.
  var AUTO_POINT_HINT = [['OK', 'Point and press OK']];
  var AUTO_BACK = { wait: 'Home', who: 'Home', 'long': 'Back', next: 'Stop', nofamily: 'Home' };
  var INPUT_KEEP = 12;             // input events kept for status.input
  var PRESS_GUARD_MS = 300;        // one press arrives as several events (pointerdown, mousedown, ..., click): one action
  var PRESS_HOLD_MS = 3000;        // ... and its release may come this much later
  var POINTER_SHOW_MS = 3000;      // during a run the cursor and the Stop pill show this long after the pointer moved
  var PRESS_DOWN = { pointerdown: 1, mousedown: 1, touchstart: 1 };

  // A point of the page (client px) -> the 1920x1080 stage. rect: the canvas's getBoundingClientRect().
  // The picture is letterboxed inside the canvas; the quality scale changes pixels, not this.
  function toLogical(clientX, clientY, rect) {
    var w = rect ? rect.width : 0, h = rect ? rect.height : 0;
    if (!(w > 0 && h > 0) || typeof clientX !== 'number' || typeof clientY !== 'number') { return null; }
    var k = Math.min(w / 1920, h / 1080);
    return { x: (clientX - (rect.left || 0) - (w - 1920 * k) / 2) / k, y: (clientY - (rect.top || 0) - (h - 1080 * k) / 2) / k };
  }

  // The hit box under a point (a later box wins), or null.
  function zoneAt(zones, x, y) {
    var hit = null;
    for (var i = 0; zones && i < zones.length; i++) {
      var z = zones[i];
      if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) { hit = z; }
    }
    return hit;
  }

  // The pointer is over (click false) or pressed on (click true) a hit box of a menu: moves the focus
  // there and returns the remote key that the press stands for ('' for none).
  function autoPoint(A, zone, click) {
    if (!A) { return ''; }
    A.hover = '';
    if (!zone) { return ''; }
    if (zone.id === 'face' && A.screen === 'who') {
      if (zone.i >= 0 && zone.i < A.people.length) { A.focus = zone.i; A.onStart = false; return click ? 'ok' : ''; }
      return '';
    }
    if (zone.id === 'start' && A.screen === 'who') { A.onStart = true; return click ? 'ok' : ''; }
    if (zone.id === 'size' && A.screen === 'long') {
      if (zone.i >= 0 && zone.i < AUTO_SIZES.length) { A.sizeFocus = zone.i; return click ? 'ok' : ''; }
      return '';
    }
    if (zone.id === 'back') { A.hover = 'back'; return click ? 'back' : ''; }
    if (zone.id === 'panel') { A.hover = 'panel'; return click ? 'ok' : ''; }
    if (zone.id === 'all') { return click ? 'ok' : ''; }
    return '';
  }

  // The family as GET /api/family answers it -> the people the picker shows (never trusts a field).
  function autoPeople(resp, avatarIds) {
    var out = [], seen = {};
    var list = resp && Array.isArray(resp.family) ? resp.family : [];
    for (var i = 0; i < list.length && out.length < AUTO_MAX_PEOPLE; i++) {
      var p = list[i];
      if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id || seen[p.id]) { continue; }
      var name = cleanText(p.name, PREPARE_NAME_MAX);
      if (!name) { continue; }
      seen[p.id] = true;
      var one = {
        id: p.id, name: name,
        color: (typeof p.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(p.color)) ? p.color : AUTO_COLORS[out.length % AUTO_COLORS.length],
        kind: p.kind === 'grownup' ? 'grownup' : 'kid',
        mode: p.mode === 'funny' ? 'funny' : 'play',
        level: (p.level === 2 || p.level === 3) ? p.level : 1,
        lessons: []
      };
      if (Array.isArray(p.lessons)) {
        for (var k = 0; k < p.lessons.length && k < 12; k++) { if (typeof p.lessons[k] === 'string') { one.lessons.push(p.lessons[k]); } }
      }
      if (typeof p.avatar === 'string' && (!avatarIds || !avatarIds.length || has(avatarIds, p.avatar))) { one.avatar = p.avatar; }
      one.rider = one.avatar === 'baby';
      out.push(one);
    }
    return out;
  }

  function autoCreate(people, settings) {
    var s = (settings && typeof settings === 'object') ? settings : {};
    var A = {
      screen: 'who', people: people || [], focus: 0, onStart: false, picked: [], sizeFocus: 1,
      lang: (s.lang === 'es' || s.lang === 'both') ? s.lang : 'en',
      moves: Array.isArray(s.moves) ? s.moves.slice(0, 6) : [],
      record: s.record === true,
      runs: [], total: 0, index: -1, totals: {}, lastStars: {}, movedMs: 0, played: 0,
      breakMs: 0, endMs: 0, idleMs: 0, next: null, label: '', lastTitle: ''
    };
    var ids = Array.isArray(s.playerIds) ? s.playerIds : [];
    for (var i = 0; i < A.people.length && A.picked.length < AUTO_MAX_PICK; i++) {
      if (has(ids, A.people[i].id)) { A.picked.push(A.people[i].id); }
    }
    for (var f = 0; f < A.people.length; f++) { if (has(A.picked, A.people[f].id)) { A.focus = f; break; } }
    return A;
  }

  function autoCols(n) { return n > AUTO_ROW ? Math.ceil(n / 2) : n; }

  function autoPicked(A) {
    var out = [];
    for (var i = 0; i < A.people.length; i++) { if (has(A.picked, A.people[i].id)) { out.push(A.people[i]); } }
    return out;                                    // family order: everyone keeps their lane from run to run
  }

  // At least one picked person who is scored (a baby alone cannot play).
  function autoCanStart(A) {
    var ps = autoPicked(A);
    for (var i = 0; i < ps.length; i++) { if (!ps[i].rider) { return true; } }
    return false;
  }

  // One remote key: 'left' | 'right' | 'up' | 'down' | 'ok' | 'back'. Changes the session and returns
  // what the wiring has to do: '' | 'home' | 'begin' | 'skip' | 'stop' | 'retry'.
  function autoKey(A, key) {
    if (!A) { return ''; }
    A.hover = '';
    var n = A.people.length, cols = autoCols(n);
    if (A.screen === 'who') {
      if (key === 'back') { return 'home'; }
      if (A.onStart) {
        if (key === 'up') { A.onStart = false; }
        else if (key === 'ok' && autoCanStart(A)) { A.screen = 'long'; }
        return '';
      }
      var row = A.focus < cols ? 0 : 1;
      var lo = row ? cols : 0, hi = row ? n - 1 : cols - 1;
      if (key === 'left') { A.focus = Math.max(lo, A.focus - 1); }
      else if (key === 'right') { A.focus = Math.min(hi, A.focus + 1); }
      else if (key === 'up') { if (row) { A.focus -= cols; } }
      else if (key === 'down') {
        if (!row && n > cols) { A.focus = Math.min(n - 1, A.focus + cols); }
        else { A.onStart = true; }
      } else if (key === 'ok' && n) {
        var id = A.people[A.focus].id, at = A.picked.indexOf(id);
        if (at !== -1) { A.picked.splice(at, 1); }
        else if (A.picked.length < AUTO_MAX_PICK) { A.picked.push(id); }
      }
      return '';
    }
    if (A.screen === 'long') {
      if (key === 'back' || key === 'up') { A.screen = 'who'; A.onStart = true; }   // Up too, for a remote whose Back the browser keeps
      else if (key === 'left') { A.sizeFocus = Math.max(0, A.sizeFocus - 1); }
      else if (key === 'right') { A.sizeFocus = Math.min(AUTO_SIZES.length - 1, A.sizeFocus + 1); }
      else if (key === 'ok') { return 'begin'; }
      return '';
    }
    if (A.screen === 'next') { return key === 'ok' ? 'skip' : (key === 'back' ? 'stop' : ''); }
    if (A.screen === 'end') { return (key === 'ok' || key === 'back') ? 'home' : ''; }
    if (A.screen === 'nofamily') { return key === 'ok' ? 'retry' : (key === 'back' ? 'home' : ''); }
    if (A.screen === 'wait') { return key === 'back' ? 'home' : ''; }
    return '';
  }

  // Lays out the session: a different place for every run (all places shuffled, none twice unless
  // there are fewer places than runs), a fresh seed each, the lengths of the chosen size.
  // envs: [{ id, name }]; rnd: () => 0..1.
  function autoPlan(A, envs, rnd) {
    var size = AUTO_SIZES[A.sizeFocus] || AUTO_SIZES[1];
    var pool = (envs || []).slice(), i;
    for (i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    if (!pool.length) { pool = [{ id: 'school', name: 'School' }]; }
    A.runs = [];
    for (i = 0; i < size.minutes.length; i++) {
      var e = pool[i % pool.length];
      A.runs.push({ env: e.id, name: e.name || e.id, minutes: size.minutes[i], seed: 1 + Math.floor(rnd() * 2147480000) });
    }
    A.total = A.runs.length;
    A.index = -1;
    return A.runs;
  }

  // Settings for RunPlayRecipe.build for run i of the session.
  function autoSettings(A, i) {
    var run = A.runs[i], ps = autoPicked(A), players = [];
    for (var k = 0; k < ps.length; k++) {
      var p = ps[k];
      var one = { id: p.id, name: p.name, color: p.color, kind: p.kind, mode: p.mode, level: p.level, lessons: p.lessons.slice() };
      if (p.avatar) { one.avatar = p.avatar; }
      players.push(one);
    }
    return { env: run.env, minutes: run.minutes, lang: A.lang, moves: A.moves.slice(), seed: run.seed, players: players };
  }

  // Adds one run (finished, or stopped part-way) to the session totals.
  function autoAddRun(A, recipe, score, tMs) {
    var ps = recipePlayers(recipe);
    A.lastStars = {};
    for (var i = 0; i < ps.length; i++) {
      if (isRider(ps[i])) { continue; }
      var st = (score && score.stars && score.stars[ps[i].id]) || 0;
      A.lastStars[ps[i].id] = st;
      A.totals[ps[i].id] = (A.totals[ps[i].id] || 0) + st;
    }
    A.movedMs += Math.max(0, tMs || 0);
    A.played++;
    A.lastTitle = (recipe && recipe.title) || '';
  }

  function autoStatus(A) {
    if (!A) { return { on: false, index: 0, total: 0, state: '' }; }
    return { on: true, index: A.index + 1, total: A.total, state: A.screen };   // index: number of the current run, from 1
  }

  function autoLabel(A, recipe) {
    return 'Run ' + (A.index + 1) + ' of ' + A.total + ' \u00B7 ' + ((recipe && recipe.title) || '');
  }

  // What the renderer's drawAuto() shows for the session (A null: the home screen).
  function autoView(A, o) {
    o = o || {};
    var v = { screen: A ? A.screen : 'home', timeMs: o.timeMs || 0, parentUrl: o.parentUrl || '', phoneConnected: !!o.phoneConnected };
    v.hints = AUTO_HINTS[v.screen] || null;
    if (o.pointer) {                               // pointer mode: no arrow hints, and a marker where the pointer is
      v.pointer = true;
      v.hints = v.screen === 'wait' ? null : AUTO_POINT_HINT;
      if (o.pointerAt) { v.pointerAt = o.pointerAt; }
    }
    if (!A) { return v; }
    var i, p, ps;
    var onBack = A.hover === 'back';
    if (AUTO_BACK[A.screen]) { v.back = AUTO_BACK[A.screen]; v.backFocus = onBack; }
    if (A.screen === 'wait') { v.screen = 'who'; v.loading = true; }
    else if (A.screen === 'who') {
      v.people = [];
      var full = A.picked.length >= AUTO_MAX_PICK;
      for (i = 0; i < A.people.length; i++) {
        p = A.people[i];
        var on = has(A.picked, p.id);
        v.people.push({ name: p.name, color: p.color, kind: p.kind, avatar: p.avatar, rider: p.rider,
          on: on, focus: !onBack && !A.onStart && i === A.focus, dim: full && !on });
      }
      v.max = AUTO_MAX_PICK;
      v.count = A.picked.length;
      v.canStart = autoCanStart(A);
      v.startFocus = A.onStart && !onBack;
    } else if (A.screen === 'long') {
      v.sizes = [];
      for (i = 0; i < AUTO_SIZES.length; i++) {
        v.sizes.push({ label: AUTO_SIZES[i].label, sub: AUTO_SIZES[i].minutes.length + ' runs \u00B7 about ' + AUTO_SIZES[i].about + ' min' });
      }
      v.focus = onBack ? -1 : A.sizeFocus;
    } else if (A.screen === 'next' || A.screen === 'end') {
      var fin = A.screen === 'end';
      v.players = [];
      ps = autoPicked(A);
      for (i = 0; i < ps.length; i++) {
        if (ps[i].rider) { continue; }
        v.players.push({ name: ps[i].name, color: ps[i].color, kind: ps[i].kind, avatar: ps[i].avatar, idx: A.people.indexOf(ps[i]),
          stars: (fin ? A.totals[ps[i].id] : A.lastStars[ps[i].id]) || 0 });
      }
      if (fin) {
        var mins = Math.max(1, Math.round(A.movedMs / 60000));
        v.summary = A.played + (A.played === 1 ? ' run' : ' runs') + ' \u00B7 ' + mins + (mins === 1 ? ' minute' : ' minutes') + ' of moving';
      } else {
        var nx = A.runs[A.index + 1];
        v.title = A.lastTitle;
        v.nextName = nx ? nx.name : '';
        v.secs = Math.max(0, Math.ceil((AUTO_BREAK_MS - A.breakMs) / 1000));
        v.frac = clamp(A.breakMs / AUTO_BREAK_MS, 0, 1);
        v.done = A.index + 1;
        v.total = A.total;
        v.panelFocus = A.hover === 'panel';
      }
    }
    return v;
  }

  // Play frames worth drawing once before the run: for each event the answer / pose moments.
  // Is everybody (or somebody) creeping on tiptoes right now? The music goes quiet for it.
  function isTiptoeNow(recipe, tMs) {
    var i = activeEventIndex(recipe, tMs);
    if (i < 0) { return false; }
    var e = recipeEvents(recipe)[i];
    return e.move === 'tiptoe' && e.type !== 'question' && !e.trick && tMs >= e.hitT - 100 && tMs < e.hitT + holdOf(e);
  }

  function prepFrames(recipe) {
    var out = [];
    try {
      var evs = recipeEvents(recipe), st = createState(recipe);
      for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        if (!ev || typeof ev.t !== 'number' || typeof ev.hitT !== 'number') { continue; }
        out.push(computeFrame(recipe, Math.max(ev.t + 40, ev.hitT - 1100), st));   // banner up, answer shown
        out.push(computeFrame(recipe, ev.hitT - 120, st));                          // the move itself, up close
        if (isActionEvent(ev)) { out.push(computeFrame(recipe, ev.hitT + 450, st)); }   // an action is done after the sign arrives
      }
    } catch (e) { /* fewer frames warmed, nothing else */ }
    return out;
  }

  var RunPlayGame = {
    AUTO_SIZES: AUTO_SIZES,
    AUTO_BREAK_MS: AUTO_BREAK_MS,
    autoPeople: autoPeople,
    autoCreate: autoCreate,
    autoKey: autoKey,
    autoCanStart: autoCanStart,
    autoPlan: autoPlan,
    autoSettings: autoSettings,
    autoAddRun: autoAddRun,
    autoStatus: autoStatus,
    autoView: autoView,
    autoPoint: autoPoint,
    toLogical: toLogical,
    zoneAt: zoneAt,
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
    musicPlan: musicPlan,
    createMusicJob: createMusicJob,
    musicJobStep: musicJobStep,
    musicLevel: musicLevel,
    pushLatency: pushLatency,
    medianLatency: medianLatency,
    isQuietMoment: isQuietMoment,
    prepFrames: prepFrames,
    ACTION_TIMING: ACTION_TIMING, moveClass: moveClass, isActionEvent: isActionEvent, tailOf: tailOf, frozenMs: frozenMs,
    unknownThings: unknownThings, isTiptoeNow: isTiptoeNow,
    warmFraction: warmFraction,
    easeToward: easeToward,
    loadingShown: loadingShown,
    loadingText: loadingText,
    AUDIO_BUILD: AUDIO_BUILD,
    isValidRecipe: isValidRecipe,
    applyCheer: applyCheer,
    praiseSay: praiseSay,
    sanitizePrepare: sanitizePrepare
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
    auto: null,               // auto mode session (kids with the remote), or null
    autoEnabled: false, autoSeq: 0, autoPre: 0,
    // what the remote / mouse really sends (status.input): the last few events, and the pointer
    cursorShown: true, prepLeft: 0, prepFor: null, lateBuilds: 0, slowNotes: 0,
    input: { ring: [], moves: 0, pmoves: 0, pointer: false, arrows: false, dirty: false, sinceMs: 0, act: null, showUntil: 0,
      ptr: { cx: 0, cy: 0, moved: false, has: false, at: null } },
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
    try {
      var q = renderQuality();
      audio.path = waUsable() ? 'webaudio' : 'element';
      audio.ctxState = audio.wa.ctx ? String(audio.wa.ctx.state) : 'none';
      audio.musicInfo = musicInfo();
      extra = { audio: audioReport(audio, Date.now(), app.warming), fullscreen: isFullscreen(), quality: q && typeof q.scale === 'number' ? q.scale : null };
      extra.auto = autoStatus(app.auto);
      extra.lateBuilds = app.lateBuilds;
      var I = app.input;
      extra.input = { pointer: I.pointer, arrows: I.arrows, moves: I.moves, pmoves: I.pmoves, last: I.ring.slice() };
      I.dirty = false; I.sinceMs = 0;
    } catch (e) { extra = null; }
    if (extra && app.recId) {
      extra.recId = app.recId;                   // lets a phone video be matched to the saved log
      if (app.recSaved !== null) { extra.recSaved = app.recSaved; }
      if (app.recError) { extra.recError = app.recError; }
    }
    if (extra && app.state === 'ready' && app.loading) {
      extra.loading = { shown: !!app.load.shown, pct: Math.round(clamp(app.load.disp, 0, 1) * 100) };
    }
    var prep = app.state === 'prepare';
    if (prep && extra && app.prep) { extra.title = app.prep.title; }
    var msg = buildStatus(app.state, prep ? null : app.recipe, app.tMs, app.score, extra);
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

  // The renderer's picture quality ({ scale, width, height, desync, opaque }), or null.
  function renderQuality() {
    try { return Render && typeof Render.quality === 'function' ? (Render.quality() || null) : null; } catch (e) { return null; }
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
        quality: renderQuality(),
        audioPath: waUsable() ? 'webaudio' : 'element',
        audioCtx: waInfo(),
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
      log.lateBuilds = app.lateBuilds;
      try { if (Render && typeof Render.spriteBytes === 'function') { log.spriteBytes = Render.spriteBytes(); } } catch (eS) { /* a number only */ }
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
      if (isValidRecipe(msg.recipe)) {
        if (app.auto) { app.auto = null; app.autoPre++; }      // the phone takes over from an auto session
        startRun(msg.recipe, msg.record === true, msg.camera === true, msg.music !== false);
      }
    } else if (msg.type === 'auto') {
      onAutoMessage(msg);
    } else if (msg.type === 'music') {
      onMusicMessage(msg);
    } else if (msg.type === 'cheer') {
      onCheer(msg.playerId, msg.move);
    } else if (msg.type === 'prepare') {
      // camera scoring: the runners wait on the TV until the grown-up presses GO on the phone
      if (app.auto) { autoQuit(true); }          // the phone takes over from an auto session
      if (app.state === 'idle' || app.state === 'results' || app.state === 'prepare') {
        var prep = null;
        try { prep = sanitizePrepare(msg, knownEnvIds(), knownAvatarIds()); } catch (eP) { prep = null; }
        if (prep) { startPrepare(prep); }
      }
    } else if (msg.type === 'control') {
      recNote('msg', { msg: 'control', action: String(msg.action || '') });
      if (msg.action === 'pause') { pauseRun(); }
      else if (msg.action === 'resume') { resumeRun(); }
      else if (msg.action === 'stop') { if (app.auto) { autoQuit(true); } else { stopRun(); } }
    } else if (msg.type === 'quality') {
      // picture quality from the Mac: the renderer saves it; a reload applies it
      var changed = false;
      try {
        if (Render && typeof Render.setQuality === 'function') {
          changed = !!Render.setQuality({ scale: msg.scale, desync: msg.desync, save: true });
        }
      } catch (eQ) { changed = false; noteError(eQ); }
      if (changed) { try { window.location.reload(); } catch (eR) { /* ignore */ } }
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
  // A small pool of <audio> elements, each started inside a key press (some TV browsers only allow
  // elements that were themselves started by the user). Clips are PRE-ARMED: about 1.5 s before a
  // clip is due its src is set and loaded on an idle element, in a quiet moment; at the due time only
  // play() is called, and it is called early by the measured start-up latency so the voice is heard
  // on time. If a clip could not be armed in time it is armed and played at once (the old behaviour).
  // "Unlocked" means a play() has really resolved (or 'playing' fired). If the pooled elements never
  // play, mode flips to 'fresh' (a new Audio per clip).
  var audio = {
    slots: [],                // { n, el, unlocked, gen, state, clip, timer, resume, unlockAt }
    plan: [],                 // cues being prepared / spoken: { seq, k, i, base, at, clips, armed, called, done, schedWall }
    cueSeq: 0, nextCount: 0, nextCallout: 0,
    unlocked: false, elUnlocked: false, keySeen: false, paused: false,
    path: 'element', ctxState: 'none',
    wa: { ctx: null, broken: false, buffers: {}, sources: [], queue: [], decoding: 0, decoded: 0, decodeFails: 0,
      pausedByUs: false, resuming: false, pauseAt: 0, keepToken: -1 },
    preloadToken: 0, warmTimer: null, statusTimer: null,
    mode: 'shared', started: 0, ended: 0, failed: 0, callouts: 0,
    lastError: '', lastSrc: '', unlockTries: 0,
    praiseAt: 0, praises: 0,
    mu: { pref: { on: true, volume: MUSIC_VOLUME }, job: null, buffer: null, src: null, gain: null, level: 0, ducked: false, renderMs: 0, failed: false, error: '' },
    musicInfo: null,
    lat: [], latency: LATENCY_START_MS, armedInTime: 0, fallbacks: 0,
    warm: { total: 0, ok: 0, failed: 0, ms: 0 }, warmStart: 0,
    runBase: { callouts: 0, started: 0, failed: 0 }
  };

  // ---------------------------------------------------------------- Web Audio (the primary voice path)
  // Every clip is fetched and decoded into an AudioBuffer during the loading bar. One AudioContext is
  // resumed inside the user's key press (that is the unlock). A clip is started with start(when) on the
  // context's own clock about 200 ms ahead, so nothing is loaded or decoded during the run and the
  // voice lands on its moment. The <audio> element below is only the fallback (no AudioContext, the
  // context will not run, or a clip that failed to decode).
  function waClass() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function waEnsure() {
    var W = audio.wa;
    if (W.ctx) { return W.ctx; }
    if (W.broken) { return null; }
    var C = waClass();
    if (!C) { return null; }
    try {
      var ctx = new C();
      if (typeof ctx.decodeAudioData !== 'function' || typeof ctx.createBufferSource !== 'function') { W.broken = true; return null; }
      W.ctx = ctx;
      try { ctx.onstatechange = function () { refreshUnlocked(); }; } catch (e1) { /* ignore */ }
    } catch (e) {
      W.broken = true;
      audio.lastError = 'webaudio: ' + describeError(e);
      return null;
    }
    return W.ctx;
  }

  function waRunning() {
    var ctx = audio.wa.ctx;
    return !!ctx && (ctx.state === 'running' || typeof ctx.state === 'undefined');
  }

  // Running, or suspended only because the run is paused.
  function waUsable() {
    return waRunning() || (!!audio.wa.ctx && (audio.wa.pausedByUs || audio.wa.resuming));
  }

  function waCan(url) {
    return waUsable() && !!audio.wa.buffers[url];
  }

  function waOutLat(ctx) {
    var l = ctx.outputLatency || ctx.baseLatency || 0;
    if (!(l > 0)) { l = 0; }
    return l > WA_MAX_OUT_LAT_S ? WA_MAX_OUT_LAT_S : l;
  }

  function waInfo() {
    var ctx = audio.wa.ctx;
    if (!ctx) { return { path: 'element', state: 'none' }; }
    return {
      path: waUsable() ? 'webaudio' : 'element', state: String(ctx.state),
      sampleRate: ctx.sampleRate || 0,
      baseLatency: typeof ctx.baseLatency === 'number' ? Math.round(ctx.baseLatency * 10000) / 10 : null,       // ms
      outputLatency: typeof ctx.outputLatency === 'number' ? Math.round(ctx.outputLatency * 10000) / 10 : null, // ms
      buffers: audio.wa.decoded, decodeFails: audio.wa.decodeFails
    };
  }

  function refreshUnlocked() {
    var path = waUsable() ? 'webaudio' : 'element';
    if (path !== audio.path) { audio.path = path; statusLater(); }   // the Mac sees a path change at once
    setUnlocked(waUsable() || audio.elUnlocked);
  }

  // Inside a key press / click: start (or restart) the context.
  function waUnlock() {
    var ctx = waEnsure();
    var W = audio.wa;
    if (!ctx || W.pausedByUs) { return; }
    if (waRunning()) { refreshUnlocked(); return; }
    try {
      var p = ctx.resume();
      if (p && typeof p.then === 'function') {
        p.then(function () { refreshUnlocked(); }, function (err) {
          audio.lastError = 'unlock: webaudio ' + describeError(err);
          statusLater();
        });
      }
    } catch (e) {
      audio.lastError = 'unlock: webaudio ' + describeError(e);
    }
  }

  function cueNote(type, cue, j, extra) {
    if (!rec) { return; }
    var d = extra || {};
    d.k = cue.k; d.i = cue.i; d.j = j;
    recNote(type, d);
  }

  function waDrop(item) {
    var list = audio.wa.sources;
    for (var n = list.length - 1; n >= 0; n--) {
      if (list[n] === item) { list.splice(n, 1); }
    }
  }

  // The clip has reached its start time on the context clock: count it and log when it was heard.
  function waNoteStart(item) {
    if (item.noted) { return; }
    item.noted = true;
    audio.started++;
    if (!rec) { return; }
    var ctx = audio.wa.ctx;
    var heard = perfNow() - (ctx.currentTime - item.when - item.outLat) * 1000;   // wall time the sound left the speakers
    var d = { path: 'webaudio', heardAt: Math.round((heard - rec._t0) * 10) / 10, src: tail(item.url, 40) };
    if (item.j === 0 && item.cue.schedWall > 0) { d.late = Math.round(heard - item.cue.schedWall); }
    cueNote('clipStart', item.cue, item.j, d);
  }

  // Schedules clip j of a cue to be HEARD delayMs from now.
  function waStart(cue, j, delayMs) {
    var W = audio.wa;
    var ctx = W.ctx;
    var url = sayUrl(cue.clips[j]);
    var buf = W.buffers[url];
    var n;
    for (n = 0; n < audio.slots.length; n++) {     // an <audio> element armed for this cue is not needed
      var s = audio.slots[n];
      if (s.clip && s.clip.kind === 'say' && s.clip.cue === cue) { releaseSlot(s, true); }
    }
    var outLat = waOutLat(ctx);
    var now = ctx.currentTime;
    var when = now + delayMs / 1000 - outLat;
    if (when < now) { when = now; }
    var src = ctx.createBufferSource();
    var item = { src: src, cue: cue, j: j, url: url, when: when, outLat: outLat, noted: false, dead: false };
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = function () {
      if (item.dead) { return; }
      item.dead = true;
      waDrop(item);
      waNoteStart(item);
      audio.ended++;
      cueNote('clipEnd', cue, j, null);
      cueAdvance(cue, j);
    };
    src.start(when);
    W.sources.push(item);
    audio.lastSrc = tail(url, 60);
    if (cue.k === 'callout' && j === 0) {          // a new call-out cuts off an older one (or a praise) still talking
      for (n = 0; n < W.sources.length; n++) {
        var o = W.sources[n];
        if (o !== item && (o.cue.k === 'callout' || o.cue.k === 'praise') && o.cue.seq < cue.seq) {
          o.cue.done = true;
          try { o.src.stop(when); } catch (e) { /* ignore */ }
        }
      }
    }
    cueNote('clipSched', cue, j, {
      path: 'webaudio', lead: Math.round(delayMs), ctxNow: Math.round(now * 1000) / 1000, when: Math.round(when * 1000) / 1000,
      outLat: Math.round(outLat * 1000), dur: Math.round((buf.duration || 0) * 1000), src: tail(url, 40)
    });
  }

  function waPoll() {
    var W = audio.wa;
    if (!W.sources.length || !W.ctx) { return; }
    var t = W.ctx.currentTime;
    for (var n = 0; n < W.sources.length; n++) {
      if (!W.sources[n].noted && t >= W.sources[n].when) { waNoteStart(W.sources[n]); }
    }
  }

  function waStopAll() {
    var W = audio.wa;
    var list = W.sources;
    W.sources = [];
    for (var n = 0; n < list.length; n++) {
      list[n].dead = true;
      try { list[n].src.onended = null; list[n].src.stop(); } catch (e) { /* ignore */ }
      try { list[n].src.disconnect(); } catch (e2) { /* ignore */ }
    }
  }

  function waResumeCtx() {
    var W = audio.wa;
    if (!W.ctx) { return; }
    W.resuming = true;
    function settled() { W.resuming = false; refreshUnlocked(); }
    try {
      var p = W.ctx.resume();
      if (p && typeof p.then === 'function') { p.then(settled, settled); } else { settled(); }
    } catch (e) { settled(); }
  }

  // Pause: freeze the context, so clips already scheduled keep their place on its clock.
  function waPause() {
    var W = audio.wa;
    if (!W.ctx || !waRunning()) { return; }
    if (typeof W.ctx.suspend !== 'function') { waStopAll(); return; }
    W.pausedByUs = true;
    W.pauseAt = perfNow();
    try {
      var p = W.ctx.suspend();
      if (p && typeof p.then === 'function') { p.then(null, function () { /* ignore */ }); }
    } catch (e) { /* ignore */ }
  }

  function waResume() {
    var W = audio.wa;
    if (!W.pausedByUs) { return; }
    W.pausedByUs = false;
    var gap = perfNow() - W.pauseAt;
    for (var n = 0; n < W.sources.length; n++) {   // clips not heard yet are due that much later
      if (!W.sources[n].noted && W.sources[n].j === 0) { W.sources[n].cue.schedWall += gap; }
    }
    waResumeCtx();
  }

  // Decodes fetched clips, a couple at a time, during the loading bar.
  function waDecode(job) {
    var W = audio.wa;
    var t0 = perfNow();
    var over = false;
    var timer = null;
    function done(buffer, err) {
      if (over) { return; }
      over = true;
      if (timer) { clearTimeout(timer); }
      var ms = Math.round(perfNow() - t0);
      if (job.token === audio.preloadToken || job.token === W.keepToken) {
        if (buffer) {
          W.buffers[job.url] = buffer; W.decoded++;
          recNote('decode', { src: tail(job.url, 40), ms: ms, ok: true, dur: Math.round((buffer.duration || 0) * 1000) });
        } else {
          W.decodeFails++;
          recNote('decode', { src: tail(job.url, 40), ms: ms, ok: false, error: describeError(err || 'decode failed') });
        }
      }
      W.decoding--;
      job.finish(true);                          // fetched fine either way; without a buffer it plays through <audio>
      waDecodePump();
    }
    timer = setTimeout(function () { done(null, 'decode timeout'); }, DECODE_CAP_MS);
    try {
      // old browsers only take callbacks, new ones also return a promise: use both, first answer wins
      var p = W.ctx.decodeAudioData(job.buf, function (b) { done(b, null); }, function (e) { done(null, e); });
      if (p && typeof p.then === 'function') { p.then(function (b) { done(b, null); }, function (e) { done(null, e); }); }
    } catch (e2) {
      done(null, e2);
    }
  }

  function waDecodePump() {
    var W = audio.wa;
    while (W.decoding < DECODE_PARALLEL && W.queue.length) {
      W.decoding++;
      waDecode(W.queue.shift());
    }
  }

  // ---------------------------------------------------------------- background music (wiring)
  // Only with Web Audio: one looping buffer source through its own gain node. The voice path is not
  // touched. Quiet under Pip, a third of that while a voice is scheduled or talking.
  function musicWanted() {
    var M = audio.mu;
    return M.pref.on && app.musicRun !== false && !M.failed && !!audio.wa.ctx;
  }

  function musicInfo() {
    var M = audio.mu;
    return { on: M.pref.on && app.musicRun !== false, volume: M.pref.volume, ready: !!M.buffer, playing: !!M.src, renderMs: Math.round(M.renderMs), error: M.error };
  }

  function musicSavePref() {
    try { window.localStorage.setItem('runplay.music', JSON.stringify(audio.mu.pref)); } catch (e) { /* no storage: this page only */ }
  }

  function musicLoadPref() {
    try {
      var raw = window.localStorage.getItem('runplay.music');
      var p = raw ? JSON.parse(raw) : null;
      if (p && typeof p === 'object') {
        if (typeof p.on === 'boolean') { audio.mu.pref.on = p.on; }
        if (typeof p.volume === 'number' && p.volume >= 0 && p.volume <= 1) { audio.mu.pref.volume = p.volume; }
      }
    } catch (e) { /* defaults */ }
  }

  function musicTalking() {
    if (audio.wa.sources.length) { return true; }
    if (app.state === 'playing' && app.recipe && isTiptoeNow(app.recipe, app.tMs)) { return true; }   // shh: tiptoes
    for (var n = 0; n < audio.slots.length; n++) {
      var s = audio.slots[n];
      if (s.clip && s.clip.kind === 'say' && (s.state === 'called' || s.state === 'playing')) { return true; }
    }
    return false;
  }

  function musicSetGain(level, tau) {
    var M = audio.mu, ctx = audio.wa.ctx;
    if (!M.gain || !ctx) { return; }
    M.level = level;
    var p = M.gain.gain;
    try {
      if (typeof p.setTargetAtTime === 'function') {
        if (typeof p.cancelScheduledValues === 'function') { p.cancelScheduledValues(ctx.currentTime); }
        p.setTargetAtTime(level, ctx.currentTime, tau);
      } else { p.value = level; }
    } catch (e) { try { p.value = level; } catch (e2) { /* ignore */ } }
  }

  function musicStart() {
    var M = audio.mu, ctx = audio.wa.ctx;
    try {
      var g = ctx.createGain();
      g.gain.value = 0;
      g.connect(ctx.destination);
      var src = ctx.createBufferSource();
      src.buffer = M.buffer;
      src.loop = true;
      src.connect(g);
      src.start(ctx.currentTime);
      M.src = src; M.gain = g;
      M.ducked = musicTalking();
      musicSetGain(musicLevel(M.pref.volume, M.ducked), 0.25);     // fades in over about half a second
      recNote('music', { action: 'start', volume: M.pref.volume, renderMs: Math.round(M.renderMs) });
    } catch (e) {
      M.failed = true; M.error = describeError(e); M.src = null; M.gain = null;
      recNote('music', { action: 'error', error: M.error });
    }
  }

  // Fades out and stops. The rendered loop is kept for the next run.
  function musicStop(why) {
    var M = audio.mu, ctx = audio.wa.ctx;
    if (!M.src) { return; }
    var src = M.src, g = M.gain;
    musicSetGain(0, 0.09);
    M.src = null; M.gain = null;
    try { src.stop(ctx.currentTime + 0.45); } catch (e) { try { src.stop(); } catch (e2) { /* ignore */ } }
    setTimeout(function () { try { src.disconnect(); g.disconnect(); } catch (e3) { /* ignore */ } }, 700);
    recNote('music', { action: 'stop', why: why || '' });
  }

  // Once per frame while a run is on screen. budgetMs: time this frame may spend rendering the loop.
  function musicFrame(budgetMs) {
    var M = audio.mu;
    if (!musicWanted()) { if (M.src) { musicStop('off'); } return; }
    if (!M.buffer) {
      if (!M.job) { M.job = createMusicJob(MUSIC_SR); if (!M.job) { M.failed = true; M.error = 'no typed arrays'; return; } }
      if (budgetMs > 0 && musicJobStep(M.job, budgetMs, perfNow)) {
        try {
          var ctx = audio.wa.ctx;
          var buf = ctx.createBuffer(1, M.job.data.length, M.job.sr);
          if (typeof buf.copyToChannel === 'function') { buf.copyToChannel(M.job.data, 0); }
          else { buf.getChannelData(0).set(M.job.data); }
          M.buffer = buf;
          M.renderMs = M.job.ms;
          recNote('music', { action: 'rendered', ms: Math.round(M.job.ms), steps: M.job.steps, seconds: Math.round(M.job.data.length / M.job.sr * 10) / 10 });
        } catch (e) {
          M.failed = true; M.error = describeError(e);
          recNote('music', { action: 'error', error: M.error });
        }
        M.job = null;
      }
      return;
    }
    if (!M.src) {
      if (app.state === 'playing' && waRunning() && !audio.paused) { musicStart(); }
      return;
    }
    var talking = musicTalking();
    if (talking !== M.ducked) {
      M.ducked = talking;
      musicSetGain(musicLevel(M.pref.volume, talking), 0.05);     // about 150 ms to get there
    }
  }

  // { type: 'music', on, volume } from the Mac or the phone.
  function onMusicMessage(msg) {
    var M = audio.mu;
    if (typeof msg.on === 'boolean') { M.pref.on = msg.on; if (msg.on) { app.musicRun = true; M.failed = false; M.error = ''; } }
    if (typeof msg.volume === 'number' && msg.volume >= 0 && msg.volume <= 1) { M.pref.volume = msg.volume; }
    musicSavePref();
    if (M.src) {
      if (!musicWanted()) { musicStop('off'); }
      else { musicSetGain(musicLevel(M.pref.volume, M.ducked), 0.05); }
    }
    statusSoon();
  }

  // ---------------------------------------------------------------- <audio> element (the fallback path)
  function ensureSlots() {
    if (audio.slots.length || typeof Audio === 'undefined') { return; }
    for (var n = 0; n < AUDIO_POOL; n++) {
      var el = null;
      try { el = new Audio(); el.preload = 'auto'; } catch (e) { el = null; }
      if (el) { audio.slots.push({ n: n, el: el, unlocked: false, gen: 0, state: 'idle', clip: null, timer: null, resume: false, unlockAt: 0 }); }
    }
  }

  function statusSoon() {
    try { sendStatus(); } catch (e) { /* ignore */ }
  }

  // one status shortly after a burst of unlock results (three elements answer at once)
  function statusLater() {
    if (audio.statusTimer) { return; }
    audio.statusTimer = setTimeout(function () { audio.statusTimer = null; statusSoon(); }, 30);
  }

  function setUnlocked(v) {
    if (audio.unlocked === v) { return; }
    audio.unlocked = v;
    statusSoon();                                // tell the phone / lead straight away
  }

  function clearSlotTimer(slot) {
    if (slot.timer) { clearTimeout(slot.timer); slot.timer = null; }
  }

  // Frees a slot; callbacks still in flight for its old clip are ignored (gen changes).
  function releaseSlot(slot, silence) {
    slot.gen++;
    clearSlotTimer(slot);
    if (silence) { try { slot.el.pause(); } catch (e) { /* ignore */ } }
    slot.clip = null;
    slot.state = 'idle';
    slot.resume = false;
  }

  function idleSlot() {
    var pick = null;
    for (var n = 0; n < audio.slots.length; n++) {
      var s = audio.slots[n];
      if (s.state !== 'idle') { continue; }
      if (s.unlocked) { return s; }
      if (!pick) { pick = s; }
    }
    return pick;
  }

  // A slot for a clip that must play right now: an idle one, else the one whose clip is oldest.
  function slotNow() {
    var s = idleSlot();
    if (s) { return s; }
    var oldest = null;
    for (var n = 0; n < audio.slots.length; n++) {
      var c = audio.slots[n];
      if (c.clip && c.clip.kind === 'say' && (!oldest || c.clip.cue.seq < oldest.clip.cue.seq)) { oldest = c; }
    }
    if (oldest) { releaseSlot(oldest, true); }
    return oldest;
  }

  function clipNote(type, clip, extra) {
    if (!rec || !clip || clip.kind !== 'say') { return; }
    var d = extra || {};
    d.k = clip.cue.k; d.i = clip.cue.i; d.j = clip.j;
    recNote(type, d);
  }

  // Sets src + load() on a slot and wires its events. Does not call play().
  function armSlot(slot, cue, j, kind, url, volume) {
    slot.gen++;
    var gen = slot.gen;
    clearSlotTimer(slot);
    if (audio.mode === 'fresh' && kind === 'say') {
      try { slot.el.pause(); } catch (e0) { /* ignore */ }
      try { slot.el = new Audio(); } catch (e1) { /* keep the pooled element */ }
    }
    var el = slot.el;
    var clip = { cue: cue, j: j, kind: kind, url: url, ready: false, armAt: perfNow(), callAt: 0, armedInTime: false, started: false };
    slot.clip = clip;
    slot.state = 'armed';
    slot.resume = false;
    el.oncanplaythrough = function () {
      if (gen !== slot.gen || clip.ready) { return; }
      clip.ready = true;
      clipNote('clipReady', clip, { slot: slot.n, ms: Math.round(perfNow() - clip.armAt) });
    };
    el.onplaying = function () { onClipPlaying(slot, gen); };
    el.onended = function () {
      if (gen !== slot.gen) { return; }
      if (kind === 'say') { audio.ended++; clipNote('clipEnd', clip, null); }
      releaseSlot(slot, false);
      if (kind === 'say') { cueAdvance(cue, j); }
    };
    el.onerror = function () {
      var me = null;
      try { me = el.error; } catch (e2) { me = null; }
      onClipFailed(slot, gen, me || 'media element error');
    };
    try { el.muted = false; el.volume = volume; el.preload = 'auto'; } catch (e3) { /* ignore */ }
    el.src = url;
    if (kind === 'say') { audio.lastSrc = tail(url, 60); }
    try { el.load(); } catch (e4) { /* ignore */ }
    clipNote('clipArm', clip, { slot: slot.n, src: tail(url, 40) });
    return clip;
  }

  function armWatchdog(slot) {
    var gen = slot.gen;
    clearSlotTimer(slot);
    slot.timer = setTimeout(function () {         // a stuck clip never blocks the next one
      if (gen !== slot.gen) { return; }
      var clip = slot.clip;
      clipNote('clipTimeout', clip, null);
      releaseSlot(slot, true);
      if (clip && clip.kind === 'say') { cueAdvance(clip.cue, clip.j); }
    }, 9000);
  }

  function callPlay(slot) {
    var gen = slot.gen;
    try {
      var p = slot.el.play();
      if (p && typeof p.then === 'function') {
        p.then(function () { onClipPlaying(slot, gen); }, function (err) { onClipFailed(slot, gen, err); });
      }
    } catch (e) {
      onClipFailed(slot, gen, e);
    }
    if (gen === slot.gen) { armWatchdog(slot); }
  }

  // The only thing done at the moment a clip is due: play().
  function playSlot(slot, lead) {
    var clip = slot.clip;
    if (!clip) { return; }
    clip.callAt = perfNow();
    // only clips that had time to load tell us the element's true start-up latency
    clip.armedInTime = clip.ready || (clip.callAt - clip.armAt) >= 400;
    slot.state = 'called';
    if (clip.kind === 'say') {
      try { slot.el.muted = false; slot.el.volume = 1; } catch (eVol) { /* ignore */ }   // never inherit a silent unlock
      if (clip.armedInTime) { audio.armedInTime++; } else { audio.fallbacks++; }
      clipNote('clipPlayCall', clip, { slot: slot.n, lead: Math.round(lead || 0), ready: clip.ready, armedMs: Math.round(clip.callAt - clip.armAt) });
    }
    callPlay(slot);
  }

  function onClipPlaying(slot, gen) {
    if (gen !== slot.gen) { return; }
    var clip = slot.clip;
    if (!clip || clip.started) { return; }
    clip.started = true;
    slot.state = 'playing';
    slot.unlocked = true;
    audio.elUnlocked = true;
    refreshUnlocked();
    if (clip.kind !== 'say') { return; }
    var now = perfNow();
    var lat = now - clip.callAt;
    audio.started++;
    // countdown words are left out: they follow a busy warm-up and say little about call-outs
    if (clip.armedInTime && clip.cue.k === 'callout') { audio.latency = pushLatency(audio.lat, lat); }
    var cue = clip.cue;
    if (rec) {
      var d = { path: 'element', slot: slot.n, lat: Math.round(lat), src: tail(clip.url, 40) };
      if (clip.j === 0 && cue.schedWall > 0) { d.late = Math.round(now - cue.schedWall); }
      clipNote('clipStart', clip, d);
    }
    // an older call-out still talking is cut off now that this one is really heard
    for (var n = 0; n < audio.slots.length; n++) {
      var o = audio.slots[n];
      if (o !== slot && o.clip && o.clip.kind === 'say' && o.clip.cue.seq < cue.seq) {
        o.clip.cue.done = true;
        releaseSlot(o, true);
      }
    }
    // second language: get the next clip of this call-out ready while this one plays
    // (planAudio does it, in the next quiet moment - this one is right on the banner)
    if (!cue.done && clip.j + 1 < cue.clips.length) { cue.armNext = clip.j + 1; }
  }

  function onClipFailed(slot, gen, err) {
    if (gen !== slot.gen) { return; }
    var name = err && err.name ? String(err.name) : '';
    if (name === 'AbortError') { return; }        // we paused or re-armed it; not a failure
    var clip = slot.clip;
    if (!clip) { return; }
    if (clip.kind === 'say') {
      audio.lastError = describeError(err);
      audio.failed++;
      clipNote('clipFail', clip, { error: audio.lastError, slot: slot.n });
    } else {
      audio.lastError = 'unlock: ' + describeError(err);
      slot.unlockAt = 0;                         // let the next key press retry at once
    }
    if (name === 'NotAllowedError') { slot.unlocked = false; audio.elUnlocked = false; refreshUnlocked(); }
    if (clip.kind !== 'say') { statusLater(); }
    releaseSlot(slot, false);
    if (clip.kind === 'say') { cueAdvance(clip.cue, clip.j); }
  }

  // Clip j of a cue is over (ended, failed or timed out): play the next one, if any.
  function cueAdvance(cue, j) {
    if (cue.done) { return; }
    var next = j + 1;
    cue.armNext = -1;
    if (next >= cue.clips.length) { cue.done = true; return; }
    if (audio.paused) { cue.pendingNext = next; return; }
    startCueClip(cue, next, 0);
  }

  // Plays clip j of a cue now: the pre-armed slot if there is one, else arm + play at once.
  function startCueClip(cue, j, lead) {
    if (waCan(sayUrl(cue.clips[j]))) { waStart(cue, j, lead > 0 ? lead : 0); return; }
    var slot = null;
    for (var n = 0; n < audio.slots.length; n++) {
      var s = audio.slots[n];
      if (s.state === 'armed' && s.clip && s.clip.cue === cue && s.clip.j === j) { slot = s; }
    }
    if (!slot) {
      slot = slotNow();
      if (!slot) { cue.done = true; return; }
      armSlot(slot, cue, j, 'say', sayUrl(cue.clips[j]), 1);
    }
    playSlot(slot, lead);
  }

  function addCue(k, i, base, at, clips) {
    var cue = { seq: ++audio.cueSeq, k: k, i: i, base: base, at: at, clips: clips || [], armed: false, called: false, done: false, schedWall: 0, pendingNext: -1, armNext: -1 };
    if (!cue.clips.length) { cue.done = true; }
    audio.plan.push(cue);
    return cue;
  }

  // ms until a cue is due on its own clock; Infinity while the countdown has not started.
  function cueUntil(cue) {
    if (cue.base === 'ready') {
      if (app.state !== 'ready') { return 0; }
      return app.loading ? Infinity : cue.at - app.readyMs;
    }
    if (app.state === 'ready') { return app.loading ? Infinity : (4 * READY_STEP_MS - app.readyMs) + cue.at; }
    return cue.at - app.tMs;
  }

  // True while sound is on and the first countdown word is not loaded yet.
  function firstWordPending() {
    if (!audio.unlocked || !audio.slots.length) { return false; }
    if (waCan(sayUrl(countdownSay(app.recipe)[0]))) { return false; }   // decoded: nothing to wait for
    if (audio.nextCount === 0) { return true; }                 // not even planned yet
    for (var n = 0; n < audio.slots.length; n++) {
      var c = audio.slots[n].clip;
      if (c && c.kind === 'say' && c.cue.k === 'count' && c.cue.i === 0) { return !c.ready; }
    }
    for (var p = 0; p < audio.plan.length; p++) {
      if (audio.plan[p].k === 'count' && audio.plan[p].i === 0) { return !audio.plan[p].done && !audio.plan[p].called; }
    }
    return false;
  }

  // Called every frame while ready / playing. Cheap: a few comparisons unless something is due.
  function planAudio() {
    if (audio.paused || !app.recipe) { return; }
    waPoll();
    var evs = app.recipe.events;
    var n, cue, u;
    // 1. cues that are coming up
    if (app.state === 'ready') {
      while (audio.nextCount < 4) {
        u = app.loading ? (audio.nextCount === 0 ? 0 : Infinity) : audio.nextCount * READY_STEP_MS - app.readyMs;
        if (u > ARM_AHEAD_MS) { break; }
        addCue('count', audio.nextCount, 'ready', audio.nextCount * READY_STEP_MS, [countdownSay(app.recipe)[audio.nextCount]]);
        audio.nextCount++;
      }
    }
    while (audio.nextCallout < evs.length) {
      var t = evs[audio.nextCallout].t;
      u = app.state === 'ready' ? (app.loading ? Infinity : (4 * READY_STEP_MS - app.readyMs) + t) : t - app.tMs;
      if (u > ARM_AHEAD_MS) { break; }
      var after = audio.nextCallout + 1;
      if (app.state === 'playing' && after < evs.length && evs[after].t <= app.tMs) { audio.nextCallout++; continue; }  // overtaken
      if (u < -1000) { audio.nextCallout++; continue; }                                    // far too late to say
      var b = audio.runBase;
      if (shouldUseFresh({
        unlocked: audio.unlocked, mode: audio.mode, callouts: audio.callouts - b.callouts,
        started: audio.started - b.started, failed: audio.failed - b.failed
      })) {
        audio.mode = 'fresh';
        audio.lastError = 'switched to fresh after: ' + audio.lastError;
      }
      addCue('callout', audio.nextCallout, 'run', t, evs[audio.nextCallout].say);
      audio.nextCallout++;
    }
    // 2. arm early, in a quiet moment; play() early by the measured latency
    var live = 0;
    for (n = 0; n < audio.plan.length; n++) {
      cue = audio.plan[n];
      if (cue.done) { continue; }
      live++;
      if (cue.called) {
        if (cue.armNext >= 0 && (app.state !== 'playing' || isQuietMoment(app.recipe, app.tMs))) {
          var nx = idleSlot();
          if (nx) { armSlot(nx, cue, cue.armNext, 'say', sayUrl(cue.clips[cue.armNext]), 1); }
          cue.armNext = -1;
        }
        continue;
      }
      u = cueUntil(cue);
      if (waCan(sayUrl(cue.clips[0]))) {
        // decoded clip: put it on the context clock a little ahead; nothing else to do
        if (u <= WA_AHEAD_MS) {
          cue.called = true;
          cue.schedWall = perfNow() + (u > 0 ? u : 0);
          if (cue.k === 'callout') { audio.callouts++; }
          waStart(cue, 0, u > 0 ? u : 0);
        }
        continue;
      }
      if (app.warming && waUsable()) { continue; }           // still decoding: do not touch the element yet
      if (!cue.armed && (app.state !== 'playing' || isQuietMoment(app.recipe, app.tMs))) {
        var slot = idleSlot();
        if (slot) { armSlot(slot, cue, 0, 'say', sayUrl(cue.clips[0]), 1); cue.armed = true; }
      }
      if (u <= audio.latency) {
        cue.called = true;
        cue.schedWall = perfNow() + (u > 0 ? u : 0);
        if (cue.k === 'callout') { audio.callouts++; }
        startCueClip(cue, 0, u);
      }
    }
    if (!live && audio.plan.length) { audio.plan.length = 0; }
  }

  // Stop / new run / idle: silence everything and forget every armed clip.
  function stopAudio() {
    for (var n = 0; n < audio.slots.length; n++) {
      var s = audio.slots[n];
      if (s.state === 'idle') { continue; }
      if (s.clip && s.clip.kind === 'unlock') { continue; }   // let the "OK" unlock clip finish
      releaseSlot(s, true);
    }
    for (var c = 0; c < audio.plan.length; c++) { audio.plan[c].done = true; }
    musicStop('run end');
    waStopAll();
    if (audio.wa.pausedByUs) { audio.wa.pausedByUs = false; waResumeCtx(); }
    audio.wa.buffers = {};                       // decoded clips are only kept for their run
    audio.wa.queue.length = 0;
    audio.wa.keepToken = -1;
    audio.wa.decoded = 0; audio.wa.decodeFails = 0;
    audio.plan.length = 0;
    audio.nextCount = 0;
    audio.nextCallout = 0;
    audio.paused = false;
  }

  // Pause: anything playing or about to play stops; armed clips stay loaded but cannot fire,
  // because only the (frozen) run clock triggers them.
  function pauseAudio() {
    audio.paused = true;
    waPause();
    for (var n = 0; n < audio.slots.length; n++) {
      var s = audio.slots[n];
      if ((s.state === 'called' || s.state === 'playing') && s.clip && s.clip.kind === 'say') {
        clearSlotTimer(s);
        s.resume = true;
        try { s.el.pause(); } catch (e) { /* ignore */ }
      }
    }
  }

  function resumeSlot(slot) {
    slot.resume = false;
    if (slot.clip && !slot.clip.started) { slot.clip.callAt = perfNow(); slot.clip.armedInTime = false; }
    callPlay(slot);
  }

  function resumeAudio() {
    if (!audio.paused) { return; }
    audio.paused = false;
    waResume();
    for (var n = 0; n < audio.slots.length; n++) {
      if (audio.slots[n].resume) { resumeSlot(audio.slots[n]); }
    }
    for (var c = 0; c < audio.plan.length; c++) {
      var cue = audio.plan[c];
      if (!cue.done && cue.pendingNext >= 0) { var j = cue.pendingNext; cue.pendingNext = -1; startCueClip(cue, j, 0); }
    }
  }

  // Called inside EVERY key press / click until every pooled element has really played once.
  function tryUnlock() {
    try { waUnlock(); } catch (eWa) { audio.lastError = 'unlock: webaudio ' + describeError(eWa); }
    ensureSlots();
    if (!audio.slots.length) { audio.lastError = 'no Audio support in this browser'; return; }
    var n, s;
    var all = true, talking = false;
    for (n = 0; n < audio.slots.length; n++) {
      s = audio.slots[n];
      if (!s.unlocked) { all = false; }
      if (s.clip && s.clip.kind === 'say' && (s.state === 'called' || s.state === 'playing')) { talking = true; }
    }
    if (all && audio.unlocked) { return; }
    if (!audio.unlocked && !audio.wa.pausedByUs) { audio.unlockTries++; }
    var now = Date.now();
    var audible = !audio.unlocked && !talking;    // one element says "OK"; the others unlock silently
    for (n = 0; n < audio.slots.length; n++) {
      s = audio.slots[n];
      if (s.state === 'called' && s.clip && !s.clip.started && !audio.paused) {
        resumeSlot(s);                           // a clip is waiting on a blocked play(): start it inside this key press
        continue;
      }
      if (s.state !== 'idle' || s.unlocked) { continue; }
      if (now - s.unlockAt < 1500) { continue; } // the previous attempt is still in flight
      s.unlockAt = now;
      armSlot(s, null, 0, 'unlock', UNLOCK_CLIP, audible ? 1 : 0);
      audible = false;
      playSlot(s, 0);
    }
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
  // "Get ready!" panel of the prepare screen, over the Ready screen's (empty) countdown bubble.
  function drawPreparePanel() {
    if (app.state !== 'prepare' || !app.prep) { return; }
    var c = badge.canvas;
    if (!c) { return; }
    if (!badge.ctx) { badge.ctx = c.getContext('2d'); }
    var g = badge.ctx;
    if (!g) { return; }
    var k = Math.min(c.width / 1920, c.height / 1080);
    var ox = (c.width - 1920 * k) / 2, oy = (c.height - 1080 * k) / 2;
    function X(v) { return ox + v * k; }
    function Y(v) { return oy + v * k; }
    var face = '"Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.lineJoin = 'round';
    roundRectPath(g, X(410), Y(226), 1100 * k, 258 * k, 48 * k);
    g.fillStyle = '#1F2140';
    g.fill();
    roundRectPath(g, X(410), Y(212), 1100 * k, 258 * k, 48 * k);
    g.fillStyle = '#FFF8EC';
    g.fill();
    g.strokeStyle = '#1F2140';
    g.lineWidth = Math.max(2, 9 * k);
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#6C4DF6';
    g.font = 'bold ' + Math.max(12, Math.round(92 * k)) + 'px ' + face;
    g.fillText('Get ready!', X(960), Y(278));
    g.fillStyle = '#1F2140';
    g.font = 'bold ' + Math.max(10, Math.round(46 * k)) + 'px ' + face;
    g.fillText('Starting when your grown-up presses GO', X(960), Y(358));
    g.font = 'bold ' + Math.max(9, Math.round(36 * k)) + 'px ' + face;
    g.globalAlpha = 0.7;
    g.fillText('\u00A1Prep\u00E1rate! Empieza cuando tu adulto pulse GO', X(960), Y(422));
    g.restore();
  }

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
    recNote('warmEnd', { total: w.total, ok: w.ok, failed: w.failed, ms: w.ms, cut: w.ok + w.failed < w.total, decoded: audio.wa.decoded, decodeFails: audio.wa.decodeFails });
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
    var urls = sayUrls(recipe, app.camera);
    var stats = { total: urls.length, ok: 0, failed: 0, fetched: 0, ms: 0 };
    audio.warm = stats;
    audio.warmStart = Date.now();
    var W = audio.wa;
    var useWa = !!waEnsure();                    // decode needs a context; it may still be suspended
    W.keepToken = token;
    recNote('warmStart', { total: urls.length, decode: useWa });
    if (!urls.length || typeof XMLHttpRequest === 'undefined') { return; }
    app.warming = true;
    app.warmMs = 0;
    var next = 0;
    var left = urls.length;
    function pump() {
      if (token !== audio.preloadToken || next >= urls.length) { return; }
      var url = urls[next++];
      var fetched = false;
      var done = false;
      function finish(ok) {
        if (done) { return; }
        done = true;
        if (ok === true) { stats.ok++; } else { stats.failed++; }
        left--;
        if (left <= 0) { finishWarm(token); }
      }
      function afterFetch(ok, x) {
        if (fetched) { return; }
        fetched = true;
        stats.fetched++;
        setTimeout(pump, 0);
        if (!ok) { finish(false); return; }
        var buf = null;
        if (useWa) { try { buf = x.response; } catch (eR) { buf = null; } }
        if (buf && typeof buf === 'object' && token === audio.preloadToken) {
          W.queue.push({ url: url, buf: buf, token: token, finish: finish });
          waDecodePump();
        } else {
          finish(true);
        }
      }
      try {
        var x = new XMLHttpRequest();
        x.open('GET', url, true);
        if (useWa) { try { x.responseType = 'arraybuffer'; } catch (eT) { /* plain fetch still warms the cache */ } }
        x.onerror = function () { afterFetch(false, x); };
        x.onabort = function () { afterFetch(false, x); };
        x.ontimeout = function () { afterFetch(false, x); };
        x.onreadystatechange = function () {
          if (x.readyState === 4) { afterFetch(x.status >= 200 && x.status < 300, x); }
        };
        x.send(null);
      } catch (e) { afterFetch(false, null); }
    }
    audio.warmTimer = setTimeout(function () { finishWarm(token); }, WARM_CAP_MS);
    for (var k = 0; k < WARM_PARALLEL; k++) { pump(); }
  }

  function knownEnvIds() {
    try { return Render && typeof Render.envIds === 'function' ? Render.envIds() : ['school']; } catch (e) { return ['school']; }
  }

  function knownAvatarIds() {
    var out = [];
    try {
      var list = (Render && Render.AVATARS) || [];
      for (var i = 0; i < list.length; i++) { if (list[i] && typeof list[i].id === 'string') { out.push(list[i].id); } }
    } catch (e) { /* none */ }
    return out;
  }

  function startPrepare(prep) {
    cancelWarm();
    app.loading = false;
    stopAudio();
    app.prep = prep;
    app.prepMs = 0;
    setState('prepare');
  }

  // The phone camera saw a tagged child really do the called move.
  function onCheer(playerId, move) {
    if (app.state !== 'playing' || !app.recipe || !app.score) { return; }
    var okCheer = false;
    try { okCheer = applyCheer(app.recipe, app.score, playerId, move, app.tMs); } catch (e) { okCheer = false; }
    recNote('cheer', { playerId: cleanText(playerId, 24), move: cleanText(move, 8), runT: Math.round(app.tMs), applied: okCheer });
    if (okCheer) { try { tryPraise(playerId); } catch (e2) { noteError(e2); } }
  }

  // "Great job, Aisha!" - only through Web Audio, only when nothing is talking or about to, and rarely.
  function tryPraise(playerId) {
    if (!app.camera || audio.paused) { return false; }
    var W = audio.wa;
    var nowP = perfNow();
    if (audio.praiseAt && nowP - audio.praiseAt < PRAISE_GAP_MS) { return false; }
    var ps = app.recipe.players, player = null, n;
    for (n = 0; n < ps.length; n++) { if (ps[n].id === playerId) { player = ps[n]; } }
    if (!player) { return false; }
    var clip = praiseSay(app.recipe, player);
    var url = sayUrl(clip);
    if (!waCan(url) || !waRunning() || W.sources.length) { return false; }
    for (n = 0; n < audio.slots.length; n++) { if (audio.slots[n].state !== 'idle') { return false; } }
    for (n = 0; n < audio.plan.length; n++) { if (!audio.plan[n].done) { return false; } }
    var clear = Math.max(PRAISE_CLEAR_MS, (W.buffers[url].duration || 0) * 1000 + 250);
    var evs = app.recipe.events;
    for (n = 0; n < evs.length; n++) {
      if (evs[n].t > app.tMs - 50 && evs[n].t <= app.tMs + clear) { return false; }   // a call-out is coming
    }
    audio.praiseAt = nowP;
    audio.praises++;
    waStart({ seq: ++audio.cueSeq, k: 'praise', i: 0, clips: [clip], done: false, schedWall: 0, pendingNext: -1, armNext: -1 }, 0, 0);
    return true;
  }

  // ---------------------------------------------------------------- auto mode (wiring)
  // app.auto is the session (null: none). While a menu, the break or the final screen is up, tick()
  // only draws that; during a run everything is the normal run code - same loading bar, same audio.
  // The phone always wins: a 'run' or 'prepare' from it ends the session.
  function autoEnvs() {
    var ids = knownEnvIds(), out = [], C = window.RunPlayContent, known = (C && C.ENVS) || null;
    for (var i = 0; i < ids.length; i++) {
      var name = ids[i], ok = !known;
      for (var k = 0; known && k < known.length; k++) {
        if (known[k].id === ids[i]) { ok = true; name = (known[k].title && known[k].title.en) || ids[i]; }
      }
      if (ok) { out.push({ id: ids[i], name: name }); }      // only places both the renderer and the recipe know
    }
    return out;
  }

  function autoBuild(i) {
    try {
      var recipe = window.RunPlayRecipe.build(autoSettings(app.auto, i));
      return isValidRecipe(recipe) ? recipe : null;
    } catch (e) { noteError(e); return null; }
  }

  // Fetches the next run's voice clips during the break (2 at a time, nothing kept here): the Mac
  // then has them made and cached, so the next loading bar is short. Never touches the audio code.
  function autoPreload(recipe) {
    var token = ++app.autoPre;
    var urls = [];
    try { urls = sayUrls(recipe, false); } catch (e) { urls = []; }
    var next = 0;
    function pump() {
      if (token !== app.autoPre || next >= urls.length || typeof XMLHttpRequest === 'undefined') { return; }
      var url = urls[next++];
      var done = false;
      function fin() { if (done) { return; } done = true; setTimeout(pump, 0); }
      try {
        var x = new XMLHttpRequest();
        x.open('GET', url, true);
        x.onerror = fin; x.onabort = fin; x.ontimeout = fin;
        x.onreadystatechange = function () { if (x.readyState === 4) { fin(); } };
        x.send(null);
      } catch (e2) { fin(); }
    }
    pump(); pump();
  }

  function autoOpen() {
    // HOOK (not built yet): the parent limit - longest session allowed and a rest time before auto
    // mode may start again - belongs here: read it from the family settings and show a "have a rest"
    // screen instead of the picker.
    var A = autoCreate([], null);
    A.screen = 'wait';
    A.token = ++app.autoSeq;
    app.auto = A;
    var token = A.token;
    function answer(resp) {
      var cur = app.auto;
      if (!cur || cur.token !== token || cur.screen !== 'wait') { return; }
      var people = [];
      try { people = autoPeople(resp, knownAvatarIds()); } catch (e) { people = []; }
      if (!people.length) { cur.screen = 'nofamily'; }
      else {
        var made = autoCreate(people, resp.settings);
        made.token = token;
        app.auto = made;
      }
      sendStatus();
    }
    xhrJson('GET', '/api/family', null, answer);
    setTimeout(function () { answer(null); }, AUTO_FAMILY_WAIT_MS);
    sendStatus();
  }

  function autoStartRun(i) {
    var A = app.auto;
    if (!A) { return; }
    var recipe = (A.next && A.nextIndex === i) ? A.next : autoBuild(i);
    A.next = null;
    app.autoPre++;                               // stop a preload that is still going
    if (!recipe) { autoQuit(false); return; }
    A.index = i;
    A.screen = 'run';
    A.label = autoLabel(A, recipe);
    startRun(recipe, A.record, false, true);
  }

  function autoBegin() {
    var A = app.auto;
    if (!A || !autoCanStart(A)) { return; }
    autoPlan(A, autoEnvs(), Math.random);
    autoStartRun(0);
  }

  // Called by finishRun() while the session's run is still the current one.
  function autoAfterRun(endedBy) {
    var A = app.auto;
    autoAddRun(A, app.recipe, app.score, app.tMs);
    A.next = null;
    if (endedBy === 'finished' && A.index + 1 < A.total) {
      A.next = autoBuild(A.index + 1);
      A.nextIndex = A.index + 1;
    }
    if (A.next) {
      A.screen = 'next';
      A.breakMs = 0;
      autoPreload(A.next);
      prepareRunAssets(A.next);                   // its sprites and backgrounds are made during the break
    } else {
      A.screen = 'end';
      A.endMs = 0;
    }
  }

  // Ends the session. home: straight to the first screen (the phone or the Mac asked); otherwise the
  // final screen with the totals, when at least one run was played.
  function autoQuit(home) {
    var A = app.auto;
    if (!A) { return; }
    app.autoPre++;
    A.next = null;
    var wasReady = app.state === 'ready';
    if (A.screen === 'run' && (app.state === 'playing' || app.state === 'paused')) {
      recNote('control', { action: 'stop' });
      finishRun('stopped');                      // -> the final screen
      if (!home) { return; }
    }
    if (!home && A.played > 0) {
      cancelWarm();
      app.loading = false;
      stopAudio();
      A.screen = 'end';
      A.endMs = 0;
      setState('results');
    } else {
      app.auto = null;
      goIdle();
    }
    if (wasReady) { endRecording('stopped'); }
  }

  function autoPress(k) {
    var A = app.auto;
    if (!A) { return; }
    A.idleMs = 0;
    var before = A.screen;
    var act = autoKey(A, k);
    if (act === 'home') {
      app.auto = null;
      if (app.state !== 'idle') { goIdle(); } else { sendStatus(); }
    } else if (act === 'begin') { autoBegin(); }
    else if (act === 'skip') { autoStartRun(A.index + 1); }
    else if (act === 'stop') { autoQuit(false); }
    else if (act === 'retry') { autoOpen(); }
    else if (A.screen !== before) { sendStatus(); }
  }

  function autoKeyName(code) {
    if (code === 37) { return 'left'; }
    if (code === 39) { return 'right'; }
    if (code === 38) { return 'up'; }
    if (code === 40) { return 'down'; }
    if (code === 13) { return 'ok'; }
    if (code === 10009 || code === 27 || code === 8) { return 'back'; }
    return '';
  }

  function autoScreenName() {
    return app.auto ? app.auto.screen : (app.state === 'idle' ? 'home' : app.state);
  }

  function inputNote(kind, data) {
    var I = app.input, e = { kind: kind, screen: autoScreenName(), t: Math.round(perfNow()) };
    for (var k in data) { if (Object.prototype.hasOwnProperty.call(data, k)) { e[k] = data[k]; } }
    I.ring.push(e);
    if (I.ring.length > INPUT_KEEP) { I.ring.shift(); }
    I.dirty = true;
    return e;
  }

  function canvasRect() {
    var c = badge.canvas;
    try { if (c && typeof c.getBoundingClientRect === 'function') { return c.getBoundingClientRect(); } } catch (e) { /* below */ }
    return { left: 0, top: 0, width: window.innerWidth || 1920, height: window.innerHeight || 1080 };
  }

  function eventPoint(e) {
    var t = e && ((e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]) || e);
    if (!t || typeof t.clientX !== 'number') { return null; }
    return toLogical(t.clientX, t.clientY, canvasRect());
  }

  function autoViewOpts(now) {
    var I = app.input, ptrMode = I.pointer && !I.arrows;
    return { timeMs: now, parentUrl: app.parentUrl, phoneConnected: app.phoneConnected,
      pointer: ptrMode, pointerAt: (ptrMode && I.ptr.has) ? I.ptr.at : null };
  }

  // During the countdown and the run the screen is kept clean: the cursor and (auto runs) the small
  // Stop pill show only for 3 s after the pointer moved or a press, and while paused.
  function runUiVisible(now) {
    if (app.state === 'paused') { return true; }
    return (now || Date.now()) < app.input.showUntil;
  }

  // Is there something to choose with the pointer right now?
  function cursorWanted(now) {
    if (app.state === 'ready' || app.state === 'playing') { return runUiVisible(now); }
    return true;                                   // menus, the break, results, waiting screens, paused
  }

  function applyCursor(now) {
    var want = cursorWanted(now);
    if (want === app.cursorShown) { return; }
    app.cursorShown = want;
    var css = want ? (app.autoEnabled ? 'pointer' : '') : 'none';
    try { if (badge.canvas && badge.canvas.style) { badge.canvas.style.cursor = css; } } catch (e) { /* ignore */ }
    try { if (document.body && document.body.style) { document.body.style.cursor = want ? '' : 'none'; } } catch (e2) { /* ignore */ }
  }

  function autoZonesNow(now) {
    if (typeof Render.autoZones !== 'function') { return []; }
    var A = app.auto;
    if (A && A.screen === 'run') { return Render.autoZones({ screen: 'run', ready: app.state === 'ready', label: A.label }); }
    return Render.autoZones(autoView(A, autoViewOpts(now || 0)));
  }

  function autoDraw(now) {
    var I = app.input;
    if (I.ptr.moved) {                             // at most once a frame: where the pointer is, and what is under it
      I.ptr.moved = false;
      try {
        I.ptr.at = toLogical(I.ptr.cx, I.ptr.cy, canvasRect());
        if (app.auto && I.ptr.at) { autoPoint(app.auto, zoneAt(autoZonesNow(now), I.ptr.at.x, I.ptr.at.y), false); }
      } catch (e) { I.ptr.at = null; }
    }
    Render.drawAuto(autoView(app.auto, autoViewOpts(now)));
    if (I.dirty) {                                 // the Mac sees pointer movement even when nothing is pressed
      I.sinceMs += 34;
      if (I.sinceMs >= 2000) { sendStatus(); }
    }
  }

  // A press (mouse, touch, or the remote's OK in pointer mode) at stage point p.
  function autoClick(p, uiWasVisible) {
    var A = app.auto;
    if (!A || !p) { return; }
    var z = zoneAt(autoZonesNow(0), p.x, p.y);
    if (A.screen === 'run') {
      // during a run only the small Stop pill reacts, and only while it is on screen: a bumped
      // remote changes nothing (a press while it is hidden just brings it up for 3 s)
      if (z && z.id === 'stop' && uiWasVisible) { stopRun(); }
      return;
    }
    var k = autoPoint(A, z, true);
    if (k) { autoPress(k); }
  }

  // One frame of a menu, the break or the final screen.
  function autoTick(dt, now) {
    var A = app.auto;
    if (A.screen === 'next') {
      A.breakMs += dt;
      app.statusMs += dt;
      if (A.breakMs >= AUTO_BREAK_MS) { autoStartRun(A.index + 1); return; }
      prepStep(PREP_BUDGET_MS);
      if (app.statusMs >= 1000) { sendStatus(); }
    } else if (A.screen === 'end') {
      A.endMs += dt;
      if (A.endMs >= AUTO_END_MS) { app.auto = null; goIdle(); return; }
    } else {
      A.idleMs += dt;
      if (A.idleMs >= AUTO_MENU_MS) { app.auto = null; sendStatus(); return; }
    }
    autoDraw(now);
  }

  function onAutoMessage(msg) {
    if (!app.autoEnabled) { return; }
    if (msg.action === 'stop') { autoQuit(true); }
    else if (msg.action === 'key') {             // lets the Mac press a remote key (testing without the remote)
      var k = String(msg.key || '');
      if (!/^(left|right|up|down|ok|back)$/.test(k)) { return; }
      if (app.auto && app.auto.screen !== 'run') { autoPress(k); }
      else if (!app.auto && app.state === 'idle' && k === 'ok') { autoOpen(); }
    }
  }

  // Everything a run draws is made before it starts (the loading bar, the countdown, or the break before
  // it in a session): the renderer turns the door signs into sprites and draws a few frames of every event
  // off screen, a little each frame. Nothing may be built once the run plays; if something is, the renderer
  // reports it, it is logged ({type:'build'}) and counted in lateBuilds.
  var SLOW_DRAW_MS = 40;           // a play frame whose draw took longer is logged with where the time went

  function slowNote(drawMs, dt) {
    var o = { runT: Math.round(app.tMs), draw: Math.round(drawMs * 10) / 10, dt: Math.round(dt), lateBuilds: app.lateBuilds };
    try {
      var P = Render.parts;
      if (P) { o.parts = { env: r1(P.env), doors: r1(P.doors), ob: r1(P.ob), run: r1(P.run), hud: r1(P.hud), banner: r1(P.banner), end: r1(P.end) }; }
      var m = window.performance && window.performance.memory;
      if (m) { o.heapMB = Math.round(m.usedJSHeapSize / 104857.6) / 10; }
      o.hidden = !!document.hidden;
    } catch (e) { /* a note only */ }
    return o;
  }
  function r1(v) { return Math.round((v || 0) * 10) / 10; }

  var PREP_BUDGET_MS = 8;          // per frame before the run
  var PREP_LATE_BUDGET_MS = 4;     // per frame if anything is left once it plays (should never happen)

  function prepareRunAssets(recipe) {
    app.prepLeft = 0;
    try {
      if (!Render) { return; }
      if (recipe && app.prepFor === recipe) {      // already asked for (the break before this run)
        app.prepLeft = typeof Render.prepStep === 'function' ? (Render.prepStep(0.01) || 0) : 0;
        return;
      }
      app.prepFor = recipe || null;
      if (typeof Render.prepareRun === 'function') {
        app.prepLeft = Render.prepareRun(recipe || null, recipe ? prepFrames(recipe) : null) || 0;
      } else if (typeof Render.prepareDoors === 'function') {
        var qs = null;
        if (recipe) {
          qs = [];
          var evs = recipeEvents(recipe);
          for (var i = 0; i < evs.length; i++) { if (evs[i].doors && evs[i].doors.length) { qs.push(evs[i].doors); } }
        }
        app.prepLeft = Render.prepareDoors(qs) || 0;
      }
    } catch (e) { app.prepLeft = 0; }
  }

  function prepStep(budgetMs) {
    if (!(app.prepLeft > 0)) { return; }
    try { app.prepLeft = Render.prepStep(budgetMs) || 0; } catch (e) { app.prepLeft = 0; }
  }

  // Called by the renderer for every canvas, sprite or background it builds.
  function onRenderBuild(what, ms) {
    var playing = app.state === 'playing' || app.state === 'paused';
    if (playing) { app.lateBuilds++; }
    recNote('build', { what: String(what), ms: Math.round(ms * 10) / 10, runT: playing ? Math.round(app.tMs) : -1, late: playing });
  }

  function startRun(recipe, record, camera, music) {
    app.prep = null;
    app.camera = camera === true;
    app.musicRun = music !== false;
    app.lastMusic = app.musicRun;
    app.lastCamera = app.camera;
    audio.praiseAt = 0;
    stopAudio();
    if (rec) { endRecording('replaced'); }
    app.lastRecord = !!record;
    if (record) { beginRecording(recipe); } else { app.recId = ''; app.recSaved = null; app.recError = ''; }
    app.recipe = recipe;
    app.score = createState(recipe);
    app.score.camera = app.camera;
    app.tMs = 0;
    app.readyMs = 0;
    app.saidIndex = -1;
    app.countSaid = -1;
    audio.runBase = { callouts: audio.callouts, started: audio.started, failed: audio.failed };
    warmAudio(recipe);
    app.lateBuilds = 0;
    app.slowNotes = 0;
    try { var unk = unknownThings(recipe); for (var ui = 0; ui < unk.length; ui++) { recNote('unknown', { what: unk[ui] }); } app.unknown = unk; } catch (eU) { app.unknown = []; }
    prepareRunAssets(recipe);
    app.loading = true;
    app.load = { shown: false, disp: 0, holdMs: 0 };
    setState('ready');
    sendRunInfo();
  }

  function startDemo() {
    try {
      var R = window.RunPlayRecipe;
      var recipe = R.build(R.defaultSettings());
      if (isValidRecipe(recipe)) { startRun(recipe, false, true); }   // demo: cheers can be tried with keys 1-3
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
    if (app.auto && app.auto.screen === 'run') { try { autoAfterRun(endedBy || 'finished'); } catch (eA) { noteError(eA); app.auto = null; } }
    setState('results');
    endRecording(endedBy || 'finished');           // uploads after the results screen is up
  }

  function stopRun() {
    if (app.auto) { autoQuit(false); return; }   // Back during an auto session: the final screen
    if (app.state === 'playing' || app.state === 'paused') {
      recNote('control', { action: 'stop' });
      finishRun('stopped');
    } else if (app.state === 'ready') {
      recNote('control', { action: 'stop' });
      goIdle();
      endRecording('stopped');
    } else if (app.state === 'prepare') {
      goIdle();
    }
  }

  function goIdle() {
    app.prep = null;
    cancelWarm();
    app.loading = false;
    stopAudio();
    if (!app.auto) { prepareRunAssets(null); }   // free the run's sprites
    setState('idle');
  }

  // ---------------------------------------------------------------- input
  function onEnter() {
    if (app.state === 'idle' && app.autoEnabled) {
      if (!app.auto) { autoOpen(); }
    } else if (app.state === 'idle') {
      if (app.recipe) { startRun(app.recipe, app.lastRecord, app.lastCamera, app.lastMusic); }
      else { startDemo(); }
    } else if (app.state === 'results') {
      goIdle();
    }
  }

  function onKeyDown(e) {
    var code = e.keyCode || e.which || 0;
    var I = app.input, nowK = perfNow();
    inputNote('key', { code: code });
    if (code >= 37 && code <= 40) { I.arrows = true; }
    if (code === 13) {
      // a browser may report the remote's OK both as a key and as a mouse press: one action
      if (I.act && nowK - I.act.at < PRESS_GUARD_MS && app.auto && app.auto.screen !== 'run') { return; }
      I.okAt = nowK;
    }
    try { onKeyDownInner(e, code); } finally {
      if (app.state === 'idle' || (app.auto && app.auto.screen !== 'run')) { statusLater(); }
    }
  }

  function onKeyDownInner(e, code) {
    var firstKey = !audio.keySeen;
    audio.keySeen = true;
    try { tryUnlock(); } catch (err) { audio.lastError = 'unlock: ' + describeError(err); }
    var inRun = app.state === 'ready' || app.state === 'playing' || app.state === 'paused' || app.state === 'prepare';
    if (firstKey) {
      // the first key press only turns sound on (plus the ?demo=1 shortcut)
      if (app.demoPending && app.state === 'idle') { app.demoPending = false; startDemo(); }
      if (code === 10009 && inRun) { if (e.preventDefault) { e.preventDefault(); } stopRun(); return; }
      // auto mode: the first OK also opens "Who's playing?" (sound and full screen are already asked for)
      if (!(app.autoEnabled && !app.demo && (app.auto || (code === 13 && app.state === 'idle')))) { return; }
    }
    if (app.auto && app.auto.screen !== 'run') {
      var ak = autoKeyName(code);                // menus, the break, the final screen: arrows, OK, Back
      if (ak) { if (e.preventDefault) { e.preventDefault(); } autoPress(ak); }
      return;
    }
    var back = code === 10009 || (app.autoEnabled && (code === 27 || code === 8));
    if (code === 13) {
      if (app.auto && app.state === 'playing') { pauseRun(); }
      else if (app.auto && app.state === 'paused') { resumeRun(); }
      else { onEnter(); }
    } else if (back) {
      if (inRun) { if (e.preventDefault) { e.preventDefault(); } stopRun(); }
    } else if (app.demo && code >= 49 && code <= 51) {
      // demo only: keys 1-3 stand in for the camera seeing that runner do the called move
      if (app.state === 'playing' && app.recipe && app.recipe.players[code - 49]) {
        var evD = app.recipe.events[lastCalledIndex(app.recipe, app.tMs)];
        onCheer(app.recipe.players[code - 49].id, (evD && CHEER_MOVES[evD.move]) ? evD.move : 'jump');
      }
    } else if (code === 32 || code === 80) {
      if (e.preventDefault) { e.preventDefault(); }
      if (app.state === 'playing') { pauseRun(); }
      else if (app.state === 'paused') { resumeRun(); }
    }
  }

  // Any of pointerdown / mousedown / touchstart / pointerup / mouseup / touchend / click. One physical
  // press arrives as several of them (which ones depends on the browser): the first one acts, the rest
  // of the same press are only noted.
  function onPress(e, type) {
    var firstKey = !audio.keySeen;
    audio.keySeen = true;
    try { tryUnlock(); } catch (err) { audio.lastError = 'unlock: ' + describeError(err); }
    var I = app.input, nowP = perfNow(), L = I.act;
    if (I.okAt && nowP - I.okAt < PRESS_GUARD_MS && app.auto) { inputNote('click', { via: type, dup: 'key' }); return; }
    var samePress = !!L && (nowP - L.at < PRESS_GUARD_MS || nowP - L.relAt < PRESS_GUARD_MS ||
      (!PRESS_DOWN[type] && L.down && !L.released && nowP - L.at < PRESS_HOLD_MS));
    if (samePress) {
      if (!PRESS_DOWN[type] && !L.released) { L.released = true; L.relAt = nowP; }   // a long press: its release events come now
      if (L.entry && L.entry.also.indexOf(type) === -1) { L.entry.also.push(type); I.dirty = true; }
      return;
    }
    var p = null;
    try { p = eventPoint(e); } catch (eP) { p = null; }
    var entry = inputNote('click', { via: type, also: [], x: p ? Math.round(p.x) : -1, y: p ? Math.round(p.y) : -1 });
    var uiWasVisible = runUiVisible(Date.now());
    I.showUntil = Date.now() + POINTER_SHOW_MS;
    I.act = { at: nowP, relAt: -1e9, down: !!PRESS_DOWN[type], released: false, entry: entry };
    if (type !== 'touchstart' && type !== 'touchend') { I.pointer = true; }
    if (p) { I.ptr.at = p; I.ptr.has = true; }
    if (firstKey && app.demoPending && app.state === 'idle') { app.demoPending = false; startDemo(); return; }
    if (!app.autoEnabled || app.demo) { return; }
    if (!app.auto) {
      // on the first screen a press anywhere opens the picker
      if (app.state === 'idle') { autoOpen(); }
    } else {
      autoClick(p, uiWasVisible);
    }
    if (app.state === 'idle' || (app.auto && app.auto.screen !== 'run')) { statusLater(); }
  }

  function onPointerMove(e, type) {
    var I = app.input;
    if (type === 'mousemove') { I.moves++; } else { I.pmoves++; }
    if (!e || typeof e.clientX !== 'number') { return; }
    if (!I.pointer) { I.pointer = true; I.sinceMs = 2000; }   // first sign of a pointer: tell the Mac soon
    I.dirty = true;
    if (I.ptr.has && e.clientX === I.ptr.cx && e.clientY === I.ptr.cy) { return; }   // not really a move
    I.ptr.cx = e.clientX; I.ptr.cy = e.clientY;
    I.ptr.moved = true; I.ptr.has = true;
    I.showUntil = Date.now() + POINTER_SHOW_MS;
  }

  // ---------------------------------------------------------------- loop
  function tick(now) {
    var dt = now - app.lastNow;
    app.lastNow = now;
    if (!(dt > 0)) { dt = 0; }
    if (dt > MAX_DT_MS) { dt = MAX_DT_MS; }

    if (app.auto) {
      if (app.auto.screen === 'run' && (app.state === 'idle' || app.state === 'results' || app.state === 'prepare')) {
        app.auto = null;                         // safety net: a session without its run
      } else if (app.auto.screen !== 'run') {
        autoTick(dt, now);
        return;
      }
    }

    if (app.state === 'prepare') {
      app.prepMs += dt;
      if (app.prepMs >= PREPARE_MS || !app.prep) { goIdle(); }
      else {
        // the renderer's Ready screen without a number; drawPreparePanel() covers the empty bubble
        Render.drawReady({ title: app.prep.title, env: app.prep.env, players: app.prep.players, count: '' });
        return;
      }
    }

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
        // The "3" is already on screen. Start the clock a little before zero so that "Three",
        // whose play() goes out now, is heard as the clock reaches zero; every later word is on its number.
        // ... but not before the first word is loaded (at most 0.7 s more), so its start can be timed
        if (!app.loading && firstWordPending()) {
          L.waitMs = (L.waitMs || 0) + dt;
          if (L.waitMs < FIRST_WORD_WAIT_MS) { app.loading = true; }
        }
        if (!app.loading) {
          var viaWa = waCan(sayUrl(countdownSay(app.recipe)[0]));
          app.readyMs = viaWa ? -WA_AHEAD_MS : (audio.unlocked && audio.slots.length ? -audio.latency : 0);
          recNote('audioCtx', waInfo());
        }
        app.statusMs += dt;
        if (L.shown !== wasShown || app.statusMs >= 1000 || (!app.loading && L.shown)) { sendStatus(); }
      } else {
        app.readyMs += dt;
      }
      try { planAudio(); musicFrame(app.loading ? 6 : 3); } catch (ePlan) { noteError(ePlan); }
      prepStep(PREP_BUDGET_MS);
      var step = app.readyMs < 0 ? 0 : Math.floor(app.readyMs / READY_STEP_MS);
      if (step >= 4) {
        if (app.prepLeft > 0) { prepStep(100000); }   // the rule: nothing is built once the run plays
        app.tMs = 0;
        if (rec) { rec.runStartMs = Math.round((perfNow() - rec._t0) * 10) / 10; rec.startedAt = Date.now(); }
        setState('playing');
      } else {
        if (!app.loading && app.readyMs >= 0 && step > app.countSaid) {
          app.countSaid = step;                  // the voice is handled by planAudio()
          recNote('count', { step: step, label: String([3, 2, 1, 'GO'][step]) });
        }
        var r0 = rec ? perfNow() : 0;
        Render.drawReady({
          title: app.recipe.title || '', env: app.recipe.env,
          players: app.recipe.players, count: [3, 2, 1, 'GO'][step],
          runLabel: app.auto ? app.auto.label : '', runStop: !!app.auto && runUiVisible(now)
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
        app.saidIndex = latest;                  // the banner goes up now; the voice is handled by planAudio()
        recNote('callout', { i: latest, t: evs[latest].t, tMs: Math.round(app.tMs * 10) / 10, clips: (evs[latest].say || []).length });
      }
      try { planAudio(); musicFrame(isQuietMoment(app.recipe, app.tMs) ? 3 : 0); } catch (e) { noteError(e); }
      if (app.prepLeft > 0 && isQuietMoment(app.recipe, app.tMs)) { prepStep(PREP_LATE_BUDGET_MS); }   // should never be needed
      if (app.tMs >= app.recipe.durationMs) {
        app.tMs = app.recipe.durationMs;
        finishRun('finished');
      } else {
        app.statusMs += dt;
        // about once a second, but not on the frames where the picture changes most
        if (app.statusMs >= 1000 && (app.statusMs >= 1500 || isQuietMoment(app.recipe, app.tMs))) { sendStatus(); }
      }
    }

    if (app.state === 'playing' || app.state === 'paused') {
      app.score.paused = app.state === 'paused';
      app.score.wallMs = now;
      var fr = computeFrame(app.recipe, app.tMs, app.score);
      if (app.auto) { fr.runLabel = app.auto.label; fr.runStop = runUiVisible(now); }
      var d0 = rec ? perfNow() : 0;
      Render.drawPlay(fr);
      if (rec) {
        app.drawMs = perfNow() - d0;
        if (app.drawMs > SLOW_DRAW_MS && app.slowNotes < 40) { app.slowNotes++; recNote('slow', slowNote(app.drawMs, dt)); }
      }
    } else if (app.state === 'results' && !app.auto) {
      app.resultsMs += dt;
      if (app.resultsMs >= RESULTS_MS) { goIdle(); }
      else {
        var ps = app.recipe.players;
        var list = [];
        for (var k = 0; k < ps.length; k++) {
          if (isRider(ps[k])) { continue; }      // rode along: no results card
          list.push({
            name: ps[k].name, color: ps[k].color, kind: ps[k].kind, avatar: ps[k].avatar,
            stars: app.score.stars[ps[k].id] || 0, oops: app.score.oops[ps[k].id] || 0
          });
        }
        Render.drawResults({ title: app.recipe.title || '', players: list });
      }
    }

    if (app.state === 'idle' && app.autoEnabled) {
      autoDraw(now);
    } else if (app.state === 'idle') {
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
    try { applyCursor(Date.now()); } catch (e5) { /* a nicety */ }
    try { drawLoadingPanel(); } catch (e3) { /* never break the loop over the overlay */ }
    try { drawPreparePanel(); } catch (e4) { /* same */ }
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
    try { Render.onBuild = onRenderBuild; Render.timeParts = true; } catch (eB) { /* an older renderer */ }
    // logged, because a TV browser that resizes or hides the page in the middle of a run explains a hitch
    try {
      window.addEventListener('resize', function () { recNote('resize', { w: window.innerWidth, h: window.innerHeight, runT: Math.round(app.tMs) }); });
      document.addEventListener('visibilitychange', function () { recNote('visibility', { hidden: !!document.hidden, runT: Math.round(app.tMs) }); });
    } catch (eL) { /* a note only */ }
    var search = String(window.location.search || '');
    app.demoPending = /[?&]demo=1(&|$)/.test(search);
    app.demo = app.demoPending;
    app.debug = /[?&]debug=1(&|$)/.test(search);
    // auto mode needs the renderer's screens; ?auto=0 gives the old first screen back
    app.autoEnabled = typeof Render.drawAuto === 'function' && !/[?&]auto=0(&|$)/.test(search);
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
    var pressTypes = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click'];
    function listenPress(type) {
      // on the document, capture phase: every press on the page passes here once, the canvas included
      document.addEventListener(type, function (e) {
        if (type !== 'touchstart' && type !== 'pointerdown') { goFullscreen(); }
        try { onPress(e, type); } catch (err) { noteError(err); }
      }, true);
    }
    for (var pt = 0; pt < pressTypes.length; pt++) { listenPress(pressTypes[pt]); }
    document.addEventListener('mousemove', function (e) { try { onPointerMove(e, 'mousemove'); } catch (err) { /* ignore */ } }, true);
    document.addEventListener('pointermove', function (e) { try { onPointerMove(e, 'pointermove'); } catch (err) { /* ignore */ } }, true);
    // a pointer must look usable over the picture (the Samsung browser shows its own cursor)
    try { if (app.autoEnabled && canvas.style) { canvas.style.cursor = 'pointer'; } } catch (eC) { /* ignore */ }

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
    musicLoadPref();
    connectEvents();
    sendStatus();
    app.lastNow = Date.now();
    scheduleFrame();
  }

  RunPlayGame._app = app;                        // for debugging from the console
  RunPlayGame._onMessage = onMessage;
  RunPlayGame._audio = audio;

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot, false); }
  else { boot(); }
})();
