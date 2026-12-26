/* Plain Node, no dependencies:  node proto/parent/camera/test/ui.test.js */
'use strict';
const U = require('../ui-logic.js');
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '\n       ' + JSON.stringify(detail) : '')); }
}
const base = { error: '', cameraOn: true, modelReady: true, peopleSeen: 2, tooClose: false, names: ['Aisha', 'Omar'], tagged: [false, false], unsure: [false, false], selected: null, sending: false };
const hint = (over) => U.setupHint(Object.assign({}, base, over));

console.log('One-time guide');
check('first visit (nothing stored): show it', U.guideNeeded(null, false) === true);
check('finished once: never again', U.guideNeeded('1', false) === false);
check('asked for again from the options: show it', U.guideNeeded('1', true) === true);
check('a damaged stored value counts as not seen', U.guideNeeded('yes', false) === true && U.guideNeeded('', false) === true);

console.log('Rotate card');
check('phone upright: turn it', U.rotateNeeded(390, 844, true) === true);
check('phone sideways: no card', U.rotateNeeded(844, 390, true) === false);
check('narrow desktop window: never', U.rotateNeeded(500, 900, false) === false);
check('square counts as fine', U.rotateNeeded(600, 600, true) === false);

console.log('The one line on the set-up screen');
check('nobody tagged: asks for the first player', hint({}).text === 'Tap Aisha' && hint({}).kind === 'info', hint({}));
check('first tagged: asks for the next', hint({ tagged: [true, false] }).text === 'Tap Omar');
check('only the second tagged: goes back to the first', hint({ tagged: [false, true] }).text === 'Tap Aisha');
check('everyone tagged: nothing to say', hint({ tagged: [true, true] }).text === '');
check('a chip was chosen: asks for that player', hint({ selected: 1 }).text === 'Tap Omar');
check('a chosen chip that is already tagged is ignored', hint({ selected: 0, tagged: [true, false] }).text === 'Tap Omar');
check('nobody in the picture comes first', hint({ peopleSeen: 0 }).text === 'Can’t see anyone');
check('too close comes before tagging, in yellow', hint({ tooClose: true }).text === 'Step back a little' && hint({ tooClose: true }).kind === 'warn');
check('too close names the player when known', hint({ tooClose: true, closeName: 'Aisha', tagged: [true, true] }).text === 'Aisha, step back a little');
check('a tagged player off to the side', hint({ outName: 'Omar', tagged: [true, true] }).text === 'Omar, move into view' && hint({ outName: 'Omar' }).kind === 'warn');
check('an unsure player must be confirmed', hint({ tagged: [true, true], unsure: [false, true] }).text === 'Tap Omar to confirm');
check('camera not allowed yet', hint({ cameraOn: false }).text === 'Tap here to allow the camera');
check('model still loading', hint({ modelReady: false }).text === 'Getting ready…');
check('an error beats everything, in red', hint({ error: 'TV is not connected', peopleSeen: 0 }).text === 'TV is not connected' && hint({ error: 'x' }).kind === 'bad');
check('no run waiting', hint({ noRun: true }).text === 'No run is waiting. Go back to the remote.');
check('no camera players at all (only funny characters): nothing to say', hint({ names: [], tagged: [], unsure: [] }).text === '');
check('next untagged index', U.nextUntagged([true, false, false]) === 1 && U.nextUntagged([true, true]) === -1 && U.nextUntagged([]) === -1);
check('who the next tap tags', U.tapTarget([false, false], null) === 0 && U.tapTarget([false, false], 1) === 1 && U.tapTarget([true, true], 1) === -1 && U.tapTarget([true, false], 5) === 1);

console.log('The line during a run');
const run = (s) => U.runHint(s).text;
check('before the TV answers', run({ state: 'starting' }) === 'Starting…');
check('countdown', run({ state: 'ready' }) === 'Get ready…');
check('time left, rounded up', run({ state: 'playing', leftMs: 101200 }) === '1:42 left' && run({ state: 'playing', leftMs: 5000 }) === '0:05 left');
check('time left with the move being called', run({ state: 'playing', leftMs: 101200, move: 'JUMP' }) === '1:42 left · JUMP!');
check('never negative', run({ state: 'playing', leftMs: -300 }) === '0:00 left');
check('paused', run({ state: 'paused', leftMs: 30000 }) === 'Paused · 0:30 left');
check('unsure player', run({ state: 'playing', leftMs: 30000, unsureName: 'Aisha' }) === 'Tap Aisha to confirm');
check('step back also shows during the run', run({ state: 'playing', leftMs: 30000, closeName: 'Aisha' }) === 'Aisha, step back a little');

console.log('Is a player outside the visible picture');
const win = U.coverWindow(640, 480, 844, 390);     // shows the middle 62% of the height
check('inside', U.outOfView({ headX: 0.5, headY: 0.3, hipY: 0.7 }, win) === '');
check('head above the visible part: step back', U.outOfView({ headX: 0.5, headY: 0.1, hipY: 0.6 }, win) === 'close');
check('hips below the visible part: step back', U.outOfView({ headX: 0.5, headY: 0.3, hipY: 0.9 }, win) === 'close');
check('hips not seen at all: only the head counts', U.outOfView({ headX: 0.5, headY: 0.3, hipY: null }, win) === '');
check('off to the side', U.outOfView({ headX: 1.02, headY: 0.4, hipY: 0.6 }, U.coverWindow(480, 640, 390, 390)) === 'side');

console.log('Results: what the camera really saw');
const res = [{ playerId: 'a', outcome: 'done', expected: 'jump' }, { playerId: 'a', outcome: 'done', expected: 'jump' }, { playerId: 'a', outcome: 'missed', expected: 'jump' },
  { playerId: 'a', outcome: 'done', expected: 'duck' }, { playerId: 'a', outcome: 'done', expected: 'left' }, { playerId: 'a', outcome: 'done', expected: 'right', trick: true },
  { playerId: 'b', outcome: 'done', expected: 'jump' }, { playerId: 'b', outcome: 'notscored', expected: 'left' }];
check('counts done moves per kind, not misses or trick calls', U.realMoves(res, 'a') === '2 real jumps · 1 duck · 1 dodge', U.realMoves(res, 'a'));
check('singular', U.realMoves(res, 'b') === '1 real jump');
check('nothing seen', U.realMoves(res, 'c') === '' && U.realMoves(null, 'a') === '');
check('new action moves (clap, freeze, touch) are never counted as real moves',
  U.realMoves([{ playerId: 'a', outcome: 'done', expected: 'clap' }, { playerId: 'a', outcome: 'notscored', expected: 'freeze' },
    { playerId: 'a', outcome: 'done', expected: 'touch' }, { playerId: 'a', outcome: 'done', expected: 'jump' }], 'a') === '1 real jump');
check('guide has three cards with a title and a line each', U.GUIDE_CARDS.length === 3 && U.GUIDE_CARDS.every((c) => c.pic && c.title && c.text));

console.log('What part of the picture shows when it covers the screen');
const near = (a, b) => Math.abs(a - b) < 1e-6;
let w = U.coverWindow(1280, 720, 844, 390);
check('16:9 camera on a wide phone: full width, middle 82% of the height', near(w.x0, 0) && near(w.x1, 1) && near(w.y1 - w.y0, (844 / 390) ** -1 * (1280 / 720)), w);
w = U.coverWindow(640, 480, 844, 390);
check('4:3 camera on a wide phone: middle 62% of the height', near(w.x0, 0) && Math.abs((w.y1 - w.y0) - 0.616) < 0.001, w);
w = U.coverWindow(480, 640, 844, 390);
check('upright picture on a sideways screen: a thin middle band', near(w.x0, 0) && (w.y1 - w.y0) < 0.4, w);
w = U.coverWindow(1280, 720, 1280, 720);
check('same shape: everything', near(w.x0, 0) && near(w.y0, 0) && near(w.x1, 1) && near(w.y1, 1));
w = U.coverWindow(0, 0, 844, 390);
check('no video yet: everything, no division by zero', w.x0 === 0 && w.y1 === 1);

console.log('The hint when nobody is left to tap');
check('one person in view, already tagged: "Can’t see Omar yet"', hint({ peopleSeen: 1, tagged: [true, false], freePeople: 0 }).text === 'Can’t see Omar yet — step into view');
check('a second, untagged person in view: "Tap Omar"', hint({ tagged: [true, false], freePeople: 1 }).text === 'Tap Omar');
check('count not given (automatic players): unchanged wording', hint({ tagged: [true, false] }).text === 'Tap Omar');
check('everybody tagged: still nothing', hint({ tagged: [true, true], freePeople: 0 }).text === '');
check('"Start with 1" only after 8 s with someone tagged and someone missing',
  U.startWithLabel(1, 2, 7999) === '' && U.startWithLabel(1, 2, 8000) === 'Start with 1' && U.startWithLabel(0, 2, 99999) === '' &&
  U.startWithLabel(2, 2, 99999) === '' && U.startWithLabel(2, 3, 9000) === 'Start with 2');

console.log('Turning the stage when the screen will not turn');
const VW = 390, VH = 844;
const same = (p, x, y) => near(p.x, x) && near(p.y, y);
check('viewport landscape on a phone: no turn', U.stageTurn(844, 390, true, false) === 0 && U.stageTurn(844, 390, true, true) === 0);
check('portrait-locked phone: 90 by default, 270 when flipped', U.stageTurn(VW, VH, true, false) === 90 && U.stageTurn(VW, VH, true, true) === 270);
check('desktop, even in a tall window: never', U.stageTurn(600, 900, false, false) === 0 && U.stageTurn(600, 900, false, true) === 0);
let st = U.stageSize(VW, VH, 90);
check('turned stage is the viewport on its side', st.w === 844 && st.h === 390 && U.stageSize(844, 390, 0).w === 844 && U.stageSize(VW, VH, 270).w === 844);
check('turn 0: screen and stage are the same', same(U.screenToStage(10, 20, 844, 390, 0), 10, 20) && same(U.stageToScreen(10, 20, 844, 390, 0), 10, 20));
// turn 90 = CSS translateX(vw) rotate(90deg): the stage's top-left lands on the screen's top-right
check('turn 90: stage top-left is the screen top-right', same(U.stageToScreen(0, 0, VW, VH, 90), 390, 0));
check('turn 90: stage top-right is the screen bottom-right', same(U.stageToScreen(844, 0, VW, VH, 90), 390, 844));
check('turn 90: stage bottom-left is the screen top-left', same(U.stageToScreen(0, 390, VW, VH, 90), 0, 0));
check('turn 270: stage top-left is the screen bottom-left', same(U.stageToScreen(0, 0, VW, VH, 270), 0, 844));
check('turn 270: stage top-right is the screen top-left', same(U.stageToScreen(844, 0, VW, VH, 270), 0, 0));
check('turn 270: stage bottom-left is the screen bottom-right', same(U.stageToScreen(0, 390, VW, VH, 270), 390, 844));
let rt = true;
for (const turn of [0, 90, 270]) {
  const vw = turn ? VW : 844, vh = turn ? VH : 390;
  for (const [x, y] of [[0, 0], [37, 211], [389, 389], [120, 5]]) {
    const s2 = U.screenToStage(x, y, vw, vh, turn), back = U.stageToScreen(s2.x, s2.y, vw, vh, turn), sz = U.stageSize(vw, vh, turn);
    if (!same(back, x, y) || s2.x < 0 || s2.y < 0 || s2.x > sz.w || s2.y > sz.h) { rt = false; }
  }
}
check('screen -> stage -> screen comes back, and stays inside the stage, for every turn', rt);
let r = U.stageRect({ left: 0, top: 0, right: 390, bottom: 844 }, VW, VH, 90);
check('the whole screen is the whole stage (turn 90)', r.left === 0 && r.top === 0 && r.width === 844 && r.height === 390, r);
r = U.stageRect({ left: 100, top: 200, right: 300, bottom: 700 }, VW, VH, 90);
check('a box on the screen in stage pixels (turn 90)', r.left === 200 && r.top === 90 && r.width === 500 && r.height === 200, r);
r = U.stageRect({ left: 100, top: 200, right: 300, bottom: 700 }, VW, VH, 270);
check('a box on the screen in stage pixels (turn 270)', r.left === 144 && r.top === 100 && r.width === 500 && r.height === 200, r);
const notch = { top: 59, right: 0, bottom: 34, left: 0 };
let ins = U.stageInsets(notch, 90);
check('turn 90: the notch is on the stage\'s left, the home bar on its right', ins.left === 59 && ins.right === 34 && ins.top === 0 && ins.bottom === 0, ins);
ins = U.stageInsets(notch, 270);
check('turn 270: the notch is on the stage\'s right, the home bar on its left', ins.right === 59 && ins.left === 34 && ins.top === 0 && ins.bottom === 0, ins);
check('turn 0: insets unchanged', U.stageInsets(notch, 0).top === 59);

console.log('The camera frame on a turned stage');
check('landscape viewport: frame used as it comes', U.frameTurn(0, 1280, 720) === 0 && U.frameTurn(0, 720, 1280) === 0);
check('portrait-locked, tall frame: turned back by the stage turn', U.frameTurn(90, 720, 1280) === 90 && U.frameTurn(270, 720, 1280) === 270);
check('portrait-locked, wide frame: taken as upright already', U.frameTurn(90, 1280, 720) === 0);
check('desktop (turn 0) with a tall webcam: untouched', U.frameTurn(U.stageTurn(600, 900, false, false), 480, 640) === 0);
let ps = U.pictureSize(720, 1280, 90);
check('upright picture of a tall frame is wide', ps.w === 1280 && ps.h === 720 && U.pictureSize(720, 1280, 0).w === 720);
// The frame is fixed to the screen. Follow a point: frame fraction -> screen (frame covering the screen) -> stage fraction.
let agree = true;
for (const turn of [90, 270]) {
  for (const [fx, fy] of [[0, 0], [1, 0], [0.25, 0.8], [0.9, 0.1]]) {
    const s2 = U.screenToStage(fx * VW, fy * VH, VW, VH, turn), p = U.frameToPicture(fx, fy, turn);
    if (!near(p.x, s2.x / 844) || !near(p.y, s2.y / 390)) { agree = false; }
    const f = U.pictureToFrame(p.x, p.y, turn);
    if (!near(f.x, fx) || !near(f.y, fy)) { agree = false; }
  }
}
check('frame -> picture is exactly what the turned stage shows of a screen-fixed frame, and inverts', agree);
check('turn 90: the frame\'s top-right corner is the picture\'s top-left', same(U.frameToPicture(1, 0, 90), 0, 0) && same(U.frameToPicture(0, 0, 90), 0, 1));
check('turn 270: the frame\'s bottom-left corner is the picture\'s top-left', same(U.frameToPicture(0, 1, 270), 0, 0) && same(U.frameToPicture(0, 0, 270), 1, 0));
// a person lying along the frame's x axis (head towards frame-right) stands upright in the picture at turn 90
let head = U.frameToPicture(0.8, 0.5, 90), feet = U.frameToPicture(0.2, 0.5, 90);
check('turn 90: head towards frame-right ends up above the feet', near(head.x, feet.x) && head.y < feet.y, { head, feet });
head = U.frameToPicture(0.2, 0.5, 270); feet = U.frameToPicture(0.8, 0.5, 270);
check('turn 270: head towards frame-left ends up above the feet', near(head.x, feet.x) && head.y < feet.y, { head, feet });
let mok = true;
for (const ft of [0, 90, 270]) {
  const FW = 720, FH = 1280, m = U.frameMatrix(FW, FH, ft), size = U.pictureSize(FW, FH, ft);
  for (const [x, y] of [[0, 0], [FW, 0], [100, 900], [FW, FH]]) {
    const cx = m[0] * x + m[2] * y + m[4], cy = m[1] * x + m[3] * y + m[5], p = U.frameToPicture(x / FW, y / FH, ft);
    if (!near(cx, p.x * size.w) || !near(cy, p.y * size.h) || cx < 0 || cy < 0 || cx > size.w || cy > size.h) { mok = false; }
  }
}
check('the canvas matrix draws the frame exactly where frameToPicture says, inside the canvas', mok);
check('video rotation undoes the stage turn', U.videoRotation(90) === -90 && U.videoRotation(270) === 90 && U.videoRotation(0) === 0);

console.log('Taps');
const full = { left: 0, top: 0, right: 390, bottom: 844 };
let t = U.tapToPicture(700, 100, 844, 390, 0, { left: 0, top: 0, right: 844, bottom: 390 }, false, 0);
check('landscape viewport: straight through', near(t.x, 700) && near(t.y, 100) && near(t.px, 700 / 844) && near(t.fx, 700 / 844) && near(t.fy, 100 / 390), t);
t = U.tapToPicture(700, 100, 844, 390, 0, { left: 0, top: 0, right: 844, bottom: 390 }, true, 0);
check('landscape viewport, mirrored preview: picture x flips, overlay x does not', near(t.x, 700) && near(t.px, 1 - 700 / 844), t);
t = U.tapToPicture(290, 200, VW, VH, 90, full, false, 90);
check('portrait-locked 90: tap lands at stage (200,100)', near(t.x, 200) && near(t.y, 100) && near(t.px, 200 / 844) && near(t.py, 100 / 390), t);
check('portrait-locked 90: and at the frame point under the finger', near(t.fx, 290 / 390) && near(t.fy, 200 / 844), t);
t = U.tapToPicture(290, 200, VW, VH, 270, full, false, 270);
check('portrait-locked 270: tap lands at stage (644,290), frame point under the finger', near(t.x, 644) && near(t.y, 290) && near(t.fx, 290 / 390) && near(t.fy, 200 / 844), t);
t = U.tapToPicture(500, 300, 1200, 800, U.stageTurn(1200, 800, false, false), { left: 100, top: 50, right: 740, bottom: 530 }, false, 0);
check('desktop: relative to the overlay box', near(t.x, 400) && near(t.y, 250) && near(t.px, 400 / 640) && near(t.py, 250 / 480), t);
// the cover-cropped overlay is bigger than the screen: 4:3 picture on the turned stage, 844 wide -> 633 high, centred
const big = { left: (390 - 633) / 2, top: 0, right: (390 + 633) / 2, bottom: 844 };
t = U.tapToPicture(195, 422, VW, VH, 90, big, false, 0);
check('portrait-locked, cropped overlay: the screen centre is the picture centre', near(t.px, 0.5) && near(t.py, 0.5), t);
const boxes = [{ left: 100, top: 80, right: 220, bottom: 330 }, { left: 260, top: 60, right: 420, bottom: 340 }];
check('tap inside one box', U.pickPerson(150, 200, boxes, 0) === 0 && U.pickPerson(400, 200, boxes, 0) === 1);
check('tap just outside a box still counts (padding)', U.pickPerson(90, 200, boxes, 18) === 0 && U.pickPerson(90, 200, boxes, 0) === -1);
check('tap between two padded boxes: the nearer person', U.pickPerson(236, 200, boxes, 24) === 0 && U.pickPerson(248, 200, boxes, 24) === 1);
check('overlapping boxes: nearest centre wins', U.pickPerson(210, 200, [{ left: 100, top: 80, right: 300, bottom: 330 }, { left: 180, top: 80, right: 380, bottom: 330 }], 0) === 0);
check('tap on nobody', U.pickPerson(700, 200, boxes, 18) === -1 && U.pickPerson(10, 10, [], 18) === -1);
check('tilt sensor: right edge up is 90, left edge up is 270, upright or missing is unknown',
  U.turnFromGamma(-80) === 90 && U.turnFromGamma(75) === 270 && U.turnFromGamma(5) === 0 && U.turnFromGamma(null) === 0);

check('results: the TV\'s count of real moves', U.cheersText(9) === '9 real moves' && U.cheersText(1) === '1 real move' && U.cheersText(0) === 'no moves seen' && U.cheersText(undefined) === 'no moves seen');

console.log('Mirrored (selfie) preview: where a person is drawn is where a touch finds them, every way up');
// A person on the picture's LEFT third. Mirrored, they are drawn on the stage's RIGHT. Follow box -> overlay -> screen -> touch -> back.
const pbox = { x0: 0.18, y0: 0.25, x1: 0.36, y1: 0.9 }, other = { x0: 0.62, y0: 0.25, x1: 0.80, y1: 0.9 };
const layouts = [
  ['landscape viewport', 844, 390, 0, 0, { left: 0, top: -121.5, right: 844, bottom: 511.5 }],                 // 4:3 picture cover-cropped
  ['landscape viewport, 16:9 picture', 844, 390, 0, 0, { left: 0, top: -42.4, right: 844, bottom: 432.4 }],
  ['locked upright, turned 90, tall frame turned back', 390, 844, 90, 90, { left: -121.5, top: 0, right: 511.5, bottom: 844 }],
  ['locked upright, turned 90, wide frame', 390, 844, 90, 0, { left: -42.4, top: 0, right: 432.4, bottom: 844 }],
  ['locked upright, turned 270, tall frame turned back', 390, 844, 270, 270, { left: -121.5, top: 0, right: 511.5, bottom: 844 }],
  ['locked upright, turned 270, wide frame', 390, 844, 270, 0, { left: -42.4, top: 0, right: 432.4, bottom: 844 }],
  ['desktop window', 1200, 800, 0, 0, { left: 0, top: -50, right: 1200, bottom: 850 }]
];
for (const mirrored of [true, false]) {
  for (const [name, vw, vh, turn, ft, rect] of layouts) {
    const sr = U.stageRect(rect, vw, vh, turn), W = sr.width, H = sr.height;
    const b1 = U.boxOnOverlay(pbox, W, H, mirrored, 44), b2 = U.boxOnOverlay(other, W, H, mirrored, 44);
    // the centre of the drawn box, as a point on the screen
    const sc = U.stageToScreen(sr.left + (b1.left + b1.right) / 2, sr.top + (b1.top + b1.bottom) / 2, vw, vh, turn);
    const tp = U.tapToPicture(sc.x, sc.y, vw, vh, turn, rect, mirrored, ft);
    const hitIdx = U.pickPerson(tp.x, tp.y, [b2, b1], 18);
    const fr = U.pictureToFrame((pbox.x0 + pbox.x1) / 2, (pbox.y0 + pbox.y1) / 2, ft);
    check((mirrored ? 'mirrored' : 'not mirrored') + ', ' + name + ': a touch on the drawn person finds that person',
      hitIdx === 1 && near(tp.px, (pbox.x0 + pbox.x1) / 2) && near(tp.py, (pbox.y0 + pbox.y1) / 2) && near(tp.fx, fr.x) && near(tp.fy, fr.y) &&
      sc.x >= 0 && sc.x <= vw && sc.y >= 0 && sc.y <= vh, { sc, tp, b1 });
  }
}
let mb = U.boxOnOverlay(pbox, 800, 600, true, 44);
check('mirrored: a person on the picture\'s left is drawn on the right, same height', near(mb.left, (1 - 0.36) * 800) && near(mb.right, (1 - 0.18) * 800) && near(mb.top, 150), mb);
mb = U.boxOnOverlay({ x0: 0.5, y0: 0.5, x1: 0.51, y1: 0.52 }, 800, 600, true, 44);
check('a tiny far-away person still gets a fingertip-sized box', near(mb.right - mb.left, 44) && near(mb.bottom - mb.top, 44), mb);
// the visible window is symmetric, so "partly off screen" is the same whether or not the preview is mirrored
const cw = U.coverWindow(640, 480, 844, 390);
check('cover window is symmetric about the middle (mirror makes no difference to the out-of-view hint)', near(cw.x0, 1 - cw.x1) && near(cw.y0, 1 - cw.y1) &&
  U.outOfView({ headX: 0.5, headY: cw.y0 - 0.02, hipY: 0.5 }, cw) === 'close' && U.outOfView({ headX: 0.5, headY: 0.4, hipY: 0.6 }, cw) === '');

console.log('Hints for standing still, taps on nobody, the countdown');
check('tagged and calibrating, nobody else to tap: "stand still for a second"', hint({ names: ['Grandpa'], tagged: [true], unsure: [false], peopleSeen: 1, freePeople: 0, stillName: 'Grandpa' }).text === 'Grandpa, stand still for a second…');
check('someone still to tap comes first', hint({ tagged: [true, false], freePeople: 1, stillName: 'Aisha' }).text === 'Tap Omar');
check('nobody to tap and somebody calibrating: stand still wins over "can\'t see Omar yet"', hint({ peopleSeen: 1, tagged: [true, false], freePeople: 0, stillName: 'Aisha' }).text === 'Aisha, stand still for a second…');
let nh = hint({ peopleSeen: 0, note: 'Step back so I can see you' });
check('a tap that landed on nobody the camera can follow: "Step back so I can see you" (yellow), even with nobody detected', nh.text === 'Step back so I can see you' && nh.kind === 'warn', nh);
check('everybody tagged but the shoulders are the wrong way round for a camera in front: ask whether the camera is behind them',
  hint({ tagged: [true, true], behindName: 'Aisha' }).text === 'Is the camera behind Aisha? Set it in ⋯' && hint({ tagged: [true, false], freePeople: 1, behindName: 'Aisha' }).text === 'Tap Omar');
check('countdown shows and can be stopped', hint({ countdown: 7 }).text === 'Starting in 7 · tap to stop' && hint({ countdown: 0 }).text === 'Tap Aisha');
check('in the run: player gone', U.runHint({ state: 'playing', leftMs: 60000, lostName: 'Grandpa' }).text === 'Can’t see Grandpa');
check('in the run: player moved, between call-outs', U.runHint({ state: 'playing', leftMs: 60000, stillName: 'Grandpa' }).text === 'Grandpa, stand still for a second…' &&
  U.runHint({ state: 'playing', leftMs: 60000, stillName: 'Grandpa', move: 'JUMP' }).text === '1:00 left · JUMP!');
check('debug line', U.debugLine({ players: [{ name: 'Grandpa', state: 'ok' }], lastMove: 'jump', lastMoveAgoMs: 2100, scoring: '', windowOpen: true, windowMove: 'duck', fps: 14.6 }) ===
  'calibrated ✓ · last move seen: jump 2 s ago · window open (duck) · 15 fps');
check('debug line, not scoring', U.debugLine({ players: [{ name: 'A', state: 'lost' }, { name: 'B', state: 'ok', moved: true }], scoring: 'no run clock from the TV' }) ===
  'A not in view · B moved, finding them again · no move seen yet · not scoring: no run clock from the TV');

console.log('Avatar icons');
const Content = require('../../../shared/content.js');
check('every avatar id in shared/content.js has an icon here', (Content.AVATARS || []).length >= 5 && Content.AVATARS.every((a) => typeof U.AVATAR_ICONS[a.id] === 'string' && U.AVATAR_ICONS[a.id].length > 0), (Content.AVATARS || []).map((a) => a.id));
check('the new ones: giant, princess, prince, doll, bear', ['giant', 'princess', 'prince', 'doll', 'bear'].every((id) => U.avatarId({ avatar: id, kind: 'kid' }) === id && U.avatarIcon({ avatar: id }).length > 0) &&
  U.avatarIcon({ avatar: 'princess' }) === '👸' && U.avatarIcon({ avatar: 'prince' }) === '🤴' && U.avatarIcon({ avatar: 'bear' }) === '🐻');
const appSrc = require('fs').readFileSync(require('path').join(__dirname, '../../app.js'), 'utf8');
const appIcons = Function('return ' + (appSrc.match(/var AVATAR_ICONS = (\{[^}]*\});/) || [])[1])();
check('the same icons as the remote (parent/app.js AVATAR_ICONS)', Object.keys(appIcons).length >= 10 && Object.keys(appIcons).every((id) => U.AVATAR_ICONS[id] === appIcons[id]), appIcons);
check('an avatar id this page does not know: the runner for a kid, the grandparent for a grown-up', U.avatarId({ avatar: 'dragon', kind: 'kid' }) === 'kid' && U.avatarIcon({ avatar: 'dragon', kind: 'kid' }) === '🏃' &&
  U.avatarIcon({ avatar: 'dragon', kind: 'grownup' }) === '👴');
check('no avatar, a non-string avatar, an object-property name, or no player at all: still an icon', U.avatarIcon({ kind: 'kid' }) === '🏃' && U.avatarIcon({ avatar: 7 }) === '🏃' && U.avatarIcon({ avatar: 'constructor' }) === '🏃' &&
  U.avatarIcon({ avatar: '__proto__' }) === '🏃' && U.avatarIcon(null) === '🏃' && U.avatarIcon(undefined) === '🏃');

console.log('Where the camera is, to start with');
check('back camera: behind the players; selfie camera: in front', U.defaultView('environment', '') === 'back' && U.defaultView('user', '') === 'front' && U.defaultView(undefined, null) === 'front');
check('a position chosen by hand for that camera wins', U.defaultView('environment', 'front') === 'front' && U.defaultView('user', 'back') === 'back' && U.defaultView('environment', 'side') === 'side' && U.defaultView('environment', 'nonsense') === 'back');
check('a player who is sitting gets a quiet note on their chip', U.chipNote({ sitting: true }) === 'sitting out' && U.chipNote({ sitting: false }) === '' && U.chipNote(undefined) === '');

console.log('\n' + pass + ' of ' + (pass + fail) + ' checks passed');
process.exit(fail ? 1 : 0);
