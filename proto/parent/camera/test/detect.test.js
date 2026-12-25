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
  var sw = 0.38 * k, hw = 0.22 * k;
  put(0, shX, shY - 0.45 * k);
  put(11, shX + facing * sw, shY); put(12, shX - facing * sw, shY);
  put(23, hipX + facing * hw, hipY); put(24, hipX - facing * hw, hipY);
  put(25, hipX + facing * hw, kneeY, who.kneesHidden ? 0.1 : 0.95); put(26, hipX - facing * hw, kneeY, who.kneesHidden ? 0.1 : 0.95);
  return lm;
}

// Piecewise-linear keyframes: [[tMs, {pose}], ...] -> pose at t.
function at(keys, t) {
  if (!keys || !keys.length) { return {}; }
  if (t <= keys[0][0]) { return keys[0][1]; }
  for (var i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      var a = keys[i - 1], b = keys[i], u = (t - a[0]) / (b[0] - a[0]), out = {};
      ['up', 'crouch', 'fold', 'side', 'tilt', 'shrug'].forEach(function (k) {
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
  var tracker = D.createTracker(opts.tracker || {});
  tracker.startCalibration(opts.expected === undefined ? people.length : opts.expected);
  var out = { dets: [], tracker: tracker, calibratedAt: null, lastPeople: null, frames: 0, slotOfPerson: {} };
  var end = opts.endMs || 8000;
  for (var t = 0; t <= end; t += 1000 / fps) {
    var poses = [], owner = [];
    people.forEach(function (p, idx) {
      if (p.hiddenFrom !== undefined && t >= p.hiddenFrom && t < p.hiddenTo) { return; }
      poses.push(figure(p.who, at(p.keys, t), noise, r)); owner.push(idx);
    });
    if (opts.shuffle && poses.length > 1 && (Math.floor(t / (1000 / fps)) % 2)) { poses.reverse(); owner.reverse(); }
    var res = tracker.update(t, poses);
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
check('calibrates after about 2 s', o.calibratedAt !== null && o.calibratedAt >= 2000 && o.calibratedAt < 2300, o.calibratedAt);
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
check('which shoulder the model calls "left" makes no difference (same moves at the same times)',
  same(o.dets, o2.dets) && same(moves(o), ['jump', 'duck', 'right']), [o.dets, o2.dets]);
var flick = D.createTracker({ cameraBehind: true }), fr = rng(5), fdets = [];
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
var sw = D.createTracker(); sw.setCameraBehind(true); sw.startCalibration(1); var swd = [];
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
check('moving during the 2 seconds restarts them (done after 3.2 s, not 2 s)', o.calibratedAt > 3100 && o.calibratedAt < 3700, o.calibratedAt);
o = run([{ who: ADULT, keys: [] }], { noise: NOISE, expected: 2 });
check('expects 2 players but sees 1: keeps waiting and says so', o.calibratedAt === null && o.lastCal.state === 'waiting' && o.lastCal.seen === 1, o.lastCal);
o = run([{ who: ADULT, keys: [] }, { who: RIGHT_KID, keys: [], hiddenFrom: 0, hiddenTo: 1500 }], { noise: NOISE, expected: 2 });
check('second player walks in late: calibration finishes 2 s after that', o.calibratedAt >= 3500 && o.calibratedAt < 3800, o.calibratedAt);
var half = figure(ADULT, {}, 0, rng(1)); half[23].visibility = 0.05; half[24].visibility = 0.05;
check('a pose with hidden hips is ignored', D.features(half) === null);
check('a tiny far-away pose is ignored', D.features(figure({ x: 0.5, hipY: 0.5, torso: 0.02 }, {}, 0, rng(1))) === null);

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
check('tally', same(sc.tally, { p1: { done: 3, missed: 1, unseen: 0 }, p2: { done: 1, missed: 2, unseen: 1 } }), sc.tally);
check('the window opens at call-out + REACTION_FLOOR_MS and closes at hitT + WINDOW_AFTER_MS',
  sc.results[0].windowFrom === 4000 + T.REACTION_FLOOR_MS && sc.results[0].windowTo === 8000 + T.WINDOW_AFTER_MS, sc.results[0]);
check('verdicts carry timing relative to hitT (p1 +300 ms, p2 -3000 ms)', sc.results[0].deltaMs === 300 && sc.results[1].deltaMs === -3000,
  [sc.results[0].deltaMs, sc.results[1].deltaMs]);
check('no verdict says "too early" any more', sc.results.every(function (r4) { return r4.note !== 'too early'; }));
var up = D.createScorer(recipe).upcoming(0);
check('upcoming() names the first scored event', up && up.index === 0 && up.players.length === 2 && up.window.from === 4300 && up.window.to === 8900, up && up.window);

var late = D.createScorer(recipe);
late.skipTo(15000);
for (var lt = 15000; lt <= 27000; lt += 50) { late.notePresence('p1', lt, true); late.notePresence('p2', lt, true); late.advance(lt); }
check('joining at 15 s: the two call-outs already gone get no verdict, the next one does',
  late.results.length === 2 && late.results[0].eventIndex === 3, late.results.map(function (x) { return x.eventIndex; }));

section('End to end: figures -> tracker -> scorer');
var r1 = { players: [{ id: 'a', name: 'A', mode: 'play' }, { id: 'b', name: 'B', mode: 'play' }],
  events: [{ t: 1000, hitT: 5000, type: 'move', target: 'all', move: 'jump' }, { t: 7000, hitT: 10000, type: 'move', target: 'b', move: 'duck' }] };
var tr = D.createTracker(), sco = D.createScorer(r1), rr = rng(11), verdicts = [];
tr.startCalibration(2);
var CLOCK_OFFSET = -3000;                                      // run clock = camera clock - 3 s
var A = { who: LEFT_KID, keys: jumpKeys(3000 + 4700) }, B = { who: RIGHT_KID, keys: duckKeys(3000 + 9800) };   // B skips the jump
for (var ft = 0; ft <= 16000; ft += 1000 / 24) {
  var res2 = tr.update(ft, [figure(B.who, at(B.keys, ft), NOISE, rr), figure(A.who, at(A.keys, ft), NOISE, rr)]);
  var runT = ft + CLOCK_OFFSET;
  res2.people.forEach(function (pp) { if (!pp.calibrating) { sco.notePresence(sco.players[pp.slot].id, runT, pp.visible); } });
  res2.detections.forEach(function (d) { sco.noteDetection(sco.players[d.slot].id, runT, d.move); });
  sco.advance(runT).forEach(function (v) { verdicts.push(v.playerId + ':' + v.expected + ':' + v.outcome); });
}
check('A jumped, B did not; B ducked', same(verdicts, ['a:jump:done', 'b:jump:missed', 'b:duck:done']), verdicts);

console.log('\n' + (checks - failures) + ' of ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
