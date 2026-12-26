/* Plain Node test for shared/recipe.js and shared/content.js.
   Run from proto/:  node test/recipe.test.js   (exits non-zero on failure) */
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');
var Content = require('../shared/content.js');
var Recipe = require('../shared/recipe.js');

var checks = 0;
var failures = [];
function ok(cond, msg) {
  checks++;
  if (!cond && failures.length < 40) { failures.push(msg); }
  else if (!cond) { failures.push(null); }
}
function deepEq(a, b) {
  try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; }
}

var LEAD = { 1: 5500, 2: 4500, 3: 3800 };
var SEEDS = [];
for (var s = 1; s <= 22; s++) { SEEDS.push(s * 7919 + 3); }
SEEDS.push(0, 12345, 2147483647);
var LESSON_IDS = ['numbers', 'letters', 'animals', 'shapes', 'colors', 'fruits', 'vehicles', 'places'];
var ALL_LESSON_IDS = LESSON_IDS.concat(['body', 'opposites']);   // body = touch moves, opposites = art doors
var BASE_MOVES = ['jump', 'duck', 'left', 'right'];
var ACTION_IDS = ['clap', 'spin', 'stomp', 'star', 'freeze', 'tiptoe'];
var ACTIONS_BY_LEVEL = { 1: ['clap', 'stomp', 'star', 'freeze'], 2: ['clap', 'stomp', 'star', 'freeze', 'spin'], 3: ['clap', 'stomp', 'star', 'freeze', 'spin', 'tiptoe'] };
var HOLD_BY_LEVEL = { 1: 2000, 2: 2500, 3: 3000 };
var PART_IDS = ['head', 'shoulders', 'knees', 'toes', 'ears', 'tummy'];
var ART_IDS = ['big', 'small', 'up', 'down', 'open', 'closed', 'full', 'empty', 'happy', 'sad', 'day', 'night',
               'hot', 'cold', 'fast', 'slow', 'long', 'short'];
var OLD_LESSON_IDS = ['numbers', 'letters', 'animals', 'shapes', 'colors', 'fruits'];   // before vehicles / places existed
var SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'diamond'];
var ENGLISH_WORDS = /\b(JUMP|DUCK|LEFT|RIGHT|EVERYBODY|GO|FIND|THE|NUMBER|LETTER|DOOR|APPLES?|ORANGES?|LEMONS?|STRAWBERR(Y|IES)|SAYS)\b/;

function P(id, name, over) {
  var p = { id: id, name: name, color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2,
            lessons: LESSON_IDS.slice() };
  Object.keys(over || {}).forEach(function (k) { p[k] = over[k]; });
  return p;
}
function S(players, over) {
  var st = { env: 'school', minutes: 2, lang: 'en', moves: ['jump', 'duck', 'dodge'], seed: 1, players: players };
  Object.keys(over || {}).forEach(function (k) { st[k] = over[k]; });
  return st;
}

// ---------- player mixes ----------
var MIXES = [];
function mix(name, settings) { MIXES.push({ name: name, settings: settings }); }

mix('default', Recipe.defaultSettings());
mix('one kid en L1', S([P('p1', 'Zayn', { level: 1 })], { minutes: 1 }));
mix('two kids both L2 + L3', S([P('p1', 'Aisha'), P('p2', 'Omar', { level: 3 })], { env: 'playground', minutes: 3, lang: 'both' }));
mix('three kids es', S([P('p1', 'Lucía', { level: 1 }), P('p2', 'Mateo', { level: 2 }), P('p3', 'Sofía', { level: 3 })], { env: 'house', lang: 'es' }));
mix('two L3 both', S([P('p1', 'Lucía', { level: 3 }), P('p2', 'Aisha', { level: 3 })], { lang: 'both' }));
mix('all funny es', S([P('p1', 'Grandpa', { kind: 'grownup', mode: 'funny', level: 3 }), P('p2', 'Auntie', { kind: 'grownup', mode: 'funny', level: 2 })], { lang: 'es' }));
mix('one funny alone', S([P('p1', 'Grandma', { kind: 'grownup', mode: 'funny', level: 3 })], { minutes: 3, lang: 'both' }));
mix('no lessons + lessons', S([P('p1', 'Noor', { lessons: [], level: 3 }), P('p2', 'Zayn', { level: 2, lessons: ['shapes', 'colors'] })], { minutes: 3 }));
mix('nobody has lessons', S([P('p1', 'Noor', { lessons: [] }), P('p2', 'Zayn', { lessons: [], level: 1 })]));
mix('kid + funny grown-up L2', S([P('p1', 'Aisha', { level: 3 }), P('p2', 'Dad', { kind: 'grownup', mode: 'funny', level: 2 })], { minutes: 3, lang: 'both' }));
mix('long names', S([P('p1', 'Maximiliano Alexander Fitzgerald', { level: 3 }), P('p2', 'Bartholomew-Christopherson', { level: 2 }), P('p3', 'Great Grandmother Josephine', { level: 1 })], { minutes: 3, lang: 'both' }));
mix('long names es', S([P('p1', 'Maximiliano Alexander Fitzgerald', { level: 3 }), P('p2', 'Bartholomew-Christopherson', { level: 2 })], { minutes: 3, lang: 'es' }));
mix('only jump', S([P('p1', 'Aisha', { level: 3 })], { moves: ['jump'] }));
mix('only dodge', S([P('p1', 'Aisha', { level: 2 })], { moves: ['dodge'], lang: 'es' }));
mix('duck + dodge', S([P('p1', 'Aisha'), P('p2', 'Zayn', { level: 1 })], { moves: ['duck', 'dodge'] }));
// actions switched off, the two new lessons, and both with a funny grown-up and a baby riding along
mix('actions off', S([P('p1', 'Ana'), P('p2', 'Ben', { level: 3 })], { moves: ['jump', 'duck', 'dodge', 'no-actions'], minutes: 3 }));
mix('actions named', S([P('p1', 'Ana', { level: 1 }), P('p2', 'Ben', { level: 3 })], { moves: ['jump', 'actions'], minutes: 3, lang: 'both' }));
mix('body + opposites', S([P('p1', 'Ana', { level: 1, lessons: ['body', 'opposites'] }), P('p2', 'Ben', { lessons: ['body'] }),
  P('p3', 'Cleo', { level: 3, lessons: ['opposites', 'numbers'] })], { minutes: 3 }));
mix('body + opposites es', S([P('p1', 'Ana', { level: 3, lessons: ['body', 'opposites'] }), P('p2', 'Ben', { level: 2, lessons: ['opposites'] })], { minutes: 3, lang: 'es' }));
mix('every lesson both, long names', S([P('p1', 'Maximiliano Alexander Fitzgerald', { level: 3, lessons: ALL_LESSON_IDS.slice() }),
  P('p2', 'Bartholomew-Christopherson', { level: 2, lessons: ['body', 'opposites'] }), P('p3', 'Wolfeschlegel', { level: 1, lessons: ['body'] })], { minutes: 3, lang: 'both' }));
mix('every lesson es, long names', S([P('p1', 'Maximiliano Alexander Fitzgerald', { level: 3, lessons: ['body'] }),
  P('p2', 'Wolfeschlegel', { level: 2, lessons: ['body', 'opposites'] })], { minutes: 3, lang: 'es' }));
mix('new lessons, funny + baby', S([P('p1', 'Ana', { lessons: ['body', 'opposites'] }),
  P('p2', 'Cleo', { avatar: 'baby', lessons: ['body', 'opposites'] }),
  P('p3', 'Grandpa', { kind: 'grownup', mode: 'funny', level: 3, lessons: ['body', 'opposites'] })], { minutes: 3, lang: 'both' }));
// the run language wins over anything stored on a player (old family data), for all three values
['en', 'es', 'both'].forEach(function (lang) {
  mix('stale player langs, run ' + lang, S([P('p1', 'Aisha', { lang: 'both' }), P('p2', 'Zayn', { lang: 'en', level: 1 }),
    P('p3', 'Grandpa', { kind: 'grownup', mode: 'funny', lang: 'es', level: 3 })], { lang: lang, minutes: 3 }));
  [1, 2, 3].forEach(function (level) {
    [1, 2, 3].forEach(function (minutes) {
      mix('single ' + lang + ' L' + level + ' ' + minutes + 'min',
          S([P('p1', 'Aisha', { level: level })], { minutes: minutes, lang: lang, env: Content.ENVS[minutes - 1].id }));
    });
  });
});
// old saved settings: no run language at all (must not throw)
function noLang(st) { delete st.lang; return st; }
mix('no run lang, no player langs', noLang(S([P('p1', 'Aisha'), P('p2', 'Zayn', { level: 1 })])));
mix('no run lang, old es players', noLang(S([P('p1', 'Lucía', { lang: 'es' }), P('p2', 'Mateo', { lang: 'es', level: 3 })])));
mix('no run lang, old en + both players', noLang(S([P('p1', 'Aisha', { lang: 'both' }), P('p2', 'Zayn', { lang: 'en' })])));
mix('no run lang, old en players + funny es', noLang(S([P('p1', 'Zayn', { lang: 'en' }), P('p2', 'Grandpa', { kind: 'grownup', mode: 'funny', lang: 'es' })])));
mix('bad run lang', S([P('p1', 'Aisha')], { lang: 'fr' }));

// ---------- expectations re-derived from the contract ----------
function playOf(players) { return players.filter(function (p) { return p.mode !== 'funny'; }); }
function expectLevel(players, target) {
  if (target !== 'all') { return players.filter(function (p) { return p.id === target; })[0].level; }
  var play = playOf(players);
  if (!play.length) { return 2; }
  return Math.min.apply(null, play.map(function (p) { return p.level; }));
}
function isLang(l) { return l === 'en' || l === 'es' || l === 'both'; }
// One language per run. No (valid) settings.lang: fall back to what an 'everybody' call-out used to get
// from per-player languages, or 'en' when no player carries one.
function expectLang(settings) {
  if (isLang(settings.lang)) { return settings.lang; }
  var group = playOf(settings.players);
  if (!group.length) { group = settings.players; }
  group = group.filter(function (p) { return isLang(p.lang); });
  if (!group.length) { return 'en'; }
  if (group.every(function (p) { return p.lang === 'es'; })) { return 'es'; }
  return group.some(function (p) { return p.lang === 'both'; }) ? 'both' : 'en';
}
function doorKey(d) {
  if (d.kind === 'count') { return 'count:' + d.n; }       // same count is the same answer whatever the fruit
  if (d.kind === 'text') { return 'text:' + d.text; }
  if (d.kind === 'emoji') { return 'emoji:' + d.emoji; }
  if (d.kind === 'shape') { return 'shape:' + d.shape; }
  if (d.kind === 'color') { return 'color:' + d.color.toLowerCase(); }
  if (d.kind === 'art') { return 'art:' + d.art; }
  return 'bad';
}

var tally = { events: 0, all: 0, questions: 0, lessonEvents: 0, lessonQuestions: 0,
              trickEligible: { 1: 0, 2: 0, 3: 0 }, tricks: { 1: 0, 2: 0, 3: 0 },
              funnyTargeted: 0, funnyTargetedOops: 0, countDoors: 0, numeralQs: 0, moves: {}, byLesson: {},
              plain: { 1: 0, 2: 0, 3: 0 }, actions: { 1: 0, 2: 0, 3: 0 }, parts: {}, arts: {}, actionTricks: 0, touchAll: 0 };

function checkRecipe(tag, settings, r) {
  var players = settings.players;
  var ids = players.map(function (p) { return p.id; });
  var funny = players.filter(function (p) { return p.mode === 'funny'; }).map(function (p) { return p.id; });
  var durationMs = settings.minutes * 60000;

  ok(r.v === 1, tag + ' v');
  ok(r.id === 'r-' + settings.seed, tag + ' id ' + r.id);
  ok(r.env === settings.env, tag + ' env');
  ok(typeof r.title === 'string' && / Run$/.test(r.title), tag + ' title ' + r.title);
  ok(r.durationMs === durationMs, tag + ' durationMs');
  var lang = expectLang(settings);
  ok(r.lang === lang, tag + ' recipe.lang ' + r.lang + ' want ' + lang);
  ok(deepEq(r.players, players.map(function (p) {
    var c = JSON.parse(JSON.stringify(p)); c.lang = lang;
    if (c.avatar === 'baby') { c.mode = 'funny'; c.rider = true; }
    return c;
  })), tag + ' players copied, each carrying the run language');
  ok(Array.isArray(r.events) && r.events.length >= 3, tag + ' has events');

  var allowedMoves = [];
  if (settings.moves.indexOf('jump') !== -1) { allowedMoves.push('jump'); }
  if (settings.moves.indexOf('duck') !== -1) { allowedMoves.push('duck'); }
  if (settings.moves.indexOf('dodge') !== -1) { allowedMoves.push('left', 'right'); }
  if (!allowedMoves.length) { allowedMoves = BASE_MOVES.slice(); }
  var actionsOn = settings.moves.indexOf('no-actions') === -1;     // on unless the settings say no
  var named = players.filter(function (p) { return p.avatar !== 'baby'; });   // a baby is never called by name
  var bodyAll = named.some(function (p) { return p.lessons.indexOf('body') !== -1; });
  var lastMoveEv = null;

  var perPlayer = {};
  ids.forEach(function (id) { perPlayer[id] = 0; });
  // (the body lesson makes moves, not questions, so those mixes are left out of the question share)
  var everyoneHasLessons = players.every(function (p) { return p.lessons.length > 0 && p.lessons.indexOf('body') === -1; });

  r.events.forEach(function (ev, i) {
    var et = tag + ' ev' + i;
    tally.events++;

    // ----- timing -----
    ok(Number.isInteger(ev.t) && Number.isInteger(ev.hitT), et + ' integer times');
    if (i === 0) { ok(ev.t >= 4000, et + ' first t >= 4000 (' + ev.t + ')'); }
    else {
      var prev = r.events[i - 1];
      ok(ev.t > prev.t, et + ' sorted by t');
      ok(ev.t - prev.hitT >= 1500, et + ' gap >= 1500 (' + (ev.t - prev.hitT) + ')');
      if (prev.holdMs) { ok(ev.t - prev.hitT >= prev.holdMs + 1500, et + ' starts before the hold before it is over'); }
    }
    if (i === r.events.length - 1) { ok(ev.hitT <= durationMs - 3000, et + ' last hitT <= duration - 3000'); }
    ok(ev.target === 'all' || ids.indexOf(ev.target) !== -1, et + ' target ' + ev.target);
    if (ev.target !== 'all' && ids.indexOf(ev.target) === -1) { return; }
    var level = expectLevel(players, ev.target);
    ok(ev.hitT - ev.t === LEAD[level], et + ' lead ' + (ev.hitT - ev.t) + ' for level ' + level);

    // ----- shape of the event -----
    ok(ev.type === 'move' || ev.type === 'question', et + ' type');
    ok(Array.isArray(ev.funnyOops), et + ' funnyOops array');
    ok(ev.banner && typeof ev.banner.top === 'string' && typeof ev.banner.main === 'string' &&
       typeof ev.banner.sub === 'string', et + ' banner strings');
    ok(Array.isArray(ev.say) && ev.say.length >= 1, et + ' say array');
    if (ev.target === 'all') { tally.all++; } else { perPlayer[ev.target]++; }

    var target = ev.target === 'all' ? null : players.filter(function (p) { return p.id === ev.target; })[0];

    if (ev.type === 'move') {
      var isAction = ACTION_IDS.indexOf(ev.move) !== -1, isTouch = ev.move === 'touch';
      if (isAction) {
        ok(actionsOn, et + ' action ' + ev.move + ' although the Actions group is off');
        ok(ACTIONS_BY_LEVEL[level].indexOf(ev.move) !== -1, et + ' action ' + ev.move + ' is not for level ' + level);
        tally.actions[level]++;
        if (ev.trick) { tally.actionTricks++; }
      } else if (isTouch) {
        ok(target ? target.lessons.indexOf('body') !== -1 : bodyAll, et + ' touch without the body lesson');
        ok(PART_IDS.indexOf(ev.part) !== -1, et + ' touch part ' + ev.part);
        tally.parts[ev.part] = (tally.parts[ev.part] || 0) + 1;
        if (!target) { tally.touchAll++; }
      } else {
        ok(allowedMoves.indexOf(ev.move) !== -1, et + ' move ' + ev.move + ' enabled');
        tally.plain[level]++;
      }
      ok((isAction || isTouch) ? ev.action === true : !('action' in ev), et + ' action flag on ' + ev.move);
      ok(isTouch || !('part' in ev), et + ' part only on touch');
      if (ev.move === 'freeze' || ev.move === 'tiptoe') {
        ok(ev.holdMs === HOLD_BY_LEVEL[level], et + ' holdMs ' + ev.holdMs + ' for level ' + level);
        ok(ev.holdMs >= 2000 && ev.holdMs <= 3000 && ev.holdMs < ev.hitT - ev.t, et + ' holdMs range');
        ok(ev.hitT + ev.holdMs <= durationMs - 3000, et + ' hold ends before the run does');
        ok(!lastMoveEv || (lastMoveEv.move !== 'freeze' && lastMoveEv.move !== 'tiptoe'), et + ' two holds in a row');
      } else {
        ok(!('holdMs' in ev), et + ' holdMs only on freeze / tiptoe');
      }
      ok(Content.MOVES[ev.move] && Content.MOVES[ev.move].en && Content.MOVES[ev.move].es, et + ' wording for ' + ev.move);
      lastMoveEv = ev;
      ok(typeof ev.trick === 'boolean', et + ' trick boolean');
      ok(ev.doors === undefined && ev.answer === undefined, et + ' move has no doors');
      tally.moves[ev.move] = (tally.moves[ev.move] || 0) + 1;
      if (i > 0) { tally.trickEligible[level]++; if (ev.trick) { tally.tricks[level]++; } }
      if (ev.trick) { ok(level !== 1, et + ' trick call for a level-1 target'); }
    } else {
      tally.questions++;
      ok(ev.trick !== true, et + ' question is never a trick');
      ok(ev.target !== 'all', et + ' question must target one player');
      ok(ev.move === undefined, et + ' question has no move');
      if (target) {
        ok(target.lessons.indexOf(ev.lesson) !== -1, et + ' lesson ' + ev.lesson + ' not chosen by ' + target.name);
        checkDoors(et, ev, target, lang, r.env);
      }
    }
    if (everyoneHasLessons) { tally.lessonEvents++; if (ev.type === 'question') { tally.lessonQuestions++; } }

    // ----- funnyOops -----
    ev.funnyOops.forEach(function (id) { ok(funny.indexOf(id) !== -1, et + ' funnyOops lists non-funny ' + id); });
    ok(ev.funnyOops.length === ev.funnyOops.filter(function (id, k) { return ev.funnyOops.indexOf(id) === k; }).length,
       et + ' funnyOops unique');
    if (ev.trick) {
      ok(deepEq(ev.funnyOops.slice().sort(), funny.slice().sort()), et + ' trick lists every funny player');
    } else if (target && target.mode === 'funny') {
      tally.funnyTargeted++;
      if (ev.funnyOops.length) { tally.funnyTargetedOops++; }
      ok(ev.funnyOops.length === 0 || deepEq(ev.funnyOops, [target.id]), et + ' funnyOops only the target');
    } else {
      ok(ev.funnyOops.length === 0, et + ' funnyOops must be empty here');
    }

    // ----- banner -----
    var b = ev.banner;
    ok(b.main.length > 0 && b.main.length <= 34, et + ' main length ' + b.main.length + ' "' + b.main + '"');
    ok(b.main === b.main.toUpperCase(), et + ' main uppercase "' + b.main + '"');
    ok(b.sub.length <= 34 && b.sub === b.sub.toUpperCase(), et + ' sub "' + b.sub + '"');
    var wantTop = ev.trick ? '' : (lang === 'es' ? 'PIP DICE' : (lang === 'both' ? 'PIP SAYS · PIP DICE' : 'PIP SAYS'));
    ok(b.top === wantTop, et + ' top "' + b.top + '" want "' + wantTop + '"');

    // ----- language -----
    ev.say.forEach(function (sy) {
      ok((sy.lang === 'en' || sy.lang === 'es') && typeof sy.text === 'string' && sy.text.length > 0 &&
         sy.text.length <= 200, et + ' say entry');
    });
    var names = players.map(function (p) { return p.name.toUpperCase(); });
    var stripped = b.main;
    names.forEach(function (n) { stripped = stripped.split(n).join(''); n.split(' ').forEach(function (w) { stripped = stripped.split(w).join(''); }); });
    if (lang === 'es') {
      ok(b.sub === '', et + ' es has no sub');
      ok(ev.say.length === 1 && ev.say[0].lang === 'es', et + ' es says Spanish only');
      ok(!ENGLISH_WORDS.test(stripped), et + ' es main has English "' + b.main + '"');
      ok(b.main.indexOf('¡') !== -1 && /!$/.test(b.main), et + ' es main punctuation "' + b.main + '"');
      ok(ev.say[0].text.indexOf('¡') !== -1, et + ' es say inverted mark');
    } else if (lang === 'both') {
      ok(b.sub.length > 0 && b.sub.charAt(0) === '¡', et + ' both needs Spanish sub');
      ok(ev.say.length === 2 && ev.say[0].lang === 'en' && ev.say[1].lang === 'es', et + ' both says en then es');
      ok(b.main.indexOf('¡') === -1, et + ' both main is English "' + b.main + '"');
    } else {
      ok(b.sub === '', et + ' en has no sub');
      ok(ev.say.length === 1 && ev.say[0].lang === 'en', et + ' en says English only');
      ok(b.main.indexOf('¡') === -1, et + ' en main "' + b.main + '"');
    }

    // ----- wording -----
    var first = ev.say[0].text;
    if (ev.trick) {
      ok(!/Pip/.test(first) && ev.say.every(function (sy) { return !/Pip/.test(sy.text); }), et + ' trick must not say Pip');
      players.forEach(function (p) { ok(first.indexOf(p.name) === -1, et + ' trick names nobody'); });
    } else if (ev.type === 'move') {
      ok(first.indexOf(lang === 'es' ? 'Pip dice: ¡' : 'Pip says, ') === 0, et + ' move say "' + first + '"');
      if (target) { ok(first.indexOf(target.name) !== -1, et + ' move names the target'); }
      else { ok(/everybody|todos/.test(first), et + ' all move says everybody'); }
    } else if (target) {
      ok(first.indexOf(target.name + ', ') === 0, et + ' question names the target "' + first + '"');
      ok((ev.lesson === 'opposites' ? /(find |¡busca )/ : /(run to|¡corre a)/).test(first), et + ' question sentence "' + first + '"');
    }
    if (ev.move === 'touch') {
      var prt = Content.BODY_PARTS.filter(function (x) { return x.id === ev.part; })[0] || { en: '?', es: '?' };
      ev.say.forEach(function (sy) {
        ok(sy.text.indexOf(sy.lang === 'es' ? prt.es : 'your ' + prt.en) !== -1, et + ' touch says the part "' + sy.text + '"');
      });
      ok(b.main.indexOf((lang === 'es' ? prt.es : prt.en).toUpperCase()) !== -1, et + ' touch banner names the part "' + b.main + '"');
      if (lang === 'both') { ok(b.sub.indexOf(prt.es.toUpperCase()) !== -1, et + ' touch sub names the part "' + b.sub + '"'); }
    }
    ok(/[!?]$/.test(b.main) && b.main.indexOf('{') === -1 && JSON.stringify(ev.say).indexOf('{part') === -1, et + ' banner / say complete "' + b.main + '"');
  });

  // fair rotation through individual players
  var counts = named.map(function (p) { return perPlayer[p.id]; });   // a baby rides along and is never called by name
  if (!counts.length) { counts = [0]; }
  ok(Math.max.apply(null, counts) - Math.min.apply(null, counts) <= 1, tag + ' rotation ' + counts.join('/'));
  players.forEach(function (p) {
    if (!p.lessons.length) {
      ok(r.events.every(function (ev) { return ev.target !== p.id || ev.type === 'move'; }), tag + ' no-lesson player got a question');
    }
    if (p.lessons.indexOf('body') === -1) {
      ok(r.events.every(function (ev) { return ev.target !== p.id || ev.move !== 'touch'; }), tag + ' touch for a player without the body lesson');
    }
    if (p.lessons.indexOf('opposites') === -1) {
      ok(r.events.every(function (ev) { return ev.target !== p.id || ev.lesson !== 'opposites'; }), tag + ' opposites for a player who has not got it');
    }
  });
  ok(r.events.every(function (ev) {
    return ev.type !== 'question' || ev.lesson === 'opposites' || ev.doors.every(function (d) { return d.kind !== 'art'; });
  }), tag + ' art doors only in opposites');
  ok(r.events.every(function (ev) { return ev.type === 'move' || (!('action' in ev) && !('part' in ev) && !('holdMs' in ev)); }),
     tag + ' questions carry no action fields');
  players.forEach(function (p) {
    if (p.avatar === 'baby') {
      ok(r.events.every(function (ev) { return ev.target !== p.id && ev.funnyOops.indexOf(p.id) === -1; }), tag + ' the baby is never called or an oops');
    }
  });
}

function checkDoors(et, ev, target, lang, env) {
  var want = target.level === 1 ? 2 : 3;
  if (ev.lesson === 'opposites') { want = target.level === 3 ? 3 : 2; }   // the word, its opposite, and one more at level 3
  ok(LESSON_IDS.indexOf(ev.lesson) !== -1 || ev.lesson === 'opposites', et + ' lesson id');
  ok(Array.isArray(ev.doors) && ev.doors.length === want, et + ' door count ' + (ev.doors && ev.doors.length) + ' want ' + want);
  if (!Array.isArray(ev.doors)) { return; }
  ok(Number.isInteger(ev.answer) && ev.answer >= 0 && ev.answer < ev.doors.length, et + ' answer index ' + ev.answer);
  var keys = ev.doors.map(doorKey);
  ok(keys.indexOf('bad') === -1, et + ' door kind');
  ok(keys.filter(function (k, i) { return keys.indexOf(k) === i; }).length === keys.length, et + ' doors unique ' + keys.join(','));
  var maxN = { 1: 5, 2: 10, 3: 20 }[target.level];
  var maxL = { 1: 'F', 2: 'M', 3: 'Z' }[target.level];
  var ans = ev.doors[ev.answer] || {};
  ev.doors.forEach(function (d) {
    if (ev.lesson === 'numbers') {
      ok(d.kind === 'count' || d.kind === 'text', et + ' numbers door kind ' + d.kind);
      ok(d.kind === ans.kind, et + ' numbers doors share a kind');
      if (d.kind === 'count') {
        tally.countDoors++;
        ok(Number.isInteger(d.n) && d.n >= 1 && d.n <= 6 && d.n <= maxN, et + ' count n ' + d.n);
        ok(d.item === ans.item && Content.FRUITS.some(function (f) { return f.id === d.item; }), et + ' count item ' + d.item);
      } else {
        ok(/^[0-9]+$/.test(d.text) && +d.text >= 1 && +d.text <= maxN, et + ' numeral ' + d.text + ' max ' + maxN);
      }
    } else if (ev.lesson === 'letters') {
      ok(d.kind === 'text' && /^[A-Z]$/.test(d.text) && d.text <= maxL, et + ' letter ' + d.text + ' max ' + maxL);
    } else if (ev.lesson === 'animals' || ev.lesson === 'fruits' || ev.lesson === 'vehicles' || ev.lesson === 'places') {
      var list = ev.lesson === 'animals' ? Content.ANIMALS : (ev.lesson === 'fruits' ? Content.FRUITS :
                 (ev.lesson === 'vehicles' ? Content.VEHICLES : Content.PLACE_WORDS[env]));   // places: only this place's words
      tally.byLesson[ev.lesson] = (tally.byLesson[ev.lesson] || 0) + 1;
      var item = list.filter(function (x) { return x.emoji === d.emoji; })[0];
      ok(d.kind === 'emoji' && !!item, et + ' emoji door');
      if (item) {
        var label = lang === 'es' ? item.es : (lang === 'both' ? item.en + ' · ' + item.es : item.en);
        ok(d.label === label, et + ' label "' + d.label + '" want "' + label + '"');
      }
    } else if (ev.lesson === 'opposites') {
      var word = oppositeOf(d.art);
      ok(d.kind === 'art' && ART_IDS.indexOf(d.art) !== -1 && !!word, et + ' art door ' + d.art);
      ok(Object.keys(d).sort().join(',') === 'art,kind,label', et + ' art door fields');
      if (word) {
        var wantLabel = lang === 'es' ? word.me.es : (lang === 'both' ? word.me.en + ' · ' + word.me.es : word.me.en);
        ok(d.label === wantLabel, et + ' art label "' + d.label + '" want "' + wantLabel + '"');
      }
    } else if (ev.lesson === 'shapes') {
      ok(d.kind === 'shape' && SHAPES.indexOf(d.shape) !== -1 && /^#[0-9A-Fa-f]{6}$/.test(d.color), et + ' shape door');
    } else {
      ok(d.kind === 'color' && /^#[0-9A-Fa-f]{6}$/.test(d.color), et + ' color door');
    }
  });
  if (ev.lesson === 'numbers' && ans.kind === 'text') { tally.numeralQs++; }
  if (ev.lesson === 'opposites' && oppositeOf(ans.art)) {
    var aw = oppositeOf(ans.art);
    tally.arts[ans.art] = (tally.arts[ans.art] || 0) + 1;
    var others = ev.doors.filter(function (d, k) { return k !== ev.answer; }).map(function (d) { return d.art; });
    ok(others.indexOf(aw.other.id) !== -1, et + ' the opposite of ' + ans.art + ' is a door');
    if (target.level === 3) {
      var third = others.filter(function (a) { return a !== aw.other.id; })[0];
      ok(!!third && oppositeOf(third) && oppositeOf(third).pair !== aw.pair, et + ' third door comes from another pair');
    }
    var sayEn = target.name + ', find ' + aw.me.enFind + '!', sayEs = target.name + ', ¡busca ' + aw.me.esFind + '!';
    ok(ev.say[0].text === (lang === 'es' ? sayEs : sayEn), et + ' opposites say "' + ev.say[0].text + '"');
    if (lang === 'both') {
      ok(ev.say[1].text === '¡Busca ' + aw.me.esFind + '!', et + ' opposites Spanish echo "' + ev.say[1].text + '"');
      ok(ev.banner.sub.indexOf(aw.me.es.toUpperCase()) !== -1, et + ' opposites sub "' + ev.banner.sub + '"');
    }
    ok(ev.banner.main.indexOf((lang === 'es' ? aw.me.es : aw.me.en).toUpperCase()) !== -1, et + ' opposites banner "' + ev.banner.main + '"');
  }
  // the spoken sentence and the banner must mention the right answer
  var said = ev.say[0].text;
  if (ans.kind === 'count') { ok(new RegExp('\\b' + ans.n + ' ').test(said) || /\bun[a]? /.test(said), et + ' say has count "' + said + '"'); }
  if (ans.kind === 'text') { ok(new RegExp(' ' + ans.text + '!$').test(said), et + ' say has answer "' + said + '"'); }
}

function between(x, lo, hi) { return x >= lo && x <= hi; }
function oppositeOf(art) {
  for (var i = 0; i < Content.OPPOSITES.length; i++) {
    var pr = Content.OPPOSITES[i];
    if (pr[0].id === art) { return { me: pr[0], other: pr[1], pair: i }; }
    if (pr[1].id === art) { return { me: pr[1], other: pr[0], pair: i }; }
  }
  return null;
}

// ---------- content checks ----------
ok(deepEq(Content.LESSONS.map(function (l) { return l.id; }), ALL_LESSON_IDS), 'LESSONS ids');
Content.LESSONS.forEach(function (l) { ok(l.title.en && l.title.es && l.icon, 'lesson ' + l.id + ' fields'); });
ok(deepEq(Content.ENVS.map(function (e) { return e.id; }),
          ['school', 'playground', 'house', 'space', 'jungle', 'sea', 'candy', 'castle', 'snow', 'pirate', 'spooky']), 'ENVS ids');
Content.ENVS.forEach(function (e) { ok(e.title.en && e.title.es, 'env ' + e.id + ' titles'); });
ok(deepEq(Content.LEVELS.map(function (l) { return l.id; }), [1, 2, 3]) && Content.LEVELS[0].title.es === 'Fácil', 'LEVELS');
ok(deepEq(Content.LANGS, [{ id: 'en', title: 'English' }, { id: 'es', title: 'Español' }, { id: 'both', title: 'Both' }]), 'LANGS');
['ANIMALS', 'COLORS', 'FRUITS'].forEach(function (k) {
  ok(Content[k].length >= 8, k + ' has at least 8 items');
  Content[k].forEach(function (it) { ok(it.en && it.es, k + ' ' + it.id + ' names'); });
});
Content.ANIMALS.concat(Content.FRUITS).forEach(function (it) { ok(!!it.emoji, it.id + ' emoji'); });

// ---------- word lists: animals, fruits, vehicles and the words of each place ----------
// One emoji = ONE code point that is an emoji by default: no variation selector, no joined sequence, no flag.
var ONE_EMOJI = /^\p{Emoji_Presentation}$/u;
function checkWordList(name, list, min) {
  ok(Array.isArray(list) && list.length >= min, name + ' has at least ' + min + ' words');
  if (!Array.isArray(list)) { return; }
  var ids = {}, emoji = {}, en = {}, es = {};
  list.forEach(function (it) {
    var at = name + ' ' + it.id;
    ok(typeof it.id === 'string' && /^[a-z]+$/.test(it.id) && !ids[it.id], at + ' id is unique');
    ok(typeof it.emoji === 'string' && ONE_EMOJI.test(it.emoji), at + ' emoji is one plain emoji "' + it.emoji + '"');
    ok(!emoji[it.emoji], at + ' emoji used twice in the list');
    ok(typeof it.en === 'string' && /^[A-Za-z]+( [a-z]+)?$/.test(it.en) && !en[it.en], at + ' en "' + it.en + '"');
    ok(typeof it.es === 'string' && /^[a-záéíóúüñ]+( [a-záéíóúüñ]+)*$/.test(it.es) && !es[it.es], at + ' es "' + it.es + '"');
    ok(['el', 'la', 'los', 'las'].indexOf(it.art) !== -1, at + ' article');
    ok(it.en.length <= 12 && it.es.length <= 15, at + ' short enough for a door sign');
    ids[it.id] = emoji[it.emoji] = en[it.en] = es[it.es] = true;
  });
}
checkWordList('ANIMALS', Content.ANIMALS, 20);
checkWordList('FRUITS', Content.FRUITS, 14);
checkWordList('VEHICLES', Content.VEHICLES, 8);
ok(deepEq(Object.keys(Content.PLACE_WORDS).sort(), Content.ENVS.map(function (e) { return e.id; }).sort()),
   'PLACE_WORDS has a set for every environment and nothing else');
Content.ENVS.forEach(function (e) { checkWordList('PLACE_WORDS.' + e.id, Content.PLACE_WORDS[e.id], 6); });
ok(Content.COLORS.length === Content.COLORS.map(function (c) { return c.color.toLowerCase(); })
   .filter(function (c, i, a) { return a.indexOf(c) === i; }).length, 'COLORS are all different');
Content.COLORS.forEach(function (c) { ok(/^#[0-9A-Fa-f]{6}$/.test(c.color) && c.esF, 'color ' + c.id + ' fields'); });
ok(Content.COUNT_ITEMS.every(function (c) { return Content.FRUITS.some(function (f) { return f.id === c.id; }); }), 'count items are fruits');
ok(deepEq(Content.SHAPES.map(function (x) { return x.id; }), SHAPES), 'SHAPES are the six drawable shapes');
ok(Content.MOVES.jump.es.solo === '¡Salta!' && Content.MOVES.duck.es.solo === '¡Agáchate!' &&
   Content.MOVES.left.es.solo === '¡A la izquierda!' && Content.MOVES.right.es.solo === '¡A la derecha!', 'Spanish move words');

// ---------- default settings ----------
var d = Recipe.defaultSettings();
ok(d.lang === 'en', 'default run language is English');
ok(d.env === 'school' && d.minutes === 2 && deepEq(d.moves, ['jump', 'duck', 'dodge']) && Number.isInteger(d.seed), 'default settings basics');
ok(deepEq(d.players.map(function (p) { return [p.id, p.name, p.kind, p.mode, p.lang, p.level, p.lessons]; }), [
  ['p1', 'Aisha', 'kid', 'play', undefined, 2, ['letters', 'animals']],
  ['p2', 'Zayn', 'kid', 'play', undefined, 1, ['numbers']],
  ['p3', 'Grandpa', 'grownup', 'funny', undefined, 3, ['animals']]]), 'default players (no language of their own)');
ok(Recipe.defaultSettings() !== d && deepEq(Recipe.defaultSettings(), d), 'defaultSettings returns a fresh equal object');

// ---------- every mix x every seed ----------
var realRandom = Math.random;
Math.random = function () { throw new Error('Math.random used inside build'); };
MIXES.forEach(function (m) {
  var prevJson = null;
  SEEDS.forEach(function (seed) {
    var st = JSON.parse(JSON.stringify(m.settings));
    st.seed = seed;
    var frozen = JSON.stringify(st);
    var tag = '[' + m.name + ' #' + seed + ']';
    var r;
    try { r = Recipe.build(st); } catch (e) { ok(false, tag + ' build threw: ' + e.message); return; }
    ok(JSON.stringify(st) === frozen, tag + ' build must not change settings');
    checkRecipe(tag, st, r);
    ok(deepEq(Recipe.build(JSON.parse(frozen)), r), tag + ' same seed -> deep-equal recipe');
    ok(deepEq(JSON.parse(JSON.stringify(r)), r), tag + ' recipe survives JSON');
    var json = JSON.stringify(r.events);
    ok(json !== prevJson, tag + ' different seed -> different recipe');
    prevJson = json;
  });
});
Math.random = realRandom;

// ---------- named examples from the contract ----------
(function () {
  var seen = {};
  SEEDS.forEach(function (seed) {
    var st = Recipe.defaultSettings(); st.seed = seed; st.lang = 'both';   // this check covers the wording in both languages
    Recipe.build(st).events.forEach(function (ev) {
      ev.say.forEach(function (sy) { seen[sy.text] = true; });
      seen['MAIN ' + ev.banner.main] = true;
    });
  });
  ['Pip says, Aisha, jump!', 'Pip says, everybody jump!', '¡Salta!', 'Pip says, Grandpa, jump!',
   'MAIN AISHA, JUMP!', 'MAIN EVERYBODY JUMP!', 'MAIN ZAYN: 3 APPLES!', 'Zayn, run to the door with 3 apples!']
    .forEach(function (text) { ok(seen[text], 'expected to see "' + text + '" in default runs'); });
  var en3 = S([P('p1', 'Omar', { level: 3 })], { minutes: 3 });
  var seenEn = {};
  SEEDS.forEach(function (seed) {
    en3.seed = seed;
    Recipe.build(en3).events.forEach(function (ev) { if (ev.trick) { seenEn[ev.say[0].text] = true; seenEn['MAIN ' + ev.banner.main] = true; } });
  });
  ['Jump!', 'Duck!', 'Go left!', 'Go right!', 'MAIN JUMP!']
    .forEach(function (text) { ok(seenEn[text], 'expected trick call "' + text + '" in English level-3 runs'); });
  var es = S([P('p1', 'Zayn', { level: 1, lessons: ['numbers'] })], { minutes: 3, lang: 'es' });
  var seenEs = {};
  SEEDS.forEach(function (seed) {
    es.seed = seed;
    Recipe.build(es).events.forEach(function (ev) { seenEs[ev.say[0].text] = true; seenEs['MAIN ' + ev.banner.main] = true; });
  });
  ['Pip dice: ¡todos a saltar!', 'Pip dice: ¡Zayn, salta!', 'Zayn, ¡corre a la puerta con 3 manzanas!',
   'MAIN ¡TODOS A SALTAR!', 'MAIN ZAYN: ¡3 MANZANAS!']
    .forEach(function (text) { ok(seenEs[text], 'expected to see "' + text + '" in Spanish runs'); });
})();

// ---------- place words and vehicles ----------
(function () {
  var seenVehicle = {}, anyVehicle = 0;
  Content.ENVS.forEach(function (env) {
    var set = Content.PLACE_WORDS[env.id];
    var seenWord = {};
    ['en', 'es', 'both'].forEach(function (lang) {
      [1, 2, 3].forEach(function (level) {
        SEEDS.slice(0, 8).forEach(function (seed) {
          var st = S([P('p1', 'Kid A', { level: level, lessons: ['places'] }), P('p2', 'Kid B', { level: level, lessons: ['vehicles'] })],
                     { env: env.id, lang: lang, minutes: 3, seed: seed });
          var r = Recipe.build(st);
          var tag = '[places ' + env.id + ' ' + lang + ' L' + level + ' #' + seed + ']';
          ok(deepEq(Recipe.build(JSON.parse(JSON.stringify(st))), r), tag + ' same seed -> same recipe');
          ok(r.env === env.id, tag + ' env');
          r.events.forEach(function (ev) {
            if (ev.type !== 'question') { return; }
            ok(ev.lesson === (ev.target === 'p1' ? 'places' : 'vehicles'), tag + ' lesson ' + ev.lesson + ' for ' + ev.target);
            ok(ev.doors.length === (level === 1 ? 2 : 3), tag + ' door count');
            var list = ev.lesson === 'places' ? set : Content.VEHICLES;
            ev.doors.forEach(function (d) {
              var item = list.filter(function (x) { return x.emoji === d.emoji; })[0];
              ok(d.kind === 'emoji' && !!item, tag + ' door ' + d.emoji + ' is not a word of ' + (ev.lesson === 'places' ? env.id : 'vehicles'));
              if (!item) { return; }
              ok(d.label === (lang === 'es' ? item.es : (lang === 'both' ? item.en + ' \u00B7 ' + item.es : item.en)), tag + ' label ' + d.label);
            });
            var ans = list.filter(function (x) { return x.emoji === ev.doors[ev.answer].emoji; })[0];
            if (!ans) { return; }
            if (ev.lesson === 'places') { seenWord[ans.id] = true; } else { seenVehicle[ans.id] = true; anyVehicle++; }
            // the sentence and the banner name the answer, in the run language
            var said = ev.say[0].text, main = ev.banner.main;
            if (lang === 'es') {
              ok(said.indexOf(ans.es + '!') !== -1 && main.indexOf(ans.es.toUpperCase() + '!') !== -1, tag + ' es wording "' + said + '" / "' + main + '"');
            } else {
              ok(said === (ev.target === 'p1' ? 'Kid A' : 'Kid B') + ', run to the ' + ans.en + '!', tag + ' en say "' + said + '"');
              ok(main.indexOf(ans.en.toUpperCase() + '!') !== -1, tag + ' en main "' + main + '"');
            }
            if (lang === 'both') { ok(ev.say[1].text.indexOf(ans.es + '!') !== -1 && ev.banner.sub.indexOf(ans.es.toUpperCase()) !== -1, tag + ' both: Spanish echo'); }
          });
        });
      });
    });
    ok(Object.keys(seenWord).length === set.length, 'every ' + env.id + ' word is asked at some point (' + Object.keys(seenWord).length + ' of ' + set.length + ')');
  });
  ok(anyVehicle > 0 && Object.keys(seenVehicle).length === Content.VEHICLES.length, 'vehicles questions appear, every vehicle is asked');
  // an unknown place plays as the first one, with that place's words
  var odd = Recipe.build(S([P('p1', 'Kid A', { lessons: ['places'] })], { env: 'nowhere', minutes: 3 }));
  var first = Content.PLACE_WORDS[Content.ENVS[0].id];
  ok(odd.env === Content.ENVS[0].id && odd.events.some(function (ev) { return ev.type === 'question'; }) &&
     odd.events.every(function (ev) {
       return ev.type !== 'question' || ev.doors.every(function (d) { return first.some(function (x) { return x.emoji === d.emoji; }); });
     }), 'unknown env: place words of the first environment');
  // old seeds with only the old lessons still give valid recipes, and never a new lesson
  SEEDS.forEach(function (seed) {
    Content.ENVS.slice(0, 4).forEach(function (env, k) {
      var st = S([P('p1', 'Kid A', { level: 1 + (k % 3), lessons: OLD_LESSON_IDS.slice() }), P('p2', 'Kid B', { lessons: ['animals', 'fruits', 'colors'] })],
                 { env: env.id, seed: seed, lang: ['en', 'es', 'both'][k % 3] });
      var r = Recipe.build(st);
      checkRecipe('[old lessons ' + env.id + ' #' + seed + ']', st, r);
      ok(r.events.every(function (ev) { return ev.type !== 'question' || OLD_LESSON_IDS.indexOf(ev.lesson) !== -1; }), 'old lessons only #' + seed);
    });
  });
})();

// ---------- actions, body parts, opposites ----------
ok(deepEq(Content.MOVE_SETTINGS.map(function (m) { return m.id; }), ['jump', 'duck', 'dodge', 'actions']), 'MOVE_SETTINGS ids');
Content.MOVE_SETTINGS.forEach(function (m) { ok(m.title.en && m.title.es, 'move group ' + m.id + ' titles'); });
ok(Content.ACTIONS_OFF === 'no-actions' && deepEq(Content.ACTIONS, ACTIONS_BY_LEVEL) && deepEq(Content.HOLD_MS, HOLD_BY_LEVEL), 'action lists by level');
ACTION_IDS.concat(['touch']).forEach(function (id) {
  var w = Content.MOVES[id];
  ok(w && ['en', 'es'].every(function (l) { return w[l].one && w[l].all && w[l].solo; }), 'MOVES.' + id + ' has one / all / solo in en and es');
  if (!w) { return; }
  ok(/^¡.*!$/.test(w.es.all) && /^¡[A-ZÁÉÍÓÚ].*!$/.test(w.es.solo) && !/[¡!]/.test(w.es.one), 'MOVES.' + id + ' Spanish marks');
  ok(/!$/.test(w.en.one) && /^everybody .*!$/.test(w.en.all) && /^[A-Z].*!$/.test(w.en.solo), 'MOVES.' + id + ' English forms');
});
ok(deepEq(Content.BODY_PARTS.map(function (x) { return x.id; }), PART_IDS), 'BODY_PARTS ids');
Content.BODY_PARTS.forEach(function (x) { ok(/^[a-z]+$/.test(x.en) && /^(el|la|los|las) [a-záéíóúñ]+$/.test(x.es), 'body part ' + x.id + ' words'); });
ok(deepEq([].concat.apply([], Content.OPPOSITES).map(function (x) { return x.id; }), ART_IDS), 'OPPOSITES are the nine agreed pairs, in order');
[].concat.apply([], Content.OPPOSITES).forEach(function (x) {
  ok(x.en === x.id && /^[a-záéíóúñ]+$/.test(x.es) && x.enFind && x.esFind && x.en.length <= 12 && x.es.length <= 15, 'opposite ' + x.id + ' words');
});
ok(deepEq([].concat.apply([], Content.OPPOSITES).map(function (x) { return x.es; }),
  ['grande', 'pequeño', 'arriba', 'abajo', 'abierto', 'cerrado', 'lleno', 'vacío', 'feliz', 'triste', 'día', 'noche',
   'caliente', 'frío', 'rápido', 'lento', 'largo', 'corto']), 'opposites in Spanish');

(function () {
  var shareOf = function (lv) { return tally.actions[lv] / (tally.actions[lv] + tally.plain[lv]); };
  var s1 = shareOf(1), s2 = shareOf(2), s3 = shareOf(3);
  console.log('actions among plain move call-outs: L1 ' + (s1 * 100).toFixed(1) + '% / L2 ' + (s2 * 100).toFixed(1) + '% / L3 ' + (s3 * 100).toFixed(1) + '%');
  ok(between(s1, 0.08, 0.22), 'level 1 has a few actions: ' + s1.toFixed(3));
  ok(between(s2, 0.25, 0.35), 'level 2 has 25-35% actions: ' + s2.toFixed(3));
  ok(between(s3, 0.25, 0.42), 'level 3 has about a third actions: ' + s3.toFixed(3));
  ok(s1 < s2, 'fewer actions at level 1 than at level 2');
  ACTION_IDS.forEach(function (id) { ok(tally.moves[id] > 0, 'action ' + id + ' appears'); });
  PART_IDS.forEach(function (id) { ok(tally.parts[id] > 0, 'body part ' + id + ' is asked'); });
  ART_IDS.forEach(function (id) { ok(tally.arts[id] > 0, 'opposite ' + id + ' is asked'); });
  ok(tally.actionTricks > 0, 'actions can be trick calls, like any move');
  ok(tally.touchAll > 0, 'everybody is asked to touch a part when somebody has the body lesson');

  // wording, per language, over many seeds
  function sayings(settings) {
    var seen = {};
    SEEDS.forEach(function (seed) {
      settings.seed = seed;
      Recipe.build(settings).events.forEach(function (ev) {
        ev.say.forEach(function (sy) { seen[sy.text] = true; });
        seen['MAIN ' + ev.banner.main] = true;
        if (ev.banner.sub) { seen['SUB ' + ev.banner.sub] = true; }
        (ev.doors || []).forEach(function (d) { if (d.kind === 'art') { seen['DOOR ' + d.label] = true; } });
      });
    });
    return seen;
  }
  function kids(lang) {
    return S([P('p1', 'Ana', { level: 3, lessons: ['body', 'opposites'] }), P('p2', 'Ben', { level: 3, lessons: ['body', 'opposites'] }),
              P('p3', 'Cleo', { level: 3, lessons: [] })], { minutes: 3, lang: lang });
  }
  var en = sayings(kids('en')), es = sayings(kids('es')), both = sayings(kids('both'));
  ['Pip says, everybody clap your hands!', 'Pip says, Cleo, clap your hands!', 'Clap your hands!', 'MAIN EVERYBODY CLAP!', 'MAIN CLEO, CLAP!', 'MAIN CLAP!',
   'Pip says, everybody spin around!', 'Pip says, Cleo, spin around!', 'MAIN EVERYBODY SPIN!',
   'Pip says, everybody stomp like a giant!', 'Pip says, Cleo, stomp like a giant!', 'MAIN EVERYBODY STOMP!', 'MAIN CLEO, STOMP!',
   'Pip says, everybody star jump!', 'MAIN CLEO, STAR JUMP!', 'Pip says, everybody freeze!', 'MAIN CLEO, FREEZE!', 'Freeze!',
   'Pip says, everybody tiptoe quietly!', 'Pip says, Cleo, tiptoe quietly!', 'MAIN EVERYBODY TIPTOE!',
   'Pip says, Ana, touch your head!', 'Pip says, everybody touch your toes!', 'MAIN ANA, TOUCH YOUR SHOULDERS!', 'MAIN EVERYBODY TOUCH YOUR TUMMY!', 'Touch your knees!',
   'Ana, find the big one!', 'Ben, find up!', 'Ana, find the night!', 'MAIN ANA: FIND THE BIG ONE!', 'DOOR big', 'DOOR small', 'DOOR empty']
    .forEach(function (text) { ok(en[text], 'expected to see "' + text + '" in English runs'); });
  ['Pip dice: ¡todos a aplaudir!', 'Pip dice: ¡Cleo, aplaude!', '¡Aplaude!', 'MAIN ¡TODOS A APLAUDIR!', 'MAIN ¡CLEO, APLAUDE!',
   'Pip dice: ¡todos a dar una vuelta!', 'Pip dice: ¡Cleo, da una vuelta!',
   'Pip dice: ¡todos a pisar fuerte como gigantes!', 'Pip dice: ¡Cleo, pisa fuerte como un gigante!', 'MAIN ¡TODOS A PISAR FUERTE!', 'MAIN ¡CLEO, PISA FUERTE!',
   'Pip dice: ¡todos, salto de estrella!', 'Pip dice: ¡Cleo, salto de estrella!', 'Pip dice: ¡todos congelados!', 'Pip dice: ¡Cleo, congélate!', '¡Congélate!',
   'Pip dice: ¡todos de puntitas, sin hacer ruido!', 'Pip dice: ¡Cleo, camina de puntitas, sin hacer ruido!', 'MAIN ¡TODOS DE PUNTITAS!', 'MAIN ¡CLEO, DE PUNTITAS!',
   'Pip dice: ¡Ana, tócate la cabeza!', 'Pip dice: ¡todos a tocarse los pies!', 'MAIN ¡BEN, TÓCATE LAS OREJAS!', 'MAIN ¡TODOS A TOCARSE LA PANZA!', '¡Tócate las rodillas!',
   'Ana, ¡busca el grande!', 'Ben, ¡busca arriba!', 'Ana, ¡busca la noche!', 'MAIN ANA: ¡EL GRANDE!', 'DOOR grande', 'DOOR pequeño', 'DOOR vacío']
    .forEach(function (text) { ok(es[text], 'expected to see "' + text + '" in Spanish runs'); });
  ['Pip says, everybody clap your hands!', '¡Todos a aplaudir!', 'SUB ¡TODOS A APLAUDIR!', 'SUB ¡APLAUDE!', '¡Pisa fuerte como un gigante!', 'SUB ¡PISA FUERTE!',
   '¡Tócate los hombros!', 'SUB ¡TÓCATE LOS HOMBROS!', '¡Todos a tocarse la cabeza!', '¡Busca el grande!', 'SUB ¡EL GRANDE!',
   'DOOR big · grande', 'DOOR day · día', 'DOOR cold · frío']
    .forEach(function (text) { ok(both[text], 'expected to see "' + text + '" in both-language runs'); });

  // Actions off and neither new lesson: nothing new at all. Saved settings from before (no word about actions) get actions.
  SEEDS.forEach(function (seed) {
    var off = Recipe.build(S([P('p1', 'Ana'), P('p2', 'Ben', { level: 3 })], { seed: seed, minutes: 3, moves: ['jump', 'duck', 'dodge', 'no-actions'] }));
    ok(off.events.every(function (ev) {
      return !('action' in ev) && !('part' in ev) && !('holdMs' in ev) && (ev.type !== 'move' || BASE_MOVES.indexOf(ev.move) !== -1) &&
             (ev.doors || []).every(function (d) { return d.kind !== 'art'; });
    }), 'actions off #' + seed + ': only the old moves and doors');
  });
  var oldSaved = 0;
  SEEDS.forEach(function (seed) {
    var st = { env: 'school', minutes: 2, moves: ['jump', 'duck', 'dodge'], seed: seed,     // as saved before actions existed
               players: [{ id: 'p1', name: 'Ana', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2, lang: 'en', lessons: ['numbers'] }] };
    oldSaved += Recipe.build(st).events.filter(function (ev) { return ev.action === true; }).length;
  });
  ok(oldSaved >= SEEDS.length, 'settings saved before actions existed get actions (' + oldSaved + ' in ' + SEEDS.length + ' runs)');
  // odd move lists never throw, and never switch actions off by accident
  [undefined, null, 'jump', [], ['actions'], ['no-actions'], ['fly'], [3, null]].forEach(function (mv) {
    var r = null;
    try { r = Recipe.build(S([P('p1', 'Ana')], { moves: mv, minutes: 3 })); } catch (e) { ok(false, 'build threw for moves ' + JSON.stringify(mv) + ': ' + e.message); }
    var hasAction = !!r && r.events.some(function (ev) { return ev.action === true; });
    var hasBase = !!r && r.events.some(function (ev) { return BASE_MOVES.indexOf(ev.move) !== -1; });
    ok(hasBase && hasAction === !(Array.isArray(mv) && mv.indexOf('no-actions') !== -1), 'moves ' + JSON.stringify(mv) + ': base moves stay, actions unless switched off');
  });
  // a baby with the lessons ticked changes nothing for her: she is never asked, and nobody is asked to touch because of her
  SEEDS.forEach(function (seed) {
    var r = Recipe.build(S([P('p1', 'Ana', { lessons: [] }), P('b', 'Cleo', { avatar: 'baby', lessons: ['body', 'opposites'] })], { seed: seed, minutes: 3 }));
    ok(r.events.every(function (ev) { return ev.target !== 'b' && ev.move !== 'touch' && ev.type === 'move'; }), 'baby with lessons #' + seed);
  });
})();

// ---------- avatars ----------
var AVATAR_IDS = ['kid', 'robot', 'hero', 'fairy', 'grandparent', 'giant', 'princess', 'prince', 'doll', 'bear', 'baby'];
ok(deepEq(Content.AVATARS.map(function (a) { return a.id; }), AVATAR_IDS), 'AVATARS ids');
Content.AVATARS.forEach(function (a) { ok(a.title.en && a.title.es, 'avatar ' + a.id + ' titles'); });
ok(Recipe.defaultSettings().players.every(function (p) { return !('avatar' in p); }), 'default players have no avatar');
ok(Recipe.build(Recipe.defaultSettings()).players.every(function (p) { return !('avatar' in p); }), 'default recipe players have no avatar');
AVATAR_IDS.forEach(function (id) {
  var st = S([P('p1', 'Aisha', { avatar: id }), P('p2', 'Zayn')]);
  var r = Recipe.build(st);
  ok(r.players[0].avatar === id, 'avatar ' + id + ' is kept on the recipe player');
  ok(!('avatar' in r.players[1]), 'a player without an avatar stays without one');
  ok(st.players[0].avatar === id, 'settings keep their avatar');
  var plain = S([P('p1', 'Aisha'), P('p2', 'Zayn')]);
  if (id !== 'baby') { ok(deepEq(Recipe.build(plain).events, r.events), 'avatar ' + id + ' does not change the events'); }
  if (id !== 'baby') { ok(r.players[0].mode === 'play' && !('rider' in r.players[0]), 'avatar ' + id + ' leaves the mode alone'); }
});
// a baby rides along: reported like a funny runner (not on camera), never named, never an oops
[1, 2, 3, 7, 11, 23].forEach(function (seed) {
  [1, 2, 3].forEach(function (minutes) {
    var st = S([P('p1', 'Aisha'), P('b', 'Gulalai', { avatar: 'baby', lessons: ['numbers', 'letters'] }), P('g', 'Grandpa', { kind: 'grownup', mode: 'funny' })], { seed: seed, minutes: minutes });
    var r = Recipe.build(st);
    var baby = r.players[1];
    ok(baby.mode === 'funny' && baby.rider === true && baby.avatar === 'baby', 'baby is a rider with mode funny');
    ok(st.players[1].mode === 'play' && !('rider' in st.players[1]), 'settings are not changed');
    ok(r.players[0].mode === 'play' && r.players[2].mode === 'funny' && !r.players[2].rider, 'other players keep their mode');
    ok(r.events.length > 3, 'events are built');
    r.events.forEach(function (ev) {
      ok(ev.target !== 'b', 'baby is never the target');
      ok(ev.funnyOops.indexOf('b') === -1, 'baby never has a funny oops');
      ok(JSON.stringify([ev.banner, ev.say]).indexOf('Gulalai') === -1 && JSON.stringify(ev.banner).indexOf('GULALAI') === -1, 'Pip never says the baby\'s name');
    });
    ok(r.events.some(function (ev) { return ev.target === 'p1'; }) && r.events.some(function (ev) { return ev.target === 'g'; }), 'the others are still called by name');
    ok(r.events.some(function (ev) { return ev.funnyOops.indexOf('g') !== -1; }) || minutes === 1, 'the funny grown-up still goes wrong');
  });
});
(function () {
  var only = Recipe.build(S([P('b', 'Gulalai', { avatar: 'baby' })]));
  ok(only.events.length > 0 && only.events.every(function (ev) { return ev.target === 'all' && ev.type === 'move'; }), 'a baby alone only gets everybody moves');
})();
[null, '', 'dragon', 'KID', 3, {}, ['robot'], 'toString', 'constructor'].forEach(function (bad) {
  var st = S([P('p1', 'Aisha', { avatar: bad })]);
  var r = null;
  try { r = Recipe.build(st); } catch (e) { ok(false, 'build threw for avatar ' + JSON.stringify(bad) + ': ' + e.message); }
  ok(r && r.players[0].avatar === undefined, 'unknown avatar ' + JSON.stringify(bad) + ' is dropped');
  ok(deepEq(st.players[0].avatar, bad), 'unknown avatar is left alone in settings');
});

// ---------- one language per run ----------
['en', 'es', 'both'].forEach(function (lang) {
  SEEDS.forEach(function (seed) {
    var st = Recipe.defaultSettings(); st.seed = seed; st.lang = lang; st.minutes = 3;
    st.players[0].lang = 'es'; st.players[1].lang = 'both'; st.players[2].lang = 'en';   // stale, must be ignored
    var r = Recipe.build(st);
    var want = lang === 'both' ? 'en,es' : lang;
    ok(r.lang === lang, 'run ' + lang + ' #' + seed + ' recipe.lang');
    ok(r.players.every(function (p) { return p.lang === lang; }), 'run ' + lang + ' #' + seed + ' every player carries it');
    ok(r.events.every(function (ev) {
      return ev.say.map(function (sy) { return sy.lang; }).join(',') === want;
    }), 'run ' + lang + ' #' + seed + ' every event speaks ' + want);
    ok(r.events.some(function (ev) { return ev.target === 'all'; }) &&
       r.events.some(function (ev) { return ev.target !== 'all'; }), 'run ' + lang + ' #' + seed + ' has both kinds of target');
  });
});
[undefined, null, '', 'fr', 7, {}].forEach(function (bad) {
  var st = Recipe.defaultSettings(); st.lang = bad;
  var r = null;
  try { r = Recipe.build(st); } catch (e) { ok(false, 'build threw for lang ' + String(bad) + ': ' + e.message); }
  ok(r && r.lang === 'en' && r.events.every(function (ev) { return ev.say.length === 1; }),
     'lang ' + String(bad) + ' falls back to English');
});
(function () {
  var st = Recipe.defaultSettings(); delete st.lang; delete st.players;
  try { ok(Recipe.build(st).lang === 'en', 'no players, no lang -> en'); }
  catch (e) { ok(false, 'build threw with no lang and no players: ' + e.message); }
})();

// ---------- aggregate mix ----------
var allShare = tally.all / tally.events;
var qShare = tally.lessonQuestions / tally.lessonEvents;
var t2 = tally.tricks[2] / tally.trickEligible[2];
var t3 = tally.tricks[3] / tally.trickEligible[3];
var oopsShare = tally.funnyTargetedOops / tally.funnyTargeted;
ok(between(allShare, 0.45, 0.55), 'about half target all: ' + allShare.toFixed(3));
ok(between(qShare, 0.35, 0.45), 'about 40% questions when everyone has lessons: ' + qShare.toFixed(3));
ok(tally.tricks[1] === 0, 'no tricks at level 1');
ok(between(t2, 0.09, 0.21), 'level 2 trick rate ~15%: ' + t2.toFixed(3));
ok(between(t3, 0.18, 0.32), 'level 3 trick rate ~25%: ' + t3.toFixed(3));
ok(between(oopsShare, 0.42, 0.58), 'funny target oops about half: ' + oopsShare.toFixed(3));
ok(tally.countDoors > 0 && tally.numeralQs > 0, 'numbers mix count doors and numerals');
['jump', 'duck', 'left', 'right'].forEach(function (mv) { ok(tally.moves[mv] > 0, 'move ' + mv + ' appears'); });
['animals', 'fruits', 'vehicles', 'places'].forEach(function (l) { ok(tally.byLesson[l] > 0, 'lesson ' + l + ' is asked in the mixes'); });

// ---------- banned syntax in the shipped sources ----------
['content.js', 'recipe.js'].forEach(function (file) {
  var src = fs.readFileSync(path.join(__dirname, '..', 'shared', file), 'utf8');
  var banned = [
    ['optional chaining', /\?\./], ['nullish', /\?\?/], ['spread or rest', /\.\.\./],
    ['flat/flatMap', /\.flat(Map)?\s*\(/], ['Object.fromEntries', /fromEntries/], ['replaceAll', /replaceAll/],
    ['structuredClone', /structuredClone/], ['private field', /[\s.]#[A-Za-z_]\w*\s*[=(;]/],
    ['ES module', /^\s*(import|export)\s/m], ['Math.random', /Math\.random/]
  ];
  banned.forEach(function (bn) { ok(!bn[1].test(src), file + ' contains banned ' + bn[0]); });
  ok(/if \(typeof module !== 'undefined'\) \{ module\.exports = \w+; \}/.test(src), file + ' ends with the module guard');
});

// ---------- report ----------
console.log('mixes: ' + MIXES.length + ', seeds: ' + SEEDS.length + ', recipes: ' + (MIXES.length * SEEDS.length) +
            ', events: ' + tally.events);
console.log('target all ' + (allShare * 100).toFixed(1) + '%, questions ' + (qShare * 100).toFixed(1) +
            '%, tricks L2 ' + (t2 * 100).toFixed(1) + '% / L3 ' + (t3 * 100).toFixed(1) +
            '%, funny oops ' + (oopsShare * 100).toFixed(1) + '%');
if (failures.length) {
  console.error('FAILED ' + failures.length + ' of ' + checks + ' checks');
  failures.filter(Boolean).forEach(function (f) { console.error('  - ' + f); });
  process.exit(1);
}
console.log('OK ' + checks + ' checks passed');
