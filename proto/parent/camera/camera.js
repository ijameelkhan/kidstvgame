/* RunPlay camera scoring test page: camera + on-device pose detection + scoring glue.
   Modern JavaScript on purpose (recent iPhones and desktop browsers only; the TV never loads this).
   Depends on globals: RunPlayDetect (detect.js), RunPlayRecipe + RunPlayContent (/shared).
   Nothing but small JSON messages ever leaves this page, and only to the server it was loaded from. */
(function () {
  'use strict';

  const Detect = window.RunPlayDetect;
  const T = Detect.THRESHOLDS;

  // ---------- page constants ----------
  const VENDOR = new URL('./vendor/', window.location.href).href;
  const MODEL_FILE = 'pose_landmarker_lite.task';
  const params = new URLSearchParams(window.location.search);
  const MAX_PLAYERS = 3;                                     // players the game has
  const DEFAULT_NUM_POSES = 5;                               // people the model looks for: players plus bystanders to ignore
  const NUM_POSES = Math.max(1, Math.min(6, parseInt(params.get('poses'), 10) || DEFAULT_NUM_POSES));   // ?poses=3 to compare speed
  const REMOTE = params.get('from') === 'remote';            // opened by the phone's remote page for a camera-scored run
  const PENDING_KEY = 'runplay.pendingRun';                  // sessionStorage: { recipe, record, createdAt } left by the remote
  const PENDING_MAX_AGE_MS = 10 * 60 * 1000;                 // a run set up longer ago than this is dropped
  const DRY_KEY = REMOTE ? 'runplay.camera.dryRemote' : 'runplay.camera.dry';   // remembered separately: test page defaults to dry, remote to real
  const COSTUME_KEY = 'runplay.camera.costumes';
  const DEBUG_KEY = 'runplay.camera.debug';                  // skeleton lines on the full-screen camera
  const REC_OFF_KEY = 'runplay.camera.recordOff';            // "Record video" switched off by hand: holds even for a run sent with "Record this run"
  const SOUND_KEY = 'runplay.camera.sound';                  // "Record sound" switch (on unless switched off)
  const REC_KEY = 'runplay.camera.record';                   // "Record video" switch
  const Ui = window.RunPlayCameraUi;
  const REMOTE_CAMERA_WIDTH = 1280, REMOTE_CAMERA_HEIGHT = 720;   // full-screen mode asks for a wide picture: less is cropped away
  const INK = '#1F2140';
  const BADGE_SHOULDER_SHARE = 0.26;                         // badge text height as a share of the person's shoulder width...
  const BADGE_MIN_PX = 15, BADGE_MAX_PX = 34;                // ...kept between these (CSS pixels)
  const ANCHOR_SMOOTH_MS = 70;                               // badges and costumes follow with this much smoothing
  const ANCHOR_KEEP_MS = 350;                                // and are dropped when their landmarks are gone this long
  const ANCHOR_MIN_VISIBILITY = 0.55;
  const MIN_TAP_PX = 64;                                     // a person's tap target is never smaller than this
  const BOX_POINTS = [0, 7, 8, 11, 12, 13, 14, 23, 24, 25, 26, 27, 28];
  const AVATAR_ICONS = Ui.AVATAR_ICONS;                // icons and the unknown-id fallback live in ui-logic.js (tested)
  const CAMERA_WIDTH = 640, CAMERA_HEIGHT = 480, CAMERA_FPS = 30;
  const CAMERA_MAX_WIDTH = 1280, CAMERA_MAX_HEIGHT = 720;   // never ask the camera for more than 720p (the recording uses the same stream)
  // recording (on this device only; nothing is uploaded)
  const REC_MIME_TYPES_SOUND = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'];
  const REC_MIME_TYPES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const REC_BITS_PER_SECOND = 2500000;
  const REC_TIMESLICE_MS = 1000;      // the recorder hands over a chunk this often instead of holding the whole video
  const REC_MAX_MS = 6 * 60 * 1000;   // safety stop: longest run is 3 minutes
  // analysing a video file
  const FILE_STEP_S = 1 / 30;         // look at the file every this many seconds of media time
  const FILE_SEEK_TIMEOUT_MS = 4000;
  const KEY_POINTS = { nose: 0, earL: 7, earR: 8, shoulderL: 11, shoulderR: 12, hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28 };
  const WALL0 = Date.now() - performance.now();   // wall clock = WALL0 + performance.now()
  const MIN_POSE_CONFIDENCE = 0.5;
  const CLOCK_SNAP_MS = 250;          // run clock: a status more than this off our estimate replaces it outright
  const RECIPE_FRESH_MS = 8000;       // a recipe belongs to a run only if it arrived within this long of that run's countdown starting
  const STATUS_STALE_MS = 4000;       // no status for this long while "playing": stop trusting the run clock
  const EXTRA_PERSON_MS = 2500;       // no run: a new person in view this long triggers a fresh calibration
  const MOVE_FLASH_MS = 1100;         // how long a detected move stays written over a player's head
  const LOG_MAX = 14;
  const FALLBACK_COLORS = ['#FF6B6B', '#4FB7FF', '#2ED3A6'];
  const MOVE_WORD = { jump: 'JUMP', duck: 'DUCK', left: 'LEFT', right: 'RIGHT',
    // call-outs the camera shows but never judges (detect.js gives them "not scored")
    clap: 'CLAP', spin: 'SPIN', stomp: 'STOMP', star: 'STAR JUMP', freeze: 'FREEZE', tiptoe: 'TIPTOE', touch: 'TOUCH' };
  const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
  const VIEW_KEY = 'runplay.camera.view';     // 'front' (camera beside the TV, facing the players) or 'back' (camera behind the players)
  function initialView() {
    const q = (params.get('view') || '').toLowerCase();
    if (q === 'back' || q === 'behind') { return 'back'; }
    if (q === 'side') { return 'side'; }
    if (q === 'front') { return 'front'; }
    return Ui.defaultView(initialFacing(), storedView(initialFacing()));
  }
  // the camera position chosen by hand for one camera ('user' = selfie, 'environment' = back), or ''
  function storedView(facing) { try { return window.localStorage.getItem(VIEW_KEY + '.' + facing) || ''; } catch (e) { return ''; } }

  const $ = (id) => document.getElementById(id);
  const el = {
    video: $('video'), overlay: $('overlay'), stage: $('stage'), prompt: $('prompt'), callout: $('callout'),
    chipServer: $('chip-server'), chipTv: $('chip-tv'), chipRun: $('chip-run'), chipFps: $('chip-fps'),
    viewFront: $('view-front'), viewBack: $('view-back'), viewSide: $('view-side'), viewNote: $('view-note'), framing: $('framing'), btnPick: $('btn-pick'),
    btnStart: $('btn-start'), btnCal: $('btn-calibrate'), btnSwitch: $('btn-switch'), btnFlip: $('btn-flip'), btnTest: $('btn-test'),
    rec: $('rec'), recTime: $('rec-time'), recAuto: $('rec-auto'), recText: $('rec-text'), btnRec: $('btn-rec'),
    recResult: $('rec-result'), recInfo: $('rec-info'), recHint: $('rec-hint'), btnSaveVideo: $('btn-save-video'),
    btnSaveJson: $('btn-save-json'), linkVideo: $('link-video'), linkJson: $('link-json'),
    fileInput: $('file-input'), btnFileStop: $('btn-file-stop'), btnFileCamera: $('btn-file-camera'), fileLine: $('file-line'),
    fileResult: $('file-result'), linkAnalysis: $('link-analysis'),
    dry: $('dry'), dryText: $('dry-text'), notice: $('notice'), tally: $('tally'), recipeLine: $('recipe-line'),
    testLine: $('test-line'), log: $('log'), costumes: $('costumes'),
    cam: $('cam'), rBack: $('r-back'), rFlip: $('r-flip'), rMore: $('r-more'), rRec: $('r-rec'), rPill: $('r-pill'), rPlayers: $('r-players'),
    rGo: $('r-go'), rCtl: $('r-ctl'), rPause: $('r-pause'), rStop: $('r-stop'), rResults: $('r-results'), rResultsTitle: $('r-results-title'),
    rScores: $('r-scores'), rAgain: $('r-again'), rBack2: $('r-back2'), rSaveVideo: $('r-save-video'), rRecNote: $('r-rec-note'), rSwap: $('r-swap'), rGoSome: $('r-go-some'), sFlip: $('s-flip'),
    rSheet: $('r-sheet'), sFront: $('s-front'), sBack: $('s-back'), sSide: $('s-side'), sCostumes: $('s-costumes'), sRecord: $('s-record'), sSound: $('s-sound'),
    sPractice: $('s-practice'), sAnyway: $('s-anyway'), sTimer: $('s-timer'), sLive: $('s-live'), sGuide: $('s-guide'), sSaveVideo: $('s-save-video'), sSaveJson: $('s-save-json'),
    sAdvanced: $('s-advanced'), sAdvBody: $('s-adv-body'), sDebug: $('s-debug'), sFile: $('s-file'), sInfo: $('s-info'),
    rGuide: $('r-guide'), gCard: $('r-gcard'), gPic: $('g-pic'), gTitle: $('g-title'), gText: $('g-text'), gDots: $('g-dots'), gNext: $('g-next')
  };
  function stored(key, fallback) {
    try { const v = window.localStorage.getItem(key); return v === null ? fallback : v === '1'; } catch (e) { return fallback; }
  }
  function remember(key, on) { try { window.localStorage.setItem(key, on ? '1' : '0'); } catch (e) { /* private mode */ } }
  const ctx = el.overlay.getContext('2d');

  // Which camera first: on a phone the BACK camera (the grown-up points it at the players and watches the screen);
  // on a computer the webcam. The flip button's choice is remembered.
  function initialFacing() {
    try { const f = localStorage.getItem('runplay.camera.facing'); if (f === 'user' || f === 'environment') { return f; } } catch (e) { /* ignore */ }
    return /iPhone|iPad|Android/i.test(navigator.userAgent) ? 'environment' : 'user';
  }
  const state = {
    // camera + model
    stream: null, facing: initialFacing(), deviceIds: [], deviceIndex: -1, mirrored: true, selfie: true, view: initialView(),
    landmarker: null, modelState: 'loading', modelError: '', delegate: '',
    tracker: Detect.createTracker({ maxPlayers: MAX_PLAYERS, view: initialView() }),
    chooser: null, assignLog: [], anchors: {}, tapLog: [], lastMove: null, fakePoses: null, costumes: stored(COSTUME_KEY, true), debug: stored(DEBUG_KEY, false), videoSize: '',
    flip: false, lastFrame: null, lastVideoTime: -1, lastTs: 0,
    analysis: null,       // { running, stop, result, url } while / after analysing a file
    // run
    recipe: null, recipeSource: '', recipeAt: 0, stale: false, players: [], scorer: null, mismatch: '',
    status: null, statusAt: 0, clockOffset: null, lastTMs: 0,
    serverUp: false, tvCount: 0, dryRun: stored(DRY_KEY, !REMOTE), judgesSent: 0,
    // display
    flashes: {}, cardFlash: {}, log: [], extraPeopleSince: 0,
    stats: { frames: 0, fps: 0, inferMs: 0, drawMs: 0, poses: 0, maxPoses: 0, startedAt: 0, recent: [], errors: [] }
  };

  // ---------- small helpers ----------
  function setChip(node, text, kind) { node.textContent = text; node.className = 'chip' + (kind ? ' ' + kind : ''); }
  function fmtClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function notice(html, bad) {
    el.notice.hidden = !html;
    el.notice.className = 'card' + (bad ? ' bad' : '');
    el.notice.innerHTML = html || '';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function noteError(where, e) {
    const text = where + ': ' + (e && e.message ? e.message : String(e));
    state.stats.errors.push(text);
    console.error(text);
  }
  function addLog(kind, text) {
    const rt = runClock();
    state.log.unshift({ kind, text, when: rt === null ? '' : fmtClock(rt) });
    state.log.length = Math.min(state.log.length, LOG_MAX);
    el.log.replaceChildren(...state.log.map((item) => {
      const li = document.createElement('li');
      li.className = item.kind;
      if (item.when) { const tm = document.createElement('time'); tm.textContent = item.when; li.append(tm); }
      li.append(item.text);
      return li;
    }));
  }
  function playerFor(slot) {
    const p = state.players[slot];
    const avatar = Ui.avatarId(p);
    return {
      id: p ? p.id : 'slot' + slot,
      icon: AVATAR_ICONS[avatar], avatar: avatar,
      name: p ? p.name : 'Player ' + (slot + 1),
      color: (p && typeof p.color === 'string') ? p.color : FALLBACK_COLORS[slot % FALLBACK_COLORS.length],
      real: !!p
    };
  }

  // ---------- server: same calls as parent/app.js ----------
  function post(to, msg) {
    return fetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: to, msg: msg })
    }).then((res) => {
      if (!res.ok) { throw new Error('Server answered ' + res.status); }
      return res.json();
    });
  }

  function sendJudge(result) {
    // Exactly what the "<name> got it wrong" button in parent/app.js sends.
    post('tv', { type: 'judge', playerId: result.playerId }).then((out) => {
      if (!out || !out.delivered) { throw new Error('TV is not connected'); }
      state.judgesSent++;
    }).catch((e) => addLog('info', 'Could not tell the TV about ' + result.name + ': ' + e.message));
  }

  // The camera SAW a called move being done: the TV celebrates it at once (CONTRACT.md, `cheer`).
  function sendCheer(c) {
    state.cheersSent = (state.cheersSent || 0) + 1;
    post('tv', { type: 'cheer', playerId: c.playerId, move: c.move }).catch(() => { /* a missed cheer is not worth a message */ });
  }

  function connect() {
    if (typeof EventSource === 'undefined') { setChip(el.chipServer, 'No live link', 'bad'); return; }
    const es = new EventSource('/api/events?role=parent');
    es.onopen = () => { state.serverUp = true; renderChips(); };
    es.onerror = () => { state.serverUp = false; state.tvCount = 0; renderChips(); };   // the browser reconnects by itself
    es.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') { return; }
      state.serverUp = true;
      if (msg.type === 'presence') { state.tvCount = Number(msg.tv) || 0; }
      else if (msg.type === 'status') { onStatus(msg); }
      else if (msg.type === 'runinfo' && msg.recipe) { if (msg.recId) { remote.recId = cleanId(msg.recId); } useRecipe(msg.recipe, 'the TV'); }
      renderChips();
    };
  }

  // ---------- run clock ----------
  function onStatus(msg) {
    const now = performance.now();
    const before = state.status ? state.status.state : '';
    const tMs = Number(msg.tMs) || 0;
    const restarted = (msg.state === 'ready' && before !== 'ready') || (msg.state === 'playing' && tMs + 2000 < state.lastTMs);
    state.status = msg;
    state.statusAt = now;
    state.lastTMs = tMs;
    recOnStatus(msg, before);
    // The run is starting and nobody was tapped: fall back to automatic left-to-right assignment.
    if (msg.state === 'playing' && before !== 'playing' && before !== 'paused' && state.tracker.mode() === 'manual' && state.lastFrame &&
        state.lastFrame.frame.calibration.assigned === 0) {
      beginAssignment('auto');
      addLog('info', 'Nobody was picked, so players are taken in order. Stand still for a second.');
    }
    if (restarted && state.recipe) {
      // A new run is starting. The recipe we hold is only its recipe if it arrived just now (ours, or "runinfo");
      // otherwise wait for one rather than score the new run against the old call-outs.
      if (now - state.recipeAt > RECIPE_FRESH_MS) { state.stale = true; }
      resetScorer();
    }
    if (msg.state === 'playing') {
      const offset = tMs - now;
      // Statuses arrive about once a second and a little late; keep the estimate unless it is clearly off,
      // and never let network delay push the clock backwards.
      if (state.clockOffset === null || Math.abs(offset - state.clockOffset) > CLOCK_SNAP_MS) { state.clockOffset = offset; }
      else { state.clockOffset = Math.max(state.clockOffset, offset); }
    } else {
      state.clockOffset = null;
    }
    checkRecipeMatches();
    remoteOnStatus(msg);
    renderTally();
  }

  // Current run time in ms, or null when no run is playing (idle, countdown, paused, results, or the TV went quiet).
  function runClock(at) {
    if (state.clockOffset === null || !state.status || state.status.state !== 'playing') { return null; }
    const now = at === undefined ? performance.now() : at;
    if (now - state.statusAt > STATUS_STALE_MS) { return null; }
    return now + state.clockOffset;
  }

  // ---------- recipe ----------
  function useRecipe(recipe, source, keepTags) {
    if (!recipe || !Array.isArray(recipe.events) || !Array.isArray(recipe.players)) { return; }
    if (state.recipe && recipe.id && state.recipe.id === recipe.id && source === 'the TV') {
      // The TV confirming the run we already hold (we sent it, or it is being replayed): keep the players as they are.
      state.recipeAt = performance.now();
      state.stale = false;
      checkRecipeMatches();
      renderTally();
      return;
    }
    state.recipe = recipe;
    state.recipeSource = source;
    state.recipeAt = performance.now();
    state.stale = false;
    state.players = Detect.cameraPlayers(recipe);
    resetScorer();
    checkRecipeMatches();
    const scored = recipe.events.filter((e) => e.type === 'move').length;
    addLog('info', 'Run "' + (recipe.title || recipe.id || '') + '" from ' + source + ': ' + scored + ' move call-outs to score, ' +
      state.players.length + ' player' + (state.players.length === 1 ? '' : 's') + ' to watch.');
    // Who is who: keep an automatic calibration that already has the right number of players; otherwise ask the
    // parent to tap them (falls back to automatic when the run starts and nobody was tapped).
    const tagged = keepTags && state.tracker.mode() === 'manual' && state.lastFrame && state.lastFrame.frame.calibration.assigned > 0;
    const keep = tagged || (state.tracker.playerCount() === state.players.length && state.tracker.isCalibrated());
    if (!keep) { beginAssignment('manual'); }
    renderTally();
  }
  function resetScorer() {
    state.scorer = state.recipe ? Detect.createScorer(state.recipe, { sideView: state.view === 'side' }) : null;
    const rt = runClock();
    if (state.scorer && rt !== null) { state.scorer.skipTo(rt); }      // joined part-way: no verdicts for call-outs already gone
    state.judgesSent = 0;
  }
  function checkRecipeMatches() {
    // A run started from the ordinary phone page reaches us only if the TV sends "runinfo".
    const st = state.status, r = state.recipe;
    state.mismatch = '';
    if (!st || (st.state !== 'ready' && st.state !== 'playing' && st.state !== 'paused')) { return; }
    if (state.stale) { state.mismatch = 'A new run started on the TV and this page was not told its recipe, so it cannot score it.'; return; }
    if (!r) { state.mismatch = 'A run is playing on the TV but this page does not have its recipe, so it cannot score it.'; return; }
    const ids = (st.scores || []).map((s) => s.id).join(',');
    const mine = r.players.map((p) => p.id).join(',');
    if ((st.durationMs && st.durationMs !== r.durationMs) || (ids && ids !== mine) || (st.title && r.title && st.title !== r.title)) {
      state.mismatch = 'The run on the TV is not the one this page knows about, so scoring is off for it.';
    }
  }
  function scoringLive() { return !!state.scorer && !state.mismatch && runClock() !== null; }

  function familyPlayers() {
    // Same people as the ordinary phone page when it has been used in this browser at this address; otherwise the defaults.
    let family = null, last = null;
    try { family = JSON.parse(window.localStorage.getItem('runplay.family')); last = JSON.parse(window.localStorage.getItem('runplay.lastSettings')); } catch (e) { /* ignore */ }
    let players = null;
    if (Array.isArray(family) && family.length) {
      const ids = (last && Array.isArray(last.playerIds)) ? last.playerIds : family.slice(0, 3).map((p) => p.id);
      players = ids.map((id) => family.find((p) => p && p.id === id)).filter(Boolean).slice(0, 3);
    }
    if (!players || !players.length) { players = window.RunPlayRecipe.defaultSettings().players; }
    return { players: JSON.parse(JSON.stringify(players)), env: (last && last.env) || 'school' };
  }

  function startTestRun() {
    if (state.status && (state.status.state === 'playing' || state.status.state === 'paused') &&
        !window.confirm('A run is playing on the TV. Replace it with a 1-minute test run?')) { return; }
    const fam = familyPlayers();
    fam.players.forEach((p) => { p.lessons = []; });           // no lessons = move call-outs only, which is what the camera can score
    let recipe;
    try {
      recipe = window.RunPlayRecipe.build({ env: fam.env, minutes: 1, moves: ['jump', 'duck', 'dodge', 'no-actions'], seed: Date.now() % 1000000, players: fam.players });
    } catch (e) { el.testLine.textContent = 'Could not build the run: ' + e.message; return; }
    el.btnTest.disabled = true;
    post('tv', { type: 'run', recipe: recipe }).then((out) => {
      if (!out || !out.delivered) { throw new Error('TV is not connected — open the TV page first'); }
      useRecipe(recipe, 'this device');
      el.testLine.textContent = 'Sent. Stand where the camera can see everyone.';
    }).catch((e) => { el.testLine.textContent = e.message || 'Could not reach the server.'; })
      .finally(() => { el.btnTest.disabled = false; });
  }

  // ---------- camera ----------
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const secure = 'https://' + window.location.hostname + '/parent/camera/';
      notice('This browser only allows the camera on a secure (https) page. Open <a href="' + esc(secure) + '">' + esc(secure) +
        '</a> instead, accept the certificate warning, then allow the camera.', true);
      setChip(el.chipFps, 'Camera blocked', 'bad');
      return;
    }
    stopCamera();
    const video = { width: { ideal: REMOTE ? REMOTE_CAMERA_WIDTH : CAMERA_WIDTH, max: CAMERA_MAX_WIDTH },
      height: { ideal: REMOTE ? REMOTE_CAMERA_HEIGHT : CAMERA_HEIGHT, max: CAMERA_MAX_HEIGHT }, frameRate: { ideal: CAMERA_FPS } };
    if (state.deviceIndex >= 0 && state.deviceIds[state.deviceIndex]) { video.deviceId = { exact: state.deviceIds[state.deviceIndex] }; }
    else { video.facingMode = state.facing; }
    // The room's sound for the saved video (Pip's voice from the TV, the music, the children): asked for together
    // with the camera, and only when a video is wanted. Refused or missing: the camera alone, and the video is silent.
    const wantMic = wantsVideo() && wantsSound();
    state.mic = null; state.micProblem = '';
    try {
      if (wantMic) {
        try { state.stream = await navigator.mediaDevices.getUserMedia({ video: video, audio: MIC_CONSTRAINTS }); }
        catch (e1) { state.micProblem = micWhy(e1); state.stream = await navigator.mediaDevices.getUserMedia({ video: video, audio: false }); }
      } else { state.stream = await navigator.mediaDevices.getUserMedia({ video: video, audio: false }); }
      const mics = state.stream.getAudioTracks();
      if (mics.length) { state.mic = new MediaStream(mics); } else if (wantMic && !state.micProblem) { state.micProblem = 'no microphone was given'; }
      el.video.muted = true;
    } catch (e) {
      el.btnStart.hidden = false;
      setChip(el.chipFps, 'Camera off', 'bad');
      notice(e && e.name === 'NotAllowedError'
        ? 'The camera is not allowed. Allow it for this page (Safari: the “aA” button in the address bar → Website Settings → Camera), then tap “Turn on the camera”.'
        : 'Could not open the camera: ' + esc(e && e.message ? e.message : e), true);
      return;
    }
    el.btnStart.hidden = true;
    notice('');
    const track = state.stream.getVideoTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    // Mirror the PREVIEW for a selfie-style camera so it feels like a mirror. Detection always uses the raw frame.
    state.selfie = settings.facingMode ? settings.facingMode === 'user' : state.facing === 'user';
    // back camera: the parent is filming from behind the players; selfie camera: propped up in front of them
    // (unless a position was chosen by hand for this camera, or given in the address)
    if (!params.get('view')) {
      const facingNow = state.selfie ? 'user' : 'environment', v = Ui.defaultView(facingNow, storedView(facingNow));
      if (v !== state.view) { state.view = v; logAssign('camera position set for this camera', { camera: facingNow, view: v, chosenByHand: !!storedView(facingNow) }); }
    }
    applyView();
    el.video.srcObject = state.stream;
    try { await el.video.play(); } catch (e) { el.btnStart.hidden = false; }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      state.deviceIds = all.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => d.deviceId);
    } catch (e) { state.deviceIds = []; }
    keepAwake();
    if (remote.on && remote.phase === 'setup') { beginAssignment('manual'); } else { startCalibration(); }   // from the remote: the parent tags the players
    scheduleFrame();
  }
  function stopCamera() {
    if (rec.recorder) { stopRecording('the camera was switched'); }
    if (state.stream) { state.stream.getTracks().forEach((t) => t.stop()); }
    if (state.mic) { state.mic.getTracks().forEach((t) => t.stop()); }
    state.stream = null; state.mic = null;
  }
  const MIC_CONSTRAINTS = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };
  function micWhy(e) { return e && e.name === 'NotAllowedError' ? 'the microphone was not allowed' : 'no microphone (' + (e && e.name ? e.name : 'error') + ')'; }
  function wantsSound() { return stored(SOUND_KEY, true); }
  // the sound switch (or the video switch) was turned on after the camera had started: ask for the microphone alone
  async function ensureMic() {
    if (state.mic || !state.stream || !wantsVideo() || !wantsSound()) { return; }
    try { state.mic = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS, video: false }); state.micProblem = ''; }
    catch (e) { state.micProblem = micWhy(e); }
  }
  function switchCamera() {
    const isPhone = /iPhone|iPad|Android/i.test(navigator.userAgent);
    if (!isPhone && state.deviceIds.length > 1) { state.deviceIndex = (state.deviceIndex + 1) % state.deviceIds.length; }
    else {
      state.deviceIndex = -1; state.facing = state.facing === 'user' ? 'environment' : 'user';
      try { localStorage.setItem('runplay.camera.facing', state.facing); } catch (e) { /* ignore */ }
    }
    startCamera();
  }
  let wakeLock = null;
  async function keepAwake() {
    try { if (navigator.wakeLock && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } }
    catch (e) { /* a nicety */ }
  }

  // ---------- model ----------
  async function loadModel() {
    let vision;
    try {
      vision = await import(VENDOR + 'vision_bundle.js');
    } catch (e) {
      state.modelState = 'missing';
      notice('The pose library is not in <code>proto/parent/camera/vendor/</code> yet. On the Mac run <code>bash proto/parent/camera/fetch-vendor.sh</code> once, then reload this page.', true);
      return;
    }
    try {
      const simd = await vision.FilesetResolver.isSimdSupported();
      const name = simd ? 'vision_wasm_internal' : 'vision_wasm_nosimd_internal';
      // The prototype server serves .wasm as application/octet-stream, which browsers refuse to stream-compile.
      // Fetch it ourselves and hand the library a blob with the right type instead.
      const res = await fetch(VENDOR + 'wasm/' + name + '.wasm');
      if (!res.ok) { throw new Error('vendor/wasm/' + name + '.wasm: ' + res.status); }
      const wasmUrl = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: 'application/wasm' }));
      const fileset = { wasmLoaderPath: VENDOR + 'wasm/' + name + '.js', wasmBinaryPath: wasmUrl };
      const make = (delegate) => vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: VENDOR + MODEL_FILE, delegate: delegate },
        runningMode: 'VIDEO',
        numPoses: NUM_POSES,
        minPoseDetectionConfidence: MIN_POSE_CONFIDENCE,
        minPosePresenceConfidence: MIN_POSE_CONFIDENCE,
        minTrackingConfidence: MIN_POSE_CONFIDENCE
      });
      const wanted = params.get('delegate') === 'cpu' ? 'CPU' : 'GPU';
      try { state.landmarker = await make(wanted); state.delegate = wanted; }
      catch (e) {
        if (wanted === 'CPU') { throw e; }
        state.landmarker = await make('CPU'); state.delegate = 'CPU';
      }
      state.modelState = 'ready';
    } catch (e) {
      state.modelState = 'error';
      state.modelError = e && e.message ? e.message : String(e);
      noteError('Pose model', e);
      notice('The pose model did not start: ' + esc(state.modelError) + '. Try adding <code>?delegate=cpu</code> to the address.', true);
    }
  }

  // ---------- recording (raw camera stream, kept on this device) ----------
  const rec = {
    supported: typeof window.MediaRecorder === 'function',
    mime: '', recorder: null, chunks: [], bytes: 0, startedPerf: 0, startedWall: 0, startedBy: '', recId: '',
    log: null,            // { statuses, detections, verdicts } while recording
    last: null,           // finished recording: { videoFile, videoUrl, jsonFile, jsonUrl }
    autoOn: false, suppress: false, stopReason: '', maxTimer: 0, error: ''
  };
  if (rec.supported) {
    rec.mime = REC_MIME_TYPES.find((m) => { try { return window.MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
  }

  // Is the video of this run wanted? "Record this run" on the remote switches it on for that run; the switch in ⋯
  // can still turn it off (remembered), and switches it on for runs that did not ask.
  function wantsVideo() {
    const run = (typeof remote !== 'undefined') ? (remote.pending || remote.last) : null;
    if (run && run.record === true) { return !stored(REC_OFF_KEY, false); }
    return rec.autoOn;
  }
  // one line for the results card and the details file when a wanted video did not happen
  function videoNote() {
    const wanted = !!rec.requested || wantsVideo();
    let why = '';
    if (wanted && !rec.last && !rec.recorder) { why = !rec.supported ? 'this browser cannot record video (no MediaRecorder)' : (rec.error || (rec.requested ? 'the recording was empty' : 'the run never started here')); }
    const soundWanted = wanted && wantsSound();
    const soundProblem = (soundWanted && !rec.sound && (rec.last || rec.recorder)) ? (state.micProblem || 'no microphone was open when the recording started') : '';
    return { wanted: wanted, recorded: !!rec.last, bytes: rec.last ? rec.last.videoFile.size : rec.bytes, mime: (rec.last && rec.last.sidecar.videoMimeType) || rec.mime, upright: rec.upright !== false,
      overlays: !!rec.overlays, paintMsPerFrame: Math.round(paint.ms * 100) / 100,
      audio: { wanted: soundWanted, recorded: !!rec.sound, problem: soundProblem },
      keptOnThisDeviceOnly: true, problem: why };
  }
  function stamp(d) {
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  function cleanId(s) { return String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60); }
  function statusEntry(msg, wallMs, extra) {
    return Object.assign({ wallMs: wallMs, state: msg.state, tMs: Number(msg.tMs) || 0, eventIndex: msg.eventIndex, recId: msg.recId || null }, extra || {});
  }

  function startRecording(by) {
    if (rec.recorder || !rec.supported) { return; }
    if (!state.stream) { rec.error = 'Turn the camera on first.'; renderRec(); return; }
    let recorder;
    try {
      const opts = { videoBitsPerSecond: REC_BITS_PER_SECOND };
      if (rec.mime) { opts.mimeType = rec.mime; }
      // The camera stream itself: no skeleton, not mirrored. When the frame arrives on its side (screen locked upright)
      // the upright copy made for the detector is recorded instead, so the saved video plays the right way up.
      // What is saved is what the parent saw: the picture (the right way up, mirrored when the preview is) with the
      // name tags, costumes, cheers, the call-out and the stars painted on, plus the room's sound. Where a canvas cannot
      // be recorded, the plain camera stream is saved instead.
      rec.turned = geo.ft; rec.upright = true; rec.overlays = false; rec.sound = false;
      let source = state.stream ? new MediaStream(state.stream.getVideoTracks()) : null;
      const c = paintCanvas();
      if (c && c.captureStream) { source = c.captureStream(CAMERA_FPS); rec.overlays = true; paintRecording(performance.now(), true); }
      else if (geo.ft) { rec.upright = false; }
      const mic = (wantsSound() && state.mic) ? state.mic.getAudioTracks().filter((t) => t.readyState === 'live') : [];
      if (mic.length) { source = new MediaStream(source.getVideoTracks().concat([mic[0]])); rec.sound = true; }
      // with sound: an mp4 with AAC where the browser has one
      const mimes = rec.sound ? REC_MIME_TYPES_SOUND.concat(REC_MIME_TYPES) : REC_MIME_TYPES;
      const mime = mimes.find((m) => { try { return window.MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
      if (mime) { opts.mimeType = mime; } else { delete opts.mimeType; }
      if (rec.sound) { opts.audioBitsPerSecond = 96000; }
      recorder = new window.MediaRecorder(source, opts);
    } catch (e) { rec.error = 'Could not start recording: ' + (e && e.message ? e.message : e); noteError('Recording', e); renderRec(); return; }
    rec.recorder = recorder; rec.chunks = []; rec.bytes = 0; rec.error = ''; rec.stopReason = '';
    rec.startedBy = by; rec.recId = cleanId(state.status && state.status.recId);
    rec.startedPerf = performance.now(); rec.startedWall = Date.now();
    rec.log = { statuses: [], detections: [], verdicts: [], assignments: state.assignLog.slice(-40).map((a) => Object.assign({ beforeRecording: true }, a)) };
    // the last status we already had, so even a short recording has one clock reference
    if (state.status) { rec.log.statuses.push(statusEntry(state.status, Math.round(WALL0 + state.statusAt), { receivedBeforeRecording: true })); }
    recorder.onstart = () => { rec.startedWall = Date.now(); rec.startedPerf = performance.now(); };
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) { rec.chunks.push(e.data); rec.bytes += e.data.size; } };
    recorder.onerror = (e) => { rec.error = 'Recording stopped: ' + ((e.error && e.error.message) || 'recorder error'); };
    recorder.onstop = () => finishRecording(recorder);
    recorder.start(REC_TIMESLICE_MS);
    rec.maxTimer = window.setTimeout(() => stopRecording('it reached the ' + Math.round(REC_MAX_MS / 60000) + '-minute limit', true), REC_MAX_MS);
    clearLastRecording();
    renderRec();
  }

  function stopRecording(reason, byHand) {
    if (!rec.recorder) { return; }
    rec.stopReason = reason || '';
    if (byHand) { rec.suppress = true; }          // do not start again by itself during the same run
    window.clearTimeout(rec.maxTimer);
    try { if (rec.recorder.state !== 'inactive') { rec.recorder.stop(); } } catch (e) { noteError('Recording', e); finishRecording(rec.recorder); }
  }

  function finishRecording(recorder) {
    if (rec.recorder !== recorder) { return; }
    const stoppedWall = Date.now();
    const type = (recorder.mimeType || rec.mime || 'video/webm').split(';')[0];
    const ext = type.indexOf('mp4') !== -1 ? 'mp4' : 'webm';
    const id = rec.recId || stamp(new Date(rec.startedWall));
    const videoFile = new File(rec.chunks, 'runplay-' + id + '.' + ext, { type: type });
    const settings = (state.stream && state.stream.getVideoTracks()[0] && state.stream.getVideoTracks()[0].getSettings()) || {};
    const sidecar = {
      kind: 'runplay-camera-log', v: 1,
      recId: rec.recId || null, id: id,
      videoFile: videoFile.name, videoMimeType: recorder.mimeType || type, videoBytes: videoFile.size,
      recordingStartedAtMs: rec.startedWall,          // wall clock (Date.now()) of the first video frame, as near as the browser tells us
      recordingStoppedAtMs: stoppedWall,
      durationMs: stoppedWall - rec.startedWall,
      startedBy: rec.startedBy, stopReason: rec.stopReason,
      video: { width: rec.turned && rec.upright !== false ? geo.picW : (settings.width || el.video.videoWidth), height: rec.turned && rec.upright !== false ? geo.picH : (settings.height || el.video.videoHeight), frameRate: settings.frameRate || null,
        facingMode: settings.facingMode || state.facing, bitsPerSecond: REC_BITS_PER_SECOND,
        frameTurnedBack: rec.turned || 0, savedUpright: rec.upright !== false,
        note: (rec.turned ? (rec.upright !== false ? 'The phone\'s screen was locked upright: frames were turned ' + rec.turned + '° back before saving. ' : 'The phone\'s screen was locked upright and this browser could not record the turned copy: THIS VIDEO IS ON ITS SIDE. ') : '') +
          (rec.overlays ? 'The picture as shown on the phone' + (state.mirrored ? ' (mirrored)' : '') + ', with name tags, cheers, the call-out and stars painted on. ' : 'Raw camera frames: not mirrored, no skeleton or tags. ') + (rec.sound ? 'With the room\'s sound.' : 'No sound.') + (state.view === 'side' ? '' : ' Player-left is towards ' + (state.view === 'back' ? 'smaller' : 'larger') + ' x.') },
      recipe: state.recipe ? { id: state.recipe.id, title: state.recipe.title, durationMs: state.recipe.durationMs, source: state.recipeSource } : null,
      players: state.players.map((p, i) => ({ slot: i, id: p.id, name: p.name })),
      cameraPosition: ({ back: 'behind players', side: 'at the side', front: 'in front of players' })[state.view],
      assignmentMode: state.tracker.mode(),
      assignments: rec.log.assignments,           // who was picked as which player, losses, re-acquisitions, "unsure" periods, taps
      dryRun: state.dryRun, scoringNote: state.mismatch || '',
      clockNote: 'wallMs values are Date.now() on this device. statuses[] pairs the TV run clock (tMs) with the wall time each status ARRIVED here. runMs = this page\'s estimate of the TV run clock.',
      statuses: rec.log.statuses, detections: rec.log.detections, verdicts: rec.log.verdicts,
      detector: { library: '@mediapipe/tasks-vision 0.10.21', model: MODEL_FILE, delegate: state.delegate, numPoses: NUM_POSES,
        fpsAtStop: Math.round(state.stats.fps * 10) / 10, inferMsAtStop: Math.round(state.stats.inferMs * 10) / 10 },
      thresholds: Object.assign({}, T),
      userAgent: navigator.userAgent
    };
    const jsonFile = new File([JSON.stringify(sidecar, null, 1)], 'runplay-' + id + '-camera.json', { type: 'application/json' });
    rec.last = { videoFile: videoFile, videoUrl: URL.createObjectURL(videoFile), jsonFile: jsonFile, jsonUrl: URL.createObjectURL(jsonFile),
      durationMs: sidecar.durationMs, sidecar: sidecar };
    rec.recorder = null; rec.chunks = []; rec.log = null;
    renderRec();
  }

  function clearLastRecording() {
    if (!rec.last) { return; }
    URL.revokeObjectURL(rec.last.videoUrl); URL.revokeObjectURL(rec.last.jsonUrl);
    rec.last = null;
  }

  // TV status drives run recordings: start at the countdown, stop when the run is over.
  function recOnStatus(msg, before) {
    if (rec.log) { rec.log.statuses.push(statusEntry(msg, Date.now())); }
    if (rec.recorder && msg.recId && !rec.recId) { rec.recId = cleanId(msg.recId); }
    const running = msg.state === 'ready' || msg.state === 'playing' || msg.state === 'paused';
    if (!running) { rec.suppress = false; }
    if (wantsVideo() && !rec.recorder && running && !rec.suppress) {
      rec.requested = true;
      startRecording('run');
      if (!rec.recorder && !rec.error) { rec.error = rec.supported ? 'Could not start recording.' : 'This browser cannot record video.'; }
    } else if (rec.recorder && rec.startedBy === 'run' && !running) {
      stopRecording('the run ended (' + msg.state + ')');
    }
  }

  async function saveFile(file, url) {
    // iPhone: the share sheet (Save to Files, AirDrop). Elsewhere, or if sharing files is not offered: a plain download.
    const handheld = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    try {
      if (handheld && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return; }
    } catch (e) { if (e && e.name === 'AbortError') { return; } }
    const a = document.createElement('a');
    a.href = url; a.download = file.name;
    document.body.append(a); a.click(); a.remove();
  }

  function renderRec() {
    const on = !!rec.recorder;
    el.rec.hidden = !on;
    if (on) { el.recTime.textContent = fmtClock(performance.now() - rec.startedPerf); }
    el.btnRec.textContent = on ? 'Stop recording' : 'Record now';
    el.btnRec.className = on ? 'recording' : '';
    el.btnRec.disabled = !rec.supported;
    el.recAuto.disabled = !rec.supported;
    if (!rec.supported) {
      el.recText.textContent = 'not available';
      el.recHint.textContent = 'This browser cannot record video (no MediaRecorder). On an iPhone, update iOS or use Safari.';
      return;
    }
    el.recText.textContent = rec.autoOn ? 'ON — starts with the next run’s countdown and stops when the run ends' : 'off (switch on to record every run)';
    el.recResult.hidden = !rec.last;
    if (rec.last) {
      el.recInfo.textContent = rec.last.videoFile.name + ' — ' + fmtClock(rec.last.durationMs) + ', ' + (rec.last.videoFile.size / 1e6).toFixed(1) +
        ' MB. It is only in this page until you save it; reloading or starting another recording throws it away.';
      el.linkVideo.href = rec.last.videoUrl; el.linkVideo.download = rec.last.videoFile.name;
      el.linkJson.href = rec.last.jsonUrl; el.linkJson.download = rec.last.jsonFile.name;
    }
    el.recHint.textContent = rec.error || (on
      ? 'Recording the plain camera picture' + (rec.startedBy === 'run' ? ' for this run' : '') + ' (' + (rec.bytes / 1e6).toFixed(1) + ' MB so far). Nothing is uploaded.'
      : 'Records the plain camera picture (no skeleton) on this device. Nothing is uploaded: when it stops, you choose where to save it.');
  }

  // ---------- analyse a video file (tuning tool; the file never leaves this device) ----------
  function round(v, d) { const k = Math.pow(10, d); return Math.round(v * k) / k; }
  function keyPoints(lm) {
    const out = {};
    for (const name in KEY_POINTS) {
      const p = lm[KEY_POINTS[name]];
      out[name] = p ? [round(p.x, 4), round(p.y, 4), round(p.visibility ?? 1, 2)] : null;       // [x, y, visibility], raw frame, y down
    }
    return out;
  }
  function seekTo(video, t) {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => { video.removeEventListener('seeked', done); reject(new Error('seek timed out at ' + t.toFixed(2) + ' s')); }, FILE_SEEK_TIMEOUT_MS);
      function done() { window.clearTimeout(timer); video.removeEventListener('seeked', done); resolve(); }
      video.addEventListener('seeked', done);
      video.currentTime = t;
    });
  }

  async function analyseFile(file, options) {
    options = options || {};
    if (state.analysis && state.analysis.running) { return null; }
    if (!state.landmarker) { el.fileLine.textContent = 'The pose model is not ready yet.'; return null; }
    stopCamera();
    if (state.analysis && state.analysis.url) { URL.revokeObjectURL(state.analysis.url); }
    const job = { running: true, stop: false, result: null, url: '' };
    state.analysis = job;
    el.btnFileStop.hidden = false; el.btnFileCamera.hidden = true; el.fileResult.hidden = true;
    const v = el.video;
    const src = URL.createObjectURL(file);
    v.srcObject = null; v.src = src; v.muted = true;
    state.selfie = false; applyView();                          // a file is never mirrored
    try {
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('this browser cannot play that file')); });
      v.pause();
      let duration = v.duration;
      if (!isFinite(duration)) {                                // recordings straight from MediaRecorder may not know their length
        await seekTo(v, 1e7).catch(() => {}); duration = v.duration; await seekTo(v, 0).catch(() => {});
      }
      if (!isFinite(duration) || duration <= 0) { throw new Error('could not read the length of the video'); }
      const step = options.stepS || FILE_STEP_S;
      // A fresh tracker so a file run never inherits the live camera's players.
      state.tracker = Detect.createTracker(trackerOptions());
      state.tracker.setFlipOrder(state.flip);
      state.tracker.startCalibration(options.expected || 0);
      state.flashes = {};
      const tsBase = Math.max(performance.now(), state.lastTs) + 1000;     // the model needs ever-increasing timestamps
      const frames = [], detections = [], calibration = [], trackerEvents = [];
      let lastCal = '', lastCount = -1;
      const started = performance.now();
      for (let t = 0; t < duration && !job.stop; t += step) {
        await seekTo(v, t);
        const tMs = Math.round(t * 1000);
        const res = state.landmarker.detectForVideo(v, tsBase + tMs); state.lastTs = tsBase + tMs;
        const poses = (res && res.landmarks) || [];
        state.tracker.setAspect(v.videoWidth / v.videoHeight);
        const frame = state.tracker.update(tMs, poses);
        for (const e of frame.events) { trackerEvents.push(e); }
        state.lastFrame = { poses: poses, frame: frame, at: tMs };
        for (const d of frame.detections) {
          state.flashes[d.slot] = { move: d.move, until: tMs + MOVE_FLASH_MS };
          if (d.cancels) { const prev = detections.slice().reverse().find((x) => x.slot === d.slot && x.move === d.cancels && !x.cancelled); if (prev) { prev.cancelled = true; } }
          detections.push({ tMs: tMs, slot: d.slot, move: d.move, strength: d.strength, cancels: d.cancels || null, unsure: !!d.unsure });
          addLog('info', (tMs / 1000).toFixed(2) + ' s — ' + playerFor(d.slot).name + ': ' + MOVE_WORD[d.move].toLowerCase());
        }
        const cal = frame.calibration.state + '/' + state.tracker.playerCount();
        if (cal !== lastCal) { calibration.push({ tMs: tMs, state: frame.calibration.state, players: state.tracker.playerCount(), seen: frame.calibration.seen }); lastCal = cal; }
        frames.push({
          tMs: tMs, poses: poses.length, valid: frame.validPoses, calibration: frame.calibration.state,
          tracks: frame.tracks.map((k) => ({ id: k.id, pose: k.poseIndex, slot: k.slot })),
          people: frame.people.map((p) => ({ slot: p.slot, state: p.state, pose: p.poseIndex, visible: p.visible, body: p.body || null, framing: p.framing || null,
            metrics: p.metrics ? Object.fromEntries(Object.entries(p.metrics).map(([k, val]) => [k, typeof val === 'number' ? round(val, 3) : val])) : null })),
          points: poses.map(keyPoints)
        });
        state.stats.poses = poses.length;
        resizeOverlay(); draw(tMs); renderPrompt(frame);
        if (frames.length % 15 === 0) {
          el.fileLine.textContent = 'Analysing ' + file.name + ': ' + t.toFixed(1) + ' of ' + duration.toFixed(1) + ' s (' + detections.length + ' moves so far)';
          await new Promise((r) => window.setTimeout(r, 0));     // let the page draw
        }
        lastCount = poses.length;
      }
      job.result = {
        kind: 'runplay-camera-analysis', v: 1, file: file.name, fileBytes: file.size, durationS: round(duration, 3), stepS: round(step, 4),
        video: { width: v.videoWidth, height: v.videoHeight }, cameraPosition: state.view, stoppedEarly: job.stop,
        tookMs: Math.round(performance.now() - started),
        detector: { library: '@mediapipe/tasks-vision 0.10.21', model: MODEL_FILE, delegate: state.delegate, numPoses: NUM_POSES },
        thresholds: Object.assign({}, T),
        pointsNote: 'points[pose][name] = [x, y, visibility] in the raw frame (0..1, y down). Names: ' + Object.keys(KEY_POINTS).join(', '),
        calibration: calibration, trackerEvents: trackerEvents, detections: detections, frames: frames
      };
      job.url = URL.createObjectURL(new Blob([JSON.stringify(job.result)], { type: 'application/json' }));
      el.linkAnalysis.href = job.url; el.linkAnalysis.download = file.name.replace(/\.[^.]+$/, '') + '-analysis.json';
      el.fileResult.hidden = false;
      el.fileLine.textContent = 'Done: ' + file.name + ', ' + frames.length + ' frames in ' + (job.result.tookMs / 1000).toFixed(1) + ' s, ' + detections.length + ' moves.';
    } catch (e) {
      el.fileLine.textContent = 'Could not analyse the file: ' + (e && e.message ? e.message : e);
      noteError('File analysis', e);
    }
    job.running = false;
    el.btnFileStop.hidden = true; el.btnFileCamera.hidden = false;
    return job.result;
  }

  function backToCamera() {
    if (state.analysis && state.analysis.running) { return; }
    el.btnFileCamera.hidden = true;
    el.video.removeAttribute('src'); el.video.load();
    state.tracker = Detect.createTracker(trackerOptions());
    startCamera();
  }

  // ---------- camera position ----------
  function trackerOptions() { return { view: state.view, maxPlayers: MAX_PLAYERS }; }

  function applyView() {
    const v = state.view;
    // In front: mirror a selfie camera so it feels like a mirror. Behind or at the side: never mirror — it should
    // look like standing where the camera stands.
    state.mirrored = state.selfie && v === 'front';
    el.video.classList.toggle('mirrored', state.mirrored);
    el.viewFront.setAttribute('aria-pressed', String(v === 'front'));
    el.viewBack.setAttribute('aria-pressed', String(v === 'back'));
    el.viewSide.setAttribute('aria-pressed', String(v === 'side'));
    el.viewNote.textContent = v === 'back'
      ? 'Camera behind the players, looking at their backs and the TV. Left and right are swapped to match. Backs are harder for the model: expect more misses.'
      : (v === 'side'
        ? 'Camera at the side. Jump and duck are scored; left and right are NOT (they cannot be seen from the side). Player 1 is the one nearest the camera. With more than one player they may hide each other.'
        : 'Camera beside or under the TV, looking at the players’ faces.');
    state.tracker.setView(v);
    trace.op(performance.now(), { op: 'view', view: v });
  }
  function setView(view) {
    if (state.view === view) { return; }
    state.view = view;
    try { window.localStorage.setItem(VIEW_KEY + '.' + (state.selfie ? 'user' : 'environment'), view); } catch (e) { /* private mode */ }
    applyView();
    resetScorer();
    beginAssignment(remote.on && remote.phase === 'setup' ? 'manual' : 'auto');
    addLog('info', 'Camera position: ' + ({ back: 'behind the players', side: 'at the side', front: 'in front of the players' })[view] + '. Stand still to calibrate again.');
  }

  // ---------- who is who ----------
  // Two ways to say which person is which player:
  //   'auto'   everyone stands still for about a second and players are handed out in order (left to right, or nearest first from the side);
  //   'manual' the parent taps each player in the picture; everyone else is a bystander and is ignored.
  function expectedCount() { return state.players.length; }
  function logAssign(what, extra) {
    const entry = Object.assign({ wallMs: Date.now(), runMs: runClock() === null ? null : Math.round(runClock()), what: what }, extra || {});
    state.assignLog.push(entry);
    if (state.assignLog.length > 400) { state.assignLog.shift(); }
    if (rec.log) { rec.log.assignments.push(entry); }
  }
  function beginAssignment(how) {
    closeChooser();
    state.flashes = {};
    state.tracker.setFlipOrder(state.flip);
    if (how === 'manual') { state.tracker.startManual(expectedCount() || MAX_PLAYERS); }
    else { state.tracker.startCalibration(expectedCount()); }
    trace.op(performance.now(), how === 'manual' ? { op: 'manual', n: expectedCount() || MAX_PLAYERS } : { op: 'auto', n: expectedCount() });
    logAssign(how === 'manual' ? 'pick players by hand' : 'automatic assignment started', { players: expectedCount() });
  }
  function startCalibration() { beginAssignment('auto'); }

  // Box around a person in raw frame coordinates (0..1), from the landmarks the model is fairly sure of.
  function boxOf(lm) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0, n = 0;
    for (const i of BOX_POINTS) {
      const p = lm[i];
      if (!p || (p.visibility ?? 1) < 0.3) { continue; }
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); n++;
    }
    if (n < 2) { return null; }
    const padX = (x1 - x0) * 0.15 + 0.01, padY = (y1 - y0) * 0.12 + 0.01;
    return { x0: Math.max(0, x0 - padX), y0: Math.max(0, y0 - padY * 2.2), x1: Math.min(1, x1 + padX), y1: Math.min(1, y1 + padY) };
  }
  // The same box on the page (CSS pixels inside the stage), mirrored like the preview and never smaller than a fingertip.
  function cssBox(box) {
    return Ui.boxOnOverlay(box, el.overlay.clientWidth, el.overlay.clientHeight, state.mirrored, MIN_TAP_PX);
  }
  // Everyone the tracker is following in the latest frame, with their box and (if any) player slot.
  function peopleOnScreen() {
    const lf = state.lastFrame;
    if (!lf) { return []; }
    const out = [];
    for (const tr of lf.frame.tracks) {
      const lm = lf.poses[tr.poseIndex];
      const box = lm && boxOf(lm);
      if (!box) { continue; }
      // while automatic calibration is still collecting, "slot" is the place they would get
      const cal = lf.frame.people.find((p) => p.poseIndex === tr.poseIndex);
      out.push({ trackId: tr.id, poseIndex: tr.poseIndex, slot: tr.slot, person: cal || null, box: box, css: cssBox(box), lm: lm, framing: tr.framing });
    }
    return out;
  }

  function onStageTap(e) {
    if (e.target.closest && e.target.closest('.chooser')) { return; }
    const tap = tapPoint(e), x = tap.x, y = tap.y;
    const people = peopleOnScreen();
    // the whole of somebody's box plus a margin counts; between two people the nearer one wins
    const at = Ui.pickPerson(x, y, people.map((p) => p.css), remote.on ? TAP_PAD_PX : 0);
    state.lastTap = { wallMs: Date.now(), x: Math.round(x), y: Math.round(y), pictureX: r3(tap.px), pictureY: r3(tap.py), frameX: r3(tap.fx), frameY: r3(tap.fy),
      hit: at === -1 ? null : people[at].trackId, slot: at === -1 ? null : (people[at].slot ?? null), peopleFollowed: people.length,
      posesSeen: state.lastFrame ? state.lastFrame.poses.length : 0, via: e.type, phase: remote.phase, mirrored: state.mirrored, stageTurn: geo.turn, frameTurn: geo.ft, result: '' };
    state.tapLog.push(state.lastTap);
    if (state.tapLog.length > 40) { state.tapLog.shift(); }
    if (remote.on) { hideSwap(); }
    if (at === -1) { closeChooser(); state.lastTap.result = 'nobody there'; if (remote.on) { tapMissed(); } return; }
    const hit = people[at];
    if (remote.on) { remoteTap(hit, e); return; }        // full-screen camera: hint-led tagging
    const person = hit.slot !== null ? state.lastFrame.frame.people.find((p) => p.slot === hit.slot && !p.calibrating || p.slot === hit.slot && p.trackId === hit.trackId) : null;
    if (person && person.unsure) {                       // "unsure — tap to confirm"
      state.tracker.confirm(hit.slot); trace.op(performance.now(), { op: 'confirm', slot: hit.slot });
      logAssign('confirmed by tap', { slot: hit.slot, player: playerFor(hit.slot).name });
      closeChooser();
      return;
    }
    openChooser(hit, x, y);
  }

  function openChooser(hit, x, y) {
    closeChooser();
    const box = document.createElement('div');
    box.className = 'chooser';
    const title = document.createElement('p');
    title.textContent = 'Who is this?';
    box.append(title);
    const count = expectedCount() || MAX_PLAYERS;
    const taken = {};
    for (const p of peopleOnScreen()) { if (p.slot !== null && state.tracker.mode() === 'manual') { taken[p.slot] = p.trackId; } }
    for (let i = 0; i < count; i++) {
      const who = playerFor(i);
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.slot = String(i);
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = who.color;
      const label = document.createElement('span'); label.textContent = who.icon + ' ' + who.name;
      b.append(dot, label);
      if (taken[i] === hit.trackId) { b.classList.add('current'); }
      else if (taken[i] !== undefined) { const t = document.createElement('small'); t.textContent = 'taken — move here'; b.append(t); }
      b.addEventListener('click', () => { assignPerson(hit.trackId, i); });
      box.append(b);
    }
    const none = document.createElement('button');
    none.type = 'button'; none.className = 'none'; none.dataset.slot = 'none';
    none.textContent = 'Not playing';
    none.addEventListener('click', () => { assignPerson(hit.trackId, null); });
    box.append(none);
    el.stage.append(box);
    const W = el.stage.clientWidth, H = el.stage.clientHeight;
    box.style.left = Math.max(6, Math.min(W - box.offsetWidth - 6, x - box.offsetWidth / 2)) + 'px';
    box.style.top = Math.max(6, Math.min(H - box.offsetHeight - 6, y - 20)) + 'px';
    state.chooser = box;
  }
  function closeChooser() { if (state.chooser) { state.chooser.remove(); state.chooser = null; } }

  function assignPerson(trackId, slot) {
    closeChooser();
    if (state.tracker.mode() !== 'manual') { state.tracker.startManual(expectedCount() || MAX_PLAYERS); trace.op(performance.now(), { op: 'manual', n: expectedCount() || MAX_PLAYERS }); }
    const okay = state.tracker.assign(trackId, slot);
    if (okay) { traceAssign(trackId, slot); }
    logAssign(slot === null ? 'tapped: not playing' : 'tapped: assigned', { trackId: trackId, slot: slot, player: slot === null ? null : playerFor(slot).name, ok: okay });
    if (!okay) { addLog('info', 'That person moved out of the picture. Tap them again.'); }
    else if (slot !== null) { addLog('info', playerFor(slot).name + ' picked. Stand still for a second.'); }
    renderTally();
    return okay;
  }

  // ---------- per-frame work ----------
  function scheduleFrame() {
    if (el.video.requestVideoFrameCallback) { el.video.requestVideoFrameCallback(onFrame); }
    else { window.requestAnimationFrame(onFrame); }
  }

  // Tracker results -> flashes, logs, scorer. Shared by the live camera and (without a run clock) file analysis.
  function digest(frame, now, rt) {
    const live = !!state.scorer && !state.mismatch && rt !== null;
    for (const ev of frame.events) {
      const who = (ev.slot !== null && ev.slot !== undefined) ? playerFor(ev.slot).name : '';
      logAssign('tracker: ' + ev.type, { slot: ev.slot, player: who, trackId: ev.trackId ?? null, reason: ev.reason || '', by: ev.by || '', lostMs: ev.lostMs ?? null,
        runMs: rt === null ? null : Math.round(rt), scale: ev.scale ?? null, framing: ev.framing || '',
        facing: ev.facing || '', majority: ev.majority ?? null, cameraIs: ev.setting || '', kneeDrop: ev.kneeDrop ?? null, withSlot: ev.withSlot ?? null });
      if (ev.type === 'unsure') { addLog('info', who + ': not sure this is still them (' + ev.reason + '). Tap them to confirm.'); }
      else if (ev.type === 'lost' && live) { addLog('info', who + ' left the picture.'); }
      else if (ev.type === 'reacquired' && live) { addLog('info', who + ' is back.'); }
    }
    for (const d of frame.detections) {
      state.flashes[d.slot] = { move: d.move, until: now + MOVE_FLASH_MS };
      if (rec.log) {
        const who = playerFor(d.slot);
        rec.log.detections.push({ wallMs: Math.round(WALL0 + now), runMs: rt === null ? null : Math.round(rt), slot: d.slot, playerId: who.id, name: who.name,
          move: d.move, strength: d.strength, cancels: d.cancels || null, unsure: !!d.unsure });
      }
      state.lastMove = { move: d.move, at: now, slot: d.slot };
      if (diag.on && diag.detections.length < 400) {
        diag.detections.push({ runMs: rt === null ? null : Math.round(rt), slot: d.slot, playerId: playerFor(d.slot).id, move: d.move, strength: d.strength, cancels: d.cancels || null, unsure: !!d.unsure, counted: live });
      }
      if (!live) { addLog('info', playerFor(d.slot).name + ': ' + MOVE_WORD[d.move].toLowerCase() + (d.cancels ? ' (the ' + d.cancels + ' just before was the wind-up)' : '')); }
    }
    if (live) {
      Detect.feedScorer(state.scorer, frame, rt);       // detections and who was seen, exactly as the tests feed it
      diagSample(frame, rt);
    }
  }

  function onFrame() {
    if (!state.stream) { return; }
    scheduleFrame();
    const v = el.video;
    if (!state.landmarker || v.readyState < 2 || !v.videoWidth) { renderPrompt(null); return; }
    if (!v.requestVideoFrameCallback && v.currentTime === state.lastVideoTime) { return; }   // no new picture yet
    state.lastVideoTime = v.currentTime;

    const now = performance.now();
    let result;
    updateGeometry();
    try { result = state.landmarker.detectForVideo(geo.ft ? uprightFrame() : v, now); state.lastTs = now; }
    catch (e) { noteError('Pose detection', e); return; }
    // (tests can stand a synthetic person in front of the camera: runplayCamera.setFakePoses)
    const poses = state.fakePoses ? (state.fakePoses(now, runClock(now)) || []) : ((result && result.landmarks) || []);
    const took = performance.now() - now;

    // The phone was turned (or the camera changed): the picture has a new shape, so positions learnt before mean nothing now.
    const size = geo.picW + 'x' + geo.picH + (geo.ft ? ' (frame turned ' + geo.ft + ')' : '');
    if (state.videoSize && state.videoSize !== size) {
      state.anchors = {};
      logAssign('camera picture changed size', { from: state.videoSize, to: size });
      beginAssignment(state.tracker.mode() === 'manual' ? 'manual' : 'auto');
    }
    state.videoSize = size;
    state.tracker.setAspect(geo.picW / geo.picH);
    if (state.traceAspect !== geo.picW / geo.picH) { state.traceAspect = geo.picW / geo.picH; trace.op(now, { op: 'aspect', aspect: Math.round(state.traceAspect * 10000) / 10000 }); }
    const frame = state.tracker.update(now, poses);
    trace.frame(now, runClock(now), poses);
    state.lastFrame = { poses: poses, frame: frame, at: now };

    const stats = state.stats;
    if (!stats.startedAt) { stats.startedAt = now; }
    stats.frames++;
    stats.poses = poses.length;
    stats.maxPoses = Math.max(stats.maxPoses, poses.length);
    stats.inferMs += (took - stats.inferMs) * (stats.frames === 1 ? 1 : 0.1);
    stats.recent.push(now);
    while (stats.recent.length && stats.recent[0] < now - 2000) { stats.recent.shift(); }
    stats.fps = stats.recent.length > 1 ? (stats.recent.length - 1) * 1000 / (now - stats.recent[0]) : 0;

    digest(frame, now, runClock(now));

    // Trying things out with no run and nobody tapped: when somebody extra has been in the picture for a while,
    // calibrate again to add them. (With a run, the number of players comes from the recipe and extra people are ignored.)
    if (!state.players.length && state.tracker.mode() === 'auto' && state.tracker.isCalibrated() && state.tracker.playerCount() < MAX_PLAYERS &&
        frame.validPoses > state.tracker.playerCount()) {
      if (!state.extraPeopleSince) { state.extraPeopleSince = now; }
      else if (now - state.extraPeopleSince > EXTRA_PERSON_MS) { state.extraPeopleSince = 0; startCalibration(); }
    } else { state.extraPeopleSince = 0; }

    resizeOverlay();
    draw(now);
    renderPrompt(frame);
    paintRecording(now);
    if (remote.on) { renderRemote(); }                  // chips, hint and GO follow every frame, not a half-second timer
  }

  function settleVerdicts() {
    // Runs on a timer as well as per frame, so verdicts still come out if the camera stalls.
    const rt = runClock();
    if (!state.scorer || state.mismatch || rt === null) { return; }
    // a called move seen being done is cheered straight away; the verdict below still waits for the window to close
    for (const c of state.scorer.cheers(rt)) {
      const sent = !state.dryRun;
      if (sent) { sendCheer(c); addToast(c.playerId, c.move); }
      diagCheer(c, rt, sent);
      if (rec.log) { rec.log.verdicts.push({ wallMs: Date.now(), decidedAtRunMs: Math.round(rt), eventIndex: c.eventIndex, playerId: c.playerId, name: c.name, cheer: c.move, moveRunMs: c.moveT, sentToTv: sent }); }
    }
    for (const r of state.scorer.advance(rt)) {
      const word = r.trick ? 'trick ' + MOVE_WORD[r.expected] : MOVE_WORD[r.expected];
      const label = r.outcome === 'done' ? '✓ ' : (r.outcome === 'missed' ? '✗ ' : '? ');
      addLog(r.outcome, label + r.name + ' — ' + word + ': ' + r.note);
      state.cardFlash[r.playerId] = { kind: r.outcome, until: performance.now() + 1500 };
      if (rec.log) {
        rec.log.verdicts.push({ wallMs: Date.now(), decidedAtRunMs: Math.round(rt), eventIndex: r.eventIndex, playerId: r.playerId, name: r.name,
          expected: r.expected, trick: r.trick, result: r.outcome, note: r.note, callT: r.callT, hitT: r.hitT, windowFrom: r.windowFrom, windowTo: r.windowTo,
          moveRunMs: r.moveT, moveMinusHitMs: r.deltaMs, movesInWindow: r.moves, sentToTv: r.outcome === 'missed' && !state.dryRun });
      }
      diagVerdict(r, rt);
      if (r.outcome === 'missed' && !state.dryRun) { sendJudge(r); }       // "not seen" and "not scored" never send anything
    }
  }

  // ---------- details of a run: what the camera measured and decided, for working out afterwards why ----------
  // Numbers only: no picture, no video. Sent to the Mac beside the TV's own log when the run was recorded (README).
  const DIAG_SAMPLE_MS = 250, DIAG_MAX_SAMPLES = 24, DIAG_MAX_BYTES = 700000;
  const TRACE_BEFORE_GO_MS = 30000;                   // how much of the tagging before GO goes into the file
  const trace = Detect.createTrace(240000);
  // a tag in the trace says WHERE the tagged person was: a replay finds them by place, not by track number
  function traceAssign(trackId, slot) {
    const t = ((state.lastFrame && state.lastFrame.frame.tracks) || []).find((x) => x.id === trackId);
    trace.op(performance.now(), { op: 'assign', slot: slot, x: t ? r3(t.cx) : null, y: t ? r3(t.cy) : null });
  }
  // how the tracker stands right now, for the head of a trace that starts here
  function traceHead(fromT) {
    const people = (state.lastFrame && state.lastFrame.frame.people) || [];
    return { view: state.view, aspect: Math.round((geo.picW / geo.picH) * 10000) / 10000, mode: state.tracker.mode(), players: state.tracker.playerCount(), maxPlayers: MAX_PLAYERS,
      startsAtMs: Math.round(fromT), goAtMs: Math.round(diag.goPerf) };
  }
  const diag = { goPerf: 0, runMinusPage: null, on: false, callouts: {}, detections: [], cheers: [], clock: [], fps: [], startedWall: 0, lastFpsAt: -1e9, uploaded: null };
  function r3(v) { return (typeof v === 'number' && isFinite(v)) ? Math.round(v * 1000) / 1000 : null; }
  function diagStart() {
    diag.on = true; diag.callouts = {}; diag.detections = []; diag.cheers = []; diag.clock = []; diag.fps = [];
    diag.startedWall = Date.now(); diag.lastFpsAt = -1e9; diag.uploaded = null; diag.goPerf = performance.now();
    diag.facing = {};
    state.cheersSent = 0;
  }
  function diagCallout(index) {
    let c = diag.callouts[index];
    if (!c) {
      const ev = (state.recipe && state.recipe.events[index]) || {};
      c = diag.callouts[index] = { index: index, type: ev.type || '', move: ev.move || null, target: ev.target ?? null, trick: !!ev.trick, callT: ev.t ?? null, hitT: ev.hitT ?? null,
        windowFrom: null, windowTo: null, players: {} };
    }
    return c;
  }
  function diagPlayer(c, id) {
    if (!c.players[id]) {
      c.players[id] = { frames: 0, seen: 0, states: {}, movedFrames: 0, settlingFrames: 0, maxRise: null, minRise: null, maxHeadRise: null, minHeadRise: null,
        maxShift: null, minShift: null, maxTilt: null, minTilt: null, maxUpSpeed: null, scale: null, framing: null, samples: [], lastSampleAt: -1e9, cheer: null, verdict: null };
    }
    return c.players[id];
  }
  const hi = (a, v) => (typeof v !== 'number' ? a : (a === null ? v : Math.max(a, v)));
  const lo = (a, v) => (typeof v !== 'number' ? a : (a === null ? v : Math.min(a, v)));
  // Called for every camera frame while a run is being scored: what each called player's numbers were inside the window.
  function diagSample(frame, rt) {
    if (!diag.on || !state.scorer) { return; }
    diag.runMinusPage = rt - (state.lastFrame ? state.lastFrame.at : performance.now());
    if (rt - diag.lastFpsAt >= 5000 && diag.fps.length < 120) {
      diag.lastFpsAt = rt;
      diag.fps.push({ runMs: Math.round(rt), fps: Math.round(state.stats.fps * 10) / 10, detectMs: Math.round(state.stats.inferMs || 0), posesSeen: state.lastFrame ? state.lastFrame.poses.length : null, peopleFollowed: frame.tracks.length });
    }
    const up = state.scorer.upcoming(rt);
    if (!up || rt < up.window.from - 300 || rt > up.window.to) { return; }
    const c = diagCallout(up.index);
    c.windowFrom = Math.round(up.window.from); c.windowTo = Math.round(up.window.to);
    for (const pl of up.players) {
      const slot = state.scorer.players.findIndex((p) => p.id === pl.id);
      const person = frame.people.find((p) => p.slot === slot), d = diagPlayer(c, pl.id), m = person && person.metrics;
      const st = person ? person.state : 'no such player';
      d.frames++; d.states[st] = (d.states[st] || 0) + 1;
      const b = state.tracker.baseline(slot);
      if (b && (!d.standingPose || d.standingPose.takenAtRunMs !== toRun(b.takenT) || d.standingPose.sidewaysFromRunMs !== toRun(b.restT))) {
        // the resting pose the moves in this window are measured from (the last one, if it was re-taken inside the window)
        d.standingPose = { centreX: r3(b.cx), shoulderY: r3(b.sy), unit: r3(b.unit), sizeFrom: b.unitFrom, takenAtRunMs: toRun(b.takenT), takenBecause: b.takenWhy || '',
          sidewaysFromRunMs: toRun(b.restT), retakenInWindow: (d.standingPose ? (d.standingPose.retakenInWindow || 0) + 1 : 0) };
      }
      // which way round the model names the shoulders: "left" at the larger x = facing the camera
      const tk = person && frame.tracks.find((x) => x.slot === slot), lm = tk && state.lastFrame && state.lastFrame.poses[tk.poseIndex];
      if (lm && lm[11] && lm[12]) {
        const fc = diag.facing[pl.id] || (diag.facing[pl.id] = { frames: 0, leftShoulderAtLargerX: 0, noseVisibleSum: 0 });
        fc.frames++; if (lm[11].x > lm[12].x) { fc.leftShoulderAtLargerX++; } fc.noseVisibleSum += (lm[0] && lm[0].visibility) || 0;
      }
      if (person && person.visible) { d.seen++; d.framing = person.framing; }
      if (m) {
        d.maxRise = hi(d.maxRise, m.rise); d.minRise = lo(d.minRise, m.rise); d.maxHeadRise = hi(d.maxHeadRise, m.headRise); d.minHeadRise = lo(d.minHeadRise, m.headRise);
        d.maxShift = hi(d.maxShift, m.shift); d.minShift = lo(d.minShift, m.shift); d.maxTilt = hi(d.maxTilt, m.tilt); d.minTilt = lo(d.minTilt, m.tilt);
        d.maxUpSpeed = hi(d.maxUpSpeed, m.upSpeed); d.scale = m.scale;
        d.facing = m.facing; d.facingMajority = m.facingMajority;
        if (m.sitting) { d.sittingFrames = (d.sittingFrames || 0) + 1; }
        if (m.sideBlind) { d.sidewaysNotJudgedFrames = (d.sidewaysNotJudgedFrames || 0) + 1; }
        if (m.moved) { d.movedFrames++; }
        if (m.settling) { d.settlingFrames++; }
      }
      if (rt - d.lastSampleAt >= DIAG_SAMPLE_MS && d.samples.length < DIAG_MAX_SAMPLES) {
        d.lastSampleAt = rt;
        d.samples.push({ runMs: Math.round(rt), state: st, visible: !!(person && person.visible), rise: m ? r3(m.rise) : null, headRise: m ? r3(m.headRise) : null, shift: m ? r3(m.shift) : null,
          tilt: m ? r3(m.tilt) : null, upSpeed: m ? r3(m.upSpeed) : null, scale: m ? r3(m.scale) : null, moved: !!(m && m.moved), settling: !!(m && m.settling) });
      }
    }
  }
  // tracker times are page-clock ms; in the file they are run-clock ms (negative = before the run started)
  function toRun(perfMs) { return (typeof perfMs === 'number' && diag.runMinusPage !== null) ? Math.round(perfMs + diag.runMinusPage) : null; }
  function diagVerdict(r, rt) {
    if (!diag.on) { return; }
    const c = diagCallout(r.eventIndex);
    c.windowFrom = Math.round(r.windowFrom); c.windowTo = Math.round(r.windowTo);
    diagPlayer(c, r.playerId).verdict = { decidedAtRunMs: Math.round(rt), result: r.outcome, reason: r.note, moveRunMs: r.moveT, moveMinusHitMs: r.deltaMs, movesInWindow: r.moves,
      judgeSentToTv: r.outcome === 'missed' && !state.dryRun };
  }
  function diagCheer(c, rt, sent) {
    if (!diag.on) { return; }
    const entry = { runMs: Math.round(rt), eventIndex: c.eventIndex, playerId: c.playerId, move: c.move, moveRunMs: c.moveT, sentToTv: sent };
    diagPlayer(diagCallout(c.eventIndex), c.playerId).cheer = entry;
    if (diag.cheers.length < 200) { diag.cheers.push(entry); }
  }
  function buildDetails() {
    const v = el.video, track = state.stream && state.stream.getVideoTracks ? state.stream.getVideoTracks()[0] : null;
    const set = track && track.getSettings ? track.getSettings() : {};
    const num = (x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x);
    const callouts = Object.keys(diag.callouts).map(Number).sort((a, b) => a - b).map((k) => {
      const c = diag.callouts[k], players = {};
      for (const id of Object.keys(c.players)) {
        const d = Object.assign({}, c.players[id]);
        delete d.lastSampleAt;
        for (const key of Object.keys(d)) { d[key] = num(d[key]); }
        players[id] = d;
      }
      return Object.assign({}, c, { players: players });
    });
    const base = state.players.map((p, i) => { const b = state.tracker.baseline(i); return b ? { slot: i, sizeFrom: b.unitFrom, unit: r3(b.unit), shoulderY: r3(b.sy), centreX: r3(b.cx), framing: b.framing || null,
      takenAtRunMs: toRun(b.takenT), takenBecause: b.takenWhy || '', sidewaysFromRunMs: toRun(b.restT), backToCameraAtCalibration: !!b.facingAway } : { slot: i, calibrated: false }; });
    const out = {
      kind: 'camera-details', v: 1, recId: remote.recId || null, startedAtMs: diag.startedWall, savedAtMs: Date.now(),
      note: 'Numbers the phone camera page measured and decided. No picture or video. rise/shift/tilt are in body units (see README thresholds).',
      camera: { frame: v.videoWidth + 'x' + v.videoHeight, picture: geo.picW + 'x' + geo.picH, facingMode: set.facingMode || state.facing, frameRate: set.frameRate || null, selfie: state.selfie,
        mirroredPreview: state.mirrored, cameraIs: state.view, flipOrder: !!state.flip, stageTurn: geo.turn, frameTurnedBack: geo.ft, viewport: window.innerWidth + 'x' + window.innerHeight,
        visibleWindow: seenWindow(), detector: state.delegate || '', fpsNow: Math.round(state.stats.fps * 10) / 10, userAgent: navigator.userAgent },
      scoring: { practiceOnly: state.dryRun, notScoringBecause: state.mismatch || '', recipeFrom: state.recipeSource || '', assignment: state.tracker.mode(), cheersSent: state.cheersSent || 0, judgesSent: state.judgesSent || 0,
        thresholds: { jumpRise: Detect.THRESHOLDS.JUMP_RISE, jumpHeadRise: Detect.THRESHOLDS.JUMP_HEAD_RISE, jumpMinSpeed: Detect.THRESHOLDS.JUMP_MIN_SPEED, duckDrop: Detect.THRESHOLDS.DUCK_DROP,
          duckHeadDrop: Detect.THRESHOLDS.DUCK_HEAD_DROP, leanShift: Detect.THRESHOLDS.LEAN_SHIFT, leanTilt: Detect.THRESHOLDS.LEAN_TILT } },
      recipe: state.recipe ? { id: state.recipe.id || null, title: state.recipe.title || '', durationMs: state.recipe.durationMs, eventCount: state.recipe.events.length,
        events: state.recipe.events.map((e) => ({ type: e.type, t: e.t, hitT: e.hitT, move: e.move || null, target: e.target ?? null, trick: !!e.trick })) } : null,
      players: state.players.map((p, i) => ({ slot: i, id: p.id, name: p.name, mode: p.mode || 'play' })),
      standingPose: base,
      // which way the player seemed to face: with the camera in front and a raw (un-mirrored) picture the model's "left"
      // shoulder is at the larger x. A low share means back to the camera, or a mirrored picture.
      facing: Object.keys(diag.facing || {}).map((id) => { const f = diag.facing[id]; return { playerId: id, frames: f.frames, leftShoulderAtLargerXShare: f.frames ? r3(f.leftShoulderAtLargerX / f.frames) : null, noseVisibility: f.frames ? r3(f.noseVisibleSum / f.frames) : null }; }),
      video: videoNote(),
      tally: state.scorer ? state.scorer.tally : null,
      taps: state.tapLog.slice(),
      assignments: state.assignLog.slice(-80),
      callouts: callouts, detections: diag.detections, cheers: diag.cheers, tvClock: diag.clock, speed: diag.fps
    };
    let text = JSON.stringify(out);
    // the trace (for replaying the run through the detector) takes whatever room is left, thinned if it has to be
    // from the moment tagging began (so a replay tags the same people), else the last 30 s before GO
    const began = trace.lastStart(diag.goPerf);
    const from = began !== null ? Math.max(0, began - 50) : Math.max(0, diag.goPerf - TRACE_BEFORE_GO_MS);
    for (const every of [1, 2, 3, 4, 6]) {
      const tr = trace.dump(from, traceHead(from), every), trText = JSON.stringify(tr);
      if (text.length + trText.length <= DIAG_MAX_BYTES || every === 6) {
        if (text.length + trText.length <= DIAG_MAX_BYTES) { out.trace = tr; text = JSON.stringify(out); } else { out.traceLeftOut = 'too big'; }
        break;
      }
    }
    if (text.length > DIAG_MAX_BYTES) {                 // keep it small: thin the samples first, then the long lists
      for (const c of out.callouts) { for (const id of Object.keys(c.players)) { c.players[id].samples = c.players[id].samples.filter((x, i) => i % 3 === 0); } }
      out.trimmed = 'samples'; text = JSON.stringify(out);
    }
    if (text.length > DIAG_MAX_BYTES) { out.tvClock = out.tvClock.slice(-40); out.detections = out.detections.slice(-150); out.assignments = out.assignments.slice(-30); out.trimmed = 'samples and lists'; text = JSON.stringify(out); }
    return text;
  }
  // The TV saves its log as recordings/<recId>.json; this goes beside it as recordings/<recId>-camera.json.
  function uploadDetails() {
    if (!diag.on) { return; }
    diag.on = false;
    if (!remote.last || remote.last.record !== true) { diag.uploaded = { ok: false, why: 'the run was not recorded' }; return; }
    if (!remote.recId) { diag.uploaded = { ok: false, why: 'the TV gave no recording id' }; return; }
    const id = remote.recId.slice(0, 57) + '-camera', asked = performance.now();
    diag.uploaded = { ok: false, why: 'not sent yet' };
    // wait a moment for the video to finish, so the file can say whether there is one (the video itself stays here)
    const send = () => {
      if (rec.recorder && performance.now() - asked < 4000) { window.setTimeout(send, 250); return; }
      const body = buildDetails();
      fetch('/api/recordings?id=' + encodeURIComponent(id) + '&kind=log&ext=json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
      .then((res) => res.json().then((j) => { diag.uploaded = { ok: res.ok && !!j.ok, file: j.file || '', bytes: body.length, why: j.error || '' }; }))
      .catch((e) => { diag.uploaded = { ok: false, why: String(e && e.message ? e.message : e), bytes: body.length }; })
      .then(() => { addLog('info', diag.uploaded.ok ? 'Run details saved on the Mac (' + diag.uploaded.file + ').' : 'Run details were not saved: ' + diag.uploaded.why); });
    };
    send();
  }
  // ⋯ → Advanced: what the camera thinks is going on, in one line.
  function debugText() {
    const people = (state.lastFrame && state.lastFrame.frame.people) || [], rt = runClock();
    const up = state.scorer && rt !== null ? state.scorer.upcoming(rt) : null;
    const open = !!up && rt >= up.window.from && rt <= up.window.to;
    const st = state.status ? state.status.state : '';
    return Ui.debugLine({
      players: state.players.map((p, i) => { const q = people.find((x) => x.slot === i); return { name: p.name, state: q ? q.state : 'unassigned', moved: !!(q && q.metrics && (q.metrics.moved || q.metrics.settling)) }; }),
      lastMove: state.lastMove ? MOVE_WORD[state.lastMove.move].toLowerCase() : '', lastMoveAgoMs: state.lastMove ? performance.now() - state.lastMove.at : 0,
      scoring: !state.scorer ? 'no run' : (state.mismatch ? state.mismatch : (rt === null ? (st === 'playing' ? 'no run clock from the TV' : 'run not playing') : '')),
      windowOpen: open, windowMove: open ? (up.event.trick ? 'trick' : String(up.event.move)) : '', fps: state.stats.fps });
  }

  // ---------- which way up everything is ----------
  // A phone with Portrait Orientation Lock never turns its screen, so opened from the remote the page turns its own
  // stage instead (CSS, body.turned). All the maths is in ui-logic.js (stageTurn, frameTurn, tapToPicture ...).
  //   geo.turn: 0 / 90 / 270, how far the stage is turned on the screen.
  //   geo.ft:   0 / 90 / 270, how far the camera frame must be turned back so people stand upright in the "picture".
  //   geo.picW x geo.picH: the upright picture. The detector, the overlay, tags, costumes and taps all work in it.
  const TURN_KEY = 'runplay.camera.turn';                    // '90' | '270', once the parent has used "Flip it"
  const TURN_HINT_MS = 3000;
  const TAP_PAD_PX = 18;                                     // a tap this far outside somebody's box still means them
  const geo = { turn: 0, ft: 0, picW: 0, picH: 0, canvas: null, ctx: null, flipped: false, chosen: false, turnedAt: 0 };
  try { const t = window.localStorage.getItem(TURN_KEY); if (t === '90' || t === '270') { geo.flipped = t === '270'; geo.chosen = true; } } catch (e) { /* default */ }
  function stageBox() { return Ui.stageSize(window.innerWidth, window.innerHeight, geo.turn); }
  function updateGeometry() {
    const v = el.video;
    const turn = remote.on ? Ui.stageTurn(window.innerWidth, window.innerHeight, isHandheld(), geo.flipped) : 0;
    const ft = Ui.frameTurn(turn, v.videoWidth, v.videoHeight);
    const pic = Ui.pictureSize(v.videoWidth, v.videoHeight, ft);
    if (turn !== geo.turn) {
      if (turn && !geo.turn) { geo.turnedAt = performance.now(); window.setTimeout(renderRemote, TURN_HINT_MS + 100); }
      document.body.classList.toggle('turned', turn !== 0);
      document.body.classList.toggle('flip', turn === 270);
    }
    if (ft !== geo.ft) { v.classList.toggle('ft90', ft === 90); v.classList.toggle('ft270', ft === 270); }
    geo.turn = turn; geo.ft = ft; geo.picW = pic.w; geo.picH = pic.h;
  }
  // The camera frame turned upright, for the detector (it is far worse at people lying on their side) and the recorder.
  // ---------- the saved video: the camera picture with what the parent saw painted on ----------
  const paint = { canvas: null, g: null, toasts: [], ms: 0, frames: 0 };
  const REC_MAX_WIDTH = 1280;
  function paintCanvas() {
    if (!geo.picW || !geo.picH) { return null; }
    if (!paint.canvas) { paint.canvas = document.createElement('canvas'); paint.g = paint.canvas.getContext('2d', { alpha: false }); }
    const k = Math.min(1, REC_MAX_WIDTH / geo.picW), w = Math.round(geo.picW * k / 2) * 2, h = Math.round(geo.picH * k / 2) * 2;
    if (paint.canvas.width !== w || paint.canvas.height !== h) { paint.canvas.width = w; paint.canvas.height = h; }
    return paint.canvas;
  }
  function pill(g, text, x, y, fs, opts) {
    // a rounded label; x,y = centre (or left edge with opts.left). Returns its width.
    g.font = 'bold ' + Math.round(fs) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    g.textBaseline = 'middle';
    const disc = opts.icon ? fs * 1.35 : 0, tw = g.measureText(text).width, pad = fs * 0.6, w = disc + tw + pad * (disc ? 1.5 : 2), h = fs * 1.8;
    const left = opts.left ? x : x - w / 2;
    g.fillStyle = opts.bg || 'rgba(30,27,46,.78)';
    g.beginPath(); g.roundRect(left, y - h / 2, w, h, h / 2); g.fill();
    if (opts.icon) {
      g.fillStyle = opts.iconBg || '#fff'; g.beginPath(); g.arc(left + h / 2, y, h * 0.4, 0, Math.PI * 2); g.fill();
      g.font = Math.round(fs * 1.0) + 'px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#000'; g.fillText(opts.icon, left + h / 2, y + fs * 0.05);
      g.font = 'bold ' + Math.round(fs) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    }
    g.textAlign = 'left'; g.fillStyle = opts.color || '#fff';
    g.fillText(text, left + (disc ? h * 0.5 + disc * 0.5 + pad * 0.25 : pad), y + fs * 0.04);
    return w;
  }
  const CHEER_WORDS = { jump: 'Great jump', duck: 'Nice duck', left: 'Good dodge', right: 'Good dodge' };
  function addToast(playerId, move) {
    const p = state.players.find((x) => x.id === playerId);
    paint.toasts.push({ text: '⭐ ' + (CHEER_WORDS[move] || 'Well done') + (p ? ', ' + p.name : '') + '!', until: performance.now() + 1800, color: p && typeof p.color === 'string' ? p.color : '#22C55E' });
    if (paint.toasts.length > 3) { paint.toasts.shift(); }
  }
  // One pass per camera frame, only while recording: picture, the screen's own overlay, then the corner labels.
  function paintRecording(now, force) {
    if ((!rec.recorder || !rec.overlays) && !force) { return; }
    const c = paintCanvas(), g = paint.g;
    if (!c) { return; }
    const t0 = performance.now(), W = c.width, H = c.height, v = el.video;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const src = geo.ft ? geo.canvas : v;                 // (a frame that arrives on its side was already turned upright for the detector)
    if (src && (geo.ft || v.videoWidth)) {
      if (state.mirrored) { g.translate(W, 0); g.scale(-1, 1); }
      g.drawImage(src, 0, 0, W, H);
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    // name tags, costumes, rings (and the skeleton only if the debug overlay is on): exactly what is on the screen
    if (el.overlay.width && el.overlay.height) { g.drawImage(el.overlay, 0, 0, W, H); }
    const u = H / 720, st = state.status, rt = runClock(now);
    // the call-out being played
    const up = (state.scorer && rt !== null) ? state.scorer.upcoming(rt) : null;
    if (up && up.event && rt >= up.event.t && rt <= up.event.hitT + 900) {
      // the words on the TV's banner ("AISHA, JUMP!"); built here when the recipe carries none
      const b = up.event.banner, name = up.event.target === 'all' ? 'Everybody' : (up.players[0] ? up.players[0].name : '');
      const words = String((b && typeof b === 'object' ? b.main : b) || (up.event.move ? (name ? name + ', ' : '') + MOVE_WORD[up.event.move] + '!' : '')).toUpperCase();
      if (words) { pill(g, words, W / 2, 46 * u, 30 * u, { bg: up.event.trick ? 'rgba(108,77,246,.88)' : 'rgba(30,27,46,.82)' }); }
    }
    // each player's stars, bottom left
    let x = 18 * u;
    if (st && isLiveState(st.state)) {
      state.players.forEach((p, i) => {
        const who = playerFor(i);
        x += pill(g, who.name + '  ⭐ ' + starsFor(who.id), x, H - 34 * u, 22 * u, { left: true, icon: who.icon, iconBg: who.color }) + 10 * u;
      });
    }
    // cheers
    paint.toasts = paint.toasts.filter((q) => q.until > now);
    paint.toasts.forEach((q, i) => { pill(g, q.text, W / 2, H * 0.24 + i * 62 * u, 34 * u, { bg: q.color }); });
    // the mark
    g.font = 'bold ' + Math.round(18 * u) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillStyle = 'rgba(255,255,255,.72)';
    g.fillText('RunPlay', W - 16 * u, H - 16 * u);
    g.textAlign = 'left';
    const took = performance.now() - t0;
    paint.ms += (took - paint.ms) * (paint.frames++ ? 0.1 : 1);
  }

  function uprightFrame() {
    const v = el.video;
    if (!geo.canvas) { geo.canvas = document.createElement('canvas'); geo.ctx = geo.canvas.getContext('2d', { alpha: false }); }
    if (geo.canvas.width !== geo.picW || geo.canvas.height !== geo.picH) { geo.canvas.width = geo.picW; geo.canvas.height = geo.picH; }
    const m = Ui.frameMatrix(v.videoWidth, v.videoHeight, geo.ft);
    geo.ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    geo.ctx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
    return geo.canvas;
  }
  // Where a tap landed: overlay CSS pixels (x, y) whichever way the stage is turned.
  function tapPoint(e) {
    return Ui.tapToPicture(e.clientX, e.clientY, window.innerWidth, window.innerHeight, geo.turn, el.overlay.getBoundingClientRect(), state.mirrored, geo.ft);
  }
  function setFlipped(on) {
    geo.flipped = on; geo.chosen = true;
    try { window.localStorage.setItem(TURN_KEY, on ? '270' : '90'); } catch (e) { /* this visit only */ }
    renderRemote();
  }
  // Where the browser gives the tilt without asking (not iPhone: there it needs a permission box, so we never ask),
  // use it to pick the way round until the parent has chosen with "Flip it".
  if (REMOTE && window.DeviceOrientationEvent && typeof window.DeviceOrientationEvent.requestPermission !== 'function') {
    window.addEventListener('deviceorientation', (e) => {
      if (geo.chosen || !geo.turn) { return; }
      const t = Ui.turnFromGamma(e.gamma);
      if (t && (t === 270) !== geo.flipped) { geo.flipped = t === 270; renderRemote(); }
    });
  }
  // The address bar cannot be hidden on an iPhone. Where a page may go full screen (Android, iPad), do it on a real tap.
  function lockLandscape() {
    try {
      const p = window.screen.orientation && window.screen.orientation.lock && window.screen.orientation.lock('landscape');
      if (p && p.catch) { p.catch(() => {}); }
    } catch (e) { /* not supported */ }
  }
  function tryFullscreen() {
    try {
      const d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen;
      if (!f || !isHandheld() || document.fullscreenElement || document.webkitFullscreenElement) { return; }
      const p = f.call(d);
      if (p && p.then) { p.then(lockLandscape, () => {}); }
    } catch (e) { /* stays in the browser */ }
  }

  // ---------- drawing ----------
  function resizeOverlay() {
    updateGeometry();
    if (!geo.picW) { return; }
    const ratio = geo.picW + ' / ' + geo.picH;
    if (el.stage.style.aspectRatio !== ratio) { el.stage.style.aspectRatio = ratio; el.stage.style.setProperty('--ar', String(geo.picW / geo.picH)); }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(el.overlay.clientWidth * dpr), h = Math.round(el.overlay.clientHeight * dpr);
    if (el.overlay.width !== w || el.overlay.height !== h) { el.overlay.width = w; el.overlay.height = h; }
  }

  // ---------- badges and costumes (drawn on this page only; never in the recording) ----------
  // Smoothed anchor points per followed person, in canvas pixels, so badges and costumes glide instead of jittering.
  function anchorsFor(p, now, X, Y) {
    const lm = p.lm, ls = lm[11], rs = lm[12];
    const side = state.view === 'side';
    const sv = side ? Math.max(ls.visibility ?? 1, rs.visibility ?? 1) : Math.min(ls.visibility ?? 1, rs.visibility ?? 1);
    let a = state.anchors[p.trackId];
    if (sv < ANCHOR_MIN_VISIBILITY) { if (a && now - a.t > ANCHOR_KEEP_MS) { delete state.anchors[p.trackId]; a = null; } return a ? Object.assign({ stale: true }, a) : null; }
    let hx = 0, hy = 0, hn = 0;
    for (const i of [0, 7, 8]) { if (lm[i] && (lm[i].visibility ?? 1) >= ANCHOR_MIN_VISIBILITY) { hx += X(lm[i].x); hy += Y(lm[i].y); hn++; } }
    const raw = { lx: X(ls.x), ly: Y(ls.y), rx: X(rs.x), ry: Y(rs.y), hx: hn ? hx / hn : null, hy: hn ? hy / hn : null };
    if (!a || now - a.t > ANCHOR_KEEP_MS) { a = Object.assign({ t: now, headT: hn ? now : 0 }, raw); state.anchors[p.trackId] = a; }
    else {
      const k = 1 - Math.exp(-(now - a.t) / ANCHOR_SMOOTH_MS);
      for (const key of ['lx', 'ly', 'rx', 'ry']) { a[key] += (raw[key] - a[key]) * k; }
      if (hn) {
        if (a.hx === null || now - a.headT > ANCHOR_KEEP_MS) { a.hx = raw.hx; a.hy = raw.hy; }
        else { a.hx += (raw.hx - a.hx) * k; a.hy += (raw.hy - a.hy) * k; }
        a.headT = now;
      }
      a.t = now;
    }
    const mx = (a.lx + a.rx) / 2, my = (a.ly + a.ry) / 2;
    const sw = Math.hypot(a.lx - a.rx, a.ly - a.ry);
    const head = (a.hx !== null && now - a.headT < ANCHOR_KEEP_MS) ? { x: a.hx, y: a.hy } : null;
    // body scale: shoulder width, or (side-on, shoulders overlapping) the head-to-shoulder height
    const S = Math.max(sw, head ? (my - head.y) * 1.5 : 0);
    return { L: a.lx < a.rx ? { x: a.lx, y: a.ly } : { x: a.rx, y: a.ry }, R: a.lx < a.rx ? { x: a.rx, y: a.ry } : { x: a.lx, y: a.ly },
      mx: mx, my: my, sw: sw, S: S, head: head, hr: S * 0.3, stale: false };
  }
  function pathPoly(points) { ctx.beginPath(); points.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); }
  // Things worn behind the body: drawn before the skeleton.
  function drawCostumeBack(kind, a, color) {
    if (state.view === 'side' || a.sw < 8) { return; }
    const S = a.sw, L = a.L, R = a.R;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, S * 0.04); ctx.strokeStyle = INK;
    if (kind === 'hero' || kind === 'prince') {
      // the prince's cape is the hero's, cut short
      const drop = S * (kind === 'prince' ? 0.85 : 1.5), flare = S * (kind === 'prince' ? 0.3 : 0.42);
      ctx.fillStyle = color;
      if (state.view === 'back') {
        // seen from behind the whole cape shows
        ctx.globalAlpha = 0.88;
        ctx.beginPath();
        ctx.moveTo(L.x, L.y); ctx.lineTo(R.x, R.y);
        ctx.quadraticCurveTo(R.x + flare * 0.5, R.y + drop * 0.5, R.x + flare, R.y + drop);
        ctx.quadraticCurveTo(a.mx + S * 0.25, R.y + drop * 0.9, a.mx, (L.y + R.y) / 2 + drop * 1.02);
        ctx.quadraticCurveTo(a.mx - S * 0.25, L.y + drop * 0.9, L.x - flare, L.y + drop);
        ctx.quadraticCurveTo(L.x - flare * 0.5, L.y + drop * 0.5, L.x, L.y);
        ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      } else {
        // seen from the front only the two sides of the cape show, either side of the body
        for (const [sh, dir] of [[L, -1], [R, 1]]) {
          ctx.beginPath();
          ctx.moveTo(sh.x - dir * S * 0.06, sh.y - S * 0.04);
          ctx.quadraticCurveTo(sh.x + dir * flare * 1.1, sh.y + drop * 0.35, sh.x + dir * flare * 1.25, sh.y + drop);
          ctx.quadraticCurveTo(sh.x + dir * flare * 0.5, sh.y + drop * 0.9, sh.x + dir * S * 0.1, sh.y + drop * 0.97);
          ctx.quadraticCurveTo(sh.x + dir * S * 0.22, sh.y + drop * 0.45, sh.x + dir * S * 0.12, sh.y + S * 0.1);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
    } else if (kind === 'fairy') {
      ctx.fillStyle = 'rgba(255,255,255,.62)'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2.5, S * 0.05);
      for (const [sh, dir] of [[L, -1], [R, 1]]) {
        ctx.beginPath(); ctx.ellipse(sh.x + dir * S * 0.5, sh.y - S * 0.3, S * 0.52, S * 0.25, dir * -0.55, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(sh.x + dir * S * 0.4, sh.y + S * 0.3, S * 0.36, S * 0.18, dir * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }
  // A bow: two triangles and a knot. (x, y) is the knot, w the reach of each side.
  function drawBow(x, y, w, color) {
    ctx.fillStyle = color;
    for (const dir of [-1, 1]) { pathPoly([[x, y], [x + dir * w, y - w * 0.6], [x + dir * w, y + w * 0.6]]); ctx.fill(); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(x, y, w * 0.26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // Things worn on the head: drawn after the skeleton.
  function drawCostumeFront(kind, a, color) {
    if (!a.head || a.hr < 5) { return; }
    const h = a.head, r = a.hr;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, r * 0.13); ctx.strokeStyle = INK;
    if (kind === 'hero' && state.view !== 'back') {
      // clasp where the cape ties
      ctx.fillStyle = '#FFC93C';
      ctx.beginPath(); ctx.arc(a.mx, a.my + r * 0.1, r * 0.22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (kind === 'fairy') {
      const y = h.y - r * 1.05, w = r * 1.0, t = r * 0.55;
      ctx.fillStyle = '#FFC93C';
      pathPoly([[h.x - w, y], [h.x - w * 0.95, y - t * 0.7], [h.x - w * 0.5, y - t * 0.3], [h.x, y - t * 1.15], [h.x + w * 0.5, y - t * 0.3], [h.x + w * 0.95, y - t * 0.7], [h.x + w, y]]);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(h.x, y - t * 0.45, r * 0.13, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'princess' || kind === 'prince') {
      // princess: a small tiara with one jewel; prince: a wider crown with three points and a band
      const big = kind === 'prince', y = h.y - r * 1.0, w = r * (big ? 0.95 : 0.7), t = r * (big ? 0.75 : 0.5);
      ctx.fillStyle = '#FFC93C';
      if (big) { pathPoly([[h.x - w, y], [h.x - w, y - t], [h.x - w * 0.5, y - t * 0.5], [h.x, y - t * 1.1], [h.x + w * 0.5, y - t * 0.5], [h.x + w, y - t], [h.x + w, y]]); }
      else { pathPoly([[h.x - w, y], [h.x - w * 0.55, y - t * 0.45], [h.x, y - t * 1.2], [h.x + w * 0.55, y - t * 0.45], [h.x + w, y]]); }
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(h.x, y - t * (big ? 0.38 : 0.42), r * (big ? 0.14 : 0.12), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (kind === 'bear') {
      // two round ears on top of the head, and a small scarf bow under the chin (not from behind)
      for (const dir of [-1, 1]) {
        const ex = h.x + dir * r * 0.78, ey = h.y - r * 0.92;
        ctx.fillStyle = '#A9744F'; ctx.beginPath(); ctx.arc(ex, ey, r * 0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#F2C9A5'; ctx.beginPath(); ctx.arc(ex, ey, r * 0.19, 0, Math.PI * 2); ctx.fill();
      }
      if (state.view === 'front') { drawBow(a.mx, a.my - r * 0.05, r * 0.42, color); }
    } else if (kind === 'doll') {
      // a hair bow either side of the head
      drawBow(h.x - r * 1.05, h.y - r * 0.55, r * 0.4, color);
      drawBow(h.x + r * 1.05, h.y - r * 0.55, r * 0.4, color);
    } else if (kind === 'robot') {
      const top = h.y - r * 1.05;
      ctx.beginPath(); ctx.moveTo(h.x, top); ctx.lineTo(h.x, top - r * 0.8);
      ctx.lineWidth = Math.max(3, r * 0.2); ctx.stroke();
      ctx.lineWidth = Math.max(2, r * 0.13);
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(h.x, top - r * 0.95, r * 0.26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (state.view === 'front') {
        // boxy visor band across the eyes
        ctx.fillStyle = 'rgba(31,33,64,.88)'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2.5, r * 0.16);
        ctx.beginPath(); ctx.roundRect(h.x - r * 1.05, h.y - r * 0.42, r * 2.1, r * 0.62, r * 0.14); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#2ED3A6';
        ctx.beginPath(); ctx.arc(h.x - r * 0.42, h.y - r * 0.11, r * 0.13, 0, Math.PI * 2); ctx.arc(h.x + r * 0.42, h.y - r * 0.11, r * 0.13, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  // Big name badge over the head: avatar icon in a white disc, name, player colour. Sized from the person's
  // shoulder width so it reads at arm's length, within limits.
  function drawBadge(tag, color, a, c, scale, W) {
    const basis = a ? a.S : (c.right - c.left) * scale * 0.5;
    const fs = Math.max(BADGE_MIN_PX * scale, Math.min(BADGE_MAX_PX * scale, basis * BADGE_SHOULDER_SHARE));
    ctx.save();
    ctx.font = 'bold ' + Math.round(fs) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    ctx.textBaseline = 'middle';
    const disc = tag.icon ? fs * 1.5 : 0;
    const tw = ctx.measureText(tag.text).width;
    const padX = fs * 0.55, h = fs * 1.75, w = disc + tw + padX * (disc ? 1.6 : 2);
    const cx = a ? (a.head ? a.head.x : a.mx) : (c.left + c.right) / 2 * scale;
    const headTop = a ? (a.head ? a.head.y - a.hr * 1.25 : a.my - a.S * 0.75) : c.top * scale;
    const lift = tag.lift ? fs * 1.0 : fs * 0.35;         // room for a tiara or an antenna
    // keep the badge inside the part of the picture that shows on screen, clear of the buttons along the top
    const win = seenWindow(), H = el.overlay.height;
    const minX = win.x0 * W + fs * 0.2, maxX = win.x1 * W - w - fs * 0.2;
    const x = Math.max(minX, Math.min(maxX, cx - w / 2));
    const y = Math.max(win.y0 * H + (remote.on ? 70 * scale : fs * 0.2), headTop - h - lift);
    const light = remote.on && !tag.hot;               // full-screen camera: white lettering and rim, as in the mockup
    ctx.lineWidth = Math.max(2, fs * 0.14); ctx.strokeStyle = light ? '#fff' : INK; ctx.lineJoin = 'round';
    if (remote.on) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6 * scale; ctx.shadowOffsetY = 2 * scale; }
    ctx.fillStyle = tag.plain ? 'rgba(31,33,64,.78)' : (tag.hot ? '#FFC93C' : color);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
    ctx.shadowColor = 'transparent';
    if (!tag.plain) { ctx.stroke(); }
    if (disc) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x + h / 2, y + h / 2, h / 2 - ctx.lineWidth * 0.9, 0, Math.PI * 2); ctx.fill();
      ctx.font = Math.round(fs * 1.05) + 'px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tag.icon, x + h / 2, y + h / 2 + fs * 0.06);
      ctx.textAlign = 'left';
      ctx.font = 'bold ' + Math.round(fs) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
    }
    ctx.fillStyle = (tag.plain || light) ? '#fff' : INK;
    ctx.fillText(tag.text, x + (disc ? h + padX * 0.3 : padX), y + h / 2 + fs * 0.05);
    ctx.restore();
  }

  function tagText(slot, person, now) {
    const who = playerFor(slot);
    const flash = state.flashes[slot];
    const lift = state.costumes && (who.avatar === 'fairy' || who.avatar === 'robot');
    if (person && person.unsure) { return { icon: who.icon, text: who.name + '? tap to confirm', hot: true, lift: lift }; }
    if (person && person.calibrating && !remote.on) { return { icon: who.icon, text: who.name + ' · stand still ' + Math.round((person.progress || 0) * 100) + '%', hot: false, lift: lift }; }
    if (flash && flash.until > now) { return { icon: who.icon, text: who.name + ': ' + MOVE_WORD[flash.move] + '!', hot: true, lift: lift }; }
    return { icon: who.icon, text: who.name, hot: false, lift: lift };
  }

  function draw(now) {
    const W = el.overlay.width, H = el.overlay.height;
    ctx.clearRect(0, 0, W, H);
    const lf = state.lastFrame;
    if (!lf) { return; }
    const X = (x) => (state.mirrored ? 1 - x : x) * W;       // mirror the drawing exactly like the preview
    const Y = (y) => y * H;
    const unit = Math.max(2, W / 220);
    const scale = W / Math.max(1, el.overlay.clientWidth);
    const manual = state.tracker.mode() === 'manual';
    const t0 = performance.now();

    for (const p of peopleOnScreen()) {
      const lm = p.lm;
      const slot = manual ? p.slot : (p.person ? p.person.slot : p.slot);     // while auto-calibrating, show the place they would get
      const player = (slot !== null && slot !== undefined);
      const who = player ? playerFor(slot) : null;
      const person = player ? lf.frame.people.find((q) => q.slot === slot) : null;
      const a = who ? anchorsFor(p, now, X, Y) : null;
      const dressed = !!who && state.costumes && !!a && !a.stale;
      if (dressed) { drawCostumeBack(who.avatar, a, who.color); }
      // skeleton: players in their colour, everyone else dim (full-screen camera: only with the debug overlay)
      const bones = !remote.on || state.debug;
      ctx.strokeStyle = who ? who.color : 'rgba(255,255,255,.38)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = who ? unit * 1.6 : unit * 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [a1, b1] of bones ? BONES : []) {
        if (!lm[a1] || !lm[b1] || (lm[a1].visibility ?? 1) < 0.4 || (lm[b1].visibility ?? 1) < 0.4) { continue; }
        ctx.moveTo(X(lm[a1].x), Y(lm[a1].y)); ctx.lineTo(X(lm[b1].x), Y(lm[b1].y));
      }
      ctx.stroke();
      if (dressed) { drawCostumeFront(who.avatar, a, who.color); }
      // outline box = the tap target (players: only while it matters, so the picture stays clean)
      const c = p.css;
      const unsure = !!(person && person.unsure);
      const ring = remote.on ? ((!who && remote.phase === 'setup' && !allTagged()) || unsure) : (!who || unsure || (person && person.calibrating));
      if (ring) {
        ctx.save();
        ctx.lineWidth = unit * (unsure ? 1.4 : 0.8);
        ctx.strokeStyle = unsure ? '#FFC93C' : (who ? who.color : 'rgba(255,255,255,.7)');
        if (!who || unsure) { ctx.setLineDash([unit * 3, unit * 2.5]); }
        ctx.beginPath(); ctx.roundRect(c.left * scale, c.top * scale, (c.right - c.left) * scale, (c.bottom - c.top) * scale, unit * 4); ctx.stroke();
        ctx.restore();
      }
      // badge above the head: avatar + name (players), or an invitation to tap (everyone else, when picking by hand)
      if (who) { drawBadge(tagText(slot, person, now), who.color, a, c, scale, W); }
      else if (manual && !remote.on) { drawBadge({ text: 'tap to pick', plain: true }, '', null, c, scale, W); }
    }
    for (const id in state.anchors) { if (now - state.anchors[id].t > 5000) { delete state.anchors[id]; } }
    const took = performance.now() - t0;
    state.stats.drawMs += (took - state.stats.drawMs) * 0.1;
  }

  // ---------- text on and around the picture ----------
  function framingLine(frame) {
    // What the camera can see of the players (or of everyone, before players are known).
    if (!frame) { return { text: '', kind: '' }; }
    const list = frame.people.filter((p) => p.visible).map((p) => p.framing);
    const all = list.length ? list : frame.tracks.map((t) => t.framing);
    if (!all.length) { return { text: 'Step back: I can’t see anyone’s head and shoulders.', kind: 'bad' }; }
    if (all.includes('close')) { return { text: 'Step back: too close. I need head and shoulders with room below them to see a duck.', kind: 'bad' }; }
    if (all.includes('upper')) { return { text: 'Upper body only — works, but less accurate. Step back if you can: I can’t see your legs.', kind: 'warn' }; }
    return { text: 'Good: I can see head to knees.', kind: 'good' };
  }

  function renderPrompt(frame) {
    let html = '', top = false;
    if (state.modelState === 'loading') { html = 'Getting the pose model ready…'; }
    else if (state.modelState !== 'ready') { html = ''; }
    else if (frame) {
      const c = frame.calibration;
      const want = c.expected;
      if (c.state === 'manual') {
        top = true;
        if (c.assigned < want) { html = 'Pick players: tap each player in the picture (' + c.assigned + ' of ' + want + ' picked)'; }
        else if (c.ready < want) { html = 'Stand still for a second…'; }
      } else if (c.state === 'waiting') {
        if (!c.seen) { html = 'Step back until the camera can see your head and shoulders.'; }
        else if (want && c.seen !== want) { html = 'I can see ' + c.seen + ' of ' + want + ' players.<small>Everyone step into the picture, side by side — or tap the players.</small>'; }
        else { html = 'Stand still for a second…'; }
      } else if (c.state === 'collecting') {
        html = 'Stand still…<div class="bar"><i style="width:' + Math.round(c.progress * 100) + '%"></i></div>';
      }
    }
    el.prompt.classList.toggle('top', top);
    if (el.prompt.dataset.html !== html) { el.prompt.dataset.html = html; el.prompt.innerHTML = html; el.prompt.hidden = !html; }
    else if (html && frame && frame.calibration.state === 'collecting') { el.prompt.innerHTML = html; }
    const fl = framingLine(frame);
    if (el.framing.dataset.text !== fl.text) { el.framing.dataset.text = fl.text; el.framing.textContent = fl.text; el.framing.className = 'framing ' + fl.kind; el.framing.hidden = !fl.text; }
  }

  function renderCallout() {
    const rt = runClock();
    let text = '', cls = 'callout';
    if (scoringLive() && state.tracker.isCalibrated()) {
      const up = state.scorer.upcoming(rt);
      if (up && rt >= up.event.t - 500) {
        const who = up.event.target === 'all' ? 'Everybody' : (up.players[0] ? up.players[0].name : '');
        const inMs = up.event.hitT - rt;
        const watching = rt >= up.window.from;
        if (up.event.trick) { text = 'Trick call (' + MOVE_WORD[up.event.move] + '): ' + who + ' should stay still'; cls += ' trick'; }
        else { text = who + ': ' + MOVE_WORD[up.event.move] + (inMs > 0 ? ' in ' + (inMs / 1000).toFixed(1) + ' s' : ' now'); }
        if (state.view === 'side' && (up.event.move === 'left' || up.event.move === 'right')) { text += ' (not scored from the side)'; }
        if (watching) { cls += ' live'; }
      }
    }
    el.callout.hidden = !text;
    if (text) { el.callout.textContent = text; el.callout.className = cls; }
  }

  function renderChips() {
    setChip(el.chipServer, state.serverUp ? 'Server connected' : 'Server not reachable', state.serverUp ? 'good' : 'bad');
    setChip(el.chipTv, state.tvCount > 0 ? 'TV connected' : 'Waiting for TV…', state.tvCount > 0 ? 'good' : 'warn');
    const st = state.status;
    const rt = runClock();
    if (st && st.state === 'playing' && rt !== null) { setChip(el.chipRun, 'Playing ' + fmtClock(rt) + ' / ' + fmtClock(st.durationMs || 0), 'good'); }
    else if (st && st.state === 'playing') { setChip(el.chipRun, 'Lost the TV clock', 'warn'); }
    else if (st && st.state !== 'idle') { setChip(el.chipRun, ({ ready: 'Get ready…', paused: 'Paused', results: 'Run finished' })[st.state] || st.state, 'warn'); }
    else { setChip(el.chipRun, 'No run', ''); }
    if (state.stream && state.stats.frames) {
      setChip(el.chipFps, state.stats.fps.toFixed(0) + ' fps · ' + state.stats.poses + (state.stats.poses === 1 ? ' person' : ' people'), state.stats.fps >= 12 ? 'good' : 'warn');
    } else if (state.stream) { setChip(el.chipFps, state.modelState === 'ready' ? 'Camera on' : 'Loading model…', 'warn'); }
  }

  function renderTally() {
    const now = performance.now();
    const count = state.players.length || state.tracker.playerCount();
    const people = (state.lastFrame && state.lastFrame.frame.people) || [];
    const side = state.view === 'side';
    const rows = [];
    for (let i = 0; i < count; i++) {
      const who = playerFor(i);
      const person = people.find((p) => p.slot === i);
      const t = (state.scorer && state.scorer.tally[who.id]) || { done: 0, missed: 0, unseen: 0, notscored: 0 };
      const row = document.createElement('div');
      const flash = state.cardFlash[who.id];
      const ok = person && person.visible && !person.calibrating && person.state !== 'unassigned';
      row.className = 'player' + (!ok ? ' lost' : '') + (flash && flash.until > now ? ' flash-' + flash.kind : '');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = who.color;
      const name = document.createElement('span'); name.className = 'name'; name.textContent = who.icon + ' ' + who.name;
      const where = document.createElement('span'); where.className = 'where';
      const place = count === 1 ? '' : (side ? (i === 0 ? 'nearest the camera' : (i === count - 1 ? 'furthest from the camera' : 'in the middle'))
        : (i === 0 ? 'on the left of the row' : (i === count - 1 ? 'on the right of the row' : 'in the middle')));
      let text;
      if (!person || person.state === 'unassigned') { text = state.tracker.mode() === 'manual' ? 'not picked yet — tap them in the picture' : 'waiting for calibration'; }
      else if (person.calibrating) { text = 'stand still…'; }
      else if (person.unsure) { text = 'unsure it is still them — tap them to confirm (not scored meanwhile)'; }
      else if (!person.visible) { text = 'not in view'; }
      else if (person.facingAway) { text = 'in view, but back to the camera? (set Camera position)'; }
      else { text = 'in view' + (person.framing === 'upper' ? ', upper body only' : '') + (place && state.tracker.mode() === 'auto' ? ', ' + place : ''); }
      where.textContent = text;
      name.append(where);
      const nums = document.createElement('span'); nums.className = 'nums';
      nums.innerHTML = '<span>did <b>' + t.done + '</b></span> · <span class="miss">missed <b>' + t.missed + '</b></span>' +
        (t.unseen ? ' · <span>not seen ' + t.unseen + '</span>' : '') + (t.notscored ? ' · <span>not scored ' + t.notscored + '</span>' : '');
      row.append(dot, name, nums);
      rows.push(row);
    }
    if (!rows.length) {
      const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Nobody yet. Stand in front of the camera.';
      rows.push(p);
    }
    el.tally.replaceChildren(...rows);

    let line;
    if (state.mismatch) { line = state.mismatch + ' Use the test-run button below, or have the TV send “runinfo” (see README).'; }
    else if (state.recipe) {
      const excluded = state.recipe.players.filter((p) => p.mode === 'funny').map((p) => p.name);
      line = 'Scoring “' + (state.recipe.title || 'run') + '” from ' + state.recipeSource + '. In front of the camera: ' +
        (state.players.map((p) => p.name).join(', ') || 'nobody') + '.' +
        (excluded.length ? ' Not expected at the camera: ' + excluded.join(', ') + ' (funny character played by the TV).' : '') + ' ' +
        (state.dryRun ? 'Dry run: the TV keeps its own scores.' : 'Misses are sent to the TV (' + state.judgesSent + ' so far).');
    } else { line = 'No run yet. Moves you make are shown on the picture so you can try things out. Tap a person to say who they are.'; }
    el.recipeLine.textContent = line;
  }

  // ---------- opened from the remote (?from=remote): full-screen camera, tag the players, GO ----------
  // Built to mockups/camera.html. The remote does not start a camera-scored run itself: it leaves the run in
  // sessionStorage and comes here; the parent tags the players and presses GO, and only then is the run sent.
  const remote = {
    on: REMOTE,
    phase: 'none',        // 'none' | 'setup' | 'starting' | 'running' | 'results'
    pending: null,        // { recipe, record, createdAt } waiting for GO
    last: null,           // the run this page started (for "Play again")
    started: false,       // this page sent the run that is on now
    stopped: false,       // it ended by Stop rather than by finishing
    sending: false, msg: '', msgUntil: 0, finalScores: [],
    pick: null,           // chip the parent tapped: the player the next tap on a person tags
    guide: -1,            // card of the guide on show, -1 = none
    chipSig: '', resSig: ''
  };
  function readPendingRun() {
    let raw = null;
    try { raw = window.sessionStorage.getItem(PENDING_KEY); } catch (e) { return { why: 'none' }; }
    if (!raw) { return { why: 'none' }; }
    let p = null;
    try { p = JSON.parse(raw); } catch (e) { p = null; }
    const ok = p && typeof p === 'object' && p.recipe && typeof p.recipe === 'object' && Array.isArray(p.recipe.players) &&
      Array.isArray(p.recipe.events) && typeof p.createdAt === 'number';
    if (!ok) { clearPendingRun(); return { why: 'damaged' }; }
    if (Date.now() - p.createdAt > PENDING_MAX_AGE_MS || p.createdAt > Date.now() + 60000) { clearPendingRun(); return { why: 'old' }; }
    return { run: { recipe: p.recipe, record: p.record === true, createdAt: p.createdAt } };
  }
  function clearPendingRun() { try { window.sessionStorage.removeItem(PENDING_KEY); } catch (e) { /* nothing to clear */ } }
  function storePendingRun(run) { try { window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(run)); } catch (e) { /* stays in memory */ } }
  function isLiveState(s) { return s === 'ready' || s === 'playing' || s === 'paused'; }
  function remoteSay(text) { remote.msg = text; remote.msgUntil = performance.now() + 6000; }

  function enterSetup(run, keepTags) {
    remote.pending = run;
    remote.phase = 'setup';
    remote.msg = '';
    remote.stopped = false;
    remote.pick = null;
    useRecipe(run.recipe, 'the remote', keepTags);
    resetScorer();
    renderRemote();
  }
  function isHandheld() {
    try { return window.matchMedia('(hover: none) and (pointer: coarse)').matches; } catch (e) { return false; }
  }
  function initRemote() {
    if (!remote.on) { return false; }
    document.body.classList.add('remote');
    el.cam.hidden = false;
    // Sideways if the browser lets a page ask (iPhone Safari does not: there the page turns its own stage instead).
    lockLandscape();
    updateGeometry();
    const got = readPendingRun();
    if (got.run) { enterSetup(got.run, false); }
    else if (got.why === 'old') { remote.msg = 'That run was set up more than 10 minutes ago. Go back to the remote and send it again.'; remote.msgUntil = Infinity; }
    else if (got.why === 'damaged') { remote.msg = 'The run did not arrive from the remote. Go back and send it again.'; remote.msgUntil = Infinity; }
    let seen = null;
    try { seen = window.localStorage.getItem(Ui.GUIDE_KEY); } catch (e) { seen = null; }
    // The camera is asked for only after the guide, so the first thing a new parent sees is not a permission box.
    if (Ui.guideNeeded(seen, false)) { showGuide(0); } else { startCamera(); }
    renderRemote();
    return true;
  }

  // ----- one-time guide -----
  function showGuide(i) {
    remote.guide = i;
    const card = Ui.GUIDE_CARDS[i];
    el.gPic.textContent = card.pic; el.gTitle.textContent = card.title; el.gText.textContent = card.text;
    Array.from(el.gDots.children).forEach((d, n) => d.classList.toggle('a', n === i));
    el.gNext.textContent = i === Ui.GUIDE_CARDS.length - 1 ? 'Got it' : 'Next';
    el.rGuide.hidden = false;
  }
  function guideStep(by) {
    const i = remote.guide + by;
    if (i < 0) { return; }
    if (i < Ui.GUIDE_CARDS.length) { showGuide(i); return; }
    remote.guide = -1;
    el.rGuide.hidden = true;
    try { window.localStorage.setItem(Ui.GUIDE_KEY, '1'); } catch (e) { /* private mode: it will show again */ }
    tryFullscreen();
    if (!state.stream) { startCamera(); }
  }

  // ----- who is tagged -----
  function taggedFlags() {
    const people = (state.lastFrame && state.lastFrame.frame.people) || [];
    const manual = state.tracker.mode() === 'manual';
    // a tap counts at once: the tracker's own answer only arrives with the next camera frame
    const opt = manual && remote.opt && performance.now() < remote.opt.until ? remote.opt.slot : -1;
    return state.players.map((p, i) => {
      const q = people.find((x) => x.slot === i);
      return i === opt || (!!q && (manual ? q.state !== 'unassigned' : !q.calibrating));
    });
  }
  function taggedCount() { return taggedFlags().filter(Boolean).length; }
  function allTagged() { return state.players.length === 0 || (state.tracker.mode() === 'manual' && taggedCount() >= state.players.length); }
  // People in the picture nobody tagged, in the order players are handed out automatically.
  function untaggedInOrder() {
    const lf = state.lastFrame;
    if (!lf) { return []; }
    const free = lf.frame.tracks.filter((t) => t.slot === null || t.slot === undefined);
    const f = state.flip ? -1 : 1;
    if (state.view === 'side') { free.sort((a, b) => f * (b.size - a.size)); }
    else { free.sort((a, b) => f * (state.view === 'back' ? a.cx - b.cx : b.cx - a.cx)); }
    return free;
  }
  // "Start without tagging": the players nobody tapped are taken automatically, left to right.
  function fillUntagged() {
    if (!state.players.length) { return; }
    if (state.tracker.mode() !== 'manual' || taggedCount() === 0) { beginAssignment('auto'); return; }
    const lf = state.lastFrame;
    const used = {};
    for (const t of lf.frame.tracks) { if (t.slot !== null && t.slot !== undefined) { used[t.slot] = true; } }
    const people = untaggedInOrder();
    for (let i = 0; i < state.players.length && people.length; i++) {
      if (used[i]) { continue; }
      const t = people.shift();
      const okay = state.tracker.assign(t.id, i);
      if (okay) { traceAssign(t.id, i); }
      logAssign('start without tagging: assigned in order', { trackId: t.id, slot: i, player: playerFor(i).name, ok: okay });
    }
  }
  // A tap on a person in the picture (hint-led: "Tap Aisha", then tap her).
  function remoteTap(hit, e) {
    if (remote.phase === 'results' || remote.phase === 'none') { return; }
    const lf = state.lastFrame;
    const person = (hit.slot !== null && hit.slot !== undefined) ? lf.frame.people.find((p) => p.slot === hit.slot) : null;
    if (person && person.unsure) {
      state.tracker.confirm(hit.slot); trace.op(performance.now(), { op: 'confirm', slot: hit.slot });
      logAssign('confirmed by tap', { slot: hit.slot, player: playerFor(hit.slot).name });
      state.lastTap.result = 'confirmed';
      renderRemote();
      return;
    }
    const manual = state.tracker.mode() === 'manual';
    if (!manual && remote.phase !== 'setup') { return; }                      // automatic players during a run: leave them be
    const target = Ui.tapTarget(manual ? taggedFlags() : state.players.map(() => false), remote.pick);
    if (manual && hit.slot !== null && hit.slot !== undefined) {
      // already somebody. With another player waiting, offer to make this person that player instead.
      if (remote.phase === 'setup' && target !== -1 && target !== hit.slot) { showSwap(hit, target, e); state.lastTap.result = 'already ' + playerFor(hit.slot).name + ': offered to change'; }
      else { state.lastTap.result = 'already ' + playerFor(hit.slot).name; }
      return;
    }
    if (target === -1) { state.lastTap.result = 'nobody left to tag'; return; }
    remote.pick = null;
    if (assignPerson(hit.trackId, target)) {
      remote.opt = { slot: target, until: performance.now() + 1500 };
      remote.note = '';
      state.lastTap.result = 'tagged as ' + playerFor(target).name;
    } else { state.lastTap.result = 'that person had just left the picture'; }
    renderRemote();
  }
  // "Aisha → change to Zayn?": a small button by the finger, gone after a few seconds or on the next tap.
  function showSwap(hit, target, e) {
    const vw = window.innerWidth, vh = window.innerHeight, box = stageBox();
    const s = Ui.screenToStage(e.clientX, e.clientY, vw, vh, geo.turn);
    remote.swap = { trackId: hit.trackId, from: hit.slot, to: target };
    el.rSwap.textContent = playerFor(hit.slot).name + ' → change to ' + playerFor(target).name + '?';
    el.rSwap.style.left = Math.max(130, Math.min(box.w - 130, s.x)) + 'px';
    el.rSwap.style.top = Math.max(70, Math.min(box.h - 70, s.y - 64)) + 'px';
    el.rSwap.hidden = false;
    window.clearTimeout(remote.swapTimer);
    remote.swapTimer = window.setTimeout(hideSwap, 5000);
  }
  function hideSwap() { remote.swap = null; if (el.rSwap) { el.rSwap.hidden = true; } window.clearTimeout(remote.swapTimer); }
  function doSwap() {
    const sw = remote.swap;
    hideSwap();
    if (!sw || remote.phase !== 'setup') { return; }
    remote.pick = null;
    assignPerson(sw.trackId, sw.to);
    logAssign('changed by tap', { trackId: sw.trackId, from: playerFor(sw.from).name, to: playerFor(sw.to).name });
    renderRemote();
  }
  // A tap that found nobody. If the camera cannot make out a person there (too close, or only partly in the picture), say so.
  function tapMissed() {
    if (remote.phase !== 'setup') { return; }
    const lf = state.lastFrame, followed = lf ? lf.frame.tracks.length : 0, seen = lf ? lf.poses.length : 0;
    if (followed === 0 || seen > followed) {
      remote.note = 'Step back so I can see you'; remote.noteUntil = performance.now() + 3500;
      state.lastTap.result = 'nobody the camera can follow there: asked to step back';
      renderRemote();
    }
  }

  // ----- "Start in 10 seconds": prop the phone, press it, walk into place (testing alone) -----
  const COUNTDOWN_S = 10;
  function beep(freq, ms) {
    try {
      const a = remote.audio;
      if (!a) { return; }
      const o = a.createOscillator(), g = a.createGain();
      o.frequency.value = freq; g.gain.value = 0.3;
      o.connect(g); g.connect(a.destination);
      o.start(); o.stop(a.currentTime + ms / 1000);
    } catch (e) { /* silent countdown */ }
  }
  function startCountdown() {
    if (remote.phase !== 'setup' || !remote.pending || remote.sending) { return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !remote.audio) { remote.audio = new AC(); }
      if (remote.audio && remote.audio.resume) { remote.audio.resume(); }
    } catch (e) { /* no sound */ }
    tryFullscreen();
    remote.countEnd = performance.now() + COUNTDOWN_S * 1000; remote.countShown = COUNTDOWN_S + 1;
    window.clearInterval(remote.countTimer);
    remote.countTimer = window.setInterval(countTick, 200);
    countTick();
  }
  function stopCountdown() { window.clearInterval(remote.countTimer); remote.countTimer = null; remote.countEnd = 0; }
  function countLeft() { return remote.countEnd ? Math.max(0, Math.ceil((remote.countEnd - performance.now()) / 1000)) : 0; }
  function countTick() {
    if (remote.phase !== 'setup' || !remote.countEnd) { stopCountdown(); renderRemote(); return; }
    const left = Math.ceil((remote.countEnd - performance.now()) / 1000);
    if (left <= 0) { stopCountdown(); beep(1320, 600); pressGo(true); return; }
    if (left !== remote.countShown) { remote.countShown = left; beep(880, 120); renderRemote(); }
  }

  // A tap on a chip: a tagged chip is untagged; an untagged one becomes "next".
  function chipTap(i) {
    if (remote.phase === 'results' || remote.phase === 'none') { return; }
    const lf = state.lastFrame;
    if (state.tracker.mode() !== 'manual') {
      beginAssignment('manual');                       // from automatic players to tagging by hand
      remote.pick = i;
    } else if (taggedFlags()[i]) {
      const t = lf && lf.frame.tracks.find((x) => x.slot === i);
      if (t) { state.tracker.assign(t.id, null); traceAssign(t.id, null); logAssign('untagged from the chip', { slot: i, player: playerFor(i).name }); }
      else { beginAssignment('manual'); }              // that person is out of the picture: nothing to untag, start over
      remote.pick = i;
    } else { remote.pick = remote.pick === i ? null : i; }
    renderRemote();
  }

  function pressGo(anyway) {
    const run = remote.pending;
    if (!run || remote.sending || remote.phase !== 'setup') { return; }
    if (!anyway && !allTagged()) { el.rPill.classList.remove('pulse'); void el.rPill.offsetWidth; el.rPill.classList.add('pulse'); return; }
    stopCountdown();
    if (anyway) { fillUntagged(); }
    hideSwap();
    tryFullscreen();
    remote.sending = true; remote.msg = '';
    renderRemote();
    // Exactly the message parent/app.js sends for "Send to TV".
    // ... plus `camera: true` when the camera really scores (not "Practice only"), so the TV celebrates real moves.
    const runMsg = { type: 'run', recipe: run.recipe, record: run.record === true };
    if (!state.dryRun) { runMsg.camera = true; }
    post('tv', runMsg).then((out) => {
      remote.sending = false;
      if (!out || !out.delivered) { remoteSay('TV is not connected — open the TV page first'); renderRemote(); return; }
      clearPendingRun();
      remote.last = run; remote.pending = null; remote.started = true; remote.stopped = false;
      remote.phase = 'starting';
      remote.recId = '';
      rec.requested = false; rec.error = '';
      if (rec.last && rec.last.videoUrl) { try { URL.revokeObjectURL(rec.last.videoUrl); } catch (e) { /* already gone */ } }
      rec.last = null;                                    // the results card only ever offers THIS run's video
      diagStart();
      state.recipeAt = performance.now(); state.stale = false;      // the recipe we hold IS this run's recipe
      addLog('info', 'GO: run sent to the TV.');
      renderRemote();
    }).catch(() => {
      remote.sending = false;
      remoteSay('Could not reach the Mac. Same Wi-Fi?');
      renderRemote();
    });
  }
  function remoteControl(action) {
    post('tv', { type: 'control', action: action }).then((out) => {
      if (!out || !out.delivered) { throw new Error('no tv'); }
      remote.msg = '';
      if (action === 'stop') { remote.stopped = true; }
      renderRemote();
    }).catch(() => { remoteSay('That did not reach the TV'); renderRemote(); });
  }
  function remoteBack(e) {
    if (e) { e.preventDefault(); }
    stopCountdown();
    clearPendingRun();
    const leave = () => { window.location.href = '../'; };
    // Leaving the camera ends a run this page started: nobody would be scoring it.
    if (remote.started && state.status && isLiveState(state.status.state)) {
      post('tv', { type: 'control', action: 'stop' }).then(leave, leave);
      window.setTimeout(leave, 1200);
    } else { leave(); }
  }
  function playAgain() {
    if (!remote.last) { return; }
    const run = { recipe: remote.last.recipe, record: remote.last.record, createdAt: Date.now() };
    storePendingRun(run);
    sendPrepare(run.recipe);
    enterSetup(run, true);                             // keeps the tags of people who are still being followed
  }
  // Tells the TV who is about to play, before the run is sent (same shape the remote sends).
  function sendPrepare(recipe) {
    post('tv', { type: 'prepare', title: recipe.title || 'Run', env: recipe.env,
      players: recipe.players.map((p) => ({ id: p.id, name: p.name, color: p.color,
        avatar: Ui.avatarId(p), kind: p.kind })) }).catch(() => {});
  }
  function remoteOnStatus(msg) {
    if (!remote.on) { return; }
    const live = isLiveState(msg.state);
    if (live && msg.recId) { remote.recId = cleanId(msg.recId); }
    if (diag.on && diag.clock.length < 400) {
      diag.clock.push({ wallMs: Date.now(), state: msg.state, tMs: Number(msg.tMs) || 0, 
        runClock: (() => { const r = runClock(); return r === null ? null : Math.round(r); })(), notScoring: state.mismatch || '' });
    }
    if (live && (remote.phase === 'starting' || remote.phase === 'none')) { remote.phase = 'running'; }
    else if (!live && remote.phase === 'running') {
      remote.phase = 'results';
      uploadDetails();
      if (msg.state !== 'results') { remote.stopped = true; }
    }
    if ((live || (remote.phase === 'results' && msg.state === 'results')) && Array.isArray(msg.scores) && msg.scores.length) { remote.finalScores = msg.scores; }
    renderRemote();
  }

  // ----- what the parent can actually see (the picture is cropped to cover the screen) -----
  function seenWindow() {
    const v = el.video;
    if (!remote.on) { return { x0: 0, y0: 0, x1: 1, y1: 1 }; }
    const box = stageBox();
    return Ui.coverWindow(geo.picW || v.videoWidth, geo.picH || v.videoHeight, box.w, box.h);
  }
  // Framing trouble worth one yellow line: somebody too close, or a tagged player partly outside the visible picture.
  function framingTrouble() {
    const lf = state.lastFrame, out = { tooClose: false, closeName: '', outName: '' };
    if (!lf) { return out; }
    const win = seenWindow();
    for (const t of lf.frame.tracks) {
      const tagged = t.slot !== null && t.slot !== undefined && !!state.players[t.slot];
      const lm = lf.poses[t.poseIndex];
      if (t.framing === 'close') { out.tooClose = true; if (tagged && !out.closeName) { out.closeName = playerFor(t.slot).name; } }
      if (!tagged || !lm) { continue; }
      const head = lm[0] && (lm[0].visibility ?? 1) >= 0.5 ? lm[0] : null;
      const hipsSeen = lm[23] && lm[24] && Math.min(lm[23].visibility ?? 1, lm[24].visibility ?? 1) >= 0.5;
      const how = Ui.outOfView({ headX: head ? head.x : null, headY: head ? head.y - 0.04 : null, hipY: hipsSeen ? (lm[23].y + lm[24].y) / 2 : null }, win);
      if (how === 'close' && !out.closeName) { out.closeName = playerFor(t.slot).name; }
      else if (how === 'side' && !out.outName) { out.outName = playerFor(t.slot).name; }
    }
    return out;
  }

  function starsFor(id) {
    const st = state.status;
    const sc = st && Array.isArray(st.scores) ? st.scores.find((s) => s.id === id) : null;
    return sc ? Number(sc.stars) || 0 : 0;
  }
  function renderRemote() {
    if (!remote.on) { return; }
    resizeOverlay();
    const st = state.status, phase = remote.phase, recipe = state.recipe;
    const now = performance.now();
    if (remote.msg && now > remote.msgUntil) { remote.msg = ''; }
    const setup = phase === 'setup', running = phase === 'running' || phase === 'starting';
    const people = (state.lastFrame && state.lastFrame.frame.people) || [];
    const tagged = taggedFlags();
    const trouble = framingTrouble();
    const unsure = state.players.map((p, i) => { const q = people.find((x) => x.slot === i); return !!q && !!q.unsure; });
    // tagged but the camera does not know their standing pose yet (just tagged, or they walked somewhere else)
    let stillName = '', lostName = '', behindName = '';
    state.players.forEach((p, i) => {
      const q = people.find((x) => x.slot === i);
      if (!q) { return; }
      if (!stillName && q.visible && (q.state === 'calibrating' || (q.metrics && (q.metrics.moved || q.metrics.settling)))) { stillName = p.name; }
      if (!lostName && q.state === 'lost' && q.lostMs > 700) { lostName = p.name; }
    });
    if (remote.note && now > remote.noteUntil) { remote.note = ''; }
    const manual = state.tracker.mode() === 'manual';

    // the one hint
    let hint = { text: '', kind: 'info' };
    if (setup || phase === 'none') {
      hint = Ui.setupHint({ note: remote.note || '', stillName: stillName, behindName: behindName, countdown: countLeft(), error: remote.msg, noRun: phase === 'none', sending: remote.sending, cameraOn: !!state.stream || remote.guide !== -1,
        modelReady: state.modelState === 'ready', peopleSeen: state.lastFrame ? state.lastFrame.frame.tracks.length : 0,
        tooClose: trouble.tooClose, closeName: trouble.closeName, outName: trouble.outName,
        names: state.players.map((p) => p.name), tagged: manual ? tagged : tagged.map(() => false), unsure: unsure, selected: remote.pick,
        freePeople: manual && state.lastFrame ? state.lastFrame.frame.tracks.filter((t) => t.slot === null || t.slot === undefined).length : undefined });
      if (state.modelState !== 'ready' && state.modelState !== 'loading') { hint = { text: 'The pose model did not load', kind: 'bad' }; }
    } else if (running) {
      const rt = runClock();
      const t = rt !== null ? rt : (st ? Number(st.tMs) || 0 : 0);
      let move = '';
      if (rt !== null && state.scorer) {
        const up = state.scorer.upcoming(rt);
        if (up && !up.event.trick && rt >= up.event.t) { move = MOVE_WORD[up.event.move] || ''; }
      }
      const ui = unsure.indexOf(true);
      hint = Ui.runHint({ stillName: stillName, lostName: lostName, error: remote.msg, state: phase === 'starting' ? 'starting' : (st ? st.state : 'ready'), leftMs: (st ? Number(st.durationMs) || 0 : 0) - t,
        move: move, unsureName: ui === -1 ? '' : state.players[ui].name, tooClose: false, closeName: trouble.closeName, outName: trouble.outName });
    }
    if (remote.guide !== -1) { hint = { text: '', kind: 'info' }; }                // the guide is the one thing to read
    else if (geo.turn && now - geo.turnedAt < TURN_HINT_MS && hint.kind !== 'bad' && phase !== 'results' && !remote.note && !countLeft() && !state.tapLog.length) { hint = { text: 'Turn your phone sideways', kind: 'info' }; }
    el.rPill.hidden = !hint.text;
    if (hint.text) {
      if (el.rPill.textContent !== hint.text) { el.rPill.textContent = hint.text; }
      el.rPill.classList.toggle('warn', hint.kind === 'warn');
      el.rPill.classList.toggle('bad', hint.kind === 'bad');
      el.rPill.classList.toggle('tappable', !state.stream || countLeft() > 0);
    }

    // corners
    el.rFlip.hidden = !setup;
    el.rGo.hidden = !(setup || phase === 'none');
    el.rGo.setAttribute('aria-disabled', String(!(setup && allTagged() && !remote.sending)));
    // some players tagged, the rest not turning up: after a while offer to start with those who are here
    const tc = manual ? tagged.filter(Boolean).length : 0;
    const waiting = setup && !remote.sending && tc > 0 && tc < state.players.length;
    if (!waiting) { remote.waitSince = 0; }
    else if (!remote.waitSince || remote.waitCount !== tc) { remote.waitSince = now; remote.waitCount = tc; }
    const some = waiting ? Ui.startWithLabel(tc, state.players.length, now - remote.waitSince) : '';
    el.rGoSome.hidden = !some;
    if (some && el.rGoSome.textContent !== some) { el.rGoSome.textContent = some; }
    el.cam.classList.toggle('some', !!some);
    if (!setup && remote.swap) { hideSwap(); }
    el.rCtl.hidden = phase !== 'running';
    if (phase === 'running' && st) {
      el.rPause.textContent = st.state === 'paused' ? '▶' : '⏸';
      el.rPause.setAttribute('aria-label', st.state === 'paused' ? 'Resume' : 'Pause');
      el.rPause.disabled = st.state === 'ready';
    }
    el.rRec.hidden = !rec.recorder;

    // player chips: dim -> "next" -> white with a tick; stars from the TV during the run
    const next = setup ? Ui.tapTarget(manual ? tagged : tagged.map(() => false), remote.pick) : -1;
    const chips = state.players.map((p, i) => {
      const who = playerFor(i);
      const on = running ? true : (manual && tagged[i]);
      return { i: i, icon: who.icon, color: who.color, cls: on ? 'on' : (i === next ? 'next' : ''), text: who.name + (running ? ' ' : (on ? ' ✓' : '')),
        small: running ? ('⭐ ' + starsFor(who.id) + (Ui.chipNote(people.find((x) => x.slot === i)) ? ' · ' + Ui.chipNote(people.find((x) => x.slot === i)) : '')) : '' };
    });
    const sig = phase === 'results' ? '' : JSON.stringify(chips);
    if (sig !== remote.chipSig) {
      remote.chipSig = sig;
      el.rPlayers.replaceChildren(...(sig ? chips : []).map((c) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'pchip' + (c.cls ? ' ' + c.cls : ''); b.dataset.slot = String(c.i);
        const em = document.createElement('em'); em.style.background = c.color; em.textContent = c.icon;
        b.append(em, document.createTextNode(c.text));
        if (c.small) { const s = document.createElement('small'); s.textContent = c.small; b.append(s); }
        b.addEventListener('click', () => chipTap(c.i));
        return b;
      }));
    }

    // results card: the TV's stars beside what the camera really saw
    el.rResults.hidden = phase !== 'results';
    if (phase === 'results') {
      const tv = remote.finalScores || [];
      const ids = recipe ? recipe.players.map((p) => p.id) : tv.map((s) => s.id);
      const rows = ids.map((id) => {
        const sc = tv.find((s) => s.id === id) || {};
        const rp = recipe ? recipe.players.find((p) => p.id === id) : null;
        const slot = state.players.findIndex((p) => p.id === id);
        const avatar = Ui.avatarId(rp);
        const real = slot >= 0 && state.scorer ? Ui.realMoves(state.scorer.results, id) : '';
        return { icon: AVATAR_ICONS[avatar], color: (rp && typeof rp.color === 'string') ? rp.color : '#6C4DF6', name: sc.name || (rp && rp.name) || id,
          // the TV's own count of real moves when it sends one (`cheers`), else what this page saw
          text: '⭐ ' + (Number(sc.stars) || 0) + (typeof sc.cheers === 'number' ? ' · ' + Ui.cheersText(sc.cheers) : (slot >= 0 ? ' · ' + (real || 'no moves seen') : '')) };
      });
      const rsig = JSON.stringify(rows) + remote.stopped + !!rec.last;
      if (rsig !== remote.resSig) {
        remote.resSig = rsig;
        el.rResultsTitle.textContent = ((recipe && recipe.title) || 'Run') + (remote.stopped ? ' — stopped' : ' — done!');
        el.rScores.replaceChildren(...rows.map((r) => {
          const row = document.createElement('div'); row.className = 'rrow';
          const em = document.createElement('em'); em.style.background = r.color; em.textContent = r.icon;
          const span = document.createElement('span'); span.textContent = r.text;
          row.append(em, document.createTextNode(r.name), span);
          return row;
        }));
        el.rAgain.hidden = !remote.last;
      }
      // (outside the signature check: the video finishes a moment after the results arrive)
      const vn = videoNote();
      el.rSaveVideo.hidden = !rec.last;
      const line = vn.problem ? 'No video of this run: ' + vn.problem + '.' : (vn.audio.problem ? 'The video has no sound: ' + vn.audio.problem + '.' : '');
      el.rRecNote.hidden = !(vn.wanted && line);
      el.rRecNote.textContent = line;
    } else { remote.resSig = ''; }

    if (!el.rSheet.hidden) { renderSheet(); }
  }

  // ----- the options sheet behind "⋯" -----
  function renderSheet() {
    el.sFront.setAttribute('aria-pressed', String(state.view === 'front'));
    el.sBack.setAttribute('aria-pressed', String(state.view === 'back'));
    el.sSide.setAttribute('aria-pressed', String(state.view === 'side'));
    el.sCostumes.checked = state.costumes;
    el.sSound.checked = wantsSound(); el.sSound.disabled = !rec.supported;
    el.sRecord.checked = wantsVideo(); el.sRecord.disabled = !rec.supported;
    el.sPractice.checked = state.dryRun;
    el.sDebug.checked = state.debug;
    el.sAnyway.hidden = remote.phase !== 'setup';
    el.sTimer.hidden = remote.phase !== 'setup';
    el.sFlip.hidden = !geo.turn;
    el.sSaveVideo.hidden = !rec.last; el.sSaveJson.hidden = !rec.last;
    if (!el.sAdvBody.hidden) {
      const v = el.video;
      el.sLive.textContent = debugText();
      el.sInfo.textContent = 'Detector: MediaPipe pose (lite), ' + (state.delegate || '…') + ' · ' + state.stats.fps.toFixed(0) + ' frames a second · ' +
        state.stats.poses + ' of up to ' + NUM_POSES + ' people · camera ' + v.videoWidth + '×' + v.videoHeight +
        (geo.turn ? ' · screen turned ' + geo.turn + '°' + (geo.ft ? ', frame turned back' : ', frame as it comes') : '') +
        (rec.supported ? '' : ' · this browser cannot record video') + '. The picture never leaves this phone.';
    }
  }
  function openSheet(open) { el.rSheet.hidden = !open; if (open) { renderSheet(); } }

  // ---------- wiring ----------
  el.viewFront.addEventListener('click', () => setView('front'));
  el.viewBack.addEventListener('click', () => setView('back'));
  el.viewSide.addEventListener('click', () => setView('side'));
  el.btnPick.addEventListener('click', () => { beginAssignment('manual'); });
  // A tap is taken from the pointer (touch) events so it works at once on a phone; the click that follows is dropped.
  let tapDown = null, tapHandledAt = -1e9;
  el.overlay.addEventListener('pointerdown', (e) => { tapDown = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
  el.overlay.addEventListener('pointercancel', () => { tapDown = null; });
  el.overlay.addEventListener('pointerup', (e) => {
    const d = tapDown;
    tapDown = null;
    // a slow, firm press is still a tap (a long press gets no click at all on an iPhone)
    if (!d || d.id !== e.pointerId || performance.now() - d.t > 2500 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 24) { return; }
    tapHandledAt = performance.now();
    onStageTap(e);
  });
  el.overlay.addEventListener('click', (e) => { if (performance.now() - tapHandledAt > 800) { onStageTap(e); } });
  el.fileInput.addEventListener('change', () => { if (el.fileInput.files[0]) { analyseFile(el.fileInput.files[0]); } });
  el.btnFileStop.addEventListener('click', () => { if (state.analysis) { state.analysis.stop = true; } });
  el.btnFileCamera.addEventListener('click', backToCamera);
  el.stage.addEventListener('dragover', (e) => { e.preventDefault(); el.stage.classList.add('drop'); });
  el.stage.addEventListener('dragleave', () => el.stage.classList.remove('drop'));
  el.stage.addEventListener('drop', (e) => {
    e.preventDefault(); el.stage.classList.remove('drop');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) { analyseFile(f); }
  });
  el.btnStart.addEventListener('click', startCamera);
  el.btnSwitch.addEventListener('click', switchCamera);
  el.btnCal.addEventListener('click', startCalibration);
  el.btnFlip.addEventListener('click', () => {
    state.flip = !state.flip;
    el.btnFlip.setAttribute('aria-pressed', String(state.flip));
    startCalibration();
  });
  el.btnTest.addEventListener('click', startTestRun);
  function applyDry(on, save) {
    state.dryRun = on;
    if (save) { remember(DRY_KEY, on); }
    el.dry.checked = on;
    el.dryText.textContent = on ? 'results stay on this page; nothing is sent to the TV' : 'OFF — a miss turns that player’s star into an oops on the TV';
    renderTally(); renderRemote();
  }
  el.dry.addEventListener('change', () => applyDry(el.dry.checked, true));
  el.costumes.checked = state.costumes;
  function setCostumes(on) { state.costumes = on; remember(COSTUME_KEY, on); el.costumes.checked = on; el.sCostumes.checked = on; }
  el.costumes.addEventListener('change', () => setCostumes(el.costumes.checked));
  // full-screen camera (opened from the remote)
  el.rBack.addEventListener('click', remoteBack);
  el.rBack2.addEventListener('click', remoteBack);
  el.rFlip.addEventListener('click', switchCamera);
  el.rMore.addEventListener('click', () => openSheet(true));
  el.rSheet.addEventListener('click', (e) => { if (e.target === el.rSheet) { openSheet(false); } });
  el.rPill.addEventListener('click', () => {
    if (countLeft() > 0) { stopCountdown(); renderRemote(); }
    else if (!state.stream && remote.guide === -1) { startCamera(); }
  });
  el.sTimer.addEventListener('click', () => { openSheet(false); startCountdown(); });
  el.rPill.addEventListener('animationend', () => el.rPill.classList.remove('pulse'));
  el.rGo.addEventListener('click', () => pressGo(false));
  el.rGoSome.addEventListener('click', () => pressGo(true));
  el.rSwap.addEventListener('click', doSwap);
  el.sFlip.addEventListener('click', () => { setFlipped(!geo.flipped); });
  el.rPause.addEventListener('click', () => {
    const s = state.status && state.status.state;
    if (s === 'playing') { remoteControl('pause'); } else if (s === 'paused') { remoteControl('resume'); }
  });
  el.rStop.addEventListener('click', () => remoteControl('stop'));
  el.rAgain.addEventListener('click', playAgain);
  el.rSaveVideo.addEventListener('click', () => { if (rec.last) { saveFile(rec.last.videoFile, rec.last.videoUrl); } });
  el.sSaveVideo.addEventListener('click', () => { if (rec.last) { saveFile(rec.last.videoFile, rec.last.videoUrl); } });
  el.sSaveJson.addEventListener('click', () => { if (rec.last) { saveFile(rec.last.jsonFile, rec.last.jsonUrl); } });
  el.sFront.addEventListener('click', () => { setView('front'); renderSheet(); });
  el.sBack.addEventListener('click', () => { setView('back'); renderSheet(); });
  el.sSide.addEventListener('click', () => { setView('side'); renderSheet(); });
  el.sCostumes.addEventListener('change', () => setCostumes(el.sCostumes.checked));
  el.sSound.addEventListener('change', () => { remember(SOUND_KEY, el.sSound.checked); if (el.sSound.checked) { ensureMic(); } });
  el.sRecord.addEventListener('change', () => { el.recAuto.checked = el.sRecord.checked; el.recAuto.dispatchEvent(new Event('change')); });
  el.sPractice.addEventListener('change', () => applyDry(el.sPractice.checked, true));
  el.sDebug.addEventListener('change', () => { state.debug = el.sDebug.checked; remember(DEBUG_KEY, state.debug); });
  el.sAnyway.addEventListener('click', () => { openSheet(false); pressGo(true); });
  el.sGuide.addEventListener('click', () => { openSheet(false); showGuide(0); });
  el.sAdvanced.addEventListener('click', () => {
    el.sAdvBody.hidden = !el.sAdvBody.hidden;
    el.sAdvanced.setAttribute('aria-expanded', String(!el.sAdvBody.hidden));
    renderSheet();
  });
  el.sFile.addEventListener('change', () => { if (el.sFile.files[0]) { openSheet(false); analyseFile(el.sFile.files[0]); } });
  el.gNext.addEventListener('click', () => guideStep(1));
  let guideX = null;
  const stageX = (t) => Ui.screenToStage(t.clientX, t.clientY, window.innerWidth, window.innerHeight, geo.turn).x;   // "sideways" as the parent sees it
  el.rGuide.addEventListener('touchstart', (e) => { guideX = stageX(e.touches[0]); }, { passive: true });
  el.rGuide.addEventListener('touchend', (e) => {
    if (guideX === null) { return; }
    const dx = stageX(e.changedTouches[0]) - guideX;
    guideX = null;
    if (dx < -40) { guideStep(1); } else if (dx > 40) { guideStep(-1); }
  }, { passive: true });
  window.addEventListener('resize', renderRemote);
  window.addEventListener('orientationchange', renderRemote);
  el.video.addEventListener('loadedmetadata', renderRemote);
  el.recAuto.addEventListener('change', () => {
    rec.autoOn = el.recAuto.checked;
    remember(REC_KEY, rec.autoOn);
    remember(REC_OFF_KEY, !rec.autoOn);                  // an explicit "off" also holds for runs sent with "Record this run"
    if (rec.autoOn) { ensureMic(); }
    // switched on while a run is already going: start now
    const st = state.status && state.status.state;
    if (rec.autoOn && !rec.recorder && (st === 'ready' || st === 'playing' || st === 'paused')) { startRecording('run'); }
    renderRec();
  });
  el.btnRec.addEventListener('click', () => { if (rec.recorder) { stopRecording('stopped by hand', true); } else { startRecording('manual'); } });
  el.btnSaveVideo.addEventListener('click', () => { if (rec.last) { saveFile(rec.last.videoFile, rec.last.videoUrl); } });
  el.btnSaveJson.addEventListener('click', () => { if (rec.last) { saveFile(rec.last.jsonFile, rec.last.jsonUrl); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.stream) { keepAwake(); } });
  window.addEventListener('error', (e) => { state.stats.errors.push('window: ' + e.message); });
  window.addEventListener('unhandledrejection', (e) => { state.stats.errors.push('promise: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)); });

  window.setInterval(() => { settleVerdicts(); renderCallout(); }, 100);
  window.setInterval(() => { renderChips(); renderTally(); renderRec(); renderRemote(); }, 500);

  // For checking the page from a script or the console; read only.
  window.runplayCamera = {
    // for tests: a function (nowMs, runMs|null) -> poses, used instead of what the camera sees
    setFakePoses(fn) { state.fakePoses = fn || null; },
    details() { return JSON.parse(buildDetails()); },
    uploaded() { return diag.uploaded; },
    videoFile() { return rec.last ? rec.last.videoFile : null; },     // for tests: the video kept on this device
    debugText: debugText,
    // for tests with a pretend TV: as if the camera had just seen this player do this move
    pretendMove(playerId, move) { const rt = runClock(); if (state.scorer && rt !== null) { state.scorer.noteDetection(playerId, rt, move); settleVerdicts(); } return rt; },
    thresholds: T,
    snapshot: () => ({
      model: state.modelState, modelError: state.modelError, delegate: state.delegate, camera: !!state.stream,
      video: el.video.videoWidth + 'x' + el.video.videoHeight, mirrored: state.mirrored, view: state.view,
      frames: state.stats.frames, fps: Math.round(state.stats.fps * 10) / 10, inferMs: Math.round(state.stats.inferMs * 10) / 10,
      avgFps: state.stats.frames > 1 ? Math.round(state.stats.frames * 10000 / (performance.now() - state.stats.startedAt)) / 10 : 0,
      poses: state.stats.poses, maxPoses: state.stats.maxPoses,
      calibrated: state.tracker.isCalibrated(), players: state.tracker.playerCount(), numPoses: NUM_POSES, assignmentMode: state.tracker.mode(),
      people: state.lastFrame ? state.lastFrame.frame.people.map((p) => ({ slot: p.slot, state: p.state, visible: p.visible, unsure: !!p.unsure, framing: p.framing, trackId: p.trackId })) : [],
      onScreen: peopleOnScreen().map((p) => ({ trackId: p.trackId, slot: p.slot, css: p.css, framing: p.framing })),
      drawMs: Math.round(state.stats.drawMs * 100) / 100, costumes: state.costumes,
      remote: { on: remote.on, phase: remote.phase, pending: !!remote.pending, msg: remote.msg, started: remote.started, goEnabled: el.rGo.getAttribute('aria-disabled') === 'false',
        tagged: taggedCount(), hint: el.rPill.hidden ? '' : el.rPill.textContent, hintKind: el.rPill.className, guide: remote.guide, turn: geo.turn, frameTurn: geo.ft, picture: geo.picW + 'x' + geo.picH, lastTap: state.lastTap || null,
        swap: el.rSwap.hidden ? '' : el.rSwap.textContent, goSome: el.rGoSome.hidden ? '' : el.rGoSome.textContent, fullscreen: !!document.fullscreenElement,
        chips: Array.from(el.rPlayers.children).map((c) => c.className.replace('pchip', '').trim() + '|' + c.textContent), window: seenWindow() },
      framingLine: el.framing.textContent, prompt: el.prompt.hidden ? '' : el.prompt.textContent, assignLog: state.assignLog.slice(-30),
      calibration: state.lastFrame ? state.lastFrame.frame.calibration : null,
      metrics: state.lastFrame ? state.lastFrame.frame.people.map((p) => p.metrics) : [],
      runClock: runClock(), status: state.status ? state.status.state : null, recipe: state.recipe ? state.recipe.id : null,
      recipeSource: state.recipeSource, mismatch: state.mismatch, dryRun: state.dryRun, judgesSent: state.judgesSent,
      tally: state.scorer ? state.scorer.tally : null, results: state.scorer ? state.scorer.results.slice() : [],
      log: state.log.map((l) => l.text), errors: state.stats.errors.slice(),
      recording: { supported: rec.supported, mime: rec.mime, on: !!rec.recorder, startedBy: rec.startedBy, bytes: rec.bytes, chunks: rec.chunks.length,
        error: rec.error, last: rec.last ? { video: rec.last.videoFile.name, type: rec.last.videoFile.type, bytes: rec.last.videoFile.size, json: rec.last.jsonFile.name, durationMs: rec.last.durationMs } : null }
    }),
    lastRecording: () => rec.last,
    analysis: () => state.analysis
  };

  applyView();
  applyDry(state.dryRun, false);
  if (rec.supported && stored(REC_KEY, false)) { el.recAuto.checked = true; rec.autoOn = true; }
  const fromRemote = initRemote();
  renderChips();
  renderTally();
  renderRec();
  connect();
  loadModel().then(() => { renderChips(); renderRemote(); });
  if (!fromRemote) { startCamera(); }                  // from the remote the camera starts after the one-time guide
})();
