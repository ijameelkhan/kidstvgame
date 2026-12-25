/* RunPlay camera scoring: pure move detection and scoring. No DOM, no camera, no network.
   Browser: defines the global RunPlayDetect. Node: module.exports (see test/detect.test.js).

   INPUT
     Each frame: a timestamp in ms and a list of poses. A pose is the 33-point MediaPipe Pose
     landmark list: [{ x, y, z, visibility }, ...] with x and y normalised to 0..1 of the RAW camera
     frame (x grows to the right of the image, y grows DOWNWARDS). Never pass mirrored coordinates:
     the page mirrors the preview only when drawing.

   LEFT / RIGHT
     Everything here is from the PLAYER's point of view, with the player facing the TV and the camera
     standing next to the TV looking back at the players. In a raw (un-mirrored) camera frame a person
     facing the camera has their own left side at the LARGER x. So:
       - "left"  = the player's body moves or leans towards larger raw x,
       - player 1 (the left-hand runner on the TV) = the person with the LARGEST raw x.
     Set option mirroredInput:true only if a camera hands you frames that are already mirrored.

   CAMERA BEHIND THE PLAYERS
     Option cameraBehind:true (or setCameraBehind) is for a camera that looks over the players'
     shoulders at the TV. Then a player's own left is towards the SMALLER raw x, so both the left/right
     mapping and the player order flip. Nothing else changes.

   LANDMARK LABELS
     Jump, duck, left, right, calibration and tracking use only the MIDPOINTS of the two shoulders, the
     two hips and the two knees, so it does not matter which shoulder the model calls "left" (from behind
     the labels can be swapped or flicker). The only use of left-vs-right labels is the "facingAway" hint
     (shoulders the wrong way round), which is informational and switched off when cameraBehind is set. */
var RunPlayDetect = (function () {
  'use strict';

  // ---------------------------------------------------------------------------------------------
  // Thresholds. Distances are in "torso lengths" (shoulder line to hip line of that person, measured
  // while standing still), so the same numbers work for a small child far away and an adult close up.
  // ---------------------------------------------------------------------------------------------
  var T = {
    // --- which landmarks count as seen ---
    MIN_SHOULDER_VISIBILITY: 0.5,   // both shoulders must be at least this visible
    MIN_HIP_VISIBILITY: 0.2,        // hips may be half hidden (ducking low, table edge)
    MIN_KNEE_VISIBILITY: 0.5,       // knees are optional; used for ducks only when clearly seen
    MIN_TORSO: 0.03,                // torso shorter than 3% of the frame height: too far away, ignore

    // --- calibration ("stand still for 2 seconds") ---
    CALIB_MS: 2000,                 // how long everybody has to stand still
    CALIB_MIN_FRAMES: 10,           // and at least this many frames in that time
    CALIB_STILL_TOL: 0.18,          // moving more than this (torso lengths) restarts the 2 seconds

    // --- keeping the same person in the same slot ---
    MATCH_MAX: 1.3,                 // a pose this far (torso lengths) from where a player was is someone else
    MATCH_GROW_PER_S: 1.5,          // allowed distance grows this much per second while the player is lost
    LOST_FREE_MS: 2500,             // lost this long: take the nearest unclaimed person, however far
    GAP_RESET_MS: 400,              // not seen for this long: forget speed/smoothing when they come back
    SETTLE_MS: 250,                 // and ignore moves for this long after they come back
    LOST_REBASE_MS: 1000,           // not seen for this long: they may have moved, so on return ...
    RETURN_REBASE_MS: 700,          // ... watch for this long (no moves counted), then take that as their standing pose
    SMOOTH_MS: 50,                  // smoothing time constant for landmark jitter
    HISTORY_MS: 3000,               // how much per-player history is kept

    // --- jump: shoulders AND hips go up fast ---
    JUMP_RISE: 0.16,                // shoulders at least this far above standing height
    JUMP_HIP_RISE: 0.12,            // hips too (rules out a shrug or raised arms)
    JUMP_MIN_SPEED: 0.9,            // peak upward speed, torso lengths per second (rules out tiptoes / walking closer)
    JUMP_SPEED_LOOKBACK_MS: 350,    // the fast rise must have happened within this time
    SPEED_SPAN_MS: 90,              // speed is measured over about this long
    POST_JUMP_GUARD_MS: 500,        // the landing crouch after a jump is not a duck

    // --- duck: shoulders drop and stay down, with hips down or body folded or knees bent ---
    DUCK_DROP: 0.30,                // shoulders at least this far below standing height
    DUCK_HIP_DROP: 0.12,            // ... and hips this far down (squat)
    DUCK_TORSO_SQUASH: 0.82,        // ... or torso looks this much shorter (bending forward)
    DUCK_THIGH_SQUASH: 0.75,        // ... or hip-to-knee height shrinks to this (knees bent), if knees are seen
    DUCK_HOLD_MS: 200,              // held this long (the quick dip before a jump is shorter)

    // --- lean / dodge left or right ---
    LEAN_SHIFT: 0.35,               // whole body steps sideways this far
    LEAN_TILT: 0.22,                // or shoulders move this far sideways relative to hips (about 12 degrees)
    LEAN_HOLD_MS: 140,              // held this long

    // --- re-arming: after a move fires it cannot fire again until the body is back near standing ---
    REARM_FRACTION: 0.45,           // "back" = below this fraction of the trigger threshold

    // --- baseline follows the player slowly (kids drift around) ---
    QUIET_RISE: 0.07,               // "quiet" = within these of the baseline ...
    QUIET_SHIFT: 0.12,
    QUIET_TILT: 0.09,
    BASE_ADAPT_MS: 4000,            // ... then the baseline creeps to the current pose with this time constant
    REBASE_STILL_MS: 2500,          // standing still somewhere else for this long ...
    REBASE_TOL: 0.10,               // (still = everything within this range) ...
    REBASE_MIN_FRAMES: 12,          // ... becomes the new baseline

    // --- scoring window (ms). Children move when they HEAR the call, well before the obstacle arrives, so the
    //     window opens at the call-out (event.t, when the banner and voice start), not at the hit time. ---
    REACTION_FLOOR_MS: 300,         // a move sooner than this after the call-out started cannot be a reaction to it
    WINDOW_AFTER_MS: 900,           // a move this long after hitT still counts; the verdict is given at hitT + this
    TRICK_FROM_CALL_MS: 500,        // trick call: moving any time from call-out + this until hitT + WINDOW_AFTER_MS is "fell for it"
    MIN_SEEN_FRACTION: 0.5,         // player must be seen in at least this share of the window's frames ...
    MIN_WINDOW_FRAMES: 3            // ... and in at least this many, otherwise the verdict is "not seen" (never an oops)
  };

  var MOVES = ['jump', 'duck', 'left', 'right'];
  var LM = { NOSE: 0, L_SHOULDER: 11, R_SHOULDER: 12, L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26 };

  function vis(p) { return (p && typeof p.visibility === 'number') ? p.visibility : 1; }
  function ok(p) { return !!p && isFinite(p.x) && isFinite(p.y); }

  // One pose -> the few numbers everything else uses, or null if the body is not clearly seen.
  function features(lm) {
    if (!lm || lm.length < 27) { return null; }
    var ls = lm[LM.L_SHOULDER], rs = lm[LM.R_SHOULDER], lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
    if (!ok(ls) || !ok(rs) || !ok(lh) || !ok(rh)) { return null; }
    if (vis(ls) < T.MIN_SHOULDER_VISIBILITY || vis(rs) < T.MIN_SHOULDER_VISIBILITY) { return null; }
    if (vis(lh) < T.MIN_HIP_VISIBILITY || vis(rh) < T.MIN_HIP_VISIBILITY) { return null; }
    var sx = (ls.x + rs.x) / 2, sy = (ls.y + rs.y) / 2;
    var hx = (lh.x + rh.x) / 2, hy = (lh.y + rh.y) / 2;
    var torso = Math.sqrt((sx - hx) * (sx - hx) + (sy - hy) * (sy - hy));
    if (!(torso >= T.MIN_TORSO)) { return null; }
    var lk = lm[LM.L_KNEE], rk = lm[LM.R_KNEE];
    var thigh = null;
    if (ok(lk) && ok(rk) && vis(lk) >= T.MIN_KNEE_VISIBILITY && vis(rk) >= T.MIN_KNEE_VISIBILITY) {
      thigh = (lk.y + rk.y) / 2 - hy;
    }
    return {
      cx: (sx + hx) / 2, cy: (sy + hy) / 2,
      sx: sx, sy: sy, hx: hx, hy: hy,
      torso: torso,
      thigh: thigh,
      shoulderDx: ls.x - rs.x       // > 0 when facing an un-mirrored camera
    };
  }

  function copyFeat(f) {
    return { cx: f.cx, cy: f.cy, sx: f.sx, sy: f.sy, hx: f.hx, hy: f.hy, torso: f.torso, thigh: f.thigh, shoulderDx: f.shoulderDx };
  }

  // ---------------------------------------------------------------------------------------------
  // Tracker: poses in, per-player moves out.
  // ---------------------------------------------------------------------------------------------
  function createTracker(options) {
    options = options || {};
    var maxPlayers = options.maxPlayers || 3;
    var mirroredInput = !!options.mirroredInput;
    var cameraBehind = !!options.cameraBehind;
    var sign = 1;                                    // +1: player's left is towards larger raw x
    function setSign() { sign = (mirroredInput ? -1 : 1) * (cameraBehind ? -1 : 1); }
    setSign();
    var flipOrder = !!options.flipOrder;

    var slots = [];                                  // calibrated players, in player order
    var calib = { state: 'idle', expected: 0, startT: 0, frames: 0, seen: 0, cands: [] };

    function orderPoses(list) {
      // Player order: left to right as the players face the TV = largest raw x first.
      var dir = sign * (flipOrder ? -1 : 1);
      return list.slice().sort(function (a, b) { return dir * (b.f.cx - a.f.cx); });
    }

    function startCalibration(expectedCount) {
      calib = { state: 'waiting', expected: Math.max(0, Math.min(maxPlayers, expectedCount || 0)), startT: 0, frames: 0, seen: 0, cands: [] };
      slots = [];
    }

    function newSlot(index, base) {
      return {
        index: index,
        base: base,                 // standing pose: { cx, sy, hy, lean, torso, thigh }
        s: null,                    // smoothed current features
        lastT: -Infinity,           // last time seen
        lastC: { x: base.cx, y: (base.sy + base.hy) / 2 },
        settleUntil: -Infinity,
        rebaseAt: null,             // set when the player comes back after a long absence
        hist: [],                   // { t, rise, sy, hy, cx, lean, torso, thigh }
        armed: { jump: true, duck: true, left: true, right: true },
        since: { duck: null, left: null, right: null },
        lastJumpT: -Infinity,
        visible: false,
        metrics: null
      };
    }

    function calibrationStep(t, valid) {
      var list = orderPoses(valid).slice(0, maxPlayers);
      calib.seen = list.length;
      var wanted = calib.expected || list.length;
      if (!list.length || list.length !== wanted || (calib.cands.length && calib.cands.length !== list.length)) {
        calib.state = 'waiting'; calib.cands = []; calib.frames = 0; calib.startT = 0;
        return;
      }
      var i, c, f;
      if (!calib.cands.length) {
        calib.startT = t; calib.frames = 0;
        for (i = 0; i < list.length; i++) {
          f = list[i].f;
          calib.cands.push({ anchor: copyFeat(f), n: 0, cx: 0, sy: 0, hy: 0, lean: 0, torso: 0, thigh: 0, thighN: 0, dx: 0 });
        }
      }
      for (i = 0; i < list.length; i++) {
        f = list[i].f; c = calib.cands[i];
        var tol = T.CALIB_STILL_TOL * c.anchor.torso;
        if (Math.abs(f.cx - c.anchor.cx) > tol || Math.abs(f.sy - c.anchor.sy) > tol || Math.abs(f.hy - c.anchor.hy) > tol) {
          calib.state = 'waiting'; calib.cands = []; calib.frames = 0; calib.startT = 0;   // somebody moved: start again
          return;
        }
      }
      for (i = 0; i < list.length; i++) {
        f = list[i].f; c = calib.cands[i];
        c.n++; c.cx += f.cx; c.sy += f.sy; c.hy += f.hy; c.lean += (f.sx - f.hx); c.torso += f.torso; c.dx += f.shoulderDx;
        if (f.thigh !== null) { c.thigh += f.thigh; c.thighN++; }
      }
      calib.frames++;
      calib.state = 'collecting';
      if (t - calib.startT >= T.CALIB_MS && calib.frames >= T.CALIB_MIN_FRAMES) {
        slots = [];
        for (i = 0; i < calib.cands.length; i++) {
          c = calib.cands[i];
          var base = {
            cx: c.cx / c.n, sy: c.sy / c.n, hy: c.hy / c.n, lean: c.lean / c.n, torso: c.torso / c.n,
            thigh: c.thighN >= c.n / 2 ? c.thigh / c.thighN : null,
            // shoulders the wrong way round: back to camera or mirrored feed (a hint only; labels are not trusted from behind)
            facingAway: !cameraBehind && sign * (c.dx / c.n) < -0.25 * (c.torso / c.n)
          };
          var slot = newSlot(i, base);
          slot.lastT = t;
          slots.push(slot);
        }
        calib.state = 'done';
      }
    }

    function assign(t, valid) {
      // Greedy nearest-centre matching, closest pairs first.
      var pairs = [], i, j;
      for (i = 0; i < slots.length; i++) {
        var sl = slots[i];
        var lostMs = isFinite(sl.lastT) ? Math.max(0, t - sl.lastT) : 0;
        var limit = lostMs >= T.LOST_FREE_MS ? Infinity : T.MATCH_MAX + T.MATCH_GROW_PER_S * lostMs / 1000;
        for (j = 0; j < valid.length; j++) {
          var f = valid[j].f;
          var dx = f.cx - sl.lastC.x, dy = f.cy - sl.lastC.y;
          var d = Math.sqrt(dx * dx + dy * dy) / sl.base.torso;
          if (d <= limit) { pairs.push({ d: d, i: i, j: j }); }
        }
      }
      pairs.sort(function (a, b) { return a.d - b.d; });
      var slotTaken = {}, poseTaken = {}, out = {};
      for (i = 0; i < pairs.length; i++) {
        var p = pairs[i];
        if (slotTaken[p.i] || poseTaken[p.j]) { continue; }
        slotTaken[p.i] = true; poseTaken[p.j] = true;
        out[p.i] = valid[p.j];
      }
      return out;
    }

    function maxSpeed(hist, t) {
      // Peak upward speed of the shoulders (torso lengths per second) over the recent past.
      var best = 0, k = 0;
      for (var i = 0; i < hist.length; i++) {
        var a = hist[i];
        if (a.t < t - T.JUMP_SPEED_LOOKBACK_MS - T.SPEED_SPAN_MS) { continue; }
        if (k <= i) { k = i + 1; }
        while (k < hist.length && hist[k].t - a.t < T.SPEED_SPAN_MS) { k++; }
        if (k >= hist.length) { break; }
        var b = hist[k];
        if (b.t - a.t > T.SPEED_SPAN_MS * 4) { continue; }      // a hole in the data: not a speed
        var v = (b.rise - a.rise) / ((b.t - a.t) / 1000);
        if (v > best) { best = v; }
      }
      return best;
    }

    function rebaseIfSettled(sl, t) {
      var h = sl.hist, n = 0, first = null;
      var lo = { sy: Infinity, hy: Infinity, cx: Infinity, lean: Infinity }, hi = { sy: -Infinity, hy: -Infinity, cx: -Infinity, lean: -Infinity };
      var sum = { sy: 0, hy: 0, cx: 0, lean: 0, torso: 0, thigh: 0, thighN: 0 };
      for (var i = h.length - 1; i >= 0; i--) {
        var e = h[i];
        if (e.t < t - T.REBASE_STILL_MS) { first = e; break; }
        n++;
        lo.sy = Math.min(lo.sy, e.sy); hi.sy = Math.max(hi.sy, e.sy);
        lo.hy = Math.min(lo.hy, e.hy); hi.hy = Math.max(hi.hy, e.hy);
        lo.cx = Math.min(lo.cx, e.cx); hi.cx = Math.max(hi.cx, e.cx);
        lo.lean = Math.min(lo.lean, e.lean); hi.lean = Math.max(hi.lean, e.lean);
        sum.sy += e.sy; sum.hy += e.hy; sum.cx += e.cx; sum.lean += e.lean; sum.torso += e.torso;
        if (e.thigh !== null) { sum.thigh += e.thigh; sum.thighN++; }
      }
      if (!first || n < T.REBASE_MIN_FRAMES) { return false; }   // need history covering the whole period
      var squashed = (sum.torso / n) <= T.DUCK_TORSO_SQUASH * sl.base.torso ||
                     (sl.base.thigh && sum.thighN >= n / 2 && (sum.thigh / sum.thighN) <= T.DUCK_THIGH_SQUASH * sl.base.thigh);
      if (squashed) { return false; }                             // crouching or sitting is not a new standing pose
      var tol = T.REBASE_TOL * sl.base.torso;
      if (hi.sy - lo.sy > tol || hi.hy - lo.hy > tol || hi.cx - lo.cx > tol || hi.lean - lo.lean > tol) { return false; }
      sl.base.sy = sum.sy / n; sl.base.hy = sum.hy / n; sl.base.cx = sum.cx / n; sl.base.lean = sum.lean / n;
      sl.base.torso = sum.torso / n;
      if (sum.thighN >= n / 2) { sl.base.thigh = sum.thigh / sum.thighN; }
      sl.armed = { jump: true, duck: true, left: true, right: true };
      sl.since = { duck: null, left: null, right: null };
      return true;
    }

    function held(sl, key, cond, t, holdMs) {
      if (!cond) { sl.since[key] = null; return false; }
      if (sl.since[key] === null) { sl.since[key] = t; }
      return t - sl.since[key] >= holdMs;
    }

    function stepSlot(sl, f, t, out) {
      var gap = t - sl.lastT;
      var fresh = !sl.s || gap > T.GAP_RESET_MS;
      if (fresh) {
        sl.s = copyFeat(f);
        sl.hist = [];
        sl.since = { duck: null, left: null, right: null };
        if (isFinite(sl.lastT) && gap > T.GAP_RESET_MS) { sl.settleUntil = t + T.SETTLE_MS; }
        if (isFinite(sl.lastT) && gap > T.LOST_REBASE_MS) {
          sl.rebaseAt = t + T.RETURN_REBASE_MS;
          sl.settleUntil = sl.rebaseAt + T.SETTLE_MS;
        }
      } else {
        var a = 1 - Math.exp(-Math.max(1, gap) / T.SMOOTH_MS);
        var s = sl.s, keys = ['cx', 'cy', 'sx', 'sy', 'hx', 'hy', 'torso'];
        for (var k = 0; k < keys.length; k++) { s[keys[k]] += (f[keys[k]] - s[keys[k]]) * a; }
        s.thigh = (f.thigh === null) ? null : (s.thigh === null ? f.thigh : s.thigh + (f.thigh - s.thigh) * a);
      }
      sl.lastT = t;
      sl.lastC = { x: f.cx, y: f.cy };
      sl.visible = true;

      var b = sl.base, cur = sl.s;
      var rise = (b.sy - cur.sy) / b.torso;
      var hipRise = (b.hy - cur.hy) / b.torso;
      var shift = sign * (cur.cx - b.cx) / b.torso;
      var lean = cur.sx - cur.hx;
      var tilt = sign * (lean - b.lean) / b.torso;
      var torsoRatio = cur.torso / b.torso;
      var thighRatio = (cur.thigh !== null && b.thigh !== null && b.thigh > 0) ? cur.thigh / b.thigh : null;

      sl.hist.push({ t: t, rise: rise, sy: cur.sy, hy: cur.hy, cx: cur.cx, lean: lean, torso: cur.torso, thigh: cur.thigh });
      while (sl.hist.length && sl.hist[0].t < t - T.HISTORY_MS) { sl.hist.shift(); }
      var speed = maxSpeed(sl.hist, t);

      sl.metrics = { rise: rise, hipRise: hipRise, shift: shift, tilt: tilt, torsoRatio: torsoRatio, thighRatio: thighRatio, upSpeed: speed };

      if (sl.rebaseAt !== null && t >= sl.rebaseAt) {
        // Back after a long absence: whatever they have been doing since they came back is the new standing pose.
        var m = { sy: 0, hy: 0, cx: 0, lean: 0, torso: 0 }, hn = sl.hist.length;
        for (var q = 0; q < hn; q++) {
          m.sy += sl.hist[q].sy; m.hy += sl.hist[q].hy; m.cx += sl.hist[q].cx; m.lean += sl.hist[q].lean; m.torso += sl.hist[q].torso;
        }
        b.sy = m.sy / hn; b.hy = m.hy / hn; b.cx = m.cx / hn; b.lean = m.lean / hn; b.torso = m.torso / hn;
        if (cur.thigh !== null) { b.thigh = cur.thigh; }
        sl.rebaseAt = null;
        sl.hist = [];
        sl.armed = { jump: true, duck: true, left: true, right: true };
        sl.since = { duck: null, left: null, right: null };
        return;
      }
      if (t < sl.settleUntil) { return; }

      var R = T.REARM_FRACTION;
      function fire(move, strength) {
        sl.armed[move] = false;
        out.push({ t: t, slot: sl.index, move: move, strength: Math.round(strength * 100) / 100 });
      }

      // jump
      if (sl.armed.jump && rise >= T.JUMP_RISE && hipRise >= T.JUMP_HIP_RISE && speed >= T.JUMP_MIN_SPEED) {
        sl.lastJumpT = t;
        sl.since.duck = null;
        fire('jump', rise);
      } else if (!sl.armed.jump && rise < T.JUMP_RISE * R) {
        sl.armed.jump = true;
      }

      // duck
      var drop = -rise;
      var folded = (-hipRise) >= T.DUCK_HIP_DROP || torsoRatio <= T.DUCK_TORSO_SQUASH ||
                   (thighRatio !== null && thighRatio <= T.DUCK_THIGH_SQUASH);
      var duckCond = drop >= T.DUCK_DROP && folded && (t - sl.lastJumpT) > T.POST_JUMP_GUARD_MS;
      var duckHeld = held(sl, 'duck', duckCond, t, T.DUCK_HOLD_MS);
      if (sl.armed.duck && duckHeld) { fire('duck', drop); }
      else if (!sl.armed.duck && drop < T.DUCK_DROP * R) { sl.armed.duck = true; }

      // left / right
      var leftCond = shift >= T.LEAN_SHIFT || tilt >= T.LEAN_TILT;
      var rightCond = shift <= -T.LEAN_SHIFT || tilt <= -T.LEAN_TILT;
      var leftHeld = held(sl, 'left', leftCond && !rightCond, t, T.LEAN_HOLD_MS);
      var rightHeld = held(sl, 'right', rightCond && !leftCond, t, T.LEAN_HOLD_MS);
      var centred = Math.abs(shift) < T.LEAN_SHIFT * R && Math.abs(tilt) < T.LEAN_TILT * R;
      if (sl.armed.left && leftHeld) { fire('left', Math.max(shift / T.LEAN_SHIFT, tilt / T.LEAN_TILT)); }
      if (sl.armed.right && rightHeld) { fire('right', Math.max(-shift / T.LEAN_SHIFT, -tilt / T.LEAN_TILT)); }
      if (centred) { sl.armed.left = true; sl.armed.right = true; }

      // baseline: creep while quiet, or jump to a new standing place after standing still there
      var quiet = Math.abs(rise) < T.QUIET_RISE && Math.abs(hipRise) < T.QUIET_RISE &&
                  Math.abs(shift) < T.QUIET_SHIFT && Math.abs(tilt) < T.QUIET_TILT;
      if (quiet && !fresh) {
        var g = 1 - Math.exp(-Math.max(1, gap) / T.BASE_ADAPT_MS);
        b.sy += (cur.sy - b.sy) * g; b.hy += (cur.hy - b.hy) * g; b.cx += (cur.cx - b.cx) * g;
        b.lean += (lean - b.lean) * g; b.torso += (cur.torso - b.torso) * g;
        if (cur.thigh !== null && b.thigh !== null) { b.thigh += (cur.thigh - b.thigh) * g; }
      } else if (!quiet) {
        rebaseIfSettled(sl, t);
      }
    }

    // Feed one frame. Returns { people, detections, calibration }.
    function update(t, poses) {
      var valid = [], i;
      poses = poses || [];
      for (i = 0; i < poses.length; i++) {
        var f = features(poses[i]);
        if (f) { valid.push({ f: f, poseIndex: i }); }
      }
      var detections = [];
      var people = [];

      if (calib.state === 'waiting' || calib.state === 'collecting') {
        calibrationStep(t, valid);
        var ordered = orderPoses(valid).slice(0, maxPlayers);
        for (i = 0; i < ordered.length; i++) {
          people.push({ slot: i, poseIndex: ordered[i].poseIndex, visible: true, calibrating: true, metrics: null });
        }
      } else if (slots.length) {
        var match = assign(t, valid);
        for (i = 0; i < slots.length; i++) {
          var sl = slots[i];
          if (match[i]) {
            stepSlot(sl, match[i].f, t, detections);
            people.push({ slot: i, poseIndex: match[i].poseIndex, visible: true, calibrating: false, metrics: sl.metrics, facingAway: !!sl.base.facingAway });
          } else {
            sl.visible = false;
            people.push({ slot: i, poseIndex: -1, visible: false, calibrating: false, metrics: null, lostMs: isFinite(sl.lastT) ? t - sl.lastT : null });
          }
        }
      }

      return {
        people: people,
        detections: detections,
        validPoses: valid.length,
        calibration: {
          state: calib.state,
          expected: calib.expected,
          seen: (calib.state === 'done' || calib.state === 'idle') ? valid.length : calib.seen,
          progress: calib.state === 'collecting' ? Math.max(0, Math.min(1, (t - calib.startT) / T.CALIB_MS))
                  : (calib.state === 'done' ? 1 : 0)
        }
      };
    }

    return {
      update: update,
      startCalibration: startCalibration,
      isCalibrated: function () { return calib.state === 'done' && slots.length > 0; },
      playerCount: function () { return slots.length; },
      setFlipOrder: function (v) { flipOrder = !!v; },
      // Changes the left/right mapping and the player order: calibrate again afterwards.
      setCameraBehind: function (v) { cameraBehind = !!v; setSign(); },
      baseline: function (i) { return slots[i] ? slots[i].base : null; }
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Scorer: recipe + detections (in run-clock ms) -> did it / missed / not seen, per player per event.
  // ---------------------------------------------------------------------------------------------

  // The people the camera should expect: everyone except scripted "funny" characters, in recipe order
  // (recipe order is left to right on the TV).
  function cameraPlayers(recipe) {
    var out = [];
    var ps = (recipe && recipe.players) || [];
    for (var i = 0; i < ps.length; i++) {
      if (ps[i] && ps[i].mode !== 'funny') { out.push(ps[i]); }
    }
    return out;
  }

  function createScorer(recipe) {
    var players = cameraPlayers(recipe);
    var events = (recipe && recipe.events) || [];
    var next = 0;
    var dets = {};        // playerId -> [{ t, move }]
    var seen = {};        // playerId -> [{ t, v }]
    var results = [];
    var tally = {};
    players.forEach(function (p) { dets[p.id] = []; seen[p.id] = []; tally[p.id] = { done: 0, missed: 0, unseen: 0 }; });

    function windowOf(ev) {
      return {
        from: Math.min(ev.t + (ev.trick ? T.TRICK_FROM_CALL_MS : T.REACTION_FLOOR_MS), ev.hitT),
        to: ev.hitT + T.WINDOW_AFTER_MS
      };
    }
    function scoredPlayers(ev) {
      if (!ev || ev.type !== 'move') { return []; }       // questions (doors) are not scored by the camera
      return players.filter(function (p) { return ev.target === 'all' || ev.target === p.id; });
    }

    function noteDetection(playerId, tRun, move) {
      if (dets[playerId]) { dets[playerId].push({ t: tRun, move: move }); }
    }
    function notePresence(playerId, tRun, visible) {
      if (seen[playerId]) { seen[playerId].push({ t: tRun, v: !!visible }); }
    }

    function judge(ev, index, p) {
      var w = windowOf(ev);
      var frames = 0, vis = 0, i;
      var s = seen[p.id];
      for (i = 0; i < s.length; i++) {
        if (s[i].t >= w.from && s[i].t <= w.to) { frames++; if (s[i].v) { vis++; } }
      }
      var inWin = [];
      var d = dets[p.id];
      for (i = 0; i < d.length; i++) {
        if (d[i].t >= w.from && d[i].t <= w.to) { inWin.push(d[i]); }
      }
      var res = {
        eventIndex: index, playerId: p.id, name: p.name, expected: ev.move, trick: !!ev.trick,
        callT: ev.t, hitT: ev.hitT, windowFrom: w.from, windowTo: w.to,
        outcome: '', note: '',
        moveT: null,          // run-clock time of the move that decided it (null if none)
        deltaMs: null,        // moveT - hitT: negative = before the obstacle arrived
        moves: inWin.map(function (x) { return { move: x.move, t: Math.round(x.t), deltaMs: Math.round(x.t - ev.hitT) }; })
      };
      var hit = inWin.filter(function (x) { return x.move === ev.move; })[0];
      if (!ev.trick && hit) {
        res.outcome = 'done';
        res.moveT = Math.round(hit.t); res.deltaMs = Math.round(hit.t - ev.hitT);
        res.note = (hit.t >= ev.hitT ? '+' : '−') + (Math.abs(hit.t - ev.hitT) / 1000).toFixed(1) + ' s';
      } else if (vis < T.MIN_WINDOW_FRAMES || vis < frames * T.MIN_SEEN_FRACTION) {
        res.outcome = 'unseen';
        res.note = 'not in view';
      } else if (ev.trick) {
        res.outcome = inWin.length ? 'missed' : 'done';
        if (inWin.length) { res.moveT = Math.round(inWin[0].t); res.deltaMs = Math.round(inWin[0].t - ev.hitT); }
        res.note = inWin.length ? 'moved (' + inWin[0].move + ') on a trick call' : 'stayed still';
      } else {
        res.outcome = 'missed';
        res.note = inWin.length ? 'did ' + inWin[0].move + ' instead' : 'no ' + ev.move + ' seen';
      }
      return res;
    }

    // Call often with the current run clock. Returns verdicts that have just become final.
    function advance(tRun) {
      var fresh = [];
      while (next < events.length) {
        var ev = events[next];
        if (windowOf(ev).to > tRun) { break; }
        var ps = scoredPlayers(ev);
        for (var i = 0; i < ps.length; i++) {
          var r = judge(ev, next, ps[i]);
          tally[ps[i].id][r.outcome]++;
          results.push(r);
          fresh.push(r);
        }
        next++;
      }
      var keepFrom = tRun - 20000;
      players.forEach(function (p) {
        while (dets[p.id].length && dets[p.id][0].t < keepFrom) { dets[p.id].shift(); }
        while (seen[p.id].length && seen[p.id][0].t < keepFrom) { seen[p.id].shift(); }
      });
      return fresh;
    }

    // Joined a run that is already going: forget events whose window has closed, without verdicts.
    function skipTo(tRun) {
      while (next < events.length && windowOf(events[next]).to <= tRun) { next++; }
    }

    // The scored event that is next or in progress at tRun: { index, event, window, players } or null.
    function upcoming(tRun) {
      for (var i = next; i < events.length; i++) {
        var ps = scoredPlayers(events[i]);
        if (ps.length) { return { index: i, event: events[i], window: windowOf(events[i]), players: ps }; }
      }
      return null;
    }

    return {
      players: players,
      noteDetection: noteDetection,
      notePresence: notePresence,
      advance: advance,
      skipTo: skipTo,
      upcoming: upcoming,
      results: results,
      tally: tally,
      windowOf: windowOf
    };
  }

  return {
    THRESHOLDS: T,
    MOVES: MOVES,
    LM: LM,
    features: features,
    createTracker: createTracker,
    createScorer: createScorer,
    cameraPlayers: cameraPlayers
  };
})();

if (typeof module !== 'undefined') { module.exports = RunPlayDetect; }
