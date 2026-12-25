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

console.log('\n' + pass + ' of ' + (pass + fail) + ' checks passed');
process.exit(fail ? 1 : 0);
