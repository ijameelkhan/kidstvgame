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

   CAMERA AT THE SIDE
     Option view:'side' (or setView). Jump and duck work as usual; left/right are NOT detected (a lean
     towards or away from the camera cannot be seen). Player order is nearest-to-camera first, judged
     by apparent size.

   WHAT THE BODY MUST SHOW
     Only head and shoulders are required. Jump and duck come from the shoulders and head going up or
     down against that person's standing height; lean from the shoulder midpoint moving sideways. Hips,
     when seen, add a second lean signal (tilt) and give the size reference; knees only feed the framing
     hint. Living rooms are small: a player cut off at the waist still works.

   SIZE REFERENCE ("unit")
     All distances are divided by one length per player, fixed at calibration: the torso length
     (shoulder line to hip line) when the hips are seen, otherwise SHOULDER_TO_TORSO x shoulder width,
     otherwise (side view, no hips) HEAD_TO_TORSO x the head-to-shoulder height.

   LANDMARK LABELS
     Everything uses only the MIDPOINTS of (and the distance between) the two shoulders, hips and knees,
     so it does not matter which shoulder the model calls "left" (from behind the labels can be swapped
     or flicker). The only use of left-vs-right labels is the "facingAway" hint (shoulders the wrong way
     round), which is informational and only given for a camera in front. */
var RunPlayDetect = (function () {
  'use strict';

  // ---------------------------------------------------------------------------------------------
  // Thresholds. Distances are in "torso lengths" (shoulder line to hip line of that person, measured
  // while standing still), so the same numbers work for a small child far away and an adult close up.
  // ---------------------------------------------------------------------------------------------
  var T = {
    // --- which landmarks count as seen ---
    MIN_SHOULDER_VISIBILITY: 0.5,   // both shoulders must be at least this visible (side view: at least one)
    MIN_HEAD_VISIBILITY: 0.3,       // nose / ears used for the head height when at least this visible
    MIN_HIP_VISIBILITY: 0.5,        // hips are optional; used only when this visible and inside the picture
    MIN_KNEE_VISIBILITY: 0.5,       // knees are optional; "head to knees" framing needs them this visible and in the picture
    MIN_SIZE: 0.03,                 // body unit smaller than 3% of the frame height: too far away, ignore
    BACKGROUND_SIZE_RATIO: 0.35,    // a figure this much smaller than the biggest person is background (the TV, a poster)
    SHOULDER_TO_TORSO: 1.5,         // torso length is about this many shoulder widths (used when hips are not seen)
    HEAD_TO_TORSO: 3.5,             // ... or this many head-to-shoulder heights; the larger of the two is used, because the
                                    //     shoulders look narrow when a person turns and the head sits low when they bow
    TOO_CLOSE_SHOULDER_WIDTH: 0.45, // shoulders wider than this share of the frame height: standing too close to calibrate
    TOO_CLOSE_SHOULDER_Y: 0.72,     // shoulders lower than this in the picture while standing: no room to see a duck
    DUPLICATE_DIST: 0.4,            // two poses whose shoulder centres are this close (units) are the same person seen twice
    HIPS_SEEN_SHARE: 0.7,           // hips / knees must be seen in this share of the calibration frames to be relied on

    // --- calibration ("stand still for 2 seconds") ---
    CALIB_MS: 1200,                 // how long a player has to stand still
    CALIB_MIN_FRAMES: 8,           // and at least this many frames in that time
    CALIB_STILL_TOL: 0.18,          // moving more than this (units) restarts the 2 seconds

    // --- following people from frame to frame ---
    MATCH_MAX: 1.3,                 // a pose this far (units) from where a person was is someone else
    MATCH_GROW_PER_S: 1.5,          // allowed distance grows this much per second while the person is not seen
    MATCH_SIZE_RATIO: 2.0,          // ... and a pose more than this many times bigger or smaller is someone else
    TRACK_KEEP_MS: 600,             // a person not seen for this long is treated as gone; whoever shows up next is a new arrival
    HOLD_GRACE_MS: 4000,            // a player who left keeps their place this long; a new arrival close by and the same size is them
    REACQUIRE_MAX: 1.5,             // "close by" = within this many units of where they were last seen
    REACQUIRE_SIZE_RATIO: 1.5,      // "the same size" = within this factor
    LOST_FREE_MS: 2500,             // automatic mode only: lost this long, take the nearest new arrival, however far
    CROSS_DIST: 0.5,                // two people whose shoulder centres come this close (units) may have swapped: "unsure"
    GAP_RESET_MS: 400,              // not seen for this long: forget speed/smoothing when they come back
    SETTLE_MS: 250,                 // and ignore moves for this long after they come back
    LOST_REBASE_MS: 1000,           // not seen for this long: they may have moved, so on return ...
    RETURN_REBASE_MS: 700,          // ... watch for this long (no moves counted), then take that as their standing pose
    SMOOTH_MS: 50,                  // smoothing time constant for landmark jitter
    HISTORY_MS: 3000,               // how much per-player history is kept

    // --- jump: shoulders AND head go up fast ---
    JUMP_RISE: 0.16,                // shoulders at least this far above standing height
    JUMP_HEAD_RISE: 0.12,           // head too (rules out a shrug or raised arms)
    JUMP_MIN_SPEED: 0.9,            // peak upward speed, units per second (rules out tiptoes / walking closer)
    JUMP_SPEED_LOOKBACK_MS: 350,    // the fast rise must have happened within this time
    SPEED_SPAN_MS: 90,              // speed is measured over about this long
    POST_JUMP_GUARD_MS: 500,        // the landing crouch after a jump is not a duck
    JUMP_CANCELS_DUCK_MS: 700,      // a "duck" this soon before a jump was the wind-up for the jump: the jump takes it back

    // --- duck: shoulders AND head drop and stay down ---
    DUCK_DROP: 0.30,                // shoulders at least this far below standing height
    DUCK_HEAD_DROP: 0.25,           // head too
    DUCK_HOLD_MS: 320,              // held this long (an adult's wind-up before a jump lasts about 230 ms)

    // --- lean / dodge left or right ---
    LEAN_SHIFT: 0.35,               // shoulders move sideways this far
    LEAN_TILT: 0.22,                // or shoulders move this far sideways relative to hips (about 12 degrees), when hips are seen
    LEAN_HOLD_MS: 140,              // held this long

    // --- re-arming: after a move fires it cannot fire again until the body is back near standing ---
    REARM_FRACTION: 0.45,           // "back" = below this fraction of the trigger threshold

    // --- baseline follows the player slowly (kids drift around) ---
    QUIET_RISE: 0.07,               // "quiet" = within these of the baseline ...
    QUIET_SHIFT: 0.12,
    QUIET_TILT: 0.09,
    BASE_ADAPT_MS: 4000,            // ... then the baseline creeps to the current pose with this time constant
    REST_MS: 900,                   // standing in one place (sideways) for this long: that place is where sideways moves are measured from,
    REST_TOL: 0.15,                 // "one place" = shoulder centre within this range (body lengths). A step left then staying there counts,
    REST_MIN_FRAMES: 6,             // and the next step right is measured from there.
    RETURN_HOME_MS: 2000,           // after settling in the new place, going back the other way within this long is "coming back", not a new move
    DUCK_NO_REBASE_MS: 6000,        // a duck held this long is still a duck, not a new standing pose
    SIT_THIGH: 0.22,                // knees about level with the hips (hip-to-knee drop under this share of the torso) for a while = sitting:
    SIT_STAND: 0.30,                // a tagged player who sits out is not scored at all (standing again: above this)
    SIT_TC_MS: 4000,                // "for a while": long enough that a duck is not sitting
    FACE_MIN_DX: 0.2,               // shoulders must be at least this far apart (units) to say which way a player faces
    FACE_TC_MS: 2000,               // which way round the shoulders have mostly been over about this long ...
    FACE_DECIDE: 0.3,               // ... decides front / behind once the majority is this clear (-1..1); in between, the last answer stands
    FACE_MIXED_MS: 3000,            // no clear majority for this long: left and right are not scored (jump and duck still are)
    GHOST_AGE_MS: 600,              // a "person" younger than this right on top of a player is the same person seen twice, not a passer-by
    TWIN_BORN_MS: 1500,             // a person who appeared this shortly before a player's track ended, on the same spot, is that player
    UNSURE_CLEAR_MS: 2500,          // "unsure who is who" clears by itself after this long with nobody else close by
    CALIB_GIVE_UP_MS: 3500,         // a tagged player who will not stand still: after this long take their usual pose over the last while
    CALIB_ROLL_MS: 1500,
    REBASE_STILL_MS: 2500,          // standing still somewhere else for this long ...
    REBASE_TOL: 0.14,               // (still = everything within this range) ...
    REBASE_MIN_FRAMES: 12,          // ... becomes the new baseline,
    REBASE_TORSO_SQUASH: 0.82,      // unless the torso looks this much shorter (crouching / sitting is not standing)
    REBASE_THIGH_SQUASH: 0.75,      // or the hip-to-knee height has shrunk to this
                                    //     (both measured against the person's own shoulder/head size, so walking away is not "crouching")

    // --- the person now looks a different SIZE from their standing pose: they walked towards or away from the camera,
    //     or the camera was moved. Nothing they do is judged against the old pose; a new one is taken quickly. ---
    MOVED_SCALE_LOW: 0.75,          // shoulder/head size below this share of the standing pose's ...
    MOVED_SCALE_HIGH: 1.33,         // ... or above this
    MOVED_STILL_MS: 900,            // then standing still this long is the new standing pose
    MOVED_MIN_FRAMES: 5,
    SOLE_REATTACH_MS: 700,          // a lost player and exactly one free person in view for this long: that is them
    SOLE_MIN_AGE_MS: 300,           // ... once that person has been followed this long

    // --- scoring window (ms). Children move when they HEAR the call, well before the obstacle arrives, so the
    //     window opens at the call-out (event.t, when the banner and voice start), not at the hit time. ---
    REACTION_FLOOR_MS: 300,         // a move sooner than this after the call-out started cannot be a reaction to it
    WINDOW_AFTER_MS: 900,           // a move this long after hitT still counts; the verdict is given at hitT + this
    TRICK_FROM_CALL_MS: 500,        // trick call: moving any time from call-out + this until hitT + WINDOW_AFTER_MS is "fell for it"
    MIN_SEEN_FRACTION: 0.5,         // player must be seen in at least this share of the window's frames ...
    MIN_WINDOW_FRAMES: 3,           // ... and in at least this many, otherwise the verdict is "not seen" (never an oops)
    UNSURE_FRACTION: 0.2            // "unsure who this is" for more than this share of the window: "not scored (unsure)"
  };

  var MOVES = ['jump', 'duck', 'left', 'right'];
  var LM = { NOSE: 0, L_EAR: 7, R_EAR: 8, L_SHOULDER: 11, R_SHOULDER: 12, L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26 };
  var DEFAULT_ASPECT = 4 / 3;       // frame width / height; x distances are multiplied by this so they compare with y distances

  function vis(p) { return (p && typeof p.visibility === 'number') ? p.visibility : 1; }
  function ok(p) { return !!p && isFinite(p.x) && isFinite(p.y); }
  function median(a) {
    if (!a.length) { return null; }
    var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // One pose -> the few numbers everything else uses, or null if head-and-shoulders are not clearly seen.
  // aspect = frame width / height. side = camera at the side (one shoulder may be hidden behind the body).
  function features(lm, aspect, side) {
    if (!lm || lm.length < 13) { return null; }
    aspect = aspect || DEFAULT_ASPECT;
    var ls = lm[LM.L_SHOULDER], rs = lm[LM.R_SHOULDER];
    if (!ok(ls) || !ok(rs)) { return null; }
    var sv = side ? Math.max(vis(ls), vis(rs)) : Math.min(vis(ls), vis(rs));
    if (sv < T.MIN_SHOULDER_VISIBILITY) { return null; }
    var sx = (ls.x + rs.x) / 2, sy = (ls.y + rs.y) / 2;
    var sw = Math.sqrt((ls.x - rs.x) * (ls.x - rs.x) * aspect * aspect + (ls.y - rs.y) * (ls.y - rs.y));

    var hn = 0, headY = 0, hp = [lm[LM.NOSE], lm[LM.L_EAR], lm[LM.R_EAR]];
    for (var i = 0; i < hp.length; i++) { if (ok(hp[i]) && vis(hp[i]) >= T.MIN_HEAD_VISIBILITY) { headY += hp[i].y; hn++; } }
    headY = hn ? headY / hn : null;

    var lh = lm[LM.L_HIP], rh = lm[LM.R_HIP], hx = null, hy = null, torso = null;
    if (ok(lh) && ok(rh) && vis(lh) >= T.MIN_HIP_VISIBILITY && vis(rh) >= T.MIN_HIP_VISIBILITY && (lh.y + rh.y) / 2 <= 1.05) {
      hx = (lh.x + rh.x) / 2; hy = (lh.y + rh.y) / 2;
      torso = Math.sqrt((sx - hx) * (sx - hx) * aspect * aspect + (sy - hy) * (sy - hy));
    }
    var lk = lm[LM.L_KNEE], rk = lm[LM.R_KNEE], thigh = null;
    if (hy !== null && ok(lk) && ok(rk) && vis(lk) >= T.MIN_KNEE_VISIBILITY && vis(rk) >= T.MIN_KNEE_VISIBILITY && (lk.y + rk.y) / 2 <= 1.0) {
      thigh = (lk.y + rk.y) / 2 - hy;
    }
    var upper = Math.max(T.SHOULDER_TO_TORSO * sw, headY !== null ? T.HEAD_TO_TORSO * (sy - headY) : 0);
    var size = torso !== null ? torso : upper;
    if (!(size >= T.MIN_SIZE)) { return null; }
    var close = sw > T.TOO_CLOSE_SHOULDER_WIDTH || sy > T.TOO_CLOSE_SHOULDER_Y;
    return {
      cx: sx, cy: sy, sx: sx, sy: sy, sw: sw, headY: headY, hx: hx, hy: hy, torso: torso, thigh: thigh, size: size, upper: upper,
      close: close,                                     // too close / too low in the picture to start calibrating on
      framing: close ? 'close' : (thigh !== null ? 'full' : 'upper'),   // 'full' = head to knees; 'upper' = legs not in the picture
      shoulderDx: ls.x - rs.x                           // > 0 when facing an un-mirrored camera (hint only)
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Tracker: poses in, per-player moves out.
  //
  // Two layers. TRACKS follow every person in the picture (players and bystanders) from frame to frame.
  // SLOTS are the players; each is tied to one track. Bystanders are tracks with no slot: never
  // calibrated, never scored. Slots get their track either automatically (startCalibration: everyone
  // stands still, order left to right) or by hand (startManual + assign: the parent taps a person).
  // ---------------------------------------------------------------------------------------------
  function createTracker(options) {
    options = options || {};
    var maxPlayers = options.maxPlayers || 3;
    var aspect = options.aspect || DEFAULT_ASPECT;
    var mirroredInput = !!options.mirroredInput;
    var view = options.view || (options.cameraBehind ? 'back' : 'front');     // 'front' | 'back' | 'side'
    var sign = 1;                                    // +1: player's left is towards larger raw x
    function setSign() { sign = (mirroredInput ? -1 : 1) * (view === 'back' ? -1 : 1); }
    setSign();
    var flipOrder = !!options.flipOrder;

    var tracks = [], nextTrackId = 1;
    var slots = [];                                  // players, in player order
    var mode = 'idle';                               // 'idle' | 'auto' | 'manual'
    var calib = { state: 'idle', expected: 0, startT: 0, frames: 0, seen: 0, cands: [] };
    var events = [];                                 // things worth logging, handed out by update()
    var now = 0;

    function note(type, slot, extra) {
      var e = { t: now, type: type, slot: slot };
      if (extra) { for (var k in extra) { e[k] = extra[k]; } }
      events.push(e);
    }

    function orderPoses(list) {
      var f = flipOrder ? -1 : 1;
      if (view === 'side') {                         // nearest to the camera first = biggest first
        return list.slice().sort(function (a, b) { return f * (b.f.size - a.f.size); });
      }
      // Left to right as the players face the TV: largest raw x first for a camera in front, smallest for one behind.
      return list.slice().sort(function (a, b) { return f * sign * (b.f.cx - a.f.cx); });
    }

    // Which way a player faces, from which shoulder the model calls "left": at the larger x = facing the camera.
    // One frame proves nothing (the labels flicker, more so from behind); the majority over a second or so does.
    // Returns the direction of the player's OWN left in the picture: +1 larger x, -1 smaller x, 0 = cannot tell.
    function noteFacing(sl, f, t, unit) {
      if (view === 'side') { return 0; }
      var prior = view === 'back' ? -1 : 1;
      if (sl.face === undefined || sl.face === null) { sl.face = prior * 0.5; sl.facing = prior > 0 ? 'front' : 'back'; sl.faceT = t; sl.faceClearT = t; }
      var e = f.shoulderDx * aspect / unit;
      if (Math.abs(e) >= T.FACE_MIN_DX) {
        var a = 1 - Math.exp(-Math.max(1, Math.min(500, t - sl.faceT)) / T.FACE_TC_MS);
        sl.face += ((e > 0 ? 1 : -1) - sl.face) * a;
      }
      sl.faceT = t;
      var was = sl.facing;
      if (sl.face >= T.FACE_DECIDE) { sl.facing = 'front'; sl.faceClearT = t; }
      else if (sl.face <= -T.FACE_DECIDE) { sl.facing = 'back'; sl.faceClearT = t; }
      var mixed = t - sl.faceClearT > T.FACE_MIXED_MS;
      if (sl.facing !== was || mixed !== !!sl.faceMixed) {
        sl.faceMixed = mixed;
        if (sl.since) { sl.since.left = null; sl.since.right = null; }
        if (sl.armed) { sl.armed.left = false; sl.armed.right = false; }   // re-armed once they are back at their resting place
        note('facing', sl.index, { trackId: sl.trackId, facing: mixed ? 'cannot tell' : sl.facing, majority: Math.round(sl.face * 100) / 100, setting: view });
      }
      if (mixed) { return 0; }
      return (sl.facing === 'back' ? -1 : 1) * (mirroredInput ? -1 : 1);
    }
    function freshState(sl) {
      sl.armed = { jump: true, duck: true, left: true, right: true };
      sl.since = { duck: null, left: null, right: null };
    }
    function newSlot(index) {
      var sl = {
        index: index,
        state: 'unassigned',        // 'unassigned' | 'calibrating' | 'ok' | 'unsure' | 'lost'
        trackId: null,
        unsureWhy: '',
        wasUnsure: false,           // state to go back to after being lost and found
        cal: null,                  // stand-still collector while calibrating by hand
        base: null,                 // standing pose: { cx, sy, headY, sw, hy, lean, torso, thigh, unit, unitFrom }
        s: null,                    // smoothed current features
        lastT: -Infinity,           // last time seen
        lastC: null, lastSize: null,
        settleUntil: -Infinity,
        rebaseAt: null,             // set when the player comes back after a long absence
        hist: [],
        lastJumpT: -Infinity, lastDuckT: -Infinity,
        visible: false, metrics: null, framing: null
      };
      freshState(sl);
      return sl;
    }

    // ---- automatic: everybody stands still, slots are handed out in order ----
    function startCalibration(expectedCount) {
      mode = 'auto';
      calib = { state: 'waiting', expected: Math.max(0, Math.min(maxPlayers, expectedCount || 0)), startT: 0, frames: 0, seen: 0, cands: [] };
      slots = [];
    }
    // ---- by hand: n empty player slots; assign() ties a person to one ----
    function startManual(n) {
      mode = 'manual';
      calib = { state: 'manual', expected: Math.max(1, Math.min(maxPlayers, n || 1)), startT: 0, frames: 0, seen: 0, cands: [] };
      slots = [];
      for (var i = 0; i < calib.expected; i++) { slots.push(newSlot(i)); }
    }
    function trackById(id) { for (var i = 0; i < tracks.length; i++) { if (tracks[i].id === id) { return tracks[i]; } } return null; }
    function slotOfTrack(id) { for (var i = 0; i < slots.length; i++) { if (slots[i].trackId === id) { return slots[i]; } } return null; }
    function clearSlot(sl, why) {
      var idx = sl.index, fresh = newSlot(idx);
      slots[idx] = fresh;
      note('unassigned', idx, { reason: why });
    }
    // Tie the person with this track id to player slotIndex. slotIndex null = "not playing".
    // A person can only be one player and a player only one person, so this moves things as needed.
    function assign(trackId, slotIndex) {
      var tr = trackById(trackId);
      if (!tr) { return false; }
      if (mode !== 'manual' && !slots.length) { startManual(calib.expected || maxPlayers); }
      mode = 'manual'; calib.state = 'manual';
      var old = slotOfTrack(trackId);
      if (old && old.index === slotIndex) { return confirm(slotIndex) || true; }
      if (old) { clearSlot(old, slotIndex === null ? 'not playing' : 'moved to another player'); }
      if (slotIndex === null || slotIndex === undefined) { return true; }
      if (!slots[slotIndex]) { return false; }
      if (slots[slotIndex].state !== 'unassigned') { clearSlot(slots[slotIndex], 'someone else was picked'); }
      var sl = slots[slotIndex];
      sl.trackId = trackId; sl.state = 'calibrating'; sl.cal = null;
      sl.lastT = tr.lastT; sl.lastC = { x: tr.c.x, y: tr.c.y }; sl.lastSize = tr.size;
      note('assigned', slotIndex, { trackId: trackId, by: 'hand' });
      return true;
    }
    // The parent says "yes, this is still them".
    function confirm(slotIndex) {
      var sl = slots[slotIndex];
      if (!sl || sl.state !== 'unsure') { return false; }
      sl.state = 'ok'; sl.unsureWhy = ''; sl.wasUnsure = false;
      note('confirmed', slotIndex, { trackId: sl.trackId });
      return true;
    }
    // Two players came right up to each other and the tags may have changed over. Each went in looking a certain way
    // (facing the camera or not, sitting or not); if each now looks like the OTHER did, the tags are put back.
    function untangle(sl, t) {
      if (!sl.sig || !/crossed/.test(sl.unsureWhy || '')) { return false; }
      for (var i = 0; i < slots.length; i++) {
        var o = slots[i];
        if (o === sl || o.state !== 'unsure' || !o.sig || !/crossed/.test(o.unsureWhy || '') || o.trackId === null || sl.trackId === null) { continue; }
        var nowA = { front: (sl.face || 0) >= 0, sure: Math.abs(sl.face || 0) >= T.FACE_DECIDE }, nowB = { front: (o.face || 0) >= 0, sure: Math.abs(o.face || 0) >= T.FACE_DECIDE };
        var swap = '';
        if (sl.sig.sure && o.sig.sure && nowA.sure && nowB.sure && sl.sig.front !== o.sig.front && nowA.front === o.sig.front && nowB.front === sl.sig.front) {
          swap = 'after crossing, each looked like the other had (which way they face)';
        } else if (sl.sig.sitting !== o.sig.sitting) {
          // one of them was sitting: whoever is on that seat now is the one who was sitting
          var sitter = sl.sig.sitting ? sl : o, other = sitter === sl ? o : sl, ta = trackById(sitter.trackId), tb = trackById(other.trackId);
          if (ta && tb && sitter.sig.x !== null) {
            var da = Math.sqrt(Math.pow((ta.c.x - sitter.sig.x) * aspect, 2) + Math.pow(ta.c.y - sitter.sig.y, 2)) / sitter.sig.unit;
            var db = Math.sqrt(Math.pow((tb.c.x - sitter.sig.x) * aspect, 2) + Math.pow(tb.c.y - sitter.sig.y, 2)) / sitter.sig.unit;
            if (da > 1.5 && db < 0.75) { swap = 'after crossing, the other one was on the seat of the player who was sitting'; }
          }
        }
        if (swap) {
          var tmp = sl.trackId; sl.trackId = o.trackId; o.trackId = tmp;
          [sl, o].forEach(function (x) {
            x.s = null; x.hist = []; x.face = (x.sig.front ? 1 : -1) * 0.6; x.facing = x.sig.front ? 'front' : 'back'; x.faceClearT = t; x.sit = null; x.sitting = x.sig.sitting;
            x.rebaseAt = t + T.RETURN_REBASE_MS; x.settleUntil = x.rebaseAt + T.SETTLE_MS; x.lastT = -Infinity;
          });
          note('swapped back', sl.index, { withSlot: o.index, reason: swap });
          return true;
        }
      }
      return false;
    }
    function markUnsure(sl, why) {
      if (sl.state !== 'ok') { return; }
      sl.state = 'unsure'; sl.unsureWhy = why;
      sl.sig = { front: (sl.face || 0) >= 0, sure: Math.abs(sl.face || 0) >= T.FACE_DECIDE, sitting: !!sl.sitting,
        x: sl.lastC ? sl.lastC.x : null, y: sl.lastC ? sl.lastC.y : null, unit: (sl.base && sl.base.unit) || sl.lastSize };   // what they looked like, and where they were, going in
      note('unsure', sl.index, { trackId: sl.trackId, reason: why });
    }

    // The size reference from one set of features, taken the same way as at calibration.
    function unitOf(f, from) {
      if (from === 'torso') { return f.torso; }
      return Math.max(T.SHOULDER_TO_TORSO * f.sw, (f.headY !== null && f.headY !== undefined) ? T.HEAD_TO_TORSO * (f.sy - f.headY) : 0);
    }

    // How much bigger or smaller the person looks than in their standing pose (1 = the same). Shoulder width shrinks
    // when they turn sideways, head-to-shoulder height when they duck, the torso when they bend: so each is compared
    // on its own and the one that changed LEAST is believed. Only walking nearer or further changes all of them.
    function sizeRatio(b, sw, sy, headY, torso) {
      var best = null, r, i, parts = [];
      if (b.sw > 0 && sw > 0) { parts.push(sw / b.sw); }
      if (b.headY !== null && headY !== null && headY !== undefined && b.sy - b.headY > 0 && sy - headY > 0) { parts.push((sy - headY) / (b.sy - b.headY)); }
      if (b.torso !== null && torso !== null && torso !== undefined && b.torso > 0 && torso > 0) { parts.push(torso / b.torso); }
      // one measure alone proves nothing (narrow shoulders = turned, or further away?): then the size is taken as unchanged
      if (parts.length < 2) { return 1; }
      for (i = 0; i < parts.length; i++) { r = parts[i]; if (best === null || Math.abs(Math.log(r)) < Math.abs(Math.log(best))) { best = r; } }
      return best;
    }

    // ---- stand-still collector (one person) ----
    function newCand(f) {
      return { anchor: { cx: f.cx, sy: f.sy, size: f.size }, n: 0, cx: [], sy: [], headY: [], sw: [], upper: [], hy: [], lean: [], torso: [], thigh: [], dx: [] };
    }
    function candStill(c, f) {
      var tol = T.CALIB_STILL_TOL * c.anchor.size;
      if (f.close) { return false; }                 // too close to the camera: step back first
      return Math.abs(f.cx - c.anchor.cx) * aspect <= tol && Math.abs(f.sy - c.anchor.sy) <= tol;
    }
    function candAdd(c, f) {
      c.n++; c.cx.push(f.cx); c.sy.push(f.sy); c.sw.push(f.sw); c.upper.push(f.upper); c.dx.push(f.shoulderDx);
      if (f.headY !== null) { c.headY.push(f.headY); }
      if (f.torso !== null) { c.torso.push(f.torso); c.hy.push(f.hy); c.lean.push(f.sx - f.hx); }
      if (f.thigh !== null) { c.thigh.push(f.thigh); }
    }
    function candBase(c) {
      var hips = c.torso.length >= c.n * T.HIPS_SEEN_SHARE;
      var head = c.headY.length >= c.n * 0.5;
      var base = {
        cx: median(c.cx), sy: median(c.sy), sw: median(c.sw), up: median(c.upper),
        headY: head ? median(c.headY) : null,
        hy: hips ? median(c.hy) : null, lean: hips ? median(c.lean) : null, torso: hips ? median(c.torso) : null,
        thigh: (hips && c.thigh.length >= c.n * T.HIPS_SEEN_SHARE) ? median(c.thigh) : null
      };
      base.unitFrom = hips ? 'torso' : 'upper';        // 'upper' = estimated from shoulder width and head height
      base.unit = hips ? base.torso : median(c.upper);
      base.framing = base.thigh !== null ? 'full' : 'upper';
      // shoulders the wrong way round: back to camera or mirrored feed (a hint only; labels are not trusted from behind or the side)
      base.facingAway = view === 'front' && sign * median(c.dx) * aspect < -0.25 * base.unit;
      // share of frames with the "left" shoulder at the larger x, as -1..1 (null when the shoulders were never spread enough to say)
      var fr = 0, bk = 0;
      for (var q = 0; q < c.dx.length; q++) { if (Math.abs(c.dx[q]) * aspect >= T.FACE_MIN_DX * base.unit) { if (c.dx[q] > 0) { fr++; } else { bk++; } } }
      base.dxShare = (fr + bk) ? (fr - bk) / (fr + bk) : null;
      return base;
    }
    function becomeReady(sl, base, t) {
      base.takenT = t; base.takenWhy = 'calibrated'; base.restT = t;
      // start from what the shoulders said while they stood still
      if (view !== 'side' && base.dxShare !== null) { sl.face = base.dxShare; sl.facing = base.dxShare >= 0 ? 'front' : 'back'; sl.faceT = t; sl.faceClearT = t; sl.faceMixed = false;
        note('facing', sl.index, { trackId: sl.trackId, facing: sl.facing, majority: Math.round(sl.face * 100) / 100, setting: view }); }
      sl.base = base; sl.state = 'ok'; sl.cal = null; sl.s = null; sl.hist = [];
      sl.lastT = t; sl.lastC = { x: base.cx, y: base.sy }; sl.lastSize = base.unit;
      sl.settleUntil = -Infinity; sl.rebaseAt = null;
      freshState(sl);
      note('calibrated', sl.index, { trackId: sl.trackId, framing: base.framing, sizeFrom: base.unitFrom });
    }

    function resetCalib() { calib.state = 'waiting'; calib.cands = []; calib.frames = 0; calib.startT = 0; }

    function groupCalibrationStep(t, valid) {
      var pool = valid;
      if (calib.expected && valid.length > calib.expected) {     // more people than players: the biggest (nearest) ones are the players
        pool = valid.slice().sort(function (a, b) { return b.f.size - a.f.size; }).slice(0, calib.expected);
      }
      var list = orderPoses(pool).slice(0, maxPlayers);
      if (view === 'side' && calib.cands.length === list.length && list.length > 1) {
        // from the side the order is by size, and people of similar size would keep swapping places while
        // standing still: keep each person with the candidate they started as (nearest centre)
        var rest = list.slice(), kept2 = [];
        for (var c = 0; c < calib.cands.length; c++) {
          var bi = 0;
          for (var r = 1; r < rest.length; r++) {
            if (Math.abs(rest[r].f.cx - calib.cands[c].anchor.cx) < Math.abs(rest[bi].f.cx - calib.cands[c].anchor.cx)) { bi = r; }
          }
          kept2.push(rest.splice(bi, 1)[0]);
        }
        list = kept2;
      }
      calib.seen = list.length;
      var wanted = calib.expected || list.length;
      if (!list.length || list.length !== wanted || (calib.cands.length && calib.cands.length !== list.length)) { resetCalib(); return; }
      var i;
      if (!calib.cands.length) {
        calib.startT = t; calib.frames = 0;
        for (i = 0; i < list.length; i++) { if (list[i].f.close) { resetCalib(); return; } calib.cands.push(newCand(list[i].f)); }
      }
      for (i = 0; i < list.length; i++) { if (!candStill(calib.cands[i], list[i].f)) { resetCalib(); return; } }   // somebody moved: start again
      for (i = 0; i < list.length; i++) { candAdd(calib.cands[i], list[i].f); }
      calib.frames++;
      calib.state = 'collecting';
      if (t - calib.startT >= T.CALIB_MS && calib.frames >= T.CALIB_MIN_FRAMES) {
        slots = [];
        for (i = 0; i < calib.cands.length; i++) {
          var sl = newSlot(i);
          sl.trackId = list[i].trackId;
          slots.push(sl);
          note('assigned', i, { trackId: sl.trackId, by: 'auto' });
          becomeReady(sl, candBase(calib.cands[i]), t);
        }
        calib.state = 'done';
      }
    }

    // ---- layer 1: follow every person ----
    function followTracks(t, valid) {
      var pairs = [], i, j;
      for (i = 0; i < tracks.length; i++) {
        var tr = tracks[i];
        tr.matched = false; tr.poseIndex = -1; tr.f = null;
        var limit = T.MATCH_MAX + T.MATCH_GROW_PER_S * Math.max(0, t - tr.lastT) / 1000;
        for (j = 0; j < valid.length; j++) {
          var f = valid[j].f;
          var ratio = f.size / tr.size;
          if (ratio > T.MATCH_SIZE_RATIO || ratio < 1 / T.MATCH_SIZE_RATIO) { continue; }
          var dx = (f.cx - tr.c.x) * aspect, dy = f.cy - tr.c.y;
          var d = Math.sqrt(dx * dx + dy * dy) / tr.size;
          if (d <= limit) { pairs.push({ d: d, i: i, j: j }); }
        }
      }
      pairs.sort(function (a, b) { return a.d - b.d; });
      var taken = {};
      for (i = 0; i < pairs.length; i++) {
        var p = pairs[i], t2 = tracks[p.i];
        if (t2.matched || taken[p.j]) { continue; }
        taken[p.j] = true;
        var v = valid[p.j];
        t2.matched = true; t2.poseIndex = v.poseIndex; t2.f = v.f;
        t2.c = { x: v.f.cx, y: v.f.cy }; t2.lastT = t;
        t2.size += (v.f.size - t2.size) * 0.2;
        v.trackId = t2.id;
      }
      for (j = 0; j < valid.length; j++) {
        if (taken[j]) { continue; }
        var nv = valid[j];
        var nt = { id: nextTrackId++, c: { x: nv.f.cx, y: nv.f.cy }, size: nv.f.size, lastT: t, bornT: t, matched: true, poseIndex: nv.poseIndex, f: nv.f };
        tracks.push(nt);
        nv.trackId = nt.id;
      }
      tracks = tracks.filter(function (x) { return t - x.lastT <= T.TRACK_KEEP_MS; });
    }

    function maxSpeed(hist, t) {
      // Peak upward speed of the shoulders (units per second) over the recent past.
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

    function meanOf(list, key) {
      var n = 0, sum = 0;
      for (var i = 0; i < list.length; i++) { if (list[i][key] !== null && list[i][key] !== undefined) { sum += list[i][key]; n++; } }
      return (n && n >= list.length / 2) ? sum / n : null;
    }
    // Take the mean of some history as the new standing pose.
    function setBase(sl, list) {
      var b = sl.base;
      var v = meanOf(list, 'sy'); if (v !== null) { b.sy = v; }
      v = meanOf(list, 'cx'); if (v !== null) { b.cx = v; }
      v = meanOf(list, 'headY'); if (v !== null && b.headY !== null) { b.headY = v; }
      v = meanOf(list, 'unit'); if (v !== null && v >= T.MIN_SIZE) { b.unit = v; }
      v = meanOf(list, 'sw'); if (v !== null) { b.sw = v; }
      v = meanOf(list, 'up'); if (v !== null && v >= T.MIN_SIZE) { b.up = v; }
      if (b.torso !== null) {
        v = meanOf(list, 'torso'); if (v !== null) { b.torso = v; }
        v = meanOf(list, 'lean'); if (v !== null) { b.lean = v; }
        v = meanOf(list, 'hy'); if (v !== null) { b.hy = v; }
      }
      if (b.thigh !== null) { v = meanOf(list, 'thigh'); if (v !== null) { b.thigh = v; } }
      freshState(sl);
    }

    // fast: the person's size has changed (see MOVED_*), so a short stand-still is enough.
    function rebaseIfSettled(sl, t, fast) {
      // still down after a duck: crouching there is not a new standing pose (for a while; then believe it)
      if (!sl.armed.duck && t - sl.lastDuckT <= T.DUCK_NO_REBASE_MS) { return false; }
      var stillMs = fast ? T.MOVED_STILL_MS : T.REBASE_STILL_MS, minFrames = fast ? T.MOVED_MIN_FRAMES : T.REBASE_MIN_FRAMES;
      var h = sl.hist, list = [], first = null;
      var lo = { sy: Infinity, cx: Infinity }, hi = { sy: -Infinity, cx: -Infinity };
      for (var i = h.length - 1; i >= 0; i--) {
        var e = h[i];
        if (e.t < t - stillMs) { first = e; break; }
        list.push(e);
        lo.sy = Math.min(lo.sy, e.sy); hi.sy = Math.max(hi.sy, e.sy);
        lo.cx = Math.min(lo.cx, e.cx); hi.cx = Math.max(hi.cx, e.cx);
      }
      if (!first || list.length < minFrames) { return false; }   // need history covering the whole period
      var b = sl.base;
      // how much bigger or smaller the whole person looks now than in the standing pose (1 = the same)
      var k = sizeRatio(b, meanOf(list, 'sw'), meanOf(list, 'sy'), b.headY !== null ? meanOf(list, 'headY') : null, b.torso !== null ? meanOf(list, 'torso') : null);
      var tol = T.REBASE_TOL * b.unit * k;
      if (hi.sy - lo.sy > tol || (hi.cx - lo.cx) * aspect > tol) { return false; }
      var torso = b.torso !== null ? meanOf(list, 'torso') : null, thigh = b.thigh !== null ? meanOf(list, 'thigh') : null;
      if ((torso !== null && torso <= T.REBASE_TORSO_SQUASH * b.torso * k) || (thigh !== null && thigh <= T.REBASE_THIGH_SQUASH * b.thigh * k)) { return false; }
      setBase(sl, list);
      b.takenT = t; b.takenWhy = fast ? 'moved nearer or further' : 'stood still somewhere else';
      return true;
    }
    // Sideways only: wherever the player has been standing for REST_MS is where left and right are measured from.
    // (Children do not step back to the middle after a side-step.) Height is left alone: a held duck is not standing.
    function followRest(sl, t, scale) {
      var h = sl.hist, n = 0, lo = Infinity, hi = -Infinity, sum = 0, ln = 0, lsum = 0, first = null;
      for (var i = h.length - 1; i >= 0; i--) {
        var e = h[i];
        if (e.t < t - T.REST_MS) { first = e; break; }
        n++; sum += e.cx; lo = Math.min(lo, e.cx); hi = Math.max(hi, e.cx);
        if (e.lean !== null) { ln++; lsum += e.lean; }
      }
      var b = sl.base;
      if (!first || n < T.REST_MIN_FRAMES || (hi - lo) * aspect > T.REST_TOL * b.unit * scale) { return false; }
      var to = sum / n, from = b.cx;
      sl.home = (sl.sideT !== undefined && t - sl.sideT <= T.REST_MS + 600) ? { went: sl.sideMove, until: t + T.RETURN_HOME_MS } : null;
      b.cx = to;
      if (b.lean !== null && ln >= n / 2) { b.lean = lsum / ln; }
      b.restT = t;
      sl.since.left = null; sl.since.right = null; sl.armed.left = true; sl.armed.right = true;
      return Math.abs(to - from) * aspect / b.unit;
    }

    function held(sl, key, cond, t, holdMs) {
      if (!cond) { sl.since[key] = null; return false; }
      if (sl.since[key] === null) { sl.since[key] = t; }
      return t - sl.since[key] >= holdMs;
    }

    var SMOOTH_KEYS = ['cx', 'cy', 'sx', 'sy', 'sw', 'headY', 'hx', 'hy', 'torso', 'thigh'];

    // ---- layer 2: one calibrated player, one frame ----
    function stepSlot(sl, f, t, out) {
      var gap = t - sl.lastT;
      var fresh = !sl.s || gap > T.GAP_RESET_MS;
      var k, key;
      if (fresh) {
        sl.s = {};
        for (k = 0; k < SMOOTH_KEYS.length; k++) { sl.s[SMOOTH_KEYS[k]] = f[SMOOTH_KEYS[k]]; }
        sl.hist = [];
        sl.since = { duck: null, left: null, right: null };
        if (isFinite(sl.lastT) && gap > T.GAP_RESET_MS) { sl.settleUntil = t + T.SETTLE_MS; }
        if (isFinite(sl.lastT) && gap > T.LOST_REBASE_MS) {
          sl.rebaseAt = t + T.RETURN_REBASE_MS;
          sl.settleUntil = sl.rebaseAt + T.SETTLE_MS;
        }
      } else {
        var a = 1 - Math.exp(-Math.max(1, gap) / T.SMOOTH_MS);
        for (k = 0; k < SMOOTH_KEYS.length; k++) {
          key = SMOOTH_KEYS[k];
          if (f[key] === null) { sl.s[key] = null; }                          // optional part not seen in this frame
          else if (sl.s[key] === null || sl.s[key] === undefined) { sl.s[key] = f[key]; }
          else { sl.s[key] += (f[key] - sl.s[key]) * a; }
        }
      }
      sl.lastT = t;
      sl.lastC = { x: f.cx, y: f.cy };
      sl.lastSize = f.size;
      sl.visible = true;
      sl.framing = f.framing;

      var b = sl.base, cur = sl.s, U = b.unit;
      var rise = (b.sy - cur.sy) / U;
      var headRise = (b.headY !== null && cur.headY !== null) ? (b.headY - cur.headY) / U : null;
      var hipRise = (b.hy !== null && cur.hy !== null) ? (b.hy - cur.hy) / U : null;
      // sitting out? (a child on the sofa is still tagged; their fidgeting must not be scored as wrong moves)
      if (cur.thigh !== null && cur.torso !== null && cur.torso > 0) {
        var tr2 = cur.thigh / cur.torso;
        if (sl.sit === undefined || sl.sit === null) { sl.sit = tr2; }
        else { sl.sit += (tr2 - sl.sit) * (1 - Math.exp(-Math.max(1, Math.min(500, gap)) / T.SIT_TC_MS)); }
        var wasSitting = !!sl.sitting;
        if (sl.sit < T.SIT_THIGH) { sl.sitting = true; } else if (sl.sit > T.SIT_STAND) { sl.sitting = false; }
        if (sl.sitting !== wasSitting) { note(sl.sitting ? 'sitting' : 'standing', sl.index, { trackId: sl.trackId, kneeDrop: Math.round(sl.sit * 100) / 100 }); }
      }
      var own = noteFacing(sl, f, t, U);            // per player: +1 / -1 = where their own left is, 0 = cannot tell
      var sideBlind = view !== 'side' && own === 0;
      var sgn = own === 0 ? sign : own;
      var shift = sgn * (cur.cx - b.cx) * aspect / U;
      var lean = cur.hx !== null ? (cur.sx - cur.hx) : null;
      var tilt = (b.lean !== null && lean !== null) ? sgn * (lean - b.lean) * aspect / U : null;
      var torsoRatio = (b.torso !== null && cur.torso !== null) ? cur.torso / b.torso : null;
      var unitNow = unitOf(cur, b.unitFrom), upNow = unitOf(cur, 'upper');
      var scale = sizeRatio(b, cur.sw, cur.sy, cur.headY, cur.torso);
      var moved = scale < T.MOVED_SCALE_LOW || scale > T.MOVED_SCALE_HIGH;

      sl.hist.push({ t: t, rise: rise, sy: cur.sy, cx: cur.cx, headY: cur.headY, hy: cur.hy, lean: lean, torso: cur.torso, thigh: cur.thigh, sw: cur.sw, unit: unitNow, up: upNow });
      while (sl.hist.length && sl.hist[0].t < t - T.HISTORY_MS) { sl.hist.shift(); }
      var speed = maxSpeed(sl.hist, t);

      sl.metrics = { rise: rise, headRise: headRise, hipRise: hipRise, shift: shift, tilt: tilt, torsoRatio: torsoRatio, upSpeed: speed, unit: U, unitFrom: b.unitFrom,
        scale: scale, moved: moved, settling: t < sl.settleUntil || sl.rebaseAt !== null,
        facing: view === 'side' ? 'side' : (sideBlind ? 'cannot tell' : sl.facing), facingMajority: Math.round((sl.face || 0) * 100) / 100, sideBlind: sideBlind, sitting: !!sl.sitting };

      if (sl.rebaseAt !== null && t >= sl.rebaseAt) {
        // Back after a long absence: whatever they have been doing since they came back is the new standing pose.
        setBase(sl, sl.hist);
        b.takenT = t; b.takenWhy = 'back after being out of view';
        sl.rebaseAt = null;
        sl.hist = [];
        return;
      }
      if (t < sl.settleUntil) { return; }
      if (sl.sitting) { sl.since = { duck: null, left: null, right: null }; return; }
      if (moved) {
        // Walked closer or further away (or the camera moved): the standing pose is no good. Judge nothing against it;
        // as soon as they stand still, take where they are now.
        sl.since = { duck: null, left: null, right: null };
        if (rebaseIfSettled(sl, t, true)) {
          sl.hist = [];
          note('rebased', sl.index, { trackId: sl.trackId, reason: scale < 1 ? 'looks smaller: moved away' : 'looks bigger: moved closer', scale: Math.round(scale * 100) / 100 });
        }
        return;
      }

      var R = T.REARM_FRACTION;
      function fire(move, strength, extra) {
        sl.armed[move] = false;
        var d = { t: t, slot: sl.index, move: move, strength: Math.round(strength * 100) / 100 };
        if (sl.state === 'unsure') { d.unsure = true; }
        if (extra) { for (var x in extra) { d[x] = extra[x]; } }
        out.push(d);
      }

      // jump: shoulders and head up, fast
      if (sl.armed.jump && rise >= T.JUMP_RISE && (headRise === null || headRise >= T.JUMP_HEAD_RISE) && speed >= T.JUMP_MIN_SPEED) {
        var windUp = (t - sl.lastDuckT) <= T.JUMP_CANCELS_DUCK_MS;
        sl.lastJumpT = t;
        sl.lastDuckT = -Infinity;
        sl.since.duck = null;
        fire('jump', rise, windUp ? { cancels: 'duck' } : null);      // the "duck" just before was the wind-up
      } else if (!sl.armed.jump && rise < T.JUMP_RISE * R) {
        sl.armed.jump = true;
      }

      // duck: shoulders and head down, and staying down
      var drop = -rise;
      var duckCond = drop >= T.DUCK_DROP && (headRise === null || -headRise >= T.DUCK_HEAD_DROP) && (t - sl.lastJumpT) > T.POST_JUMP_GUARD_MS;
      var duckHeld = held(sl, 'duck', duckCond, t, T.DUCK_HOLD_MS);
      if (sl.armed.duck && duckHeld) { sl.lastDuckT = t; fire('duck', drop); }
      else if (!sl.armed.duck && drop < T.DUCK_DROP * R) { sl.armed.duck = true; }

      // left / right (not from the side: a lean towards or away from the camera cannot be seen)
      if (view !== 'side' && !sideBlind) {
        var tl = tilt === null ? 0 : tilt;
        var leftCond = shift >= T.LEAN_SHIFT || tl >= T.LEAN_TILT;
        var rightCond = shift <= -T.LEAN_SHIFT || tl <= -T.LEAN_TILT;
        var leftHeld = held(sl, 'left', leftCond && !rightCond, t, T.LEAN_HOLD_MS);
        var rightHeld = held(sl, 'right', rightCond && !leftCond, t, T.LEAN_HOLD_MS);
        var centred = Math.abs(shift) < T.LEAN_SHIFT * R && Math.abs(tl) < T.LEAN_TILT * R;
        // going back to the place they just stepped away from is not a new move
        var home = sl.home && t <= sl.home.until ? sl.home.went : '';
        var goingHome = (home === 'right' && leftCond) || (home === 'left' && rightCond);
        if (goingHome && ((sl.armed.left && leftHeld) || (sl.armed.right && rightHeld))) { sl.armed.left = false; sl.armed.right = false; }
        if (sl.armed.left && leftHeld) { sl.sideT = t; sl.sideMove = 'left'; fire('left', Math.max(shift / T.LEAN_SHIFT, tl / T.LEAN_TILT)); }
        if (sl.armed.right && rightHeld) { sl.sideT = t; sl.sideMove = 'right'; fire('right', Math.max(-shift / T.LEAN_SHIFT, -tl / T.LEAN_TILT)); }
        if (centred) { sl.armed.left = true; sl.armed.right = true; }
      }

      // baseline: creep while quiet, or jump to a new standing place after standing still there
      var quiet = Math.abs(rise) < T.QUIET_RISE && (headRise === null || Math.abs(headRise) < T.QUIET_RISE * 1.5) &&
                  (view === 'side' || (Math.abs(shift) < T.QUIET_SHIFT && (tilt === null || Math.abs(tilt) < T.QUIET_TILT)));
      if (quiet && !fresh) {
        var g = 1 - Math.exp(-Math.max(1, gap) / T.BASE_ADAPT_MS);
        b.sy += (cur.sy - b.sy) * g; b.cx += (cur.cx - b.cx) * g; b.sw += (cur.sw - b.sw) * g;
        if (b.up && upNow) { b.up += (upNow - b.up) * g; }
        if (b.headY !== null && cur.headY !== null) { b.headY += (cur.headY - b.headY) * g; }
        if (unitNow !== null && unitNow >= T.MIN_SIZE) { b.unit += (unitNow - b.unit) * g; }
        if (b.torso !== null && cur.torso !== null) { b.torso += (cur.torso - b.torso) * g; b.hy += (cur.hy - b.hy) * g; b.lean += (lean - b.lean) * g; }
        if (b.thigh !== null && cur.thigh !== null) { b.thigh += (cur.thigh - b.thigh) * g; }
      } else if (!quiet) {
        if (!rebaseIfSettled(sl, t) && view !== 'side' && (Math.abs(shift) >= T.QUIET_SHIFT || (tilt !== null && Math.abs(tilt) >= T.QUIET_TILT))) {
          var by = followRest(sl, t, scale);
          if (by !== false && by >= T.LEAN_SHIFT) { note('recentred', sl.index, { trackId: sl.trackId, reason: 'standing in a new place', by: Math.round(by * 100) / 100 }); }
        }
      }
    }

    // A player whose person has gone: look for them among people who ARRIVED after they left.
    // Somebody who was already in the picture (a bystander) is never taken.
    function tryReacquire(sl, t) {
      var lostFor = t - sl.lastT;
      var unit = (sl.base && sl.base.unit) || sl.lastSize;
      var near = [], far = [], old = [];
      for (var i = 0; i < tracks.length; i++) {
        var tr = tracks[i];
        if (!tr.matched || slotOfTrack(tr.id)) { continue; }
        var ratio = tr.size / sl.lastSize;
        if (tr.bornT <= sl.lastT) {                    // was already in the picture when they left: a bystander ...
          var odx = (tr.c.x - sl.lastC.x) * aspect, ody = tr.c.y - sl.lastC.y, od = Math.sqrt(odx * odx + ody * ody) / unit;
          // ... unless they appeared only just before, on the very spot: the model saw the player twice and the tag was on the copy that went
          if (sl.lastT - tr.bornT <= T.TWIN_BORN_MS && od <= T.CROSS_DIST * 2 && ratio <= T.REACQUIRE_SIZE_RATIO && ratio >= 1 / T.REACQUIRE_SIZE_RATIO) {
            near.push({ tr: tr, d: od, sameSize: true, twin: true });
          } else { old.push({ tr: tr, d: Math.abs(tr.c.x - sl.lastC.x), sameSize: false }); }
          continue;
        }
        var sameSize = ratio <= T.REACQUIRE_SIZE_RATIO && ratio >= 1 / T.REACQUIRE_SIZE_RATIO;
        var dx = (tr.c.x - sl.lastC.x) * aspect, dy = tr.c.y - sl.lastC.y;
        var d = Math.sqrt(dx * dx + dy * dy) / unit;
        var item = { tr: tr, d: d, sameSize: sameSize };
        if (sameSize && d <= T.REACQUIRE_MAX) { near.push(item); } else { far.push(item); }
      }
      near.sort(function (a, b) { return a.d - b.d; });
      far.sort(function (a, b) { return a.d - b.d; });
      old.sort(function (a, b) { return a.d - b.d; });
      var pick = null, why = '', sole = false;
      // By hand, one player missing and exactly one person in view who is nobody yet: that is them, wherever and whatever
      // size they are now (they walked back from the phone). The person must have ARRIVED after the player left: somebody
      // who was already in the picture is a bystander and is never taken.
      var free = near.concat(far, old), lostSlots = 0, seenNow = 0, q;
      for (q = 0; q < slots.length; q++) { if (slots[q].state === 'lost') { lostSlots++; } }
      for (q = 0; q < tracks.length; q++) { if (tracks[q].matched) { seenNow++; } }
      if (mode === 'manual' && free.length === 1 && lostSlots === 1 && lostFor >= T.SOLE_REATTACH_MS && t - free[0].tr.bornT >= T.SOLE_MIN_AGE_MS &&
          free[0].tr.bornT > sl.lastT && seenNow >= 1 && !(near.length === 1 && lostFor <= T.HOLD_GRACE_MS)) {
        pick = free[0]; sole = true;
        if (slots.length === 1) { sl.wasUnsure = false; }
      } else if (near.length && lostFor <= T.HOLD_GRACE_MS) {
        pick = near[0];
        if (near.length > 1) { why = 'two people appeared where they were'; }
      } else if (mode === 'auto') {
        // nobody is tapping: after a while take the nearest person who is not a player, wherever they are
        if (near.length) { pick = near[0]; }
        else if (lostFor >= T.LOST_FREE_MS) {
          if (far.length) { pick = far[0]; }
          else if (old.length) { pick = old[0]; }
        }
      } else if (lostFor > T.HOLD_GRACE_MS) {
        // by hand: someone the same size turning up later might be them, but it needs a tap to count
        var cands = near.concat(far.filter(function (x) { return x.sameSize; }));
        if (cands.length) { pick = cands[0]; why = 'came back after a long time'; }
      }
      if (!pick) { return false; }
      sl.trackId = pick.tr.id;
      sl.state = sl.base ? 'ok' : 'calibrating';
      note('reacquired', sl.index, { trackId: sl.trackId, lostMs: Math.round(lostFor), distance: Math.round(pick.d * 100) / 100, reason: sole ? 'the only person in view' : '' });
      if (sl.wasUnsure) { sl.state = 'ok'; markUnsure(sl, sl.unsureWhy || 'unsure before they left'); }
      else if (why) { markUnsure(sl, why); }
      return true;
    }

    // Feed one frame. Returns { people, tracks, detections, events, calibration, validPoses }.
    function update(t, poses) {
      var valid = [], i, biggest = 0;
      now = t;
      poses = poses || [];
      for (i = 0; i < poses.length; i++) {
        var f = features(poses[i], aspect, view === 'side');
        if (f) { valid.push({ f: f, poseIndex: i, trackId: null }); biggest = Math.max(biggest, f.size); }
      }
      // figures much smaller than the biggest person are background (the TV picture, a poster)
      valid = valid.filter(function (v) { return v.f.size >= biggest * T.BACKGROUND_SIZE_RATIO; });
      // the model sometimes reports one person twice: of two poses on the same spot keep the one that carries on from
      // where somebody already was (else the bigger), so a tag does not hop onto the copy
      for (i = 0; i < valid.length; i++) {
        var nearestTrack = Infinity;
        for (var w = 0; w < tracks.length; w++) {
          var wx = (valid[i].f.cx - tracks[w].c.x) * aspect, wy = valid[i].f.cy - tracks[w].c.y;
          nearestTrack = Math.min(nearestTrack, Math.sqrt(wx * wx + wy * wy) / tracks[w].size);
        }
        valid[i].near = nearestTrack;
      }
      valid.sort(function (a, b) { return (a.near !== b.near && (isFinite(a.near) || isFinite(b.near))) ? a.near - b.near : b.f.size - a.f.size; });
      var kept = [];
      for (i = 0; i < valid.length; i++) {
        var dup = false;
        for (var q = 0; q < kept.length; q++) {
          var ddx = (valid[i].f.cx - kept[q].f.cx) * aspect, ddy = valid[i].f.cy - kept[q].f.cy;
          if (Math.sqrt(ddx * ddx + ddy * ddy) < T.DUPLICATE_DIST * kept[q].f.size) { dup = true; break; }
        }
        if (!dup) { kept.push(valid[i]); }
      }
      valid = kept;
      followTracks(t, valid);

      var detections = [];
      var people = [];

      if (mode === 'auto' && (calib.state === 'waiting' || calib.state === 'collecting')) {
        groupCalibrationStep(t, valid);
        if (calib.state !== 'done') {
          var ordered = orderPoses(valid).slice(0, maxPlayers);
          for (i = 0; i < ordered.length; i++) {
            people.push({ slot: i, state: 'calibrating', trackId: ordered[i].trackId, poseIndex: ordered[i].poseIndex, visible: true, calibrating: true,
              progress: calib.state === 'collecting' ? Math.min(1, (t - calib.startT) / T.CALIB_MS) : 0, metrics: null, framing: ordered[i].f.framing });
          }
        }
      }
      if (slots.length && !people.length) {
        // people who have come too close to each other may have swapped places
        for (i = 0; i < tracks.length; i++) {
          for (var j = i + 1; j < tracks.length; j++) {
            var a = tracks[i], b = tracks[j];
            if (!a.matched || !b.matched) { continue; }
            var sa = slotOfTrack(a.id), sb = slotOfTrack(b.id);
            if (!sa && !sb) { continue; }
            var dx = (a.c.x - b.c.x) * aspect, dy = a.c.y - b.c.y;
            // (a "person" who has only just appeared on top of a player is that player seen twice, not somebody passing)
            if (Math.min(t - a.bornT, t - b.bornT) < T.GHOST_AGE_MS) { continue; }
            if (Math.sqrt(dx * dx + dy * dy) / Math.max(a.size, b.size) < T.CROSS_DIST) {
              if (sa) { markUnsure(sa, sb ? 'crossed with another player' : 'someone walked right past'); }
              if (sb) { markUnsure(sb, sa ? 'crossed with another player' : 'someone walked right past'); }
            }
          }
        }
        for (i = 0; i < slots.length; i++) {
          var sl = slots[i];
          var tr = sl.trackId !== null ? trackById(sl.trackId) : null;
          if (sl.trackId !== null && !tr) {                       // their track has gone
            sl.wasUnsure = sl.state === 'unsure';
            sl.trackId = null;
            if (sl.state !== 'unassigned') { sl.state = 'lost'; note('lost', i, {}); }
          }
          if (sl.state === 'lost' && tryReacquire(sl, t)) { tr = trackById(sl.trackId); }
          sl.visible = false;
          var entry = { slot: i, state: sl.state, trackId: sl.trackId, poseIndex: -1, visible: false, calibrating: sl.state === 'calibrating',
            progress: 0, metrics: null, framing: null, body: sl.base ? sl.base.unitFrom : null, unsure: sl.state === 'unsure', unsureWhy: sl.unsureWhy || '',
            facingAway: !!(sl.base && sl.base.facingAway), facing: view === 'side' ? 'side' : (sl.faceMixed ? 'cannot tell' : (sl.facing || null)), sitting: !!sl.sitting, lostMs: (sl.state === 'lost' && isFinite(sl.lastT)) ? t - sl.lastT : null };
          if (tr && tr.matched && sl.state === 'unsure') {
            // nobody near them for a while: it is them. (Nobody taps "confirm" in a living room, and a run must not go unscored.)
            var crowded = false;
            for (var q2 = 0; q2 < tracks.length; q2++) {
              var o2 = tracks[q2];
              if (o2 === tr || !o2.matched || t - o2.bornT < T.GHOST_AGE_MS) { continue; }
              var ux = (o2.c.x - tr.c.x) * aspect, uy = o2.c.y - tr.c.y;
              if (Math.sqrt(ux * ux + uy * uy) / Math.max(o2.size, tr.size) < T.CROSS_DIST * 2) { crowded = true; break; }
            }
            if (crowded || sl.clearSince === undefined || sl.clearSince === null) { sl.clearSince = t; }
            else if (t - sl.clearSince >= T.UNSURE_CLEAR_MS) {
              untangle(sl, t);
              tr = trackById(sl.trackId);
              sl.state = 'ok'; sl.unsureWhy = ''; sl.wasUnsure = false; sl.clearSince = null;
              note('confirmed', i, { trackId: sl.trackId, by: 'itself: nobody else close for a while' });
              entry.state = 'ok'; entry.unsure = false; entry.unsureWhy = '';
            }
          } else if (sl.state !== 'unsure') { sl.clearSince = null; }
          if (tr && tr.matched) {
            entry.poseIndex = tr.poseIndex; entry.visible = true; entry.framing = tr.f.framing;
            if (sl.state === 'calibrating') {
              // a child who will not stand still: keep what they looked like lately, and use that after a while
              if (!sl.roll) { sl.roll = []; sl.rollSince = t; }
              sl.roll.push({ t: t, f: tr.f });
              while (sl.roll.length && sl.roll[0].t < t - T.CALIB_ROLL_MS) { sl.roll.shift(); }
              if (!sl.cal || !candStill(sl.cal.c, tr.f)) { sl.cal = { c: newCand(tr.f), startT: t }; }
              candAdd(sl.cal.c, tr.f);
              sl.lastT = t; sl.lastC = { x: tr.f.cx, y: tr.f.cy }; sl.lastSize = tr.f.size;
              entry.progress = Math.min(1, (t - sl.cal.startT) / T.CALIB_MS);
              var usual = null;
              if (t - sl.rollSince >= T.CALIB_GIVE_UP_MS && sl.roll.length >= T.CALIB_MIN_FRAMES && !sl.roll.some(function (x) { return x.f.close; })) {
                usual = newCand(sl.roll[0].f);
                for (var r2 = 0; r2 < sl.roll.length; r2++) { candAdd(usual, sl.roll[r2].f); }
              }
              if ((t - sl.cal.startT >= T.CALIB_MS && sl.cal.c.n >= T.CALIB_MIN_FRAMES) || usual) {
                var still = t - sl.cal.startT >= T.CALIB_MS && sl.cal.c.n >= T.CALIB_MIN_FRAMES;
                becomeReady(sl, candBase(still ? sl.cal.c : usual), t);
                if (!still) { sl.base.takenWhy = 'would not stand still: their usual pose over the last while'; }
                sl.roll = null;
                entry.state = 'ok'; entry.calibrating = false; entry.body = sl.base.unitFrom;
              }
            } else if (sl.base) {
              stepSlot(sl, tr.f, t, detections);
              entry.metrics = sl.metrics;
            }
          }
          people.push(entry);
        }
      }

      var trackList = [];
      for (i = 0; i < tracks.length; i++) {
        if (!tracks[i].matched) { continue; }
        var owner = slotOfTrack(tracks[i].id);
        trackList.push({ id: tracks[i].id, poseIndex: tracks[i].poseIndex, slot: owner ? owner.index : null, framing: tracks[i].f.framing,
          cx: tracks[i].c.x, cy: tracks[i].c.y, size: tracks[i].size });
      }
      var ready = 0, assigned = 0;
      for (i = 0; i < slots.length; i++) { if (slots[i].base) { ready++; } if (slots[i].state !== 'unassigned') { assigned++; } }
      var ev = events; events = [];
      return {
        people: people,
        tracks: trackList,
        detections: detections,
        events: ev,
        validPoses: valid.length,
        calibration: {
          state: calib.state, mode: mode,
          expected: calib.expected,
          seen: (calib.state === 'waiting' || calib.state === 'collecting') ? calib.seen : valid.length,
          assigned: assigned, ready: ready,
          progress: calib.state === 'collecting' ? Math.max(0, Math.min(1, (t - calib.startT) / T.CALIB_MS))
                  : (calib.state === 'done' ? 1 : 0)
        }
      };
    }

    return {
      update: update,
      startCalibration: startCalibration,
      startManual: startManual,
      assign: assign,
      confirm: confirm,
      mode: function () { return mode; },
      isCalibrated: function () { for (var i = 0; i < slots.length; i++) { if (slots[i].base) { return true; } } return false; },
      playerCount: function () { return slots.length; },
      setFlipOrder: function (v) { flipOrder = !!v; },
      // These change the left/right mapping and the player order: calibrate again afterwards.
      setView: function (v) { view = (v === 'back' || v === 'side') ? v : 'front'; setSign(); },
      setCameraBehind: function (v) { view = v ? 'back' : 'front'; setSign(); },
      getView: function () { return view; },
      setAspect: function (a) { if (a > 0 && isFinite(a)) { aspect = a; } },
      baseline: function (i) { return slots[i] ? slots[i].base : null; }
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Scorer: recipe + detections (in run-clock ms) -> did it / missed / not seen, per player per event.
  // ---------------------------------------------------------------------------------------------

  // One tracker frame into the scorer (the page's glue, kept here so tests run exactly what the page runs):
  // every detection is noted for that slot's player, and whether each calibrated player was seen.
  function feedScorer(scorer, frame, tRun) {
    var i, d, p;
    for (i = 0; i < frame.detections.length; i++) {
      d = frame.detections[i];
      if (scorer.players[d.slot]) { scorer.noteDetection(scorer.players[d.slot].id, tRun, d.move, d.cancels); }
    }
    for (i = 0; i < frame.people.length; i++) {
      p = frame.people[i];
      if (!p.calibrating && scorer.players[p.slot]) { scorer.notePresence(scorer.players[p.slot].id, tRun, p.visible, p.unsure, !!(p.metrics && p.metrics.sideBlind), !!(p.metrics && p.metrics.sitting)); }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Trace and replay: the few landmarks the tracker reads, as small whole numbers, for every frame of a run, so a
  // real run can be played through the detector again later (test/replay.js). Numbers only: no picture can be
  // rebuilt from nine points per person.
  // ---------------------------------------------------------------------------------------------
  var TRACE_POINTS = [LM.NOSE, LM.L_EAR, LM.R_EAR, LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP, LM.L_KNEE, LM.R_KNEE];
  function packPose(lm) {
    var out = [], i, p;
    for (i = 0; i < TRACE_POINTS.length; i++) {
      p = lm && lm[TRACE_POINTS[i]];
      if (!p || !isFinite(p.x) || !isFinite(p.y)) { out.push(-9999, -9999, 0); continue; }
      out.push(Math.round(p.x * 1000), Math.round(p.y * 1000), Math.round(Math.max(0, Math.min(1, p.visibility === undefined ? 1 : p.visibility)) * 9));
    }
    return out;
  }
  function unpackPose(a) {
    var lm = [], i;
    for (i = 0; i < 33; i++) { lm.push(null); }
    for (i = 0; i < TRACE_POINTS.length; i++) {
      if (a[i * 3] === -9999) { continue; }
      lm[TRACE_POINTS[i]] = { x: a[i * 3] / 1000, y: a[i * 3 + 1] / 1000, z: 0, visibility: a[i * 3 + 2] / 9 };
    }
    return lm;
  }
  // Keeps the last `keepMs` of frames and of what was done to the tracker (tag, untag, view...).
  function createTrace(keepMs) {
    var frames = [], ops = [];
    keepMs = keepMs || 150000;
    return {
      // tRun: run clock in ms, or null when no run is being scored
      frame: function (t, tRun, poses) {
        var f = [Math.round(t), (tRun === null || tRun === undefined) ? -1 : Math.round(tRun)];
        for (var i = 0; i < poses.length && i < 4; i++) { f.push(packPose(poses[i])); }
        frames.push(f);
        while (frames.length && frames[0][0] < t - keepMs) { frames.shift(); }
        while (ops.length && ops[0].t < t - keepMs) { ops.shift(); }
      },
      op: function (t, o) { var e = { t: Math.round(t) }; for (var k in o) { e[k] = o[k]; } ops.push(e); },
      // when the tracker was last started afresh (tagging by hand or automatic) before time t, if that is still kept
      lastStart: function (t) {
        var at = null;
        for (var i = 0; i < ops.length; i++) { if (ops[i].t <= t && (ops[i].op === 'manual' || ops[i].op === 'auto')) { at = ops[i].t; } }
        return (at !== null && frames.length && frames[0][0] <= at) ? at : null;
      },
      // everything from time `fromT` on; `head` says how the tracker stood at that moment (see replay)
      dump: function (fromT, head, every) {
        var fs = [], os = [], i;
        every = every || 1;
        for (i = 0; i < frames.length; i++) { if (frames[i][0] >= fromT && i % every === 0) { fs.push(frames[i]); } }
        for (i = 0; i < ops.length; i++) { if (ops[i].t >= fromT) { os.push(ops[i]); } }
        return { v: 1, points: TRACE_POINTS, format: '[tMs, runMs or -1, pose, pose...]; pose = x*1000, y*1000, visibility*9 per point', every: every, head: head, ops: os, frames: fs };
      }
    };
  }
  // Play a details file (written by the camera page) through the tracker and the scorer again.
  //   details.trace: from createTrace().dump; details.recipe.events: [{ type, t, hitT, move, target, trick }]; details.players.
  // Returns { verdicts: [{ eventIndex, playerId, move, trick, outcome, note }], cheers, detections, events, calibratedAt }.
  function replay(details, options) {
    var tr = details && details.trace;
    if (!tr || !tr.frames || !tr.frames.length) { return null; }
    options = options || {};
    var head = tr.head || {}, view = options.view || head.view || 'front';
    var tracker = createTracker({ view: view, aspect: head.aspect || 16 / 9, maxPlayers: head.maxPlayers || 3, mirroredInput: !!options.mirroredInput });
    if (head.mode === 'manual') { tracker.startManual(head.players || 1); } else { tracker.startCalibration(head.players || 0); }
    var recipe = { players: (details.players || []).map(function (p) { return { id: p.id, name: p.name, mode: p.mode || 'play' }; }), events: (details.recipe && details.recipe.events) || [] };
    if (typeof recipe.events === 'number') { recipe.events = []; }
    var scorer = createScorer(recipe, { sideView: view === 'side' });
    var want = [], i, opI = 0, out = { verdicts: [], cheers: [], detections: [], events: [], calibratedAt: null, frames: 0 };
    for (i = 0; i < (head.slots || []).length; i++) { want.push({ slot: head.slots[i].slot, x: head.slots[i].x, y: head.slots[i].y }); }
    function nearest(tracks, x, y) {
      var best = null, bd = Infinity;
      for (var j = 0; j < tracks.length; j++) { var d = Math.abs(tracks[j].cx - x) + Math.abs(tracks[j].cy - y); if (d < bd) { bd = d; best = tracks[j]; } }
      return best;
    }
    var lastTracks = [];
    for (i = 0; i < tr.frames.length; i++) {
      var f = tr.frames[i], t = f[0], rt = f[1] === -1 ? null : f[1], poses = [], j, o, tk;
      while (opI < tr.ops.length && tr.ops[opI].t <= t) {
        o = tr.ops[opI++];
        if (o.op === 'manual') { tracker.startManual(o.n || 1); want = []; }
        else if (o.op === 'auto') { tracker.startCalibration(o.n || 0); want = []; }
        else if (o.op === 'view') { tracker.setView(options.view || o.view); }
        else if (o.op === 'aspect') { tracker.setAspect(o.aspect); }
        else if (o.op === 'assign') { want.push({ slot: o.slot, x: o.x, y: o.y }); }
        else if (o.op === 'confirm') { tracker.confirm(o.slot); }
      }
      // a tag is given to whoever is nearest to where the tagged person was (track numbers are not the same in a replay)
      while (want.length && lastTracks.length) { o = want.shift(); tk = nearest(lastTracks, o.x, o.y); if (tk) { tracker.assign(tk.id, o.slot); } }
      for (j = 2; j < f.length; j++) { poses.push(unpackPose(f[j])); }
      var res = tracker.update(t, poses);
      lastTracks = res.tracks;
      out.frames++;
      for (j = 0; j < res.events.length; j++) {
        var e = res.events[j], copy = { t: t, runMs: rt };
        for (var k in e) { copy[k] = e[k]; }
        out.events.push(copy);
        if (e.type === 'calibrated' && out.calibratedAt === null) { out.calibratedAt = t; }
      }
      for (j = 0; j < res.detections.length; j++) { out.detections.push({ t: t, runMs: rt, slot: res.detections[j].slot, move: res.detections[j].move, strength: res.detections[j].strength }); }
      if (rt !== null) {
        feedScorer(scorer, res, rt);
        var cs = scorer.cheers(rt);
        for (j = 0; j < cs.length; j++) { out.cheers.push({ runMs: rt, eventIndex: cs[j].eventIndex, playerId: cs[j].playerId, move: cs[j].move }); }
        var rs = scorer.advance(rt);
        for (j = 0; j < rs.length; j++) { out.verdicts.push({ eventIndex: rs[j].eventIndex, playerId: rs[j].playerId, move: rs[j].move, trick: !!rs[j].trick, outcome: rs[j].outcome, note: rs[j].note }); }
      }
    }
    out.tally = scorer.tally;
    return out;
  }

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

  // options.sideView: the camera is at the side, so left/right call-outs cannot be judged ("notscored").
  function createScorer(recipe, options) {
    var sideView = !!(options && options.sideView);
    var players = cameraPlayers(recipe);
    var events = (recipe && recipe.events) || [];
    var next = 0;
    var dets = {};        // playerId -> [{ t, move }]
    var seen = {};        // playerId -> [{ t, v }]
    var results = [];
    var tally = {};
    players.forEach(function (p) { dets[p.id] = []; seen[p.id] = []; tally[p.id] = { done: 0, missed: 0, unseen: 0, notscored: 0 }; });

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

    // cancels: the tracker's "cancels" field. A jump that cancels a duck removes that player's duck from just before
    // (it was the wind-up for the jump).
    function noteDetection(playerId, tRun, move, cancels) {
      var d = dets[playerId];
      if (!d) { return; }
      if (cancels) {
        for (var i = d.length - 1; i >= 0; i--) {
          if (tRun - d[i].t > T.JUMP_CANCELS_DUCK_MS + 100) { break; }
          if (d[i].move === cancels) { d.splice(i, 1); break; }
        }
      }
      d.push({ t: tRun, move: move });
    }
    // unsure: the tracker is not certain this is still the same person (waiting for a tap).
    function notePresence(playerId, tRun, visible, unsure, sideBlind, sitting) {
      if (seen[playerId]) { seen[playerId].push({ t: tRun, v: !!visible, u: !!unsure, b: !!sideBlind, o: !!sitting }); }
    }

    function judge(ev, index, p) {
      var w = windowOf(ev);
      var frames = 0, vis = 0, unsure = 0, blind = 0, sat = 0, i;
      var s = seen[p.id];
      for (i = 0; i < s.length; i++) {
        if (s[i].t >= w.from && s[i].t <= w.to) { frames++; if (s[i].v) { vis++; } if (s[i].u) { unsure++; } if (s[i].b) { blind++; } if (s[i].o) { sat++; } }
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
      if (MOVES.indexOf(ev.move) === -1) {
        // clap, spin, stomp, star, freeze, tiptoe, touch or anything newer: the camera only knows the four moves
        // above, so it gives no verdict at all (trick calls included) — no judge is sent and no heart is lost.
        res.outcome = 'notscored';
        res.note = 'not scored (the camera does not judge this move)';
      } else if (sideView && (ev.move === 'left' || ev.move === 'right')) {
        res.outcome = 'notscored';
        res.note = 'not scored (side view)';
      } else if (vis && sat > vis * 0.5) {
        res.outcome = 'notscored';
        res.note = 'not scored (sitting out)';
      } else if (frames && unsure > frames * T.UNSURE_FRACTION) {
        res.outcome = 'notscored';
        res.note = 'not scored (unsure)';
      } else if ((ev.move === 'left' || ev.move === 'right') && !hit && vis && blind > vis * 0.5) {
        res.outcome = 'notscored';
        res.note = 'not scored (cannot tell which way they face)';
      } else if (!ev.trick && hit) {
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

    // Call often with the current run clock, BEFORE advance(). Returns the called moves that have just been seen being
    // done, as soon as they are seen (the verdict itself still waits for the window to close):
    //   [{ eventIndex, playerId, name, move, moveT }], at most once per player per call-out.
    // Never for trick call-outs (staying still is right there), never for sideways moves in side view, never while the
    // tracker is unsure who the person is. A duck waits JUMP_CANCELS_DUCK_MS first, in case it was the wind-up for a jump.
    var cheered = {};
    function cheers(tRun) {
      var out = [];
      for (var i = next; i < events.length; i++) {
        var ev = events[i];
        if (ev.t > tRun) { break; }
        if (ev.type !== 'move' || ev.trick || MOVES.indexOf(ev.move) === -1) { continue; }   // no cheer for a move the camera cannot judge
        if (sideView && (ev.move === 'left' || ev.move === 'right')) { continue; }
        var w = windowOf(ev);
        if (tRun < w.from || tRun > w.to) { continue; }
        var ps = scoredPlayers(ev);
        for (var k = 0; k < ps.length; k++) {
          var p = ps[k], key = i + ':' + p.id;
          if (cheered[key]) { continue; }
          var s = seen[p.id], last = s.length ? s[s.length - 1] : null;
          if (!last || last.u) { continue; }
          var d = dets[p.id], hold = ev.move === 'duck' ? T.JUMP_CANCELS_DUCK_MS : 0;
          for (var j = 0; j < d.length; j++) {
            if (d[j].move === ev.move && d[j].t >= w.from && d[j].t <= w.to && tRun - d[j].t >= hold) {
              cheered[key] = true;
              out.push({ eventIndex: i, playerId: p.id, name: p.name, move: ev.move, moveT: Math.round(d[j].t) });
              break;
            }
          }
        }
      }
      return out;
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
      cheers: cheers,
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
    feedScorer: feedScorer,
    createTrace: createTrace, replay: replay, packPose: packPose, unpackPose: unpackPose, TRACE_POINTS: TRACE_POINTS,
    cameraPlayers: cameraPlayers
  };
})();

if (typeof module !== 'undefined') { module.exports = RunPlayDetect; }
