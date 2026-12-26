/* Plain Node test for detect.js:  node test/detect.test.js   (exits non-zero on failure)
   All sequences are synthetic stick figures; no camera, no model. */
'use strict';
var D = require('../detect.js');
var T = D.THRESHOLDS;

var failures = 0, checks = 0;
function check(name, cond, extra) {
  checks++;
  if (cond) { console.log('  ok   ' + name); }
  else { failures++; console.log('  FAIL ' + name + (extra !== undefined ? '   -> ' + JSON.stringify(extra) : '')); }
}
function section(s) { console.log('\n' + s); }

// ---- deterministic noise ----
function rng(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); }

// ---- a stick figure ----
// who: { x, hipY, torso }  = standing place (hip centre x, hip y, torso length), raw camera frame, y down.
// pose (all in torso lengths, positive = up / towards the player's own left):
//   up: whole body up; crouch: hips down; fold: shoulders extra down (bending); side: whole body sideways;
//   tilt: shoulders sideways relative to hips; scale: body size factor; shrug: shoulders only up.
function figure(who, pose, noise, r) {
  pose = pose || {};
  var k = who.torso * (pose.scale || 1);
  var facing = who.facing === 'away' ? -1 : 1;           // facing the camera: own left = larger raw x
  var hipX = who.x + (pose.side || 0) * who.torso;
  var hipY = who.hipY - (pose.up || 0) * who.torso + (pose.crouch || 0) * who.torso;
  var shX = hipX + (pose.tilt || 0) * who.torso;
  var shY = hipY - k + (pose.fold || 0) * who.torso - (pose.shrug || 0) * who.torso;
  var kneeY = hipY + k * 0.8 * (1 - Math.min(0.9, (pose.crouch || 0) * 1.2));
  var lm = [];
  for (var i = 0; i < 33; i++) { lm.push({ x: hipX, y: hipY, z: 0, visibility: 0.9 }); }
  function put(i, x, y, v) {
    var n = noise ? noise * who.torso : 0;
    lm[i] = { x: x + (n ? gauss(r) * n : 0), y: y + (n ? gauss(r) * n : 0), z: 0, visibility: v === undefined ? 0.95 : v };
  }
  var sw = 0.38 * k * (1 - (pose.turn || 0)), hw = 0.22 * k * (1 - (pose.turn || 0));   // turn: body turned sideways-on, shoulders look narrower
  var headY = shY + (pose.shrug || 0) * who.torso - (who.headUp || 0.45) * k + (pose.nod || 0) * who.torso;   // a shrug does not lift the head
  var turnedAway = !!who.turnHides && (pose.turn || 0) > 0.2;   // turned sideways-on: face and hips no longer made out, only the shoulders
  var hv = (who.headHidden || turnedAway) ? 0.05 : 0.95;
  put(0, shX, headY, hv); put(7, shX + facing * 0.1 * k, headY, hv); put(8, shX - facing * 0.1 * k, headY, hv);
  var legs = (who.upperOnly || turnedAway) ? 0.05 : 0.95;                 // upperOnly: cut off at the waist, hips and knees are guesses below the frame
  put(11, shX + facing * sw, shY, who.sideOn ? (facing > 0 ? 0.95 : 0.2) : 0.95); put(12, shX - facing * sw, shY, who.sideOn ? (facing > 0 ? 0.2 : 0.95) : 0.95);
  put(23, hipX + facing * hw, who.upperOnly ? 1.3 : hipY, legs); put(24, hipX - facing * hw, who.upperOnly ? 1.3 : hipY, legs);
  put(25, hipX + facing * hw, who.upperOnly ? 1.8 : kneeY, who.kneesHidden ? 0.1 : legs); put(26, hipX - facing * hw, who.upperOnly ? 1.8 : kneeY, who.kneesHidden ? 0.1 : legs);
  return lm;
}

// Piecewise-linear keyframes: [[tMs, {pose}], ...] -> pose at t.
function at(keys, t) {
  if (!keys || !keys.length) { return {}; }
  if (t <= keys[0][0]) { return keys[0][1]; }
  for (var i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      var a = keys[i - 1], b = keys[i], u = (t - a[0]) / (b[0] - a[0]), out = {};
      ['up', 'crouch', 'fold', 'side', 'tilt', 'shrug', 'nod', 'turn'].forEach(function (k) {
        out[k] = (a[1][k] || 0) + ((b[1][k] || 0) - (a[1][k] || 0)) * u;
      });
      out.scale = (a[1].scale || 1) + ((b[1].scale || 1) - (a[1].scale || 1)) * u;
      return out;
    }
  }
  return keys[keys.length - 1][1];
}

// Moves, starting at t0. A jump has the real shape: quick dip, launch, flight, landing crouch.
function jumpKeys(t0, h) {
  h = h || 0.5;
  return [[t0, {}], [t0 + 150, { crouch: 0.22, fold: 0.05 }], [t0 + 280, { up: h * 0.7 }], [t0 + 420, { up: h }],
          [t0 + 560, { up: h * 0.7 }], [t0 + 680, { crouch: 0.25, fold: 0.05 }], [t0 + 850, {}]];
}
function duckKeys(t0, holdMs) {
  return [[t0, {}], [t0 + 250, { crouch: 0.45, fold: 0.2 }], [t0 + 250 + (holdMs || 600), { crouch: 0.45, fold: 0.2 }], [t0 + 550 + (holdMs || 600), {}]];
}
function bowKeys(t0) {
  return [[t0, {}], [t0 + 250, { fold: 0.5 }], [t0 + 900, { fold: 0.5 }], [t0 + 1200, {}]];
}
function leanKeys(t0, amount) {
  return [[t0, {}], [t0 + 200, { tilt: amount }], [t0 + 800, { tilt: amount }], [t0 + 1000, {}]];
}
function stepKeys(t0, amount) {
  return [[t0, {}], [t0 + 250, { side: amount }], [t0 + 900, { side: amount }], [t0 + 1150, {}]];
}
function join() { return Array.prototype.concat.apply([], arguments); }

// Run a scene: people = [{ who, keys, hiddenFrom, hiddenTo }], 2.5 s of standing still first (calibration).
function run(people, opts) {
  opts = opts || {};
  var fps = opts.fps || 30, noise = opts.noise || 0, r = rng(opts.seed || 7);
  var topts = { aspect: 1 };
  for (var ok_ in (opts.tracker || {})) { topts[ok_] = opts.tracker[ok_]; }
  var tracker = D.createTracker(topts);
  if (opts.manual) { tracker.startManual(opts.manual); } else { tracker.startCalibration(opts.expected === undefined ? people.length : opts.expected); }
  var out = { dets: [], tracker: tracker, calibratedAt: null, lastPeople: null, frames: 0, slotOfPerson: {}, events: [], states: {} };
  var end = opts.endMs || 8000;
  for (var t = 0; t <= end; t += 1000 / fps) {
    var poses = [], owner = [];
    people.forEach(function (p, idx) {
      if (p.hiddenFrom !== undefined && t >= p.hiddenFrom && t < p.hiddenTo) { return; }
      poses.push(figure(p.who, at(p.keys, t), noise, r)); owner.push(idx);
    });
    if (opts.shuffle && poses.length > 1 && (Math.floor(t / (1000 / fps)) % 2)) { poses.reverse(); owner.reverse(); }
    var res = tracker.update(t, poses);
    if (opts.each) { opts.each(t, res, owner, tracker); }
    res.events.forEach(function (e) { out.events.push(e); });
    res.people.forEach(function (pp) { if (!out.states[pp.slot]) { out.states[pp.slot] = []; } var st = out.states[pp.slot]; if (st[st.length - 1] !== pp.state) { st.push(pp.state); } });
    out.frames++;
    if (out.calibratedAt === null && res.calibration.state === 'done') { out.calibratedAt = t; }
    res.people.forEach(function (pp) {
      if (!pp.calibrating && pp.visible) {
        var person = owner[pp.poseIndex];
        if (out.slotOfPerson[person] === undefined) { out.slotOfPerson[person] = {}; }
        out.slotOfPerson[person][pp.slot] = (out.slotOfPerson[person][pp.slot] || 0) + 1;
      }
    });
    res.detections.forEach(function (d) { out.dets.push(d); });
    out.lastPeople = res.people;
    out.lastCal = res.calibration;
  }
  return out;
}
function moves(out, slot) {
  return out.dets.filter(function (d) { return slot === undefined || d.slot === slot; }).map(function (d) { return d.move; });
}
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

var ADULT = { x: 0.5, hipY: 0.62, torso: 0.26 };          // close up: torso is a quarter of the frame
var CHILD = { x: 0.5, hipY: 0.70, torso: 0.065 };         // small and far away
var NOISE = 0.02;                                         // landmark jitter, in torso lengths (std dev)

section('Standing still');
var o = run([{ who: ADULT, keys: [] }], { noise: NOISE, endMs: 12000 });
check('calibrates after a bit over a second of standing still', o.calibratedAt !== null && o.calibratedAt >= D.THRESHOLDS.CALIB_MS && o.calibratedAt < D.THRESHOLDS.CALIB_MS + 300, o.calibratedAt);
check('no moves in 12 s of standing', o.dets.length === 0, o.dets);

section('Jump');
o = run([{ who: ADULT, keys: jumpKeys(3000) }], { noise: NOISE });
check('one jump, nothing else (the dip and the landing are not ducks)', same(moves(o), ['jump']), o.dets);
check('jump is reported while in the air (3.2 s - 3.6 s)', o.dets[0] && o.dets[0].t > 3200 && o.dets[0].t < 3600, o.dets[0]);
o = run([{ who: ADULT, keys: join(jumpKeys(3000), jumpKeys(4500).slice(1), jumpKeys(6000).slice(1)) }], { noise: NOISE });
check('three jumps in a row give three jumps', same(moves(o), ['jump', 'jump', 'jump']), o.dets);
o = run([{ who: ADULT, keys: jumpKeys(3000, 0.3) }], { noise: NOISE, fps: 12 });
check('a small jump (0.3 torso) at 12 frames per second is still seen', same(moves(o), ['jump']), o.dets);

section('Duck');
o = run([{ who: ADULT, keys: duckKeys(3000) }], { noise: NOISE });
check('squat = one duck, and standing back up is not a jump', same(moves(o), ['duck']), o.dets);
o = run([{ who: ADULT, keys: bowKeys(3000) }], { noise: NOISE });
check('bending forward (hips stay) = one duck', same(moves(o), ['duck']), o.dets);
o = run([{ who: { x: 0.5, hipY: 0.62, torso: 0.26, kneesHidden: true }, keys: duckKeys(3000) }], { noise: NOISE });
check('duck works with knees out of view', same(moves(o), ['duck']), o.dets);

section('Left and right (player point of view, raw un-mirrored camera frame)');
o = run([{ who: ADULT, keys: leanKeys(3000, 0.35) }], { noise: NOISE });
check('shoulders towards larger raw x = lean LEFT', same(moves(o), ['left']), o.dets);
o = run([{ who: ADULT, keys: leanKeys(3000, -0.35) }], { noise: NOISE });
check('shoulders towards smaller raw x = lean RIGHT', same(moves(o), ['right']), o.dets);
o = run([{ who: ADULT, keys: stepKeys(3000, -0.6) }], { noise: NOISE });
check('side-step towards smaller raw x and back = one RIGHT (coming back is not a left)', same(moves(o), ['right']), o.dets);
o = run([{ who: ADULT, keys: stepKeys(3000, 0.6) }], { noise: NOISE });
check('side-step towards larger raw x = LEFT', same(moves(o), ['left']), o.dets);
o = run([{ who: ADULT, keys: leanKeys(3000, 0.35) }], { noise: NOISE, tracker: { mirroredInput: true } });
check('with mirroredInput the same pixels mean RIGHT', same(moves(o), ['right']), o.dets);
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3250, { side: 0.8 }], [9000, { side: 0.8 }], [9200, {}], [10000, {}]] }], { noise: NOISE, endMs: 12000 });
check('step left and STAY there: left once; walking back later reads as right (baseline moved)', same(moves(o), ['left', 'right']), o.dets);

section('Camera BEHIND the players (looking over their shoulders at the TV)');
var BEHIND = { tracker: { cameraBehind: true }, noise: NOISE };
var AWAY = { x: 0.5, hipY: 0.62, torso: 0.26, facing: 'away' };            // back to the camera: landmark labels the other way round
o = run([{ who: AWAY, keys: leanKeys(3000, 0.35) }], BEHIND);
check('from behind, shoulders towards larger raw x = lean RIGHT', same(moves(o), ['right']), o.dets);
o = run([{ who: AWAY, keys: stepKeys(3000, -0.6) }], BEHIND);
check('from behind, side-step towards smaller raw x = LEFT', same(moves(o), ['left']), o.dets);
o = run([{ who: AWAY, keys: join(jumpKeys(3000), duckKeys(4500).slice(1)) }], BEHIND);
check('from behind, jump and duck are unchanged', same(moves(o), ['jump', 'duck']), o.dets);
o = run([{ who: ADULT, keys: join(jumpKeys(3000), duckKeys(4500).slice(1), leanKeys(6500, 0.35).slice(1)) }], BEHIND);
var o2 = run([{ who: AWAY, keys: join(jumpKeys(3000), duckKeys(4500).slice(1), leanKeys(6500, 0.35).slice(1)) }], BEHIND);
check('the shoulders decide front or behind per player, whatever "Camera is" says: jump and duck the same, the lean the player\'s own way',
  same(moves(o), ['jump', 'duck', 'left']) && same(moves(o2), ['jump', 'duck', 'right']) && o.dets[0].t === o2.dets[0].t && o.dets[1].t === o2.dets[1].t, [o.dets, o2.dets]);
var flick = D.createTracker({ cameraBehind: true, aspect: 1 }), fr = rng(5), fdets = [];
flick.startCalibration(1);
for (var fk = 0, fkt = 0; fkt <= 9000; fkt += 1000 / 30, fk++) {            // labels swap on every third frame
  var who3 = { x: 0.5, hipY: 0.62, torso: 0.26, facing: (fk % 3 === 0) ? 'front' : 'away' };
  flick.update(fkt, [figure(who3, at(join(jumpKeys(3000), leanKeys(5000, -0.35).slice(1)), fkt), NOISE, fr)]).detections.forEach(function (d) { fdets.push(d.move); });
}
check('labels flickering left/right from frame to frame: still calibrates, jump and LEFT only', same(fdets, ['jump', 'left']), fdets);
o = run([{ who: { x: 0.30, hipY: 0.64, torso: 0.15, facing: 'away' }, keys: jumpKeys(3000) }, { who: { x: 0.72, hipY: 0.66, torso: 0.12, facing: 'away' }, keys: duckKeys(5000) }],
  { tracker: { cameraBehind: true }, noise: NOISE, shuffle: true });
check('from behind, player 1 is the person at the SMALLER raw x', same(Object.keys(o.slotOfPerson[0]), ['0']) && same(moves(o, 0), ['jump']) && same(moves(o, 1), ['duck']),
  { s: o.slotOfPerson, d: o.dets });
check('from behind, no "back to the camera" hint', o.lastPeople.every(function (pp) { return !pp.facingAway; }));
var sw = D.createTracker({ aspect: 1 }); sw.setCameraBehind(true); sw.startCalibration(1); var swd = [];
for (var swt = 0; swt <= 6000; swt += 1000 / 30) { sw.update(swt, [figure(AWAY, at(leanKeys(3000, 0.35), swt), 0, fr)]).detections.forEach(function (d) { swd.push(d.move); }); }
check('setCameraBehind(true) on an existing tracker does the same', same(swd, ['right']), swd);

section('Small child far away vs adult close up');
o = run([{ who: CHILD, keys: join(jumpKeys(3000), duckKeys(4500).slice(1), leanKeys(6500, 0.35).slice(1)) }], { noise: NOISE });
check('child (torso 6.5% of frame): jump, duck, left', same(moves(o), ['jump', 'duck', 'left']), o.dets);
o = run([{ who: ADULT, keys: join(jumpKeys(3000), duckKeys(4500).slice(1), leanKeys(6500, 0.35).slice(1)) }], { noise: NOISE });
check('adult (torso 26% of frame): jump, duck, left', same(moves(o), ['jump', 'duck', 'left']), o.dets);
// The child's whole jump is 0.5 * 0.065 = 3.25% of the frame. The same number of pixels for the adult is 0.125 torso: not a jump.
o = run([{ who: ADULT, keys: jumpKeys(3000, 0.125).map(function (k) { return [k[0], { up: k[1].up || 0 }]; }) }], { noise: NOISE });
check('the child-sized pixel movement is NOT a jump for the close-up adult', o.dets.length === 0, o.dets);

section('Two and three people: order and stable identity');
var LEFT_KID = { x: 0.72, hipY: 0.66, torso: 0.12 };      // larger raw x = on the players' left = player 1
var RIGHT_KID = { x: 0.30, hipY: 0.64, torso: 0.15 };
o = run([{ who: RIGHT_KID, keys: duckKeys(5000) }, { who: LEFT_KID, keys: jumpKeys(3000) }], { noise: NOISE, shuffle: true });
check('player 1 is the person at the larger raw x (left as the players face the TV)',
  same(Object.keys(o.slotOfPerson[1]), ['0']) && same(Object.keys(o.slotOfPerson[0]), ['1']), o.slotOfPerson);
check('pose list order flips every frame, ids never swap; jump goes to player 1 only', same(moves(o, 0), ['jump']), o.dets);
check('duck goes to player 2 only', same(moves(o, 1), ['duck']), o.dets);
o = run([{ who: RIGHT_KID, keys: [] }, { who: LEFT_KID, keys: [] }], { noise: NOISE, tracker: { flipOrder: true } });
check('flipOrder swaps who is player 1', same(Object.keys(o.slotOfPerson[0]), ['0']) && same(Object.keys(o.slotOfPerson[1]), ['1']), o.slotOfPerson);
var MID = { x: 0.5, hipY: 0.65, torso: 0.13 };
o = run([{ who: MID, keys: leanKeys(3000, -0.4) }, { who: RIGHT_KID, keys: jumpKeys(4500) }, { who: LEFT_KID, keys: duckKeys(6000) }], { noise: NOISE, shuffle: true });
check('three people: player 1 ducks, player 2 leans right, player 3 jumps',
  same(moves(o, 0), ['duck']) && same(moves(o, 1), ['right']) && same(moves(o, 2), ['jump']), o.dets);
o = run([{ who: RIGHT_KID, keys: jumpKeys(3000) }, { who: LEFT_KID, keys: jumpKeys(3000) }], { noise: NOISE });
check('everybody jumps together: one jump each', same(moves(o, 0), ['jump']) && same(moves(o, 1), ['jump']), o.dets);

section('Person briefly lost');
o = run([{ who: RIGHT_KID, keys: jumpKeys(6000), hiddenFrom: 3500, hiddenTo: 4200 }, { who: LEFT_KID, keys: [] }], { noise: NOISE, shuffle: true });
check('hidden for 0.7 s: comes back as the same player, no false move, later jump still counted',
  same(Object.keys(o.slotOfPerson[0]), ['1']) && same(moves(o), ['jump']) && o.dets[0].slot === 1, { s: o.slotOfPerson, d: o.dets });
o = run([{ who: RIGHT_KID, keys: [[0, {}], [3000, {}], [3001, { side: -1.2 }], [20000, { side: -1.2 }]], hiddenFrom: 3000, hiddenTo: 7000 }, { who: LEFT_KID, keys: [] }],
  { noise: NOISE, endMs: 12000 });
check('gone for 4 s and back somewhere else: picked up again as the same player, no false move',
  o.slotOfPerson[0][1] > 100 && o.slotOfPerson[0][0] === undefined && o.dets.length === 0, { s: o.slotOfPerson, d: o.dets });
o = run([{ who: RIGHT_KID, keys: [], hiddenFrom: 3000, hiddenTo: 99999 }, { who: LEFT_KID, keys: jumpKeys(5000) }], { noise: NOISE });
check('one player walks off: the other keeps their own slot and score',
  same(Object.keys(o.slotOfPerson[1]), ['0']) && same(moves(o, 0), ['jump']) && o.lastPeople[1].visible === false, { s: o.slotOfPerson, d: o.dets });

section('Calibration');
o = run([{ who: ADULT, keys: [[0, {}], [900, {}], [1200, { side: 0.6 }], [20000, { side: 0.6 }]] }], { noise: NOISE });
check('moving while standing still restarts the wait (done well after the first 1.2 s)', o.calibratedAt > D.THRESHOLDS.CALIB_MS + 1000 && o.calibratedAt < 3700, o.calibratedAt);
o = run([{ who: ADULT, keys: [] }], { noise: NOISE, expected: 2 });
check('expects 2 players but sees 1: keeps waiting and says so', o.calibratedAt === null && o.lastCal.state === 'waiting' && o.lastCal.seen === 1, o.lastCal);
o = run([{ who: ADULT, keys: [] }, { who: RIGHT_KID, keys: [], hiddenFrom: 0, hiddenTo: 1500 }], { noise: NOISE, expected: 2 });
check('second player walks in late: calibration finishes a bit over a second after that', o.calibratedAt >= 1500 + D.THRESHOLDS.CALIB_MS && o.calibratedAt < 1800 + D.THRESHOLDS.CALIB_MS, o.calibratedAt);
var half = figure(ADULT, {}, 0, rng(1)); half[23].visibility = 0.05; half[24].visibility = 0.05;
check('a pose with hidden hips is still used (hips are optional), sized from the shoulders', !!D.features(half, 1) && D.features(half, 1).torso === null && D.features(half, 1).framing === 'upper');
half[11].visibility = 0.1;
check('a pose with a hidden shoulder is ignored', D.features(half, 1) === null);
check('a tiny far-away pose is ignored', D.features(figure({ x: 0.5, hipY: 0.5, torso: 0.02 }, {}, 0, rng(1)), 1) === null);

section('Things that must NOT trigger');
o = run([{ who: CHILD, keys: [] }], { noise: 0.05, endMs: 20000, seed: 3 });
check('heavy jitter (5% of torso) on a far-away child, 20 s', o.dets.length === 0, o.dets);
var sway = []; for (var st = 2500; st <= 14000; st += 100) { sway.push([st, { side: 0.12 * Math.sin((st - 2500) / 1000 * Math.PI), tilt: 0.06 * Math.sin((st - 2500) / 700 * Math.PI), up: 0.04 * Math.sin((st - 2500) / 300 * Math.PI) }]); }
o = run([{ who: ADULT, keys: sway }], { noise: NOISE, endMs: 14000 });
check('swaying and bobbing on the spot', o.dets.length === 0, o.dets);
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3250, { shrug: 0.25 }], [4000, { shrug: 0.25 }], [4250, {}]] }], { noise: NOISE });
check('arms up / shrug (shoulders rise, hips do not)', o.dets.length === 0, o.dets);
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3700, { up: 0.2 }], [5000, { up: 0.2 }], [5700, {}]] }], { noise: NOISE });
check('slowly up on tiptoes and down again', o.dets.length === 0, o.dets);
o = run([{ who: CHILD, keys: [[0, { scale: 1 }], [3000, { scale: 1 }], [9000, { scale: 1.6, crouch: 0.3 }], [12000, { scale: 1.6, crouch: 0.3 }]] }], { noise: NOISE, endMs: 12000 });
check('walking slowly towards the camera (gets 60% bigger)', o.dets.length === 0, o.dets);
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3120, { crouch: 0.2, fold: 0.15 }], [3240, {}]] }], { noise: NOISE });
check('a quick nod / dip shorter than the duck hold time', o.dets.length === 0, o.dets);
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3200, { side: 0.2 }], [4000, { side: 0.2 }], [4200, {}]] }], { noise: NOISE });
check('a small shuffle sideways (0.2 torso)', o.dets.length === 0, o.dets);
o = run([{ who: ADULT, keys: [] }, { who: { x: 0.9, hipY: 0.4, torso: 0.02 }, keys: jumpKeys(3000) }], { noise: NOISE, expected: 1 });
check('a tiny figure in the background (poster, TV reflection) is not a player', o.calibratedAt !== null && o.dets.length === 0, o.dets);

section('Upper body only (cut off at the waist: small living room, camera close)');
var UPPER = { x: 0.5, hipY: 0.95, torso: 0.3, upperOnly: true };             // shoulders at y 0.65, hips and knees below the frame
o = run([{ who: UPPER, keys: [] }], { noise: NOISE, endMs: 12000 });
check('calibrates on head and shoulders alone and stays quiet', o.calibratedAt !== null && o.dets.length === 0 && o.tracker.baseline(0).unitFrom === 'upper' && o.tracker.baseline(0).framing === 'upper',
  { at: o.calibratedAt, d: o.dets, b: o.tracker.baseline(0) });
o = run([{ who: UPPER, keys: join(jumpKeys(3000), duckKeys(4500).slice(1), stepKeys(6500, 0.8).slice(1)) }], { noise: NOISE });
check('jump, duck and a side-step left without hips or knees', same(moves(o), ['jump', 'duck', 'left']), o.dets);
o = run([{ who: { x: 0.5, hipY: 0.95, torso: 0.3, upperOnly: true, facing: 'away' }, keys: join(jumpKeys(3000), duckKeys(4500).slice(1), stepKeys(6500, 0.8).slice(1)) }],
  { noise: NOISE, tracker: { cameraBehind: true } });
check('the same from behind: jump, duck, and the step reads as RIGHT', same(moves(o), ['jump', 'duck', 'right']), o.dets);
o = run([{ who: { x: 0.5, hipY: 0.95, torso: 0.3, upperOnly: true, headHidden: true }, keys: join(jumpKeys(3000), duckKeys(4500).slice(1)) }], { noise: NOISE });
check('head not seen either (shoulders only): still jump and duck', same(moves(o), ['jump', 'duck']), o.dets);
o = run([{ who: UPPER, keys: [[0, {}], [3000, {}], [3250, { shrug: 0.4 }], [4000, { shrug: 0.4 }], [4250, {}]] }], { noise: NOISE });
check('upper body only: a shrug (shoulders up, head not) is not a jump', o.dets.length === 0, o.dets);
o = run([{ who: UPPER, keys: [[0, {}], [3000, {}], [3250, { nod: 0.4 }], [4000, { nod: 0.4 }], [4250, {}]] }], { noise: NOISE });
check('upper body only: looking down (head drops, shoulders do not) is not a duck', o.dets.length === 0, o.dets);
o = run([{ who: UPPER, keys: join(jumpKeys(3000), jumpKeys(6000).slice(1)) }], { noise: 0.05, seed: 9, endMs: 9000 });
check('upper body only with heavy jitter: two jumps, nothing else', same(moves(o), ['jump', 'jump']), o.dets);
// shoulder width collapses while the player turns sideways for a moment: must not lose them or invent a move
var turn = D.createTracker({ aspect: 1 }), tdet = [], tstates = [], trr = rng(4);
turn.startCalibration(1);
for (var tu = 0; tu <= 9000; tu += 1000 / 30) {
  var lmT = figure(UPPER, at(jumpKeys(6000), tu), NOISE, trr);
  if (tu > 3500 && tu < 4200) { lmT[11].x = lmT[12].x + 0.01; }               // shoulders nearly on top of each other
  var rT = turn.update(tu, [lmT]);
  rT.detections.forEach(function (d) { tdet.push(d.move); });
  rT.people.forEach(function (pp) { if (tstates[tstates.length - 1] !== pp.state) { tstates.push(pp.state); } });
}
check('shoulders look narrow for 0.7 s (turning): still the same player, later jump counted', same(tdet, ['jump']) && same(tstates, ['calibrating', 'ok']), { tdet: tdet, tstates: tstates });
o = run([{ who: { x: 0.5, hipY: 1.3, torso: 0.62, upperOnly: true }, keys: [] }], { noise: NOISE, endMs: 6000 });
check('standing too close to the camera (shoulders fill the picture): does not calibrate', o.calibratedAt === null && D.features(figure({ x: 0.5, hipY: 1.3, torso: 0.62, upperOnly: true }, {}, 0, rng(1)), 1).framing === 'close', o.calibratedAt);
check('framing hint: head to knees = full, cut at the waist = upper',
  D.features(figure(ADULT, {}, 0, rng(1)), 1).framing === 'full' && D.features(figure(UPPER, {}, 0, rng(1)), 1).framing === 'upper');
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3180, { crouch: 0.4, fold: 0.05 }], [3400, { crouch: 0.4, fold: 0.05 }], [3520, { up: 0.5 }], [3700, { up: 0.5 }], [3900, { crouch: 0.2 }], [4100, {}]] }], { noise: NOISE });
check('a long deep wind-up (220 ms at the bottom) before a jump is still just a jump', same(moves(o), ['jump']), o.dets);
o = run([{ who: ADULT, keys: [[0, {}], [3000, {}], [3180, { crouch: 0.45, fold: 0.05 }], [3650, { crouch: 0.45, fold: 0.05 }], [3780, { up: 0.5 }], [3950, { up: 0.5 }], [4150, { crouch: 0.2 }], [4350, {}]] }], { noise: NOISE });
check('a very slow wind-up (duck fires first): the jump takes the duck back', same(moves(o), ['duck', 'jump']) && o.dets[1].cancels === 'duck', o.dets);
o = run([{ who: ADULT, keys: jumpKeys(3000) }, { who: ADULT, keys: jumpKeys(3000) }], { noise: 0, expected: 1 });
check('the model reporting one person twice does not make two players or an "unsure"', o.calibratedAt !== null && same(moves(o), ['jump']) && same(o.states[0], ['calibrating', 'ok']), { d: o.dets, s: o.states });

section('Camera at the SIDE');
var SIDE = { tracker: { view: 'side' }, noise: NOISE };
var SIDE_ON = { x: 0.5, hipY: 0.62, torso: 0.26, sideOn: true };
o = run([{ who: SIDE_ON, keys: join(jumpKeys(3000), duckKeys(4500).slice(1)) }], SIDE);
check('from the side (far shoulder hidden): jump and duck', same(moves(o), ['jump', 'duck']), o.dets);
o = run([{ who: SIDE_ON, keys: join(stepKeys(3000, 0.8), leanKeys(5000, -0.4).slice(1)) }], SIDE);
check('from the side: moving along the picture or leaning is never a left/right', o.dets.length === 0, o.dets);
o = run([{ who: { x: 0.3, hipY: 0.6, torso: 0.12, sideOn: true }, keys: jumpKeys(3000) }, { who: { x: 0.7, hipY: 0.7, torso: 0.22, sideOn: true }, keys: duckKeys(5000) }],
  { tracker: { view: 'side' }, noise: NOISE, shuffle: true });
check('from the side: player 1 is the nearest (biggest) person', same(Object.keys(o.slotOfPerson[1]), ['0']) && same(moves(o, 0), ['duck']) && same(moves(o, 1), ['jump']), { s: o.slotOfPerson, d: o.dets });

o = run([{ who: { x: 0.3, hipY: 0.62, torso: 0.2, sideOn: true }, keys: jumpKeys(4000) }, { who: { x: 0.7, hipY: 0.62, torso: 0.2, sideOn: true }, keys: duckKeys(6000) }],
  { tracker: { view: 'side' }, noise: NOISE, shuffle: true });
check('from the side: two people of the same size still calibrate (order does not flip-flop) and keep their own moves',
  o.calibratedAt !== null && o.calibratedAt < 2600 && Object.keys(o.slotOfPerson[0]).length === 1 && Object.keys(o.slotOfPerson[1]).length === 1 &&
  same(o.dets.map(function (d) { return d.move; }), ['jump', 'duck']) && o.dets[0].slot !== o.dets[1].slot, { at: o.calibratedAt, s: o.slotOfPerson, d: o.dets });
o = run([{ who: ADULT, keys: jumpKeys(4000) }, { who: { x: 0.85, hipY: 0.5, torso: 0.1 }, keys: duckKeys(4000) }], { noise: NOISE, expected: 1 });
check('automatic, one player expected, a smaller person also in view: the bigger one is the player', o.calibratedAt !== null && same(moves(o), ['jump']) && o.slotOfPerson[1] === undefined, { d: o.dets, s: o.slotOfPerson });

section('Picking players by hand; bystanders');
// who is who in these scenes: index 0 = the player (or first player), others as described
function trackOf(res, owner, person) { for (var i = 0; i < res.tracks.length; i++) { if (owner[res.tracks[i].poseIndex] === person) { return res.tracks[i].id; } } return null; }
function assignAt(ms, person, slot) { var done = false; return function (t, res, owner, tracker) { if (!done && t >= ms) { var id = trackOf(res, owner, person); if (id !== null) { done = true; tracker.assign(id, slot); } } }; }
function both() { var fs2 = arguments; return function (t, res, owner, tracker) { for (var i = 0; i < fs2.length; i++) { fs2[i](t, res, owner, tracker); } }; }
function types(o3, slot) { return o3.events.filter(function (e) { return e.type !== 'facing' && (slot === undefined || e.slot === slot); }).map(function (e) { return e.type; }); }
var KID = { x: 0.35, hipY: 0.66, torso: 0.14 };
var MUM = { x: 0.75, hipY: 0.62, torso: 0.2 };           // bystander
o = run([{ who: KID, keys: jumpKeys(4000) }, { who: MUM, keys: join(jumpKeys(3500), duckKeys(5500).slice(1)) }], { manual: 1, noise: NOISE, each: assignAt(300, 0, 0) });
check('only the tapped person is a player: calibrates alone after 2 s, bystander\'s jump and duck are ignored',
  same(moves(o), ['jump']) && o.dets[0].slot === 0 && same(o.states[0], ['unassigned', 'calibrating', 'ok']) && same(types(o), ['assigned', 'calibrated']), { d: o.dets, s: o.states, e: types(o) });
o = run([{ who: KID, keys: [] }, { who: MUM, keys: [] }], { manual: 2, noise: NOISE, endMs: 5000 });
check('nobody tapped: nobody is a player, nothing is detected', o.dets.length === 0 && same(o.states[0], ['unassigned']) && !o.tracker.isCalibrated(), o.states);
o = run([{ who: KID, keys: jumpKeys(6000) }, { who: MUM, keys: jumpKeys(6000) }], { manual: 2, noise: NOISE, endMs: 8000,
  each: both(assignAt(300, 0, 0), assignAt(300, 1, 1), assignAt(3000, 1, 0)) });
check('tapping a second person for a taken player moves the name: first person is free again, new one calibrates',
  same(moves(o), ['jump']) && o.dets[0].slot === 0 && same(Object.keys(o.slotOfPerson[1] || {}).sort(), ['0', '1']) && o.lastPeople[1].state === 'unassigned', { d: o.dets, s: o.slotOfPerson, st: o.states });
o = run([{ who: KID, keys: jumpKeys(5000) }], { manual: 1, noise: NOISE, endMs: 7000,
  each: both(assignAt(300, 0, 0), (function () { var done = false; return function (t, res, owner, tracker) { if (!done && t >= 3500) { done = true; tracker.assign(trackOf(res, owner, 0), null); } }; })()) });
check('"Not playing" takes the name away again', o.dets.length === 0 && o.lastPeople[0].state === 'unassigned' && types(o).indexOf('unassigned') !== -1, { d: o.dets, e: types(o) });

// a bystander walks through the room, well clear of the player
var walkFar = [[0, { side: 0 }], [3000, { side: 0 }], [7000, { side: -4.5 }], [20000, { side: -4.5 }]];
o = run([{ who: KID, keys: jumpKeys(8000) }, { who: { x: 0.95, hipY: 0.45, torso: 0.2 }, keys: walkFar }], { manual: 1, noise: NOISE, endMs: 10000, each: assignAt(300, 0, 0) });
check('bystander walks past at a distance: player untouched, still scored', same(o.states[0], ['unassigned', 'calibrating', 'ok']) && same(moves(o), ['jump']), { s: o.states, d: o.dets });
// ... and one who walks right through the player's spot
var walkNear = [[0, { side: 0 }], [3000, { side: 0 }], [7000, { side: -4.5 }], [20000, { side: -4.5 }]];
o = run([{ who: KID, keys: join(jumpKeys(5200), jumpKeys(10000).slice(1)) }, { who: { x: 0.95, hipY: 0.66, torso: 0.2 }, keys: walkNear }],
  { manual: 1, noise: NOISE, endMs: 12000, each: assignAt(300, 0, 0) });
var unsureAt = o.events.filter(function (e) { return e.type === 'unsure'; })[0], clearAt = o.events.filter(function (e) { return e.type === 'confirmed'; })[0];
check('bystander walks right past the player: "unsure" while they are close, and it clears by itself (nobody has to tap)',
  same(o.states[0], ['unassigned', 'calibrating', 'ok', 'unsure', 'ok']) && same(types(o, 0), ['assigned', 'calibrated', 'unsure', 'confirmed']) &&
  /itself/.test(clearAt.by) && o.dets.length >= 1 && !o.dets[o.dets.length - 1].unsure, { s: o.states, e: types(o, 0), d: o.dets });
(function () {
  // the model reports the player twice for a third of a second, the copy a third of a body away, and the tag follows the copy
  var g = D.createTracker({ aspect: 1 }), gr = rng(8), tagged = null, evs = [], dets = [], gk = jumpKeys(8000), states = [];
  g.startManual(1);
  for (var gt = 0; gt <= 10000; gt += 1000 / 30) {
    var poses = [figure(KID, at(gk, gt), NOISE, gr)];
    if (gt >= 5000 && gt < 5350) { poses.unshift(figure({ x: KID.x + 0.03, hipY: KID.hipY - 0.04, torso: KID.torso }, {}, NOISE, gr)); }
    var res = g.update(gt, poses);
    if (gt >= 300 && tagged === null && res.tracks.length) { tagged = g.assign(res.tracks[0].id, 0); }
    res.events.forEach(function (e) { if (e.type !== 'facing') { evs.push(e.type); } });
    res.detections.forEach(function (d) { dets.push(d.move + (d.unsure ? '?' : '')); });
    if (states[states.length - 1] !== res.people[0].state) { states.push(res.people[0].state); }
  }
  check('the model sees the player twice for a third of a second: never "unsure", never lost for good, the jump after it counts',
    evs.indexOf('unsure') === -1 && states[states.length - 1] === 'ok' && same(dets, ['jump']), { e: evs, s: states, d: dets });
})();

// player leaves and comes back
o = run([{ who: KID, keys: jumpKeys(9000), hiddenFrom: 4000, hiddenTo: 7000 }, { who: MUM, keys: [] }], { manual: 1, noise: NOISE, endMs: 11000, each: assignAt(300, 0, 0) });
check('player out of the picture for 3 s and back in the same place: same player again, no tap needed, bystander never taken',
  same(o.states[0], ['unassigned', 'calibrating', 'ok', 'lost', 'ok']) && same(types(o, 0), ['assigned', 'calibrated', 'lost', 'reacquired']) && same(moves(o), ['jump']) &&
  o.slotOfPerson[1] === undefined, { s: o.states, e: types(o, 0), d: o.dets, p: o.slotOfPerson });
o = run([{ who: KID, keys: jumpKeys(12000), hiddenFrom: 4000, hiddenTo: 10000 }], { manual: 1, noise: NOISE, endMs: 14000, each: assignAt(300, 0, 0) });
check('gone for 6 s (longer than the ' + (T.HOLD_GRACE_MS / 1000) + ' s grace): comes back "unsure", which clears by itself after a moment alone',
  same(o.states[0], ['unassigned', 'calibrating', 'ok', 'lost', 'unsure', 'ok']) && o.lastPeople[0].unsure === false, { s: o.states, d: o.dets });
// bystander who was already in the room steps onto the spot the player left
o = run([{ who: KID, keys: [], hiddenFrom: 4000, hiddenTo: 99999 }, { who: { x: 0.75, hipY: 0.66, torso: 0.14 }, keys: [[0, {}], [5000, {}], [6500, { side: -2.86 }], [20000, { side: -2.86 }]] }],
  { manual: 1, noise: NOISE, endMs: 12000, each: assignAt(300, 0, 0) });
check('player leaves; a same-sized bystander ALREADY in the room walks onto their spot: not taken, player stays "lost"',
  same(o.states[0], ['unassigned', 'calibrating', 'ok', 'lost']) && o.slotOfPerson[1] === undefined, { s: o.states, p: o.slotOfPerson });
// a NEW person of a clearly different size appears on the spot
o = run([{ who: KID, keys: [], hiddenFrom: 4000, hiddenTo: 99999 }, { who: { x: 0.36, hipY: 0.62, torso: 0.26 }, keys: [], hiddenFrom: 0, hiddenTo: 5500 }],
  { manual: 1, noise: NOISE, endMs: 12000, each: assignAt(300, 0, 0) });
// (the rule used to be "not taken"; a parent who tags a child at the phone and a child who then walks back look exactly like this)
check('player leaves; one NEW person of another size appears and nobody else is free: that is the player, no tap needed',
  same(o.states[0], ['unassigned', 'calibrating', 'ok', 'lost', 'ok']) && o.slotOfPerson[1] && o.slotOfPerson[1][0] > 0 &&
  o.events.some(function (e) { return e.type === 'reacquired' && e.reason === 'the only person in view'; }), { s: o.states, p: o.slotOfPerson });
o = run([{ who: KID, keys: [], hiddenFrom: 4000, hiddenTo: 99999 }, { who: { x: 0.36, hipY: 0.62, torso: 0.26 }, keys: [], hiddenFrom: 0, hiddenTo: 5500 }, { who: { x: 0.8, hipY: 0.7, torso: 0.3 }, keys: [], hiddenFrom: 0, hiddenTo: 5600 }],
  { manual: 1, noise: NOISE, endMs: 12000, each: assignAt(300, 0, 0) });
check('player leaves; TWO new people of other sizes appear: nobody is taken', same(o.states[0], ['unassigned', 'calibrating', 'ok', 'lost']) && o.slotOfPerson[1] === undefined && o.slotOfPerson[2] === undefined, { s: o.states, p: o.slotOfPerson });

// two players swap places
var A2 = { x: 0.3, hipY: 0.66, torso: 0.14 }, B2 = { x: 0.7, hipY: 0.66, torso: 0.14 };
o = run([{ who: A2, keys: [[0, {}], [4000, {}], [6000, { side: 2.86 }], [20000, { side: 2.86 }]] }, { who: B2, keys: [[0, {}], [4000, {}], [6000, { side: -2.86 }], [20000, { side: -2.86 }]] }],
  { manual: 2, noise: NOISE, endMs: 9000, each: both(assignAt(300, 0, 0), assignAt(300, 1, 1)) });
check('two players cross over: both are "unsure" while they are close (scoring paused), then it clears by itself',
  types(o).filter(function (x) { return x === 'unsure'; }).length === 2 && types(o).filter(function (x) { return x === 'confirmed'; }).length === 2 && !o.lastPeople[0].unsure, { s: o.states, e: types(o) });
o = run([{ who: A2, keys: [[0, {}], [4000, {}], [6000, { side: 2.86 }], [20000, { side: 2.86 }]] }, { who: B2, keys: [[0, {}], [4000, {}], [6000, { side: -2.86 }], [20000, { side: -2.86 }]] }], { noise: NOISE, endMs: 9000 });
check('the same crossing with automatic assignment: also "unsure" for a while', same(o.states[0], ['calibrating', 'ok', 'unsure', 'ok']) && same(o.states[1], ['calibrating', 'ok', 'unsure', 'ok']), o.states);
o = run([{ who: A2, keys: stepKeys(4000, 0.9) }, { who: B2, keys: stepKeys(4000, -0.9) }], { noise: NOISE, endMs: 7000 });
check('two players dodging towards each other without meeting: not "unsure", both moves counted',
  !o.lastPeople[0].unsure && !o.lastPeople[1].unsure && same(moves(o, 0).concat(moves(o, 1)).sort(), ['left', 'right']), { s: o.states, d: o.dets });

section('Scoring against a recipe');
var recipe = {
  v: 1, id: 'r-test', title: 'Test', env: 'school', durationMs: 60000,
  players: [
    { id: 'p1', name: 'Aisha', mode: 'play' }, { id: 'p2', name: 'Zayn', mode: 'play' }, { id: 'p3', name: 'Grandpa', mode: 'funny' }
  ],
  events: [
    { t: 4000, hitT: 8000, type: 'move', target: 'all', move: 'jump', trick: false, funnyOops: [] },
    { t: 10000, hitT: 14000, type: 'move', target: 'p1', move: 'duck', trick: false, funnyOops: [] },
    { t: 16000, hitT: 20000, type: 'question', target: 'p2', lesson: 'numbers', doors: [], answer: 0, funnyOops: [] },
    { t: 22000, hitT: 26000, type: 'move', target: 'all', move: 'left', trick: true, funnyOops: ['p3'] },
    { t: 28000, hitT: 32000, type: 'move', target: 'p2', move: 'right', trick: false, funnyOops: [] },
    { t: 34000, hitT: 38000, type: 'move', target: 'p3', move: 'jump', trick: false, funnyOops: ['p3'] },
    { t: 40000, hitT: 44000, type: 'move', target: 'all', move: 'duck', trick: false, funnyOops: [] }
  ]
};
check('camera players are the non-funny players, in recipe order', same(D.cameraPlayers(recipe).map(function (p) { return p.id; }), ['p1', 'p2']));
var sc = D.createScorer(recipe);
var got = [];
var script = { 8300: ['p1', 'jump'], 5000: ['p2', 'jump'], 10200: ['p1', 'duck'], 24000: ['p2', 'left'], 28100: ['p2', 'right'], 32500: ['p2', 'left'], 44100: ['p1', 'duck'] };
for (var tt = 0; tt <= 50000; tt += 50) {
  sc.notePresence('p1', tt, true);
  sc.notePresence('p2', tt, !(tt > 42000 && tt < 46000));       // Zayn walks out of view for the last event
  if (script[tt]) { sc.noteDetection(script[tt][0], tt, script[tt][1]); }
  sc.advance(tt).forEach(function (r2) { got.push(r2.eventIndex + ':' + r2.playerId + ':' + r2.outcome); r2.at = tt; });
}
check('verdicts', same(got, [
  '0:p1:done', '0:p2:done',                  // p2 jumped on hearing the call, 3 s before the hit: counts
  '1:p1:missed',                             // ducked only 200 ms after the call-out began: not a reaction to it
  '3:p1:done', '3:p2:missed',                // trick: p1 stayed still, p2 moved
  '4:p2:missed',                             // went right 100 ms after the call (too soon to count), then leaned the wrong way
  '6:p1:done', '6:p2:unseen'                 // not in view: never an oops
]), got);
check('question and funny-player events are skipped', sc.results.every(function (r3) { return r3.eventIndex !== 2 && r3.eventIndex !== 5 && r3.playerId !== 'p3'; }));
check('verdict arrives at hitT + WINDOW_AFTER_MS (inside the TV\'s 3 s judge grace)',
  sc.results[0].at === 8000 + T.WINDOW_AFTER_MS && T.WINDOW_AFTER_MS < 3000, sc.results[0].at);
check('tally', same(sc.tally, { p1: { done: 3, missed: 1, unseen: 0, notscored: 0 }, p2: { done: 1, missed: 2, unseen: 1, notscored: 0 } }), sc.tally);
check('the window opens at call-out + REACTION_FLOOR_MS and closes at hitT + WINDOW_AFTER_MS',
  sc.results[0].windowFrom === 4000 + T.REACTION_FLOOR_MS && sc.results[0].windowTo === 8000 + T.WINDOW_AFTER_MS, sc.results[0]);
check('verdicts carry timing relative to hitT (p1 +300 ms, p2 -3000 ms)', sc.results[0].deltaMs === 300 && sc.results[1].deltaMs === -3000,
  [sc.results[0].deltaMs, sc.results[1].deltaMs]);
check('no verdict says "too early" any more', sc.results.every(function (r4) { return r4.note !== 'too early'; }));
// cheers: the same run again, asking for cheers before each advance()
var csc = D.createScorer(recipe), cheersGot = [], cheerAt = {}, verdictOf = {};
for (var ct = 0; ct <= 50000; ct += 50) {
  csc.notePresence('p1', ct, true);
  csc.notePresence('p2', ct, !(ct > 42000 && ct < 46000));
  if (script[ct]) { csc.noteDetection(script[ct][0], ct, script[ct][1]); }
  csc.cheers(ct).forEach(function (c) { cheersGot.push(c.eventIndex + ':' + c.playerId + ':' + c.move); cheerAt[c.eventIndex + ':' + c.playerId] = ct; });
  csc.advance(ct).forEach(function (r3) { verdictOf[r3.eventIndex + ':' + r3.playerId] = r3; });
}
check('cheer: both players\' jumps on the first call-out, once each',
  cheersGot.filter(function (c) { return c === '0:p1:jump'; }).length === 1 && cheersGot.filter(function (c) { return c === '0:p2:jump'; }).length === 1, cheersGot);
check('cheer: sent the moment the move is seen, not when the window closes', cheerAt['0:p2'] === 5000 && cheerAt['0:p1'] === 8300, cheerAt);
check('cheer: never on a trick call-out', cheersGot.every(function (c) { return recipe.events[Number(c.split(':')[0])].trick !== true; }) &&
  recipe.events.some(function (e) { return e.trick; }), cheersGot);
check('cheer: every cheer is for a move the final verdict also calls done, and no player is cheered twice for one call-out',
  cheersGot.length > 0 && cheersGot.every(function (c) { var k = c.split(':'); var v = verdictOf[k[0] + ':' + k[1]]; return v && v.outcome === 'done' && !v.trick; }) &&
  cheersGot.length === Object.keys(cheerAt).length, cheersGot);
check('cheer: a move too soon after the call (not a reaction) or the wrong move gets none',
  cheersGot.indexOf('1:p1:duck') === -1 && cheersGot.filter(function (c) { return c.indexOf('4:p2') === 0; }).length === 0, cheersGot);
var doneCount = Object.keys(verdictOf).filter(function (k) { return verdictOf[k].outcome === 'done' && !verdictOf[k].trick; }).length;
check('cheer: one for every real move that ends up done', cheersGot.length === doneCount, { cheers: cheersGot, done: doneCount });
var duckSc = D.createScorer({ players: recipe.players, events: [{ type: 'move', t: 1000, hitT: 4000, move: 'duck', target: 'p1' }, { type: 'move', t: 9000, hitT: 12000, move: 'duck', target: 'p1' }] }), duckCheers = [];
for (var dt2 = 0; dt2 <= 14000; dt2 += 50) {
  duckSc.notePresence('p1', dt2, true, dt2 >= 9000);                 // unsure who this is during the second call-out
  if (dt2 === 3000 || dt2 === 11000) { duckSc.noteDetection('p1', dt2, 'duck'); }
  if (dt2 === 3200) { duckSc.noteDetection('p1', dt2, 'duck'); }     // seen again: still one cheer
  duckSc.cheers(dt2).forEach(function (c) { duckCheers.push(c.eventIndex + '@' + dt2); });
  duckSc.advance(dt2);
}
check('cheer: a duck waits 0.7 s (it may be the wind-up for a jump), and nothing while unsure who the person is', same(duckCheers, ['0@3700']), duckCheers);
var windSc = D.createScorer({ players: recipe.players, events: [{ type: 'move', t: 1000, hitT: 4000, move: 'duck', target: 'p1' }] }), windCheers = [];
for (var wt = 0; wt <= 6000; wt += 50) {
  windSc.notePresence('p1', wt, true);
  if (wt === 3000) { windSc.noteDetection('p1', wt, 'duck'); }
  if (wt === 3400) { windSc.noteDetection('p1', wt, 'jump', 'duck'); }   // the duck was the wind-up for this jump
  windSc.cheers(wt).forEach(function (c) { windCheers.push(c.move); });
  windSc.advance(wt);
}
check('cheer: a duck that turns out to be the wind-up for a jump is not cheered', windCheers.length === 0, windCheers);
var sideCheer = D.createScorer({ players: recipe.players, events: [{ type: 'move', t: 1000, hitT: 4000, move: 'left', target: 'p1' }] }, { sideView: true }), sideCheers = 0;
for (var sct = 0; sct <= 6000; sct += 50) { sideCheer.notePresence('p1', sct, true); if (sct === 3500) { sideCheer.noteDetection('p1', sct, 'left'); } sideCheers += sideCheer.cheers(sct).length; sideCheer.advance(sct); }
check('cheer: sideways moves are not cheered in side view', sideCheers === 0);

var up = D.createScorer(recipe).upcoming(0);
check('upcoming() names the first scored event', up && up.index === 0 && up.players.length === 2 && up.window.from === 4300 && up.window.to === 8900, up && up.window);

var late = D.createScorer(recipe);
late.skipTo(15000);
for (var lt = 15000; lt <= 27000; lt += 50) { late.notePresence('p1', lt, true); late.notePresence('p2', lt, true); late.advance(lt); }
check('joining at 15 s: the two call-outs already gone get no verdict, the next one does',
  late.results.length === 2 && late.results[0].eventIndex === 3, late.results.map(function (x) { return x.eventIndex; }));

var sideSc = D.createScorer(recipe, { sideView: true }), sideGot = [];
for (var st2 = 0; st2 <= 50000; st2 += 50) {
  sideSc.notePresence('p1', st2, true, st2 > 43000 && st2 < 45000); sideSc.notePresence('p2', st2, true, false);
  if (st2 === 8300) { sideSc.noteDetection('p1', st2, 'jump'); }
  if (st2 === 44100) { sideSc.noteDetection('p1', st2, 'duck'); sideSc.noteDetection('p2', st2, 'duck'); }
  sideSc.advance(st2).forEach(function (r5) { sideGot.push(r5.eventIndex + ':' + r5.playerId + ':' + r5.outcome + (r5.outcome === 'notscored' ? ':' + r5.note : '')); });
}
check('side view: left/right call-outs (also the trick one) are "not scored (side view)", jump and duck are scored; an "unsure" player is "not scored (unsure)"',
  same(sideGot, ['0:p1:done', '0:p2:missed', '1:p1:missed', '3:p1:notscored:not scored (side view)', '3:p2:notscored:not scored (side view)',
    '4:p2:notscored:not scored (side view)', '6:p1:notscored:not scored (unsure)', '6:p2:done']), sideGot);
check('"not scored" is counted separately from missed', sideSc.tally.p1.notscored === 2 && sideSc.tally.p2.notscored === 2 && sideSc.tally.p1.missed === 1, sideSc.tally);
var wind = D.createScorer({ players: [{ id: 'a', name: 'A' }], events: [{ t: 1000, hitT: 5000, type: 'move', target: 'a', move: 'duck' }] });
for (var wt = 0; wt <= 7000; wt += 50) { wind.notePresence('a', wt, true); if (wt === 4000) { wind.noteDetection('a', wt, 'duck'); } if (wt === 4300) { wind.noteDetection('a', wt, 'jump', 'duck'); } wind.advance(wt); }
check('a duck taken back by the jump that followed does not count as the duck that was called', wind.results[0].outcome === 'missed' && wind.results[0].note === 'did jump instead', wind.results[0]);

section('End to end: figures -> tracker -> scorer');
var r1 = { players: [{ id: 'a', name: 'A', mode: 'play' }, { id: 'b', name: 'B', mode: 'play' }],
  events: [{ t: 1000, hitT: 5000, type: 'move', target: 'all', move: 'jump' }, { t: 7000, hitT: 10000, type: 'move', target: 'b', move: 'duck' }] };
var tr = D.createTracker({ aspect: 1 }), sco = D.createScorer(r1), rr = rng(11), verdicts = [];
tr.startCalibration(2);
var CLOCK_OFFSET = -3000;                                      // run clock = camera clock - 3 s
var A = { who: LEFT_KID, keys: jumpKeys(3000 + 4700) }, B = { who: RIGHT_KID, keys: duckKeys(3000 + 9800) };   // B skips the jump
for (var ft = 0; ft <= 16000; ft += 1000 / 24) {
  var res2 = tr.update(ft, [figure(B.who, at(B.keys, ft), NOISE, rr), figure(A.who, at(A.keys, ft), NOISE, rr)]);
  var runT = ft + CLOCK_OFFSET;
  res2.people.forEach(function (pp) { if (!pp.calibrating) { sco.notePresence(sco.players[pp.slot].id, runT, pp.visible); } });
  res2.detections.forEach(function (d) { sco.noteDetection(sco.players[d.slot].id, runT, d.move, d.cancels); });
  sco.advance(runT).forEach(function (v) { verdicts.push(v.playerId + ':' + v.expected + ':' + v.outcome); });
}
check('A jumped, B did not; B ducked', same(verdicts, ['a:jump:done', 'b:jump:missed', 'b:duck:done']), verdicts);

section('Tagged at the phone, then walks back (testing alone, or the phone is moved)');
// keys for somebody who is now `k` times the size they were and `lift` torso-lengths higher in the picture
function farKeys(keys, k, lift) {
  return keys.map(function (kf) {
    var p = {}, src = kf[1];
    ['up', 'crouch', 'fold', 'side', 'tilt', 'shrug', 'nod'].forEach(function (key) { if (src[key]) { p[key] = src[key] * k; } });
    p.up = (p.up || 0) + lift; p.scale = k;
    return [kf[0], p];
  });
}
var NEAR = { x: 0.5, hipY: 0.9, torso: 0.28 };            // at arm's length from a propped phone: head to waist, legs out of the picture
var FAR_K = 0.4, FAR_LIFT = 1.0;                          // 2 m back: 0.4 of the size, hips a third of the picture higher
var walkBack = [[0, {}], [3000, {}], [5500, { scale: FAR_K, up: FAR_LIFT }]];
function thenMoves(t0) { return join(farKeys(jumpKeys(t0), FAR_K, FAR_LIFT), farKeys(duckKeys(t0 + 2500), FAR_K, FAR_LIFT), farKeys(stepKeys(t0 + 5000, 1.2), FAR_K, FAR_LIFT), farKeys(stepKeys(t0 + 7500, -1.2), FAR_K, FAR_LIFT)); }
o = run([{ who: NEAR, keys: join(walkBack, thenMoves(7500)) }], { manual: 1, noise: NOISE, endMs: 17000, each: assignAt(300, 0, 0) });
check('walks back in view (followed all the way): nothing is "seen" during the walk, then jump, duck, left and right all are',
  same(moves(o), ['jump', 'duck', 'left', 'right']) && o.dets[0].t > 7500 && o.events.some(function (e) { return e.type === 'rebased'; }),
  { d: o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }), e: types(o), s: o.states });
o = run([{ who: NEAR, keys: [], hiddenFrom: 3000, hiddenTo: 99999 }, { who: { x: 0.5, hipY: 0.62, torso: 0.112 }, keys: join(jumpKeys(7500), duckKeys(10000), stepKeys(12500, 1.2)), hiddenFrom: 0, hiddenTo: 4500 }],
  { manual: 1, noise: NOISE, endMs: 15000, each: assignAt(300, 0, 0) });
check('lost on the way back and seen again much smaller: the tag re-attaches by itself and the moves count',
  same(o.states[0], ['unassigned', 'calibrating', 'ok', 'lost', 'ok']) && same(moves(o), ['jump', 'duck', 'left']) && o.lastPeople[0].unsure === false,
  { d: o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }), e: types(o), s: o.states });
var TOO_NEAR = { x: 0.5, hipY: 1.0, torso: 0.25 };        // shoulders low in the picture: "step back"
o = run([{ who: TOO_NEAR, keys: join([[0, {}], [3000, {}], [5500, { scale: 0.45, up: 1.5 }]], farKeys(jumpKeys(9000), 0.45, 1.5), farKeys(duckKeys(11500), 0.45, 1.5)) }],
  { manual: 1, noise: NOISE, endMs: 14000, each: assignAt(300, 0, 0) });
var calAt = o.events.filter(function (e) { return e.type === 'calibrated'; }).map(function (e) { return e.t; })[0];
check('tagged while too close: not calibrated there, calibrated once further back, then moves count',
  calAt > 3000 && calAt < 8500 && same(moves(o), ['jump', 'duck']), { calAt: calAt, d: o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }), s: o.states });
o = run([{ who: { x: 0.5, hipY: 0.62, torso: 0.112 }, keys: join([[0, {}], [3000, {}], [5000, { scale: 2.2, up: -1.6 }]], farKeys(jumpKeys(8000), 2.2, -1.6)) }],
  { manual: 1, noise: NOISE, endMs: 10000, each: assignAt(300, 0, 0) });
check('walks TOWARDS the camera: not a jump on the way, and a jump afterwards still counts', same(moves(o), ['jump']) && o.dets[0].t > 8000, { d: o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }) });
o = run([{ who: ADULT, keys: join(duckKeys(4000, 2500), jumpKeys(9000)) }], { manual: 1, noise: NOISE, endMs: 11000, each: assignAt(300, 0, 0) });
check('a long deep duck is still a duck (not mistaken for walking away), and the jump after it counts', same(moves(o), ['duck', 'jump']), { d: o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }), e: types(o) });

section('Left and right are the PLAYER\'s own left and right (they copy the TV runner, seen from behind)');
// The player steps to their OWN left. Where that goes in the raw frame depends on where the camera is and on mirroring:
//   camera in front (by the TV, looking back at them): larger x;  camera behind them: smaller x;  a mirrored feed swaps it.
// The page hands the detector the raw, un-mirrored frame for the selfie AND the back camera (only the preview is mirrored).
[['front', false, 1], ['front', true, -1], ['back', false, -1], ['back', true, 1]].forEach(function (c) {
  var who = { x: 0.5, hipY: 0.62, torso: 0.2, facing: c[0] === 'back' ? 'away' : undefined };
  var oo = run([{ who: who, keys: join(stepKeys(3000, c[2] * 1.2), stepKeys(7000, -c[2] * 1.2)) }], { noise: NOISE, endMs: 10000, tracker: { view: c[0], mirroredInput: c[1] } });
  check('camera ' + (c[0] === 'back' ? 'behind' : 'in front') + (c[1] ? ', mirrored feed' : ', raw feed') + ': own left = ' + (c[2] > 0 ? 'larger' : 'smaller') + ' x reads LEFT, the other way RIGHT',
    same(moves(oo), ['left', 'right']), oo.dets);
});
o = run([{ who: { x: 0.5, hipY: 0.62, torso: 0.2, sideOn: true }, keys: join(stepKeys(3000, 1.2), jumpKeys(6000)) }], { noise: NOISE, endMs: 8000, tracker: { view: 'side' } });
check('camera at the side: no left or right at all, the jump still counts', same(moves(o), ['jump']), o.dets);

section('Players do not go back to the middle: sideways moves are measured from where they last stood');
function withSide(keys, side) { return keys.map(function (kf) { var p = {}; for (var x in kf[1]) { p[x] = kf[1][x]; } p.side = (p.side || 0) + side; return [kf[0], p]; }); }
// step from `from` to `to` (torso lengths), body turned sideways-on while moving and for a while after, and STAY there
function stepStay(t0, from, to, turn, turnedMs) {
  return [[t0, { side: from }], [t0 + 150, { side: from + (to - from) * 0.3, turn: turn || 0 }], [t0 + 450, { side: to, turn: turn || 0 }], [t0 + 450 + (turnedMs || 0), { side: to, turn: turn || 0 }], [t0 + 750 + (turnedMs || 0), { side: to }]];
}
var MID = { x: 0.5, hipY: 0.62, torso: 0.16 };
o = run([{ who: MID, keys: join(stepStay(3000, 0, 1.1), withSide(jumpKeys(6000), 1.1), stepStay(8000, 1.1, 0), stepStay(12000, 0, -1.1), withSide(duckKeys(15000), -1.1), stepStay(18000, -1.1, -2.2)) }],
  { manual: 1, noise: NOISE, endMs: 21000, each: assignAt(300, 0, 0) });
check('step left and stay; jump there; step right from there; right again; duck there; right again: every one seen',
  same(moves(o), ['left', 'jump', 'right', 'right', 'duck', 'right']), o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }));
o = run([{ who: MID, keys: join(stepStay(3000, 0, 1.1), stepStay(4600, 1.1, 0), stepStay(9000, 0, 1.1)) }], { manual: 1, noise: NOISE, endMs: 12000, each: assignAt(300, 0, 0) });
check('step left, wait a second, come back: the coming back is not a "right"; a later step left counts again',
  same(moves(o), ['left', 'left']), o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }));
o = run([{ who: MID, keys: join(stepStay(3000, 0, 1.1), stepStay(8000, 1.1, 0)) }], { manual: 1, noise: NOISE, endMs: 11000, each: assignAt(300, 0, 0) });
check('step left, and five seconds later step right: both count', same(moves(o), ['left', 'right']), o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }));

section('The first real iPhone run (26 Dec), rebuilt: legs out of the picture, body turned while stepping');
// What the details file showed: tagged with hips just visible, a jump, a long duck, a step with the shoulders turned
// (they looked half as wide for two seconds), staying there, back, a duck, another step, a jump in the new place, a
// last step. Before: the turned shoulders were read as "walked away", the standing pose was re-taken mid-step, and from
// then on every frame was "moved" so nothing sideways and no jump could count.
var BABA = { x: 0.5, hipY: 0.8, torso: 0.27, kneesHidden: true, turnHides: true };   // while he is turned only the shoulders are made out, and they look half as wide
var babaKeys = join(jumpKeys(4000), duckKeys(7000, 2500),
  stepStay(12000, 0, 1.1, 0.5, 2000), withSide(duckKeys(17000, 2000), 1.1), stepStay(21000, 1.1, 0, 0.3, 500),
  stepStay(26000, 0, -1.0, 0.4, 1500), withSide(jumpKeys(31000), -1.0), stepStay(35000, -1.0, -2.0, 0.5, 2000));
o = run([{ who: BABA, keys: babaKeys }], { manual: 1, noise: NOISE, endMs: 39000, each: assignAt(300, 0, 0), fps: 25 });
check('jump, long duck, turned step left and stay, duck there, back, turned step right, jump there, right again',
  same(moves(o), ['jump', 'duck', 'left', 'duck', 'right', 'right', 'jump', 'right']) && !o.events.some(function (e) { return e.type === 'rebased'; }),
  { d: o.dets.map(function (d) { return d.move + '@' + Math.round(d.t); }), e: types(o) });

section('Which way each player faces is worked out from their shoulders, and can change');
// camera set to "in front", child with their back to it (a parent filming from behind): own left = smaller x
o = run([{ who: { x: 0.5, hipY: 0.62, torso: 0.16, facing: 'away' }, keys: join(stepKeys(3000, -1.2), stepKeys(6000, 1.2), jumpKeys(9000)) }], { manual: 1, noise: NOISE, endMs: 11000, each: assignAt(300, 0, 0), tracker: { view: 'front' } });
var fev = o.events.filter(function (e) { return e.type === 'facing'; });
check('"Camera is: in front" but the child has their back to it: read as behind, own left and right correct, logged',
  same(moves(o), ['left', 'right', 'jump']) && fev.length === 1 && fev[0].facing === 'back' && fev[0].setting === 'front' && o.lastPeople[0].facing === 'back', { d: o.dets, f: fev });
// two players, one facing the camera and one with their back to it, both step to their OWN left
o = run([{ who: { x: 0.3, hipY: 0.62, torso: 0.16 }, keys: stepKeys(4000, 1.2) }, { who: { x: 0.7, hipY: 0.62, torso: 0.16, facing: 'away' }, keys: stepKeys(6000, -1.2) }],
  { manual: 2, noise: NOISE, endMs: 9000, each: both(assignAt(300, 0, 0), assignAt(300, 1, 1)) });
check('one player faces the camera and one has their back to it: each one\'s own left is LEFT', same(o.dets.map(function (d) { return d.slot + d.move; }), ['0left', '1left']), o.dets);
// labels that flicker every frame: no majority
var mixedWho = { x: 0.5, hipY: 0.62, torso: 0.16 }, mr = rng(9), mt = D.createTracker({ aspect: 1 }), mdets = [], mfacing = [], mlast = null, msc = null;
mt.startManual(1);
var mrecipe = { players: [{ id: 'p', name: 'P', mode: 'play' }], events: [{ type: 'move', t: 6000, hitT: 9000, move: 'jump', target: 'all' }, { type: 'move', t: 11000, hitT: 14000, move: 'left', target: 'all' }, { type: 'move', t: 16000, hitT: 19000, move: 'duck', target: 'all' }] };
msc = D.createScorer(mrecipe);
var mkeys = join(jumpKeys(7000), stepKeys(12000, 1.2), duckKeys(17000)), mverd = [], mi = 0;
for (var mtt = 0; mtt <= 21000; mtt += 40) {
  var mfig = figure({ x: mixedWho.x, hipY: mixedWho.hipY, torso: mixedWho.torso, facing: (mi++ % 2) ? 'away' : undefined }, at(mkeys, mtt), NOISE, mr);
  var mres = mt.update(mtt, [mfig]);
  if (mtt >= 300 && mlast === null && mres.tracks.length) { mlast = mt.assign(mres.tracks[0].id, 0); }
  mres.events.forEach(function (e) { if (e.type === 'facing') { mfacing.push(e.facing); } });
  mres.detections.forEach(function (d) { mdets.push(d.move); });
  D.feedScorer(msc, mres, mtt); msc.advance(mtt).forEach(function (v) { mverd.push(v.expected + ':' + v.outcome + (v.outcome === 'notscored' ? ' ' + v.note : '')); });
}
check('shoulders named the other way round every other frame (no majority): jump and duck are still scored, only the sideways call-out is left unscored',
  same(mverd, ['jump:done', 'left:notscored not scored (cannot tell which way they face)', 'duck:done']) && mfacing.indexOf('cannot tell') !== -1 && mdets.indexOf('left') === -1 && mdets.indexOf('right') === -1,
  { v: mverd, f: mfacing, d: mdets });
// turns round to look at the family for a few seconds, then back
var turnR = rng(4), tt2 = D.createTracker({ aspect: 1 }), tdets = [], tfac = [], tag2 = null, tkeys = join(stepKeys(3000, -1.2), stepKeys(9000, 1.2), stepKeys(15000, -1.2));
tt2.startManual(1);
for (var q9 = 0; q9 <= 18000; q9 += 40) {
  var away9 = !(q9 >= 6000 && q9 < 12000);
  var res9 = tt2.update(q9, [figure({ x: 0.5, hipY: 0.62, torso: 0.16, facing: away9 ? 'away' : undefined }, at(tkeys, q9), NOISE, turnR)]);
  if (q9 >= 300 && tag2 === null && res9.tracks.length) { tag2 = tt2.assign(res9.tracks[0].id, 0); }
  res9.events.forEach(function (e) { if (e.type === 'facing') { tfac.push(e.facing + '@' + Math.round(q9 / 1000)); } });
  res9.detections.forEach(function (d) { tdets.push(d.move); });
}
check('back to the camera, turns to face it for 6 s, turns back: own left each time (smaller x, larger x, smaller x), and turning is not itself a move',
  same(tdets, ['left', 'left', 'left']) && tfac.length === 3, { d: tdets, f: tfac });

section('A restless child, and a tagged player who sits out');
// A child standing, and a child sitting on the sofa (knees level with the hips). The standing one runs over to the sofa and back.
function sitFigure(who, r) {      // figure() with the knees brought up level with the hips
  var lm = figure(who, {}, NOISE, r);
  lm[25].y = lm[23].y + 0.02 * who.torso; lm[26].y = lm[24].y + 0.02 * who.torso;
  return lm;
}
(function () {
  var tk = D.createTracker({ aspect: 1 }), rr = rng(12), ACTIVE = { x: 0.3, hipY: 0.66, torso: 0.14, facing: 'away' }, SOFA = { x: 0.8, hipY: 0.66, torso: 0.14 };
  tk.startManual(2);
  var recipe5 = { players: [{ id: 'a', name: 'A', mode: 'play' }, { id: 's', name: 'S', mode: 'play' }], events: [
    { type: 'move', t: 5000, hitT: 8000, move: 'jump', target: 'all' }, { type: 'move', t: 20000, hitT: 23000, move: 'jump', target: 'all' }] };
  var sc5 = D.createScorer(recipe5), verd = [], evs = [], tagged = 0, lastPeople = null;
  // the active child: jump at 6 s; runs to the sofa 10-12 s (3.5 torso lengths), stays a second, runs back 13-15 s; jump at 21 s
  var keys = join(jumpKeys(6000), [[10000, {}], [12000, { side: 3.5 }], [13000, { side: 3.5 }], [15000, {}]], jumpKeys(21000));
  for (var t5 = 0; t5 <= 24500; t5 += 40) {
    var res5 = tk.update(t5, [figure(ACTIVE, at(keys, t5), NOISE, rr), sitFigure(SOFA, rr)]);
    if (t5 >= 300 && !tagged && res5.tracks.length === 2) {
      res5.tracks.forEach(function (k) { tk.assign(k.id, k.cx < 0.5 ? 0 : 1); }); tagged = 1;
    }
    res5.events.forEach(function (e) { if (e.type !== 'facing' && e.type !== 'recentred') { evs.push(e.type + (e.slot !== undefined ? e.slot : '')); } });
    D.feedScorer(sc5, res5, t5); sc5.advance(t5).forEach(function (v) { verd.push(v.playerId + ':' + v.outcome + (v.outcome === 'notscored' ? ' ' + v.note : '')); });
    lastPeople = res5.people;
  }
  check('a tagged player who sits on the sofa is "sitting out": not scored, never missed; the one who plays is scored',
    same(verd, ['a:done', 's:notscored not scored (sitting out)', 'a:done', 's:notscored not scored (sitting out)']) && lastPeople[1].sitting === true && lastPeople[0].sitting === false, { v: verd, e: evs });
  check('the one who plays runs right up to the sofa and back: the tags end up on the right children', evs.indexOf('sitting1') !== -1 && evs.indexOf('sitting0') === -1 && lastPeople[0].visible, evs);
})();

// never still for 1.2 s: sways all the time
var sway = [], sw9;
for (sw9 = 0; sw9 < 12000; sw9 += 400) { sway.push([sw9, { side: (sw9 / 400) % 2 ? 0.25 : -0.25, up: (sw9 / 400) % 3 ? 0 : 0.08 }]); }
o = run([{ who: MID, keys: sway.slice(0, 16).concat(jumpKeys(8000), duckKeys(10000)) }], { manual: 1, noise: NOISE, endMs: 12500, each: assignAt(300, 0, 0) });
var calEv = o.events.filter(function (e) { return e.type === 'calibrated'; })[0];
check('a child who never stands still for a second is calibrated anyway after a few seconds, and their jump and duck count',
  o.states[0].indexOf('ok') !== -1 && moves(o).indexOf('jump') !== -1 && moves(o).indexOf('duck') !== -1, { s: o.states, d: moves(o) });

section('A whole run from a real recipe: the called moves are cheered');
var Recipe = require('../../../shared/recipe.js');
// One player does every called move 0.7 s after the call-out starts (nothing on trick calls); the run clock is the TV's.
function playRun(o2) {
  var players = [{ id: 'g1', name: 'Grandpa', color: '#4D96FF', kind: 'grownup', mode: 'play', level: 2, lessons: [], avatar: 'grandparent' }];
  if (o2.two) { players.push({ id: 'k2', name: 'Kid', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2, lessons: [], avatar: 'hero' }); }
  // 'no-actions': these runs test the four moves the camera can see (new action moves are covered at the end of this file)
  var recipe2 = Recipe.build({ env: 'castle', minutes: 2, moves: ['jump', 'duck', 'dodge', 'no-actions'], seed: o2.seed || 4242, players: players });
  var view = o2.view || 'front', away = view === 'back';
  var who = o2.who || { x: 0.5, hipY: 0.62, torso: 0.16, facing: away ? 'away' : undefined, sideOn: view === 'side' };
  var START = 9000;                                       // the run starts 9 s after tagging (GO, countdown, walking into place)
  var keys = o2.pre ? o2.pre.slice() : [[0, {}]], K = o2.k || 1, LIFT = o2.lift || 0, expectCheers = [];
  recipe2.events.forEach(function (ev, idx) {
    if (ev.type !== 'move' || ev.trick || (ev.target !== 'all' && ev.target !== 'g1')) { return; }
    if (view === 'side' && (ev.move === 'left' || ev.move === 'right')) { return; }
    var t0 = START + ev.t + 700, mk;
    if (ev.move === 'jump') { mk = jumpKeys(t0); }
    else if (ev.move === 'duck') { mk = duckKeys(t0); }
    else { mk = stepKeys(t0, (ev.move === 'left' ? 1 : -1) * (away ? -1 : 1) * 1.2); }
    keys = keys.concat(farKeys(mk, K, LIFT));
    expectCheers.push(idx + ':' + ev.move);
  });
  var tracker = D.createTracker({ aspect: o2.aspect || 16 / 9, view: view });
  tracker.startManual(players.length);
  var scorer = D.createScorer(recipe2, { sideView: view === 'side' });
  var cheersOut = [], r2 = rng(11), fps = o2.fps || 30, tagged = false, endT = START + recipe2.durationMs + 500, cal = null;
  for (var t = 0; t <= endT; t += 1000 / fps) {
    var res = tracker.update(t, [figure(who, at(keys, t), NOISE, r2)]);
    if (!tagged && t >= 300 && res.tracks.length) { tagged = tracker.assign(res.tracks[0].id, 0); }
    res.events.forEach(function (e) { if (e.type === 'calibrated' && cal === null) { cal = t; } });
    var rt = t - START;
    if (rt >= 0) {
      D.feedScorer(scorer, res, rt);
      scorer.cheers(rt).forEach(function (c) { cheersOut.push(c.eventIndex + ':' + c.move + (c.playerId === 'g1' ? '' : ':' + c.playerId)); });
      scorer.advance(rt);
    }
  }
  return { want: expectCheers, got: cheersOut, tally: scorer.tally.g1, cal: cal, targets: recipe2.events.filter(function (e) { return e.type === 'move'; }).map(function (e) { return e.target; }),
    kinds: recipe2.events.map(function (e) { return e.type; }) };
}
function allCheered(res) { return res.want.length >= 4 && same(res.got, res.want) && res.tally.missed === 0; }
var pr = playRun({});
check('one player, camera in front: every called jump, duck, left and right is cheered, nothing else', allCheered(pr), pr);
check('that recipe aims call-outs both at "all" and at the single player by id', pr.targets.indexOf('all') !== -1 && pr.targets.indexOf('g1') !== -1, { targets: pr.targets });
var qSc = D.createScorer({ players: [{ id: 'g1', name: 'Grandpa', kind: 'grownup', mode: 'play' }], events: [{ type: 'question', t: 1000, hitT: 5000, target: 'g1' }, { type: 'move', t: 7000, hitT: 10000, move: 'jump', target: 'all' }] }), qCheers = [];
for (var qt = 0; qt <= 12000; qt += 50) {
  qSc.notePresence('g1', qt, true);
  if (qt === 3000) { qSc.noteDetection('g1', qt, 'left'); }           // steps to a door
  if (qt === 8000) { qSc.noteDetection('g1', qt, 'jump'); }
  qSc.cheers(qt).forEach(function (c) { qCheers.push(c.eventIndex + ':' + c.move); });
  qSc.advance(qt);
}
check('a door question is not scored or cheered by the camera, and the call-out after it still is', same(qCheers, ['1:jump']) && qSc.results.length === 1, { c: qCheers, r: qSc.results.length });
pr = playRun({ two: true, seed: 77 });
check('two players in the recipe, one on camera: call-outs for "all" and for this player by id are cheered, the other player\'s are not',
  pr.targets.indexOf('g1') !== -1 && pr.targets.indexOf('all') !== -1 && pr.targets.indexOf('k2') !== -1 && same(pr.got, pr.want), pr);
pr = playRun({ view: 'back' });
check('camera behind the player: all cheered (left and right the player\'s way round)', allCheered(pr), pr);
pr = playRun({ view: 'side' });
check('camera at the side: jumps and ducks cheered, sideways moves left alone', pr.want.length >= 2 && same(pr.got, pr.want), pr);
pr = playRun({ aspect: 4 / 3 });
check('4:3 picture (a frame turned back upright, or a webcam): all cheered', allCheered(pr), pr);
pr = playRun({ fps: 12 });
check('a slow phone, 12 frames a second: all cheered', allCheered(pr), pr);
pr = playRun({ fps: 8 });
check('a very slow phone, 8 frames a second: all cheered', allCheered(pr), pr);
pr = playRun({ who: NEAR, pre: walkBack, k: FAR_K, lift: FAR_LIFT });
check('tagged at the phone, GO, walks back 2 m, then plays: all cheered', allCheered(pr), pr);
pr = playRun({ who: TOO_NEAR, pre: [[0, {}], [3000, {}], [5500, { scale: 0.45, up: 1.5 }]], k: 0.45, lift: 1.5 });
check('tagged while too close to calibrate, walks back, then plays: all cheered', allCheered(pr), pr);

section('Trace and replay: a run written to a details file plays back to the same verdicts');
(function () {
  var players = [{ id: 'g1', name: 'Grandpa', mode: 'play', kind: 'grownup' }];
  var recipe3 = Recipe.build({ env: 'castle', minutes: 1, moves: ['jump', 'duck', 'dodge', 'no-actions'], seed: 99, players: players });
  var START = 6000, keys = [[0, {}]], r3 = rng(3), trace = D.createTrace(600000);
  recipe3.events.forEach(function (ev) {
    if (ev.type !== 'move' || ev.trick) { return; }
    var t0 = START + ev.t + 700;
    keys = keys.concat(ev.move === 'jump' ? jumpKeys(t0) : ev.move === 'duck' ? duckKeys(t0) : stepKeys(t0, ev.move === 'left' ? 1.2 : -1.2));
  });
  var tracker = D.createTracker({ aspect: 16 / 9, view: 'front' }), scorer = D.createScorer(recipe3), live = [], tagged = false;
  tracker.startManual(1); trace.op(0, { op: 'manual', n: 1 });
  for (var t = 0; t <= START + recipe3.durationMs + 500; t += 40) {
    var poses = [figure(MID, at(keys, t), NOISE, r3)], res = tracker.update(t, poses), rt = t >= START ? t - START : null;
    trace.frame(t, rt, poses);
    if (!tagged && t >= 300 && res.tracks.length) { tagged = tracker.assign(res.tracks[0].id, 0); trace.op(t, { op: 'assign', slot: 0, x: res.tracks[0].cx, y: res.tracks[0].cy }); }
    if (rt !== null) { D.feedScorer(scorer, res, rt); scorer.cheers(rt); scorer.advance(rt).forEach(function (v) { live.push(v.eventIndex + ':' + v.outcome); }); }
  }
  var details = JSON.parse(JSON.stringify({ players: players, recipe: { events: recipe3.events.map(function (e) { return { type: e.type, t: e.t, hitT: e.hitT, move: e.move || null, target: e.target, trick: !!e.trick }; }) },
    trace: trace.dump(0, { view: 'front', aspect: 16 / 9, mode: 'manual', players: 1 }) }));
  var back = D.replay(details);
  check('replay of the trace gives the same verdict for every call-out', live.length >= 6 && same(back.verdicts.map(function (v) { return v.eventIndex + ':' + v.outcome; }), live) && live.every(function (x) { return /done$/.test(x); }),
    { live: live, replay: back.verdicts.map(function (v) { return v.eventIndex + ':' + v.outcome; }) });
  check('the trace is small: under 110 bytes a frame, whole numbers only', JSON.stringify(details.trace).length / details.trace.frames.length < 110 && details.trace.frames[10][2].every(function (n) { return n === Math.round(n); }),
    JSON.stringify(details.trace).length / details.trace.frames.length);
  var other = D.replay(details, { view: 'back' });
  var sideways = recipe3.events.map(function (e, i) { return (e.type === 'move' && !e.trick && (e.move === 'left' || e.move === 'right')) ? i : -1; }).filter(function (i) { return i >= 0; });
  check('the same trace replayed with "Camera is: behind": nothing changes, because each player\'s shoulders say which way they face', sideways.length > 0 &&
    same(other.verdicts.map(function (v) { return v.eventIndex + ':' + v.outcome; }), live), other.verdicts.map(function (v) { return v.eventIndex + ':' + v.outcome; }));
  var mirroredReplay = D.replay(details, { mirroredInput: true });
  check('replayed as a mirrored feed: the sideways call-outs flip to missed, the rest stay (mirroring cannot be seen in the picture)',
    mirroredReplay.verdicts.every(function (v) { return (sideways.indexOf(v.eventIndex) !== -1) === (v.outcome === 'missed'); }), mirroredReplay.verdicts.map(function (v) { return v.eventIndex + ':' + v.outcome; }));
  var p = D.unpackPose(D.packPose(figure(MID, {}, 0, r3)));
  check('landmarks survive packing to within a thousandth of the picture', Math.abs(p[11].x - (MID.x + 0.38 * MID.torso)) < 0.001 && p[1] === null && Math.abs(p[0].visibility - 0.95) < 0.06, p[11]);
})();

// ---------- moves the camera does not know (clap, spin, stomp, star, freeze, tiptoe, touch): never judged ----------
(function () {
  var kids = [{ id: 'p1', name: 'Ana', mode: 'play' }, { id: 'p2', name: 'Ben', mode: 'play' }];
  var newMoves = ['clap', 'spin', 'stomp', 'star', 'freeze', 'tiptoe', 'touch', 'somethingNewer'];
  var events = [];
  newMoves.forEach(function (mv, i) {
    var ev = { type: 'move', t: 1000 + i * 8000, hitT: 5000 + i * 8000, move: mv, action: true, target: i % 2 ? 'p1' : 'all', trick: i === 2 || i === 5 };
    if (mv === 'touch') { ev.part = 'knees'; }
    if (mv === 'freeze' || mv === 'tiptoe') { ev.holdMs = 2500; }
    events.push(ev);
  });
  events.push({ type: 'move', t: 1000 + 8 * 8000, hitT: 5000 + 8 * 8000, move: 'jump', target: 'all', trick: false });
  var scorer = D.createScorer({ players: kids, events: events }), verdicts = [], cheers = [], threw = '';
  try {
    for (var t = 0; t <= 76000; t += 50) {
      scorer.notePresence('p1', t, true);
      scorer.notePresence('p2', t, true);
      // Ana jumps and ducks through every call-out (trick calls too); Ben stands still throughout
      if (t % 8000 === 4500) { scorer.noteDetection('p1', t, 'jump'); }
      if (t % 8000 === 5500) { scorer.noteDetection('p1', t, 'duck'); }
      scorer.cheers(t).forEach(function (c) { cheers.push(c); });
      scorer.advance(t).forEach(function (v) { verdicts.push(v); });
    }
  } catch (e) { threw = String(e && e.message); }
  var forNew = verdicts.filter(function (v) { return v.eventIndex < newMoves.length; });
  check('unknown moves: the scorer does not throw', threw === '', threw);
  check('unknown moves: every verdict is "not scored", whatever the child did, trick calls included',
    forNew.length === 12 && forNew.every(function (v) { return v.outcome === 'notscored' && /^not scored/.test(v.note); }),
    forNew.map(function (v) { return v.eventIndex + ':' + v.playerId + ':' + v.outcome; }));
  check('unknown moves: never "missed", so no judge goes to the TV and no heart is lost',
    forNew.every(function (v) { return v.outcome !== 'missed'; }) && scorer.tally.p1.notscored === 8 && scorer.tally.p2.notscored === 4, scorer.tally);
  check('unknown moves: no cheer either', cheers.every(function (c) { return c.eventIndex === newMoves.length; }), cheers);
  check('a known move after them is judged as before', same(verdicts.filter(function (v) { return v.eventIndex === newMoves.length; })
    .map(function (v) { return v.playerId + ':' + v.outcome; }), ['p1:done', 'p2:missed']), verdicts.slice(-2));
  check('upcoming() still reports an unknown move', scorer.upcoming === undefined || D.createScorer({ players: kids, events: events }).upcoming(0).event.move === 'clap');
})();

console.log('\n' + (checks - failures) + ' of ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
