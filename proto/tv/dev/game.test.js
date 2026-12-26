// Plain Node test for the pure parts of tv/game.js:  node proto/tv/dev/game.test.js
'use strict';
var assert = require('assert');
var G = require('../game.js');

var passed = 0;
var failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   - ' + name); }
  catch (e) { failed++; console.log('FAIL - ' + name + '\n       ' + (e && e.message)); }
}
function near(a, b, eps, msg) {
  assert.ok(Math.abs(a - b) <= (eps || 1e-6), (msg || '') + ' expected ' + b + ' got ' + a);
}

// ---- fixture: hand-written to the contract's Recipe / Event / Door shapes
function fixture() {
  return {
    v: 1, id: 'r-1', title: 'School Run', env: 'school', durationMs: 60000,
    players: [
      { id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', mode: 'play', lang: 'both', level: 2, lessons: ['letters', 'animals'] },
      { id: 'p2', name: 'Zayn', color: '#4FB7FF', kind: 'kid', mode: 'play', lang: 'en', level: 1, lessons: ['numbers'] },
      { id: 'p3', name: 'Grandpa', color: '#2ED3A6', kind: 'grownup', mode: 'funny', lang: 'es', level: 3, lessons: ['animals'] }
    ],
    events: [
      { // 0: move for all
        t: 4000, hitT: 8500, type: 'move', target: 'all',
        banner: { top: 'PIP SAYS · PIP DICE', main: 'EVERYBODY JUMP!', sub: '¡SALTA!' },
        say: [{ lang: 'en', text: 'Pip says, everybody jump!' }, { lang: 'es', text: '¡Salta!' }],
        funnyOops: [], move: 'jump', trick: false
      },
      { // 1: named move
        t: 10000, hitT: 15500, type: 'move', target: 'p2',
        banner: { top: 'PIP SAYS', main: 'ZAYN, DUCK!', sub: '' },
        say: [{ lang: 'en', text: 'Pip says, Zayn, duck!' }],
        funnyOops: [], move: 'duck', trick: false
      },
      { // 2: trick call for all, funny player moves anyway
        t: 17000, hitT: 21500, type: 'move', target: 'all',
        banner: { top: '', main: 'EVERYBODY LEFT!', sub: '¡A LA IZQUIERDA!' },
        say: [{ lang: 'en', text: 'Everybody, go left!' }, { lang: 'es', text: '¡A la izquierda!' }],
        funnyOops: ['p3'], move: 'left', trick: true
      },
      { // 3: question, 2 doors (level 1)
        t: 23000, hitT: 28500, type: 'question', target: 'p2',
        banner: { top: 'PIP SAYS', main: 'ZAYN: 3 APPLES!', sub: '' },
        say: [{ lang: 'en', text: 'Zayn, run to the door with 3 apples!' }],
        funnyOops: [], lesson: 'numbers',
        doors: [{ kind: 'count', n: 2, item: 'apple' }, { kind: 'count', n: 3, item: 'apple' }], answer: 1
      },
      { // 4: question, 3 doors
        t: 30000, hitT: 34500, type: 'question', target: 'p1',
        banner: { top: 'PIP SAYS · PIP DICE', main: 'AISHA: LETTER B!', sub: '¡LA LETRA B!' },
        say: [{ lang: 'en', text: 'Aisha, run to the door with the letter B!' }, { lang: 'es', text: 'Aisha, ¡corre a la puerta con la letra B!' }],
        funnyOops: [], lesson: 'letters',
        doors: [{ kind: 'text', text: 'D' }, { kind: 'text', text: 'A' }, { kind: 'text', text: 'B' }], answer: 2
      },
      { // 5: funny player gets a non-trick move wrong
        t: 36000, hitT: 39800, type: 'move', target: 'p3',
        banner: { top: 'PIP DICE', main: '¡ABUELO, SALTA!', sub: '' },
        say: [{ lang: 'es', text: 'Pip dice, ¡Abuelo, salta!' }],
        funnyOops: ['p3'], move: 'jump', trick: false
      },
      { // 6: funny player goes to a wrong door
        t: 41500, hitT: 45300, type: 'question', target: 'p3',
        banner: { top: 'PIP DICE', main: 'ABUELO: ¡EL GATO!', sub: '' },
        say: [{ lang: 'es', text: 'Abuelo, ¡corre a la puerta con el gato!' }],
        funnyOops: ['p3'], lesson: 'animals',
        doors: [{ kind: 'emoji', emoji: '🐱', label: 'gato' }, { kind: 'emoji', emoji: '🐶', label: 'perro' }, { kind: 'emoji', emoji: '🐮', label: 'vaca' }],
        answer: 0
      },
      { // 7: named move for the judge tests
        t: 47000, hitT: 51500, type: 'move', target: 'p1',
        banner: { top: 'PIP SAYS · PIP DICE', main: 'AISHA, RIGHT!', sub: '¡A LA DERECHA!' },
        say: [{ lang: 'en', text: 'Pip says, Aisha, go right!' }, { lang: 'es', text: '¡A la derecha!' }],
        funnyOops: [], move: 'right', trick: false
      }
    ]
  };
}

function frameAt(t, st) { var r = fixture(); return G.computeFrame(r, t, st || G.createState(r)); }
function P(f, id) { for (var i = 0; i < f.players.length; i++) { if (f.players[i].id === id) { return f.players[i]; } } return null; }

// ---------------------------------------------------------------- frames
test('before the first t: nothing on screen, lanes -0.7/0/0.7, everyone running', function () {
  var f = frameAt(3999);
  assert.strictEqual(f.banner, null);
  assert.strictEqual(f.obstacle, null);
  assert.strictEqual(f.doors, null);
  assert.deepStrictEqual(f.players.map(function (p) { return p.x; }), [-0.7, 0, 0.7]);
  f.players.forEach(function (p) {
    assert.strictEqual(p.pose, 'run'); assert.strictEqual(p.mark, null); assert.strictEqual(p.highlight, false);
  });
  assert.strictEqual(f.env, 'school');
  assert.deepStrictEqual(f.hud, { progress: 3999 / 60000, label: 'LEVEL 2', hearts: 3, heartsLost: 0 });
});

test('lane positions for one and two players', function () {
  assert.deepStrictEqual(G.laneXs(1), [0]);
  assert.deepStrictEqual(G.laneXs(2), [-0.5, 0.5]);
  assert.deepStrictEqual(G.doorXs(2), [-0.5, 0.5]);
  assert.deepStrictEqual(G.doorXs(3), [-1, 0, 1]);
  var r = fixture(); r.players = r.players.slice(0, 2);
  assert.deepStrictEqual(G.computeFrame(r, 0, G.createState(r)).players.map(function (p) { return p.x; }), [-0.5, 0.5]);
});

test('scroll grows with time at a speed set by the average level', function () {
  var r = fixture();
  near(G.scrollSpeed(r), 8);
  near(frameAt(10000).scroll, 80);
  assert.ok(frameAt(10016).scroll > frameAt(10000).scroll);
});

test('move for all: banner at t, hurdle z 1 -> 0 between t and hitT, spans the corridor', function () {
  var f = frameAt(4000);
  assert.deepStrictEqual(f.banner, { top: 'PIP SAYS · PIP DICE', main: 'EVERYBODY JUMP!', sub: '¡SALTA!', muted: false, color: '#6C4DF6' });
  assert.strictEqual(f.obstacle.kind, 'hurdle');
  assert.strictEqual(f.obstacle.x, null);
  assert.strictEqual(f.obstacle.muted, false);
  near(f.obstacle.z, 1);
  near(frameAt(6250).obstacle.z, 0.5);
  var last = 2;
  for (var t = 4000; t < 8500; t += 250) {
    var z = frameAt(t).obstacle.z;
    assert.ok(z < last && z >= 0 && z <= 1, 'z must fall, t=' + t);
    last = z;
  }
  assert.ok(frameAt(8499).obstacle.z < 0.001);
  assert.strictEqual(frameAt(8500).obstacle, null);          // reached the runners
  assert.ok(frameAt(9699).banner !== null);                  // banner until hitT + 1200
  assert.strictEqual(frameAt(9700).banner, null);
  assert.strictEqual(frameAt(4000).players[0].highlight, false);
});

test('pose window: jump starts 400 ms before hitT, lasts 800 ms, peaks at hitT, poseT 0..1', function () {
  assert.deepStrictEqual(G.POSE_TIMING.jump, { leadMs: 400, lenMs: 800 });
  assert.deepStrictEqual(G.POSE_TIMING.duck, { leadMs: 450, lenMs: 950 });
  assert.deepStrictEqual(G.POSE_TIMING.left, G.POSE_TIMING.right);
  assert.strictEqual(P(frameAt(8099), 'p1').pose, 'run');
  var a = P(frameAt(8100), 'p1');
  assert.strictEqual(a.pose, 'jump'); near(a.poseT, 0);
  var b = P(frameAt(8500), 'p2');
  assert.strictEqual(b.pose, 'jump'); near(b.poseT, 0.5);
  assert.strictEqual(P(frameAt(8500), 'p3').pose, 'jump');   // funny player, not in funnyOops: gets it right
  assert.strictEqual(P(frameAt(8899), 'p1').pose, 'jump');
  var c = P(frameAt(8900), 'p1');
  assert.strictEqual(c.pose, 'run');
  assert.strictEqual(c.mark, 'ok');
  assert.strictEqual(P(frameAt(8499), 'p1').mark, null);
  assert.strictEqual(P(frameAt(9700), 'p1').mark, null);
});

test('named move: bar only in the target lane, target highlighted, others keep running', function () {
  var f = frameAt(15500);
  var f0 = frameAt(12000);
  assert.strictEqual(f0.obstacle.kind, 'bar');
  assert.strictEqual(f0.obstacle.x, 0);
  assert.strictEqual(f0.banner.color, '#4FB7FF');
  assert.strictEqual(P(f0, 'p2').highlight, true);
  assert.strictEqual(P(f0, 'p1').highlight, false);
  assert.strictEqual(P(f, 'p2').pose, 'duck');
  assert.strictEqual(P(f, 'p1').pose, 'run');
  assert.strictEqual(P(f, 'p1').mark, null);
  assert.strictEqual(P(f, 'p3').pose, 'run');
});

test('pose window: duck and lean start 450 ms before hitT and last 950 ms', function () {
  // event 2: p2 ducks, hitT 15500
  assert.strictEqual(P(frameAt(15049), 'p2').pose, 'run');
  var a = P(frameAt(15050), 'p2');
  assert.strictEqual(a.pose, 'duck'); near(a.poseT, 0);
  near(P(frameAt(15525), 'p2').poseT, 0.5);
  assert.strictEqual(P(frameAt(15999), 'p2').pose, 'duck');
  assert.strictEqual(P(frameAt(16000), 'p2').pose, 'run');
  // p1 leans right, hitT 51500
  assert.strictEqual(P(frameAt(51049), 'p1').pose, 'run');
  assert.strictEqual(P(frameAt(51050), 'p1').pose, 'right');
  assert.strictEqual(P(frameAt(51999), 'p1').pose, 'right');
  assert.strictEqual(P(frameAt(52000), 'p1').pose, 'run');
});

test('obstacle kinds: left -> block-right, right -> block-left', function () {
  assert.strictEqual(frameAt(18000).obstacle.kind, 'block-right');
  assert.strictEqual(frameAt(48000).obstacle.kind, 'block-left');
  assert.strictEqual(frameAt(48000).obstacle.x, -0.7);
  assert.strictEqual(P(frameAt(51500), 'p1').pose, 'right');
});

test('trick call: muted, play players keep running with mark ok, funny player moves anyway then oops', function () {
  var f0 = frameAt(19000);
  assert.strictEqual(f0.banner.muted, true);
  assert.strictEqual(f0.banner.top, '');
  assert.strictEqual(f0.obstacle.muted, true);
  for (var t = 17000; t < 22700; t += 50) {
    var f = frameAt(t);
    assert.strictEqual(P(f, 'p1').pose, 'run', 'p1 at ' + t);
    assert.strictEqual(P(f, 'p2').pose, 'run', 'p2 at ' + t);
  }
  var hit = frameAt(21500);
  assert.strictEqual(P(hit, 'p1').mark, 'ok');
  assert.strictEqual(P(hit, 'p2').mark, 'ok');
  assert.strictEqual(P(frameAt(21499), 'p1').mark, null);
  assert.strictEqual(P(hit, 'p3').pose, 'left');
  assert.strictEqual(P(hit, 'p3').mark, 'oops');
  assert.ok(P(hit, 'p3').x < 0.7);                           // leans off its lane
  var after = frameAt(22000);
  assert.strictEqual(P(after, 'p3').pose, 'oops');
  assert.strictEqual(P(after, 'p3').mark, 'oops');
});

test('question with 2 doors: reveal 1200 ms before hitT, target slides to the right door and back', function () {
  var early = frameAt(25000);
  assert.strictEqual(early.obstacle, null);
  assert.strictEqual(early.doors.items.length, 2);
  assert.strictEqual(early.doors.reveal, null);
  assert.ok(early.doors.z > 0 && early.doors.z < 1);
  near(frameAt(23000).doors.z, 1);
  assert.strictEqual(P(early, 'p2').x, 0);
  assert.strictEqual(frameAt(27299).doors.reveal, null);
  assert.strictEqual(frameAt(27300).doors.reveal, 1);
  var mid = P(frameAt(27650), 'p2').x;
  assert.ok(mid > 0 && mid < 0.5, 'mid slide ' + mid);
  near(P(frameAt(28000), 'p2').x, 0.5);                      // at the door before it arrives
  var hit = frameAt(28500);
  assert.strictEqual(hit.doors, null);
  near(P(hit, 'p2').x, 0.5);
  assert.strictEqual(P(hit, 'p2').pose, 'cheer');
  assert.strictEqual(P(hit, 'p2').mark, 'ok');
  assert.strictEqual(P(hit, 'p1').x, -0.7);                  // others stay in lane
  near(P(frameAt(29600), 'p2').x, 0);                        // back in lane
});

test('question with 3 doors: target slides to door x = 1', function () {
  var f = frameAt(34000);
  assert.strictEqual(f.doors.items.length, 3);
  assert.strictEqual(f.doors.reveal, 2);
  near(P(f, 'p1').x, 1);
  assert.strictEqual(P(f, 'p1').highlight, true);
  var last = -0.7;
  for (var t = 33300; t <= 34000; t += 100) {
    var x = P(frameAt(t), 'p1').x;
    assert.ok(x >= last, 'x must not go backwards at ' + t);
    last = x;
  }
});

test('funny player on a non-trick move does a different move, then oops', function () {
  var hit = frameAt(39800);
  assert.strictEqual(P(hit, 'p3').pose, 'duck');             // asked to jump
  assert.strictEqual(P(hit, 'p3').mark, 'oops');
  var after = frameAt(40300);
  assert.strictEqual(P(after, 'p3').pose, 'oops');
  assert.strictEqual(P(after, 'p3').mark, 'oops');
  assert.strictEqual(frameAt(38000).obstacle.kind, 'hurdle');
  assert.strictEqual(frameAt(38000).obstacle.x, 0.7);
});

test('funny player on a question goes to a wrong door while the right one glows', function () {
  var f = frameAt(45000);
  assert.strictEqual(f.doors.reveal, 0);
  near(P(f, 'p3').x, 0);                                     // door 1 (x 0), answer is door 0 (x -1)
  var hit = frameAt(45300);
  assert.strictEqual(P(hit, 'p3').pose, 'oops');
  assert.strictEqual(P(hit, 'p3').mark, 'oops');
});

test('paused flag and wall clock pass through from state', function () {
  var r = fixture(); var st = G.createState(r);
  st.paused = true; st.wallMs = 777;
  var f = G.computeFrame(r, 5000, st);
  assert.strictEqual(f.paused, true);
  assert.strictEqual(f.timeMs, 777);
});

test('no banned frame values across the whole run', function () {
  var r = fixture(); var st = G.createState(r);
  for (var t = 0; t <= 60000; t += 37) {
    G.scoreStep(r, st, t);
    var f = G.computeFrame(r, t, st);
    assert.ok(!(f.obstacle && f.doors), 'never both at ' + t);
    if (f.obstacle) { assert.ok(f.obstacle.z >= 0 && f.obstacle.z <= 1); }
    f.players.forEach(function (p) {
      assert.ok(p.x >= -1 && p.x <= 1 && p.poseT >= 0 && p.poseT <= 1, 'range at ' + t);
      assert.ok(['run', 'jump', 'duck', 'left', 'right', 'oops', 'cheer'].indexOf(p.pose) !== -1);
    });
  }
});

// ---------------------------------------------------------------- scoring
test('scoring at hitT: stars for targeted players, oops for funnyOops players', function () {
  var r = fixture(); var st = G.createState(r);
  G.scoreStep(r, st, 8499);
  assert.deepStrictEqual(st.stars, { p1: 0, p2: 0, p3: 0 });
  G.scoreStep(r, st, 8500);
  assert.deepStrictEqual(st.stars, { p1: 1, p2: 1, p3: 1 });
  G.scoreStep(r, st, 8500);                                  // idempotent
  G.scoreStep(r, st, 9000);
  assert.deepStrictEqual(st.stars, { p1: 1, p2: 1, p3: 1 });
  G.scoreStep(r, st, 16000);                                 // named move: only p2
  assert.deepStrictEqual(st.stars, { p1: 1, p2: 2, p3: 1 });
  G.scoreStep(r, st, 22000);                                 // trick: p1, p2 star for standing still; p3 oops
  assert.deepStrictEqual(st.stars, { p1: 2, p2: 3, p3: 1 });
  assert.deepStrictEqual(st.oops, { p1: 0, p2: 0, p3: 1 });
  assert.strictEqual(st.hearts, 2);
  assert.strictEqual(st.heartsLost, 1);
  G.scoreStep(r, st, 60000);
  assert.deepStrictEqual(st.stars, { p1: 4, p2: 4, p3: 1 });
  assert.deepStrictEqual(st.oops, { p1: 0, p2: 0, p3: 3 });
  assert.strictEqual(st.hearts, 0);
  assert.strictEqual(st.heartsLost, 3);
  assert.strictEqual(G.computeFrame(r, 59000, st).hud.heartsLost, 3);
  assert.strictEqual(G.computeFrame(r, 59000, st).players[0].stars, 4);
});

test('a big clock jump scores every skipped event once', function () {
  var r = fixture(); var st = G.createState(r);
  G.scoreStep(r, st, 60000);
  assert.deepStrictEqual(st.stars, { p1: 4, p2: 4, p3: 1 });
});

test('judge after hitT inside the 3 s window turns the star into an oops, once', function () {
  var r = fixture(); var st = G.createState(r);
  G.scoreStep(r, st, 9000);
  assert.strictEqual(G.applyJudge(r, st, 'p1', 9000), true);
  assert.deepStrictEqual(st.stars, { p1: 0, p2: 1, p3: 1 });
  assert.deepStrictEqual(st.oops, { p1: 1, p2: 0, p3: 0 });
  assert.strictEqual(st.hearts, 2);
  assert.strictEqual(G.applyJudge(r, st, 'p1', 9100), false); // once per event
  assert.deepStrictEqual(st.oops, { p1: 1, p2: 0, p3: 0 });
  assert.strictEqual(G.computeFrame(r, 9050, st).players[0].mark, 'oops');
  assert.strictEqual(G.computeFrame(r, 9050, st).players[1].mark, 'ok');
  assert.strictEqual(G.applyJudge(r, st, 'p2', 11500), true); // exactly hitT + 3000, banner already gone
  assert.deepStrictEqual(st.stars, { p1: 0, p2: 0, p3: 1 });
  assert.strictEqual(G.computeFrame(r, 11600, st).players[1].mark, 'oops');
});

test('judge outside the window does nothing', function () {
  var r = fixture(); var st = G.createState(r);
  assert.strictEqual(G.applyJudge(r, st, 'p1', 3000), false);     // before any call-out
  assert.strictEqual(G.applyJudge(r, st, 'p1', 11501), false);    // 3001 ms after hitT, next event not for p1
  assert.strictEqual(G.applyJudge(r, st, 'p1', 16000), false);    // event 1 targets p2 only
  assert.strictEqual(G.applyJudge(r, st, 'nobody', 9000), false); // unknown player
  assert.deepStrictEqual(st.stars, { p1: 1, p2: 2, p3: 1 });
  assert.deepStrictEqual(st.oops, { p1: 0, p2: 0, p3: 0 });
  assert.strictEqual(st.hearts, 3);
});

test('judge while the call-out is still approaching: no star at hitT, one oops', function () {
  var r = fixture(); var st = G.createState(r);
  assert.strictEqual(G.applyJudge(r, st, 'p2', 12000), true);
  assert.strictEqual(G.applyJudge(r, st, 'p2', 12500), false);
  assert.strictEqual(st.oops.p2, 0);                              // nothing until it hits
  G.scoreStep(r, st, 15500);
  assert.deepStrictEqual(st.stars, { p1: 1, p2: 1, p3: 1 });
  assert.strictEqual(st.oops.p2, 1);
  assert.strictEqual(G.applyJudge(r, st, 'p2', 16000), false);    // still once per event
  assert.strictEqual(st.oops.p2, 1);
  assert.strictEqual(G.computeFrame(r, 15600, st).players[1].mark, 'oops');
});

test('judging a funny player who already got an oops changes nothing', function () {
  var r = fixture(); var st = G.createState(r);
  G.scoreStep(r, st, 40000);
  var before = JSON.stringify([st.stars, st.oops, st.hearts]);
  assert.strictEqual(G.applyJudge(r, st, 'p3', 40000), false);
  assert.strictEqual(JSON.stringify([st.stars, st.oops, st.hearts]), before);
});

test('hearts never go below 0', function () {
  var r = fixture(); var st = G.createState(r);
  G.scoreStep(r, st, 9000);
  G.applyJudge(r, st, 'p1', 9000); G.applyJudge(r, st, 'p2', 9000); G.applyJudge(r, st, 'p3', 9000);
  assert.strictEqual(st.hearts, 0);
  G.scoreStep(r, st, 60000);
  G.applyJudge(r, st, 'p1', 52000);
  assert.strictEqual(st.hearts, 0);
  assert.strictEqual(st.heartsLost, 3);
  assert.ok(st.oops.p1 + st.oops.p2 + st.oops.p3 > 3);
  Object.keys(st.stars).forEach(function (k) { assert.ok(st.stars[k] >= 0); });
  assert.strictEqual(G.computeFrame(r, 59000, st).hud.heartsLost, 3);
  assert.strictEqual(G.computeFrame(r, 59000, st).hud.hearts, 0);
});

// ---------------------------------------------------------------- status + misc
test('status message has exactly the contract fields', function () {
  var r = fixture(); var st = G.createState(r);
  G.scoreStep(r, st, 8600);
  var s = G.buildStatus('playing', r, 8600.4, st);
  assert.deepStrictEqual(s, {
    type: 'status', state: 'playing', title: 'School Run', tMs: 8600, durationMs: 60000,
    eventIndex: 0, banner: 'EVERYBODY JUMP!',
    scores: [
      { id: 'p1', name: 'Aisha', stars: 1, oops: 0 },
      { id: 'p2', name: 'Zayn', stars: 1, oops: 0 },
      { id: 'p3', name: 'Grandpa', stars: 1, oops: 0 }
    ]
  });
  assert.strictEqual(G.buildStatus('playing', r, 9800, st).eventIndex, -1);
  assert.strictEqual(G.buildStatus('playing', r, 9800, st).banner, '');
  assert.deepStrictEqual(G.buildStatus('idle', null, 0, null),
    { type: 'status', state: 'idle', title: '', tMs: 0, durationMs: 0, eventIndex: -1, banner: '', scores: [] });
  assert.strictEqual(G.buildStatus('ready', r, 0, st).eventIndex, -1);
  assert.strictEqual(G.buildStatus('results', r, 60000, st).scores.length, 3);
});

test('say url is encoded and capped at 200 characters', function () {
  assert.strictEqual(G.sayUrl({ lang: 'es', text: '¡Salta!' }), '/api/say?lang=es&text=%C2%A1Salta!');
  var long = new Array(300).join('a');
  assert.strictEqual(decodeURIComponent(G.sayUrl({ lang: 'en', text: long }).split('text=')[1]).length, 200);
});

test('countdownSay: English unless every player is es', function () {
  var r = fixture();
  assert.deepStrictEqual(G.countdownSay(r), [
    { lang: 'en', text: 'Three' }, { lang: 'en', text: 'Two' }, { lang: 'en', text: 'One' }, { lang: 'en', text: 'Go!' }]);
  r.players.forEach(function (p) { p.lang = 'es'; });
  assert.deepStrictEqual(G.countdownSay(r), [
    { lang: 'es', text: 'Tres' }, { lang: 'es', text: 'Dos' }, { lang: 'es', text: 'Uno' }, { lang: 'es', text: '¡Vamos!' }]);
  r.players[0].lang = 'both';
  assert.strictEqual(G.countdownSay(r)[0].text, 'Three');
  assert.strictEqual(G.countdownSay({ players: [] })[0].lang, 'en');
  // recipe.lang, when present, wins over the players
  var en = fixture(); en.lang = 'es';
  assert.strictEqual(G.countdownSay(en)[3].text, '¡Vamos!');
  assert.strictEqual(G.countdownSay(en)[0].lang, 'es');
  var allEs = fixture(); allEs.players.forEach(function (p) { p.lang = 'es'; });
  allEs.lang = 'en';
  assert.strictEqual(G.countdownSay(allEs)[0].text, 'Three');
  allEs.lang = 'both';
  assert.strictEqual(G.countdownSay(allEs)[0].text, 'Three');
  allEs.lang = 'fr';                                       // unknown value: fall back to the players
  assert.strictEqual(G.countdownSay(allEs)[0].text, 'Tres');
  en.lang = 'es';
  assert.strictEqual(G.sayUrls(en)[0], '/api/say?lang=es&text=Tres');
});

test('sayUrls: countdown clips first, then every distinct clip once in play order', function () {
  var r = fixture();
  var urls = G.sayUrls(r);
  assert.deepStrictEqual(urls.slice(0, 4), G.countdownSay(r).map(G.sayUrl));
  assert.strictEqual(urls[3], '/api/say?lang=en&text=Go!');
  assert.strictEqual(urls[4], G.sayUrl(r.events[0].say[0]));
  assert.strictEqual(urls[5], G.sayUrl(r.events[0].say[1]));
  assert.strictEqual(urls[6], G.sayUrl(r.events[1].say[0]));
  assert.strictEqual(urls.length, 16);
  r.events[7].say = r.events[0].say.slice();               // repeated phrases are requested once
  var again = G.sayUrls(r);
  assert.strictEqual(again.length, 14);
  var seen = {};
  again.forEach(function (u) { assert.ok(!seen[u], 'duplicate ' + u); seen[u] = true; });
  r.players.forEach(function (p) { p.lang = 'es'; });
  assert.strictEqual(G.sayUrls(r)[0], '/api/say?lang=es&text=Tres');
  assert.deepStrictEqual(G.sayUrls(null), []);
  assert.strictEqual(G.sayUrls({ events: [{ t: 1, hitT: 2 }] }).length, 4);
});

test('loading: warmFraction counts finished fetches, ok or failed', function () {
  assert.strictEqual(G.warmFraction({ total: 10, ok: 3, failed: 2 }), 0.5);
  assert.strictEqual(G.warmFraction({ total: 4, ok: 0, failed: 0 }), 0);
  assert.strictEqual(G.warmFraction({ total: 4, ok: 4, failed: 1 }), 1);
  assert.strictEqual(G.warmFraction({ total: 0, ok: 0, failed: 0 }), 1);
  assert.strictEqual(G.warmFraction(null), 1);
});

test('loading: eased bar moves smoothly, only forward, and reaches its target', function () {
  var v = 0, prev = 0, steps = 0;
  var first = G.easeToward(0, 1, 16, false);
  assert.ok(first > 0 && first < 0.2, 'no jump: ' + first);
  while (v < 1 && steps < 500) { v = G.easeToward(v, 1, 16, false); assert.ok(v >= prev); prev = v; steps++; }
  assert.strictEqual(v, 1);
  assert.ok(steps > 10 && steps < 120, 'steps ' + steps);
  assert.strictEqual(G.easeToward(0.6, 0.3, 16, false), 0.6);   // target behind: stay put
  assert.strictEqual(G.easeToward(0.6, 0.9, 0, false), 0.6);
  assert.strictEqual(G.easeToward(0.4, 0.5, 5000, false), 0.5); // never past the target
  var f = 0.2, t = 0;
  while (f < 1) { f = G.easeToward(f, 1, 16, true); t += 16; }
  assert.ok(t <= 128, 'fast fill completes inside the 250 ms hold: ' + t);
  assert.strictEqual(G.easeToward(2, 1, 16, false), 1);
});

test('loading: panel is skipped when warm-up is quick, and stays once shown', function () {
  assert.strictEqual(G.loadingShown(0, true, false), false);
  assert.strictEqual(G.loadingShown(299, true, false), false);
  assert.strictEqual(G.loadingShown(300, true, false), true);
  assert.strictEqual(G.loadingShown(5000, false, false), false);  // already finished: never flash it
  assert.strictEqual(G.loadingShown(100, false, true), true);     // stays for the full-bar hold
  assert.strictEqual(G.loadingText({ lang: 'es' }), 'Preparando…');
  assert.strictEqual(G.loadingText({ lang: 'both' }), 'Getting ready…');
  assert.strictEqual(G.loadingText({}), 'Getting ready…');
});

test('tail and describeError', function () {
  assert.strictEqual(G.tail('abcdef', 3), 'def');
  assert.strictEqual(G.tail('ab', 60), 'ab');
  assert.strictEqual(G.tail(null, 5), '');
  assert.strictEqual(G.describeError({ name: 'NotAllowedError', message: 'play() needs a gesture' }), 'NotAllowedError: play() needs a gesture');
  assert.strictEqual(G.describeError({ code: 4, message: 'bad format' }), 'MediaError 4: bad format');
  assert.strictEqual(G.describeError({ code: 2 }), 'MediaError 2');
  assert.strictEqual(G.describeError(null), 'unknown error');
  assert.strictEqual(G.describeError('plain'), 'plain');
  assert.ok(G.describeError({ name: 'X', message: new Array(500).join('y') }).length <= 140);
});

test('shouldUseFresh: only when unlocked, 3 call-outs, nothing started, something failed', function () {
  var base = { unlocked: true, mode: 'shared', callouts: 3, started: 0, failed: 2 };
  function v(k, val) { var o = JSON.parse(JSON.stringify(base)); o[k] = val; return G.shouldUseFresh(o); }
  assert.strictEqual(G.shouldUseFresh(base), true);
  assert.strictEqual(v('unlocked', false), false);
  assert.strictEqual(v('mode', 'fresh'), false);
  assert.strictEqual(v('callouts', 2), false);
  assert.strictEqual(v('started', 1), false);
  assert.strictEqual(v('failed', 0), false);
  assert.strictEqual(G.shouldUseFresh(null), false);
});

test('audioReport and status extras', function () {
  var a = {
    unlocked: true, started: 4, ended: 3, failed: 1, lastError: 'NotSupportedError: x', mode: 'shared', callouts: 5, unlockTries: 2,
    lastSrc: '/api/say?lang=en&text=' + new Array(80).join('a'),
    warm: { total: 9, ok: 8, failed: 1, ms: 4321 }, warmStart: 1000
  };
  var rep = G.audioReport(a, 9999, false);
  assert.deepStrictEqual(rep, {
    unlocked: true, started: 4, ended: 3, failed: 1, lastError: 'NotSupportedError: x',
    lastSrc: new Array(61).join('a'), warm: { total: 9, ok: 8, failed: 1, ms: 4321 },
    build: G.AUDIO_BUILD, mode: 'shared', callouts: 5, unlockTries: 2,
    latency: 60, armedInTime: 0, fallbacks: 0, path: 'element', ctxState: 'none', music: null
  });
  assert.strictEqual(G.audioReport({ path: 'webaudio', ctxState: 'running' }, 0, false).path, 'webaudio');
  assert.strictEqual(G.audioReport({ path: 'webaudio', ctxState: 'running' }, 0, false).ctxState, 'running');
  assert.strictEqual(G.audioReport({ latency: 512.4, armedInTime: 7, fallbacks: 1 }, 0, false).latency, 512);
  assert.strictEqual(G.audioReport(a, 3500, true).warm.ms, 2500);          // still warming: elapsed so far
  var empty = G.audioReport({}, 0, false);
  assert.strictEqual(empty.unlocked, false);
  assert.deepStrictEqual(empty.warm, { total: 0, ok: 0, failed: 0, ms: 0 });
  var st = G.buildStatus('idle', null, 0, null, { audio: rep, fullscreen: true });
  assert.strictEqual(st.audio, rep);
  assert.strictEqual(st.fullscreen, true);
  assert.strictEqual(st.state, 'idle');
  assert.ok(!('audio' in G.buildStatus('idle', null, 0, null)));
});

test('latency: running median of the last 7, starts at 60, clamped to 0..800', function () {
  assert.strictEqual(G.medianLatency([]), 60);
  // loading bar: a clip counts once when fetched and once when decoded
  assert.strictEqual(G.warmFraction({ total: 4, ok: 0, failed: 0, fetched: 4 }), 0.5);
  assert.strictEqual(G.warmFraction({ total: 4, ok: 2, failed: 0, fetched: 4 }), 0.75);
  assert.strictEqual(G.warmFraction({ total: 4, ok: 3, failed: 1, fetched: 4 }), 1);
  assert.strictEqual(G.warmFraction({ total: 4, ok: 2, failed: 0 }), 0.5);
  var s = [];
  assert.strictEqual(G.pushLatency(s, 500), 500);
  assert.strictEqual(G.pushLatency(s, 600), 550);
  assert.strictEqual(G.pushLatency(s, 2000), 600);             // one slow start does not drag it away
  assert.strictEqual(G.pushLatency(s, 520), 560);
  assert.strictEqual(G.pushLatency(s, -5), 560);               // junk ignored
  assert.strictEqual(G.pushLatency(s, NaN), 560);
  assert.strictEqual(G.pushLatency(s, 9000), 560);
  assert.strictEqual(s.length, 4);
  for (var i = 0; i < 10; i++) { G.pushLatency(s, 100); }
  assert.strictEqual(s.length, 7);
  assert.strictEqual(G.medianLatency(s), 100);
  assert.strictEqual(G.medianLatency([1500, 1600, 1700]), 800);
  assert.strictEqual(G.medianLatency([0, 0, 0]), 0);
});

test('isQuietMoment: not near a call-out, a pose / reveal start or a hitT', function () {
  var r = { events: [
    { t: 4000, hitT: 9500, type: 'move', move: 'duck' },        // duck pose starts 450 ms before hitT
    { t: 11200, hitT: 15000, type: 'question' }                 // reveal 1200 ms before hitT
  ] };
  assert.strictEqual(G.isQuietMoment(r, 2500), true);
  assert.strictEqual(G.isQuietMoment(r, 3900), false);
  assert.strictEqual(G.isQuietMoment(r, 4100), false);
  assert.strictEqual(G.isQuietMoment(r, 4200), true);
  assert.strictEqual(G.isQuietMoment(r, 9050), false);          // pose start
  assert.strictEqual(G.isQuietMoment(r, 9300), true);
  assert.strictEqual(G.isQuietMoment(r, 9450), false);          // hitT
  assert.strictEqual(G.isQuietMoment(r, 9700), true);
  assert.strictEqual(G.isQuietMoment(r, 13800), false);         // answer reveal
  assert.strictEqual(G.isQuietMoment(r, 14400), true);
  assert.strictEqual(G.isQuietMoment(r, 15100), false);
  assert.strictEqual(G.isQuietMoment(r, 20000), true);
  assert.strictEqual(G.isQuietMoment(null, 0), true);
});

test('sanitizePrepare: every field is checked', function () {
  var envs = ['school', 'jungle'], avs = ['kid', 'robot'];
  assert.deepStrictEqual(G.sanitizePrepare({ title: ' Fun  Run ', env: 'jungle', players: [{ id: 'a', name: 'Zayn', color: '#12abEF', avatar: 'robot', kind: 'grownup' }] }, envs, avs),
    { title: 'Fun Run', env: 'jungle', players: [{ id: 'a', name: 'Zayn', color: '#12abEF', kind: 'grownup', avatar: 'robot' }] });
  var p = G.sanitizePrepare({ env: 'moon', players: [{ name: 'A very long name indeed', color: '#fff', avatar: 'dragon', kind: 7 }, null, { name: 5 }] }, envs, avs);
  assert.deepStrictEqual(p, { title: '', env: 'school', players: [
    { id: 'p1', name: 'A very long', color: '#FF6B6B', kind: 'kid' }, { id: 'p2', name: '5', color: '#4FB7FF', kind: 'kid' }] });
  assert.strictEqual(G.sanitizePrepare({ players: [] }, envs, avs), null);
  assert.strictEqual(G.sanitizePrepare({ players: 'x' }, envs, avs), null);
  assert.strictEqual(G.sanitizePrepare(null, envs, avs), null);
  assert.strictEqual(G.sanitizePrepare({ env: 'jungle', players: [{ name: 'A', avatar: 'kid' }] }, null, null).env, 'school');
  var eight = []; for (var i = 0; i < 8; i++) { eight.push({ name: 'K' + i }); }
  assert.strictEqual(G.sanitizePrepare({ players: eight }, envs, avs).players.length, 6);
});

test('cheer: valid once per player per call-out, capped per second, shown for 900 ms, counted when camera is on', function () {
  function P(id) { return { id: id, name: id.toUpperCase(), color: '#FF6B6B', kind: 'kid', mode: 'play', lang: 'en', level: 1, lessons: [] }; }
  function E(t) { return { t: t, hitT: t + 3000, type: 'move', target: 'all', move: 'jump', banner: { top: '', main: 'JUMP', sub: '' }, say: [], funnyOops: [], trick: false }; }
  var r = { v: 1, title: 'T', env: 'school', durationMs: 30000, players: [P('a'), P('b'), P('c'), P('d')], events: [E(2000), E(8000)] };
  var st = G.createState(r);
  assert.strictEqual(G.applyCheer(r, st, 'a', 'jump', 1000), false, 'no call-out on screen yet');
  assert.strictEqual(G.applyCheer(r, st, 'zz', 'jump', 4000), false, 'unknown player');
  assert.strictEqual(G.applyCheer(r, st, 'a', 'fly', 4000), false, 'unknown move');
  assert.strictEqual(G.applyCheer(r, st, 'a', 'constructor', 4000), false);
  assert.strictEqual(G.applyCheer(r, st, { id: 'a' }, 'jump', 4000), false);
  assert.strictEqual(G.applyCheer(r, null, 'a', 'jump', 4000), false);
  assert.strictEqual(G.applyCheer(r, st, 'a', 'jump', 4000), true);
  assert.strictEqual(G.applyCheer(r, st, 'a', 'duck', 4300), false, 'one cheer per player per call-out');
  assert.strictEqual(G.applyCheer(r, st, 'b', 'duck', 4100), true);
  assert.strictEqual(G.applyCheer(r, st, 'c', 'left', 4200), true);
  assert.strictEqual(G.applyCheer(r, st, 'd', 'right', 4300), false, 'at most three in a second');
  assert.strictEqual(G.applyCheer(r, st, 'd', 'right', 5050), true, 'allowed again once the second has passed');
  assert.strictEqual(G.applyCheer(r, st, 'a', 'jump', 9000), true, 'next call-out: again');
  assert.deepStrictEqual(st.cheers, { a: 2, b: 1, c: 1, d: 1 });
  var f = G.computeFrame(r, 9450, st);
  assert.deepStrictEqual(f.players[0].cheer, { t: 0.5, text: 'Great jump!' });
  assert.ok(!('cheer' in f.players[1]), 'only that runner celebrates');
  assert.ok(!('cheer' in G.computeFrame(r, 9900, st).players[0]), 'over after 900 ms');
  assert.ok(!('cheers' in G.buildStatus('playing', r, 9000, st).scores[0]), 'no cheers field without camera scoring');
  st.camera = true;
  assert.deepStrictEqual(G.buildStatus('playing', r, 9000, st).scores.map(function (s) { return s.cheers; }), [2, 1, 1, 1]);
  // language and praise clips
  r.lang = 'es';
  var st2 = G.createState(r);
  G.applyCheer(r, st2, 'b', 'jump', 4000);
  assert.strictEqual(st2.cheerFx.b.text, '\u00A1Gran salto!');
  assert.deepStrictEqual(G.praiseSay(r, r.players[0]), { lang: 'es', text: '\u00A1Muy bien, A!' });
  r.lang = 'both';
  assert.deepStrictEqual(G.praiseSay(r, r.players[1]), { lang: 'en', text: 'Great job, B!' });
  var plain = G.sayUrls(r), cam = G.sayUrls(r, true);
  assert.strictEqual(plain.length, 4, 'nothing extra without camera scoring');
  assert.deepStrictEqual(cam.slice(4), ['A', 'B', 'C'].map(function (n) { return '/api/say?lang=en&text=' + encodeURIComponent('Great job, ' + n + '!'); }));
  assert.deepStrictEqual(G.sayUrls(r, 'yes'), plain, 'only a real true turns it on');
});

test('baby rider: rolls along with everybody, never scored, judged, cheered or shown an oops', function () {
  function P(id, av) { var p = { id: id, name: id.toUpperCase(), color: '#FF6B6B', kind: 'kid', mode: 'play', lang: 'en', level: 1, lessons: [] }; if (av) { p.avatar = av; p.mode = 'funny'; p.rider = true; } return p; }
  function E(t, target, over) { var e = { t: t, hitT: t + 3000, type: 'move', target: target, move: 'jump', banner: { top: '', main: 'JUMP', sub: '' }, say: [], funnyOops: [], trick: false }; for (var k in (over || {})) { e[k] = over[k]; } return e; }
  // the third event is hostile on purpose: a recipe that wrongly lists the baby as a funny oops
  var r = { v: 1, title: 'T', env: 'school', durationMs: 40000, players: [P('a'), P('b', 'baby')],
    events: [E(2000, 'all'), E(8000, 'a'), E(14000, 'all', { funnyOops: ['b'] }), E(20000, 'b')] };
  var st = G.createState(r);
  var f = G.computeFrame(r, 5000, st);                         // hitT of the first 'all' jump
  assert.strictEqual(f.players[1].pose, 'jump', 'the pram hops with everybody');
  assert.strictEqual(f.players[1].mark, null);
  assert.strictEqual(f.players[0].pose, 'jump');
  f = G.computeFrame(r, 11000, st);
  assert.strictEqual(f.players[1].pose, 'run', 'a call-out for someone else: keeps rolling');
  f = G.computeFrame(r, 17000, st);
  assert.ok(f.players[1].pose !== 'oops' && f.players[1].mark === null, 'never an oops, even if the recipe says so');
  f = G.computeFrame(r, 23000, st);
  assert.ok(f.players[1].pose === 'run' && !f.players[1].highlight, 'never the highlighted target');
  G.scoreStep(r, st, 39000);
  assert.deepStrictEqual([st.stars.a, st.oops.a, st.stars.b, st.oops.b, st.hearts], [3, 0, 0, 0, 3], 'no stars, no oops, no hearts lost for the baby');
  assert.strictEqual(G.applyJudge(r, st, 'b', 17500), false, 'cannot be judged');
  assert.strictEqual(G.applyCheer(r, st, 'b', 'jump', 15000), false, 'cannot be cheered');
  assert.deepStrictEqual(G.buildStatus('playing', r, 39000, st).scores.map(function (x) { return x.id; }), ['a'], 'not in the scores');
  assert.strictEqual(G.sayUrls(r, true).filter(function (u) { return /Great%20job/.test(u); }).length, 1, 'no praise clip for the baby');
  // avatar alone (old recipe without the rider flag) is enough
  delete r.players[1].rider; r.players[1].mode = 'play';
  assert.deepStrictEqual(G.buildStatus('playing', r, 0, G.createState(r)).scores.map(function (x) { return x.id; }), ['a']);
});

test('music: a 16-bar loop at 130 bpm, rendered in slices, identical however it is sliced', function () {
  var plan = G.musicPlan();
  assert.strictEqual(plan.sr, 22050);
  assert.strictEqual(plan.bars, 16);
  assert.strictEqual(plan.length, Math.round(16 * 4 * 60 / 130 * 22050), '16 bars of 4 beats at 130 bpm');
  var kinds = {};
  plan.notes.forEach(function (n) { kinds[n.kind] = (kinds[n.kind] || 0) + 1; assert.ok(n.at >= 0 && n.at < plan.length && n.len > 0 && n.amp > 0 && n.amp < 0.5); });
  assert.deepStrictEqual([kinds.bass, kinds.kick, kinds.snap, kinds.shake], [128, 32, 32, 64]);
  assert.ok(kinds.lead >= 60 && kinds.lead <= 80, 'lead notes: ' + kinds.lead);
  var leadA = plan.notes.filter(function (n) { return n.kind === 'lead' && n.at < plan.length / 2; }).map(function (n) { return Math.round(n.hz); });
  var leadB = plan.notes.filter(function (n) { return n.kind === 'lead' && n.at >= plan.length / 2; }).map(function (n) { return Math.round(n.hz); });
  assert.notDeepStrictEqual(leadA, leadB, 'the second half is a variation');
  // every pitch is in C major
  plan.notes.forEach(function (n) {
    if (!n.hz) { return; }
    var pc = ((Math.round(69 + 12 * Math.log(n.hz / 440) / Math.LN2) % 12) + 12) % 12;
    assert.ok([0, 2, 4, 5, 7, 9, 11].indexOf(pc) !== -1, 'pitch class ' + pc);
  });
  var whole = G.createMusicJob();
  assert.strictEqual(G.musicJobStep(whole, 1e9, null), true);
  // sliced: a fake clock that makes every slice stop after four notes
  var sliced = G.createMusicJob(), tick = 0, steps = 0;
  while (!G.musicJobStep(sliced, 1, function () { return tick++; })) { steps++; assert.ok(steps < 1000); }
  assert.ok(steps > 50, 'rendered in many small slices: ' + steps);
  var peak = 0, energy = 0, same = true;
  for (var i = 0; i < whole.data.length; i++) {
    var v = whole.data[i];
    if (v !== sliced.data[i]) { same = false; }
    if (Math.abs(v) > peak) { peak = Math.abs(v); }
    energy += v * v;
  }
  assert.ok(same, 'slicing does not change the sound');
  assert.ok(peak > 0.3 && peak < 0.95, 'never clips: peak ' + peak);
  assert.ok(Math.sqrt(energy / whole.data.length) > 0.03, 'not silent');
  // the loop point: a note that starts near the end wraps round to the start, so there is no click of cut-off tails
  assert.ok(Math.abs(whole.data[whole.data.length - 1] - whole.data[0]) < 0.2, 'no jump at the loop point');
  assert.strictEqual(G.musicJobStep(whole, 5, null), true, 'stepping a finished job is harmless');
  assert.strictEqual(G.musicJobStep(null, 5, null), true);
  // levels: quiet under the voice, a third while a voice talks
  assert.strictEqual(G.musicLevel(0.5, false), 0.125);
  assert.ok(Math.abs(G.musicLevel(0.5, true) - 0.125 / 3) < 1e-9);
  assert.strictEqual(G.musicLevel(0, false), 0);
  assert.strictEqual(G.musicLevel(7, false), 0.25);
  assert.strictEqual(G.musicLevel(undefined, false), 0.125);
});

// ---------------------------------------------------------------- run log recorder
test('recording id: generated ids are valid, junk is rejected', function () {
  var id = G.makeRecId(new Date(2026, 11, 25, 23, 5, 9).getTime(), 0.5);
  assert.ok(/^run-20261225-230509-[0-9a-z]{4}$/.test(id), id);
  assert.strictEqual(G.isValidRecId(id), true);
  assert.strictEqual(G.isValidRecId(G.makeRecId(Date.now())), true);
  assert.strictEqual(G.isValidRecId(G.makeRecId(Date.now(), 0.9999999)), true);
  assert.notStrictEqual(G.makeRecId(1000, 0.1), G.makeRecId(1000, 0.2));
  ['', 'abc', '../../etc/passwd', 'run 1', 'a/b/c/d/e/f', 'run.json', new Array(66).join('x'), null, 12345678].forEach(function (bad) {
    assert.strictEqual(G.isValidRecId(bad), false, String(bad));
  });
});

test('recorder: preallocated for the run length, and overflow never throws', function () {
  assert.strictEqual(G.recCapacity(60000), 90 * 150 + 600);
  assert.ok(G.recCapacity(180000) >= 210 * 144, 'room for a 144 Hz screen');
  assert.ok(G.recCapacity(1e12) <= 400000);
  assert.ok(G.recCapacity(-5) > 0);
  var r = fixture(); r.durationMs = 1000;
  var log = G.createRunLog(r, { id: 'run-test-0001', build: 'gX', userAgent: 'node' });
  assert.ok(log.at instanceof Float32Array && log.at.length === log.cap);
  assert.strictEqual(log.id, 'run-test-0001');
  var cap = log.cap;
  for (var i = 0; i < cap + 500; i++) {
    var ok = G.recFrame(log, i * 16.7, 16.7, 4.21, 5.55, i < 10 ? -1 : i * 16.7);
    assert.strictEqual(ok, i < cap);
  }
  assert.strictEqual(log.n, cap);
  assert.strictEqual(log.dropped, 500);
  for (var e = 0; e < 5000; e++) { G.recEvent(log, e, 'state', { state: 'x' }); }
  assert.strictEqual(log.events.length, 4000);
  assert.strictEqual(log.droppedEvents, 1000);
});

test('recorder: serialized log is plain JSON with frame arrays rounded to 0.1 ms', function () {
  var r = fixture();
  var log = G.createRunLog(r, { id: 'run-test-0002', video: false, recStartedAt: 1234 });
  log._t0 = 99; log._lastP = 100;                             // private bookkeeping must not be uploaded
  G.recFrame(log, 0, 0, 3.14159, 4.26, -1);
  G.recFrame(log, 16.666, 16.666, 3.07, 4.44, 0);
  G.recFrame(log, 33.349, 16.683, 2.96, 4.01, 16.683);
  G.recEvent(log, 16.666, 'state', { state: 'playing', tMs: 0 });
  log.runStartMs = 16.7; log.startedAt = 1250; log.endedBy = 'stopped';
  var out = JSON.parse(JSON.stringify(G.serializeRunLog(log)));
  assert.strictEqual(out.v, 1);
  assert.strictEqual(out.id, 'run-test-0002');
  assert.strictEqual(out.build, G.AUDIO_BUILD);
  assert.strictEqual(out.video, false);
  assert.strictEqual(out.startedAt, 1250);
  assert.strictEqual(out.recipe.title, 'School Run');
  assert.deepStrictEqual(out.frames.at, [0, 16.7, 33.3]);
  assert.deepStrictEqual(out.frames.dt, [0, 16.7, 16.7]);
  assert.deepStrictEqual(out.frames.draw, [3.1, 3.1, 3]);
  assert.deepStrictEqual(out.frames.runT, [-1, 0, 16.7]);
  assert.strictEqual(out.frames.n, 3);
  assert.deepStrictEqual(out.events, [{ state: 'playing', tMs: 0, at: 16.7, type: 'state' }]);
  assert.ok(!('_t0' in out) && !('at' in out) && !('cap' in out));
});

test('recorder: per-frame cost is tiny', function () {
  var r = fixture(); r.durationMs = 180000;
  var log = G.createRunLog(r, {});
  var n = log.cap, t0 = process.hrtime.bigint();
  for (var i = 0; i < n; i++) { G.recFrame(log, i * 16.7, 16.7, 4, 5, i * 16.7); }
  var ns = Number(process.hrtime.bigint() - t0) / n;
  console.log('       recFrame: ' + ns.toFixed(0) + ' ns per frame (' + n + ' frames)');
  assert.ok(ns < 20000, 'recFrame took ' + ns + ' ns');
});

test('recipe validation rejects junk', function () {
  assert.strictEqual(G.isValidRecipe(fixture()), true);
  assert.strictEqual(G.isValidRecipe(null), false);
  assert.strictEqual(G.isValidRecipe({ events: [], players: [], durationMs: 1 }), false);
  assert.strictEqual(G.isValidRecipe({ players: [{}], durationMs: 1 }), false);
});


// ---------------------------------------------------------------- build g16: action moves, opposites, unknown things
function actRecipe(events) {
  var t = 0;
  events = events.map(function (e) {
    var o = { t: t + 1500, hitT: t + 6000, type: 'move', target: 'all', banner: { top: 'PIP SAYS', main: 'X', sub: '' }, say: [], funnyOops: [], trick: false };
    for (var k in e) { o[k] = e[k]; }
    t = o.hitT + (o.gap || 3000);
    return o;
  });
  return { v: 1, id: 'act', title: 'T', env: 'school', durationMs: t + 3000,
    players: [{ id: 'a', name: 'Ana', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2 }, { id: 'b', name: 'Ben', color: '#4FB7FF', kind: 'kid', mode: 'play', level: 2 },
              { id: 'z', name: 'Bibi', color: '#2ED3A6', kind: 'kid', mode: 'play', level: 1, avatar: 'baby' }],
    events: events };
}
function fr(r, t, st) { st = st || G.createState(r); G.scoreStep(r, st, t); return G.computeFrame(r, t, st); }

test('action move: a sign instead of an obstacle, from t to hitT, z 1 -> 0, in the target lane when named', function () {
  var r = actRecipe([{ move: 'clap', action: true }, { move: 'touch', action: true, part: 'knees', target: 'b' }]);
  var e = r.events[0], f = fr(r, e.t + 10);
  assert.strictEqual(f.obstacle, null);
  assert.strictEqual(f.cue.kind, 'clap'); assert.strictEqual(f.cue.x, null); assert.strictEqual(f.cue.muted, false);
  assert.ok(f.cue.z > 0.99);
  assert.ok(fr(r, e.hitT - 10).cue.z < 0.01);
  assert.strictEqual(fr(r, e.hitT + 10).cue, null, 'gone once it arrives');
  var e2 = r.events[1], f2 = fr(r, e2.t + 500);
  assert.strictEqual(f2.cue.kind, 'touch'); assert.strictEqual(f2.cue.part, 'knees');
  assert.strictEqual(f2.cue.x, f2.players[1].x); assert.strictEqual(f2.cue.color, '#4FB7FF');
  assert.strictEqual(f2.players[1].highlight, true);
});

test('action poses: start at hitT, last their length, poseT 0..1; touch carries the part; the pram joins in', function () {
  ['clap', 'spin', 'stomp', 'star', 'touch'].forEach(function (mv) {
    var r = actRecipe([{ move: mv, action: true, part: mv === 'touch' ? 'ears' : undefined }]);
    var e = r.events[0], T = G.ACTION_TIMING[mv];
    assert.strictEqual(fr(r, e.hitT - T.leadMs - 20).players[0].pose, 'run', mv + ' not yet');
    var mid = fr(r, e.hitT - T.leadMs + T.lenMs / 2).players[0];
    assert.strictEqual(mid.pose, mv); assert.ok(Math.abs(mid.poseT - 0.5) < 0.02, mv + ' poseT ' + mid.poseT);
    if (mv === 'touch') { assert.strictEqual(mid.part, 'ears'); }
    assert.strictEqual(fr(r, e.hitT - T.leadMs + T.lenMs - 20).players[1].pose, mv, mv + ' still going near its end (past the old 1.2 s tail)');
    assert.strictEqual(fr(r, e.hitT - T.leadMs + T.lenMs + 30).players[0].pose, 'run', mv + ' over');
    assert.strictEqual(mid.mark, 'ok');
    var baby = fr(r, e.hitT + 300).players[2];
    assert.strictEqual(baby.pose, mv, 'the pram wiggles along'); assert.strictEqual(baby.mark, null);
  });
  var one = actRecipe([{ move: 'spin', action: true, target: 'a' }]), f = fr(one, one.events[0].hitT + 400);
  assert.strictEqual(f.players[0].pose, 'spin'); assert.strictEqual(f.players[1].pose, 'run', 'not called: keeps running');
  assert.strictEqual(f.players[2].pose, 'spin', 'the pram joins in every action');
});

test('freeze and tiptoe are held for holdMs; the world stands still only while everybody is frozen', function () {
  var r = actRecipe([{ move: 'freeze', action: true, holdMs: 2500, gap: 4200 }, { move: 'tiptoe', action: true, holdMs: 3000, gap: 4600 }, { move: 'freeze', action: true, holdMs: 2000, target: 'a', gap: 4000 }, { move: 'jump' }]);
  var e = r.events[0], sp = 4 + 2 * ((2 + 2 + 1) / 3);
  assert.strictEqual(fr(r, e.hitT + 2300).players[0].pose, 'freeze');
  assert.strictEqual(fr(r, e.hitT + 2550).players[0].pose, 'run');
  assert.ok(fr(r, e.hitT + 1200).banner, 'the banner stays while it is held');
  var s0 = fr(r, e.hitT).scroll, s1 = fr(r, e.hitT + 2500).scroll, s2 = fr(r, e.hitT + 3500).scroll;
  assert.ok(Math.abs(s1 - s0) < 1e-9, 'no scrolling while frozen');
  assert.ok(Math.abs((s2 - s1) - sp) < 0.01, 'and on again afterwards at the usual speed');
  assert.strictEqual(G.frozenMs(r, e.hitT + 9000), 2500);
  var t2 = r.events[1];
  assert.strictEqual(fr(r, t2.hitT + 2800).players[1].pose, 'tiptoe');
  assert.ok(fr(r, t2.hitT + 2000).scroll > fr(r, t2.hitT + 1000).scroll, 'tiptoe keeps moving');
  assert.strictEqual(G.isTiptoeNow(r, t2.hitT + 1500), true); assert.strictEqual(G.isTiptoeNow(r, t2.hitT + 3100), false);
  assert.strictEqual(G.isTiptoeNow(r, e.hitT + 500), false);
  var one = r.events[2];
  assert.ok(fr(r, one.hitT + 1500).scroll > fr(r, one.hitT + 500).scroll, 'one frozen runner does not stop the world');
  assert.strictEqual(fr(r, one.hitT + 1500).players[0].pose, 'freeze'); assert.strictEqual(fr(r, one.hitT + 1500).players[1].pose, 'run');
  // a held action never hides the next call-out
  var tight = actRecipe([{ move: 'freeze', action: true, holdMs: 3000, gap: 1000 }, { move: 'jump' }]);
  var nxt = tight.events[1], f = fr(tight, nxt.t + 50);
  assert.strictEqual(f.obstacle.kind, 'hurdle'); assert.strictEqual(f.players[0].pose, 'run');
});

test('actions never cost a heart: a star at hitT for everyone called, funny and judge ignored', function () {
  var r = actRecipe([{ move: 'stomp', action: true, funnyOops: ['b'] }, { move: 'star', action: true, target: 'a' }, { move: 'jump' }]);
  var st = G.createState(r), e = r.events[0];
  assert.strictEqual(G.applyJudge(r, st, 'a', e.t + 500), false, 'a judge while it approaches is ignored');
  G.scoreStep(r, st, e.hitT + 10);
  assert.strictEqual(st.stars.a, 1); assert.strictEqual(st.stars.b, 1, 'no funny oops on an action'); assert.strictEqual(st.stars.z, 0);
  assert.strictEqual(st.heartsLost, 0); assert.strictEqual(st.oops.b, 0);
  assert.strictEqual(G.applyJudge(r, st, 'a', e.hitT + 800), false, 'nor after it');
  assert.strictEqual(st.stars.a, 1);
  var f = G.computeFrame(r, e.hitT + 300, st);
  assert.strictEqual(f.players[1].pose, 'stomp'); assert.strictEqual(f.players[1].mark, 'ok');
  G.scoreStep(r, st, r.events[1].hitT + 10);
  assert.strictEqual(st.stars.a, 2); assert.strictEqual(st.stars.b, 1);
  assert.strictEqual(G.applyJudge(r, st, 'a', r.events[2].t + 100), true, 'the old moves are judged as before');
});

test('trick action: grey sign, nobody moves, the star for waiting as with any trick call', function () {
  var r = actRecipe([{ move: 'clap', action: true, trick: true, banner: { top: '', main: 'CLAP!', sub: '' } }]);
  var e = r.events[0], st = G.createState(r);
  assert.strictEqual(fr(r, e.t + 800).cue.muted, true);
  var f = fr(r, e.hitT + 300, st);
  assert.strictEqual(f.players[0].pose, 'run'); assert.strictEqual(f.players[2].pose, 'run'); assert.strictEqual(f.players[0].mark, 'ok');
  assert.strictEqual(st.stars.a, 1); assert.strictEqual(st.heartsLost, 0);
  assert.ok(fr(r, e.hitT + 1300).banner === null, 'the usual tail');
});

test('things this build does not know never throw: plain star sign, a cheer and the star; named once', function () {
  var r = actRecipe([{ move: 'wiggle', action: true }, { move: 'moonwalk' }, { move: 'touch', action: true, part: 'elbow' },
    { type: 'question', lesson: 'x', answer: 0, doors: [{ kind: 'art', art: 'big', label: 'big' }, { kind: 'art', art: 'wobbly', label: 'wobbly' }, { kind: 'hologram' }] },
    { move: 'wiggle', action: true }, { move: 'jump', action: true }]);
  assert.deepStrictEqual(G.unknownThings(r), ['move:wiggle', 'move:moonwalk', 'part:elbow', 'art:wobbly', 'door:hologram', 'move:jump']);
  assert.deepStrictEqual(G.unknownThings(fixture()), []);
  var st = G.createState(r), e = r.events[0];
  var f = fr(r, e.t + 100, st);
  assert.strictEqual(f.cue.kind, 'plain'); assert.strictEqual(f.obstacle, null);
  f = fr(r, e.hitT + 200, st);
  assert.strictEqual(f.players[0].pose, 'cheer'); assert.strictEqual(st.stars.a, 1); assert.strictEqual(st.heartsLost, 0);
  assert.strictEqual(fr(r, r.events[1].t + 100).cue.kind, 'plain', 'no action flag either: still no obstacle');
  var tp = fr(r, r.events[2].hitT + 500).players[0];
  assert.strictEqual(tp.pose, 'touch'); assert.strictEqual(tp.part, 'head');
  for (var t = 0; t < r.durationMs; t += 97) { fr(r, t, st); }
  assert.strictEqual(G.moveClass({ move: 'jump' }), 'obstacle'); assert.strictEqual(G.moveClass({ move: 'clap' }), 'action'); assert.strictEqual(G.moveClass({ move: 'hasOwnProperty' }), 'cue');
});

test('prepFrames: two frames per event and a third for an action', function () {
  var r = actRecipe([{ move: 'clap', action: true }, { move: 'jump' }, { move: 'freeze', action: true, holdMs: 2000 }]);
  var fs = G.prepFrames(r);
  assert.strictEqual(fs.length, 2 + 1 + 2 + 2 + 1);
  assert.strictEqual(fs[2].players[0].pose, 'clap'); assert.ok(fs[0].cue && fs[0].cue.kind === 'clap');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
