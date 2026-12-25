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
  const NUM_POSES = 3;
  const CAMERA_WIDTH = 640, CAMERA_HEIGHT = 480, CAMERA_FPS = 30;
  const CAMERA_MAX_WIDTH = 1280, CAMERA_MAX_HEIGHT = 720;   // never ask the camera for more than 720p (the recording uses the same stream)
  // recording (on this device only; nothing is uploaded)
  const REC_MIME_TYPES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const REC_BITS_PER_SECOND = 2500000;
  const REC_TIMESLICE_MS = 1000;      // the recorder hands over a chunk this often instead of holding the whole video
  const REC_MAX_MS = 6 * 60 * 1000;   // safety stop: longest run is 3 minutes
  const WALL0 = Date.now() - performance.now();   // wall clock = WALL0 + performance.now()
  const MIN_POSE_CONFIDENCE = 0.5;
  const CLOCK_SNAP_MS = 250;          // run clock: a status more than this off our estimate replaces it outright
  const RECIPE_FRESH_MS = 8000;       // a recipe belongs to a run only if it arrived within this long of that run's countdown starting
  const STATUS_STALE_MS = 4000;       // no status for this long while "playing": stop trusting the run clock
  const EXTRA_PERSON_MS = 2500;       // no run: a new person in view this long triggers a fresh calibration
  const MOVE_FLASH_MS = 1100;         // how long a detected move stays written over a player's head
  const LOG_MAX = 14;
  const FALLBACK_COLORS = ['#FF6B6B', '#4FB7FF', '#2ED3A6'];
  const MOVE_WORD = { jump: 'JUMP', duck: 'DUCK', left: 'LEFT', right: 'RIGHT' };
  const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
  const params = new URLSearchParams(window.location.search);
  const VIEW_KEY = 'runplay.camera.view';     // 'front' (camera beside the TV, facing the players) or 'back' (camera behind the players)
  function initialView() {
    const q = (params.get('view') || '').toLowerCase();
    if (q === 'back' || q === 'behind') { return 'back'; }
    if (q === 'front') { return 'front'; }
    try { return window.localStorage.getItem(VIEW_KEY) === 'back' ? 'back' : 'front'; } catch (e) { return 'front'; }
  }

  const $ = (id) => document.getElementById(id);
  const el = {
    video: $('video'), overlay: $('overlay'), stage: $('stage'), prompt: $('prompt'), callout: $('callout'),
    chipServer: $('chip-server'), chipTv: $('chip-tv'), chipRun: $('chip-run'), chipFps: $('chip-fps'),
    viewFront: $('view-front'), viewBack: $('view-back'), viewNote: $('view-note'),
    btnStart: $('btn-start'), btnCal: $('btn-calibrate'), btnSwitch: $('btn-switch'), btnFlip: $('btn-flip'), btnTest: $('btn-test'),
    rec: $('rec'), recTime: $('rec-time'), recAuto: $('rec-auto'), recText: $('rec-text'), btnRec: $('btn-rec'),
    recResult: $('rec-result'), recInfo: $('rec-info'), recHint: $('rec-hint'), btnSaveVideo: $('btn-save-video'),
    btnSaveJson: $('btn-save-json'), linkVideo: $('link-video'), linkJson: $('link-json'),
    dry: $('dry'), dryText: $('dry-text'), notice: $('notice'), tally: $('tally'), recipeLine: $('recipe-line'),
    testLine: $('test-line'), log: $('log')
  };
  const ctx = el.overlay.getContext('2d');

  const state = {
    // camera + model
    stream: null, facing: 'user', deviceIds: [], deviceIndex: -1, mirrored: true, selfie: true, view: initialView(),
    landmarker: null, modelState: 'loading', modelError: '', delegate: '',
    tracker: Detect.createTracker({ maxPlayers: NUM_POSES, cameraBehind: initialView() === 'back' }),
    flip: false, lastFrame: null, lastVideoTime: -1,
    // run
    recipe: null, recipeSource: '', recipeAt: 0, stale: false, players: [], scorer: null, mismatch: '',
    status: null, statusAt: 0, clockOffset: null, lastTMs: 0,
    serverUp: false, tvCount: 0, dryRun: true, judgesSent: 0,
    // display
    flashes: {}, cardFlash: {}, log: [], extraPeopleSince: 0,
    stats: { frames: 0, fps: 0, inferMs: 0, poses: 0, maxPoses: 0, startedAt: 0, recent: [], errors: [] }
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
    return {
      id: p ? p.id : 'slot' + slot,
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
      else if (msg.type === 'runinfo' && msg.recipe) { useRecipe(msg.recipe, 'the TV'); }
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
  function useRecipe(recipe, source) {
    if (!recipe || !Array.isArray(recipe.events) || !Array.isArray(recipe.players)) { return; }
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
    if (state.tracker.playerCount() !== state.players.length) { startCalibration(); }
    renderTally();
  }
  function resetScorer() {
    state.scorer = state.recipe ? Detect.createScorer(state.recipe) : null;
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
      recipe = window.RunPlayRecipe.build({ env: fam.env, minutes: 1, moves: ['jump', 'duck', 'dodge'], seed: Date.now() % 1000000, players: fam.players });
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
    const video = { width: { ideal: CAMERA_WIDTH, max: CAMERA_MAX_WIDTH }, height: { ideal: CAMERA_HEIGHT, max: CAMERA_MAX_HEIGHT }, frameRate: { ideal: CAMERA_FPS } };
    if (state.deviceIndex >= 0 && state.deviceIds[state.deviceIndex]) { video.deviceId = { exact: state.deviceIds[state.deviceIndex] }; }
    else { video.facingMode = state.facing; }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({ video: video, audio: false });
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
    applyView();
    el.video.srcObject = state.stream;
    try { await el.video.play(); } catch (e) { el.btnStart.hidden = false; }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      state.deviceIds = all.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => d.deviceId);
    } catch (e) { state.deviceIds = []; }
    keepAwake();
    startCalibration();
    scheduleFrame();
  }
  function stopCamera() {
    if (rec.recorder) { stopRecording('the camera was switched'); }
    if (state.stream) { state.stream.getTracks().forEach((t) => t.stop()); }
    state.stream = null;
  }
  function switchCamera() {
    const isPhone = /iPhone|iPad|Android/i.test(navigator.userAgent);
    if (!isPhone && state.deviceIds.length > 1) { state.deviceIndex = (state.deviceIndex + 1) % state.deviceIds.length; }
    else { state.deviceIndex = -1; state.facing = state.facing === 'user' ? 'environment' : 'user'; }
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
      recorder = new window.MediaRecorder(state.stream, opts);        // the camera stream itself: no skeleton, not mirrored
    } catch (e) { rec.error = 'Could not start recording: ' + (e && e.message ? e.message : e); noteError('Recording', e); renderRec(); return; }
    rec.recorder = recorder; rec.chunks = []; rec.bytes = 0; rec.error = ''; rec.stopReason = '';
    rec.startedBy = by; rec.recId = cleanId(state.status && state.status.recId);
    rec.startedPerf = performance.now(); rec.startedWall = Date.now();
    rec.log = { statuses: [], detections: [], verdicts: [] };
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
      video: { width: settings.width || el.video.videoWidth, height: settings.height || el.video.videoHeight, frameRate: settings.frameRate || null,
        facingMode: settings.facingMode || state.facing, bitsPerSecond: REC_BITS_PER_SECOND,
        note: 'Raw camera frames: not mirrored, no skeleton. Player-left is towards ' + (state.view === 'back' ? 'smaller' : 'larger') + ' x.' },
      recipe: state.recipe ? { id: state.recipe.id, title: state.recipe.title, durationMs: state.recipe.durationMs, source: state.recipeSource } : null,
      players: state.players.map((p, i) => ({ slot: i, id: p.id, name: p.name })),
      cameraPosition: state.view === 'back' ? 'behind players' : 'in front of players',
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
    if (rec.autoOn && !rec.recorder && running && !rec.suppress) {
      startRecording('run');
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

  // ---------- camera position ----------
  function applyView() {
    const back = state.view === 'back';
    // In front: mirror a selfie camera so it feels like a mirror. Behind: never mirror — it should look like
    // looking over the players' shoulders, with their left on the left of the picture.
    state.mirrored = state.selfie && !back;
    el.video.classList.toggle('mirrored', state.mirrored);
    el.viewFront.setAttribute('aria-pressed', String(!back));
    el.viewBack.setAttribute('aria-pressed', String(back));
    el.viewNote.textContent = back
      ? 'Camera behind the players, looking at their backs and the TV. Left and right are swapped to match. Backs are harder for the model: expect more misses.'
      : 'Camera beside or under the TV, looking at the players’ faces.';
    state.tracker.setCameraBehind(back);
  }
  function setView(view) {
    if (state.view === view) { return; }
    state.view = view;
    try { window.localStorage.setItem(VIEW_KEY, view); } catch (e) { /* private mode */ }
    applyView();
    startCalibration();
    addLog('info', 'Camera position: ' + (view === 'back' ? 'behind the players' : 'in front of the players') + '. Stand still to calibrate again.');
  }

  // ---------- calibration ----------
  function startCalibration() {
    state.tracker.setFlipOrder(state.flip);
    state.tracker.startCalibration(state.players.length);
    state.flashes = {};
  }

  // ---------- per-frame work ----------
  function scheduleFrame() {
    if (el.video.requestVideoFrameCallback) { el.video.requestVideoFrameCallback(onFrame); }
    else { window.requestAnimationFrame(onFrame); }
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
    try { result = state.landmarker.detectForVideo(v, now); }
    catch (e) { noteError('Pose detection', e); return; }
    const poses = (result && result.landmarks) || [];
    const took = performance.now() - now;

    const frame = state.tracker.update(now, poses);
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

    // moves -> flashes on the picture, and into the scorer when a known run is playing
    const rt = runClock(now);
    const live = !!state.scorer && !state.mismatch && rt !== null;
    for (const d of frame.detections) {
      state.flashes[d.slot] = { move: d.move, until: now + MOVE_FLASH_MS };
      if (rec.log) {
        const who = playerFor(d.slot);
        rec.log.detections.push({ wallMs: Math.round(WALL0 + now), runMs: rt === null ? null : Math.round(rt), slot: d.slot, playerId: who.id, name: who.name, move: d.move, strength: d.strength });
      }
      if (live && state.scorer.players[d.slot]) { state.scorer.noteDetection(state.scorer.players[d.slot].id, rt, d.move); }
      if (!live) { addLog('info', playerFor(d.slot).name + ': ' + MOVE_WORD[d.move].toLowerCase()); }
    }
    if (live) {
      for (const p of frame.people) {
        if (!p.calibrating && state.scorer.players[p.slot]) { state.scorer.notePresence(state.scorer.players[p.slot].id, rt, p.visible); }
      }
    }
    // Trying things out with no run: when somebody extra has been in the picture for a while, calibrate again to add them.
    // (With a run, the number of players comes from the recipe and extra people are ignored.)
    if (!state.players.length && state.tracker.isCalibrated() && state.tracker.playerCount() < NUM_POSES &&
        frame.validPoses > state.tracker.playerCount()) {
      if (!state.extraPeopleSince) { state.extraPeopleSince = now; }
      else if (now - state.extraPeopleSince > EXTRA_PERSON_MS) { state.extraPeopleSince = 0; startCalibration(); }
    } else { state.extraPeopleSince = 0; }

    resizeOverlay();
    draw(now);
    renderPrompt(frame);
  }

  function settleVerdicts() {
    // Runs on a timer as well as per frame, so verdicts still come out if the camera stalls.
    const rt = runClock();
    if (!state.scorer || state.mismatch || rt === null) { return; }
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
      if (r.outcome === 'missed' && !state.dryRun) { sendJudge(r); }
    }
  }

  // ---------- drawing ----------
  function resizeOverlay() {
    const v = el.video;
    const ratio = v.videoWidth + ' / ' + v.videoHeight;
    if (el.stage.style.aspectRatio !== ratio) { el.stage.style.aspectRatio = ratio; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(el.overlay.clientWidth * dpr), h = Math.round(el.overlay.clientHeight * dpr);
    if (el.overlay.width !== w || el.overlay.height !== h) { el.overlay.width = w; el.overlay.height = h; }
  }

  function draw(now) {
    const W = el.overlay.width, H = el.overlay.height;
    ctx.clearRect(0, 0, W, H);
    const lf = state.lastFrame;
    if (!lf) { return; }
    const X = (x) => (state.mirrored ? 1 - x : x) * W;       // mirror the drawing exactly like the preview
    const Y = (y) => y * H;
    const unit = Math.max(2, W / 220);
    const slotOfPose = {};
    for (const p of lf.frame.people) { if (p.poseIndex >= 0) { slotOfPose[p.poseIndex] = p; } }

    lf.poses.forEach((lm, i) => {
      const person = slotOfPose[i];
      const who = person ? playerFor(person.slot) : null;
      ctx.strokeStyle = who ? who.color : 'rgba(255,255,255,.45)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = who ? unit * 1.6 : unit;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [a, b] of BONES) {
        if (!lm[a] || !lm[b] || (lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) { continue; }
        ctx.moveTo(X(lm[a].x), Y(lm[a].y)); ctx.lineTo(X(lm[b].x), Y(lm[b].y));
      }
      ctx.stroke();
      if (lm[0]) { ctx.beginPath(); ctx.arc(X(lm[0].x), Y(lm[0].y), unit * 3, 0, Math.PI * 2); ctx.fill(); }
      if (!who || !lm[0]) { return; }
      // name tag above the head, and the move just detected
      const flash = state.flashes[person.slot];
      const text = (flash && flash.until > now) ? who.name + ': ' + MOVE_WORD[flash.move] + '!' : who.name;
      ctx.font = 'bold ' + Math.round(unit * 7) + 'px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';
      const tw = ctx.measureText(text).width, th = unit * 10;
      const tx = Math.min(W - tw - unit * 6, Math.max(unit, X(lm[0].x) - tw / 2 - unit * 2.5));
      const ty = Math.max(unit, Y(lm[0].y) - unit * 8 - th);
      ctx.fillStyle = (flash && flash.until > now) ? '#FFC93C' : who.color;
      ctx.beginPath(); ctx.roundRect(tx, ty, tw + unit * 5, th, unit * 3); ctx.fill();
      ctx.fillStyle = '#1F2140';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, tx + unit * 2.5, ty + th / 2 + unit * 0.4);
    });
  }

  // ---------- text on and around the picture ----------
  function renderPrompt(frame) {
    let html = '';
    if (state.modelState === 'loading') { html = 'Getting the pose model ready…'; }
    else if (state.modelState !== 'ready') { html = ''; }
    else if (frame) {
      const c = frame.calibration;
      const want = c.expected;
      if (c.state === 'waiting') {
        if (!c.seen) { html = 'Step back until the camera can see you from head to knees.'; }
        else if (want && c.seen !== want) { html = 'I can see ' + c.seen + ' of ' + want + ' players.<small>Everyone step into the picture, side by side.</small>'; }
        else { html = 'Stand still for 2 seconds…'; }
      } else if (c.state === 'collecting') {
        html = 'Stand still…<div class="bar"><i style="width:' + Math.round(c.progress * 100) + '%"></i></div>';
      }
    }
    if (el.prompt.dataset.html !== html) { el.prompt.dataset.html = html; el.prompt.innerHTML = html; el.prompt.hidden = !html; }
    else if (html && frame && frame.calibration.state === 'collecting') { el.prompt.innerHTML = html; }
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
    const rows = [];
    for (let i = 0; i < count; i++) {
      const who = playerFor(i);
      const person = people.find((p) => p.slot === i && !p.calibrating);
      const t = (state.scorer && state.scorer.tally[who.id]) || { done: 0, missed: 0, unseen: 0 };
      const row = document.createElement('div');
      const flash = state.cardFlash[who.id];
      row.className = 'player' + (person && !person.visible ? ' lost' : '') + (flash && flash.until > now ? ' flash-' + flash.kind : '');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = who.color;
      const name = document.createElement('span'); name.className = 'name'; name.textContent = who.name;
      const where = document.createElement('span'); where.className = 'where';
      const side = count === 1 ? '' : (i === 0 ? 'on the left of the row' : (i === count - 1 ? 'on the right of the row' : 'in the middle'));
      where.textContent = !state.tracker.isCalibrated() ? 'waiting for calibration'
        : (!person || !person.visible ? 'not in view' : (person.facingAway ? 'in view, but back to the camera?' : ('in view' + (side ? ', ' + side : ''))));
      name.append(where);
      const nums = document.createElement('span'); nums.className = 'nums';
      nums.innerHTML = '<span>did <b>' + t.done + '</b></span> · <span class="miss">missed <b>' + t.missed + '</b></span>' +
        (t.unseen ? ' · <span>not seen ' + t.unseen + '</span>' : '');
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
      line = 'Scoring “' + (state.recipe.title || 'run') + '” from ' + state.recipeSource + '. ' +
        (state.dryRun ? 'Dry run: the TV keeps its own scores.' : 'Misses are sent to the TV (' + state.judgesSent + ' so far).') +
        ' Left of the row means left as the players look at the TV.';
    } else { line = 'No run yet. Moves you make are shown on the picture so you can try things out.'; }
    el.recipeLine.textContent = line;
  }

  // ---------- wiring ----------
  el.viewFront.addEventListener('click', () => setView('front'));
  el.viewBack.addEventListener('click', () => setView('back'));
  el.btnStart.addEventListener('click', startCamera);
  el.btnSwitch.addEventListener('click', switchCamera);
  el.btnCal.addEventListener('click', startCalibration);
  el.btnFlip.addEventListener('click', () => {
    state.flip = !state.flip;
    el.btnFlip.setAttribute('aria-pressed', String(state.flip));
    startCalibration();
  });
  el.btnTest.addEventListener('click', startTestRun);
  el.dry.addEventListener('change', () => {
    state.dryRun = el.dry.checked;
    el.dryText.textContent = state.dryRun ? 'results stay on this page; nothing is sent to the TV' : 'OFF — a miss turns that player’s star into an oops on the TV';
    renderTally();
  });
  el.recAuto.addEventListener('change', () => {
    rec.autoOn = el.recAuto.checked;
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
  window.setInterval(() => { renderChips(); renderTally(); renderRec(); }, 500);

  // For checking the page from a script or the console; read only.
  window.runplayCamera = {
    thresholds: T,
    snapshot: () => ({
      model: state.modelState, modelError: state.modelError, delegate: state.delegate, camera: !!state.stream,
      video: el.video.videoWidth + 'x' + el.video.videoHeight, mirrored: state.mirrored, view: state.view,
      frames: state.stats.frames, fps: Math.round(state.stats.fps * 10) / 10, inferMs: Math.round(state.stats.inferMs * 10) / 10,
      avgFps: state.stats.frames > 1 ? Math.round(state.stats.frames * 10000 / (performance.now() - state.stats.startedAt)) / 10 : 0,
      poses: state.stats.poses, maxPoses: state.stats.maxPoses,
      calibrated: state.tracker.isCalibrated(), players: state.tracker.playerCount(),
      calibration: state.lastFrame ? state.lastFrame.frame.calibration : null,
      metrics: state.lastFrame ? state.lastFrame.frame.people.map((p) => p.metrics) : [],
      runClock: runClock(), status: state.status ? state.status.state : null, recipe: state.recipe ? state.recipe.id : null,
      recipeSource: state.recipeSource, mismatch: state.mismatch, dryRun: state.dryRun, judgesSent: state.judgesSent,
      tally: state.scorer ? state.scorer.tally : null, results: state.scorer ? state.scorer.results.slice() : [],
      log: state.log.map((l) => l.text), errors: state.stats.errors.slice(),
      recording: { supported: rec.supported, mime: rec.mime, on: !!rec.recorder, startedBy: rec.startedBy, bytes: rec.bytes, chunks: rec.chunks.length,
        error: rec.error, last: rec.last ? { video: rec.last.videoFile.name, type: rec.last.videoFile.type, bytes: rec.last.videoFile.size, json: rec.last.jsonFile.name, durationMs: rec.last.durationMs } : null }
    }),
    lastRecording: () => rec.last
  };

  applyView();
  renderChips();
  renderTally();
  renderRec();
  connect();
  loadModel().then(renderChips);
  startCamera();
})();
