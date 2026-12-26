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
  return 'bad';
}

var tally = { events: 0, all: 0, questions: 0, lessonEvents: 0, lessonQuestions: 0,
              trickEligible: { 1: 0, 2: 0, 3: 0 }, tricks: { 1: 0, 2: 0, 3: 0 },
              funnyTargeted: 0, funnyTargetedOops: 0, countDoors: 0, numeralQs: 0, moves: {}, byLesson: {} };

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
    var c = JSON.parse(JSON.stringify(p)); c.lang = lang; return c;
  })), tag + ' players copied, each carrying the run language');
  ok(Array.isArray(r.events) && r.events.length >= 3, tag + ' has events');

  var allowedMoves = [];
  if (settings.moves.indexOf('jump') !== -1) { allowedMoves.push('jump'); }
  if (settings.moves.indexOf('duck') !== -1) { allowedMoves.push('duck'); }
  if (settings.moves.indexOf('dodge') !== -1) { allowedMoves.push('left', 'right'); }

  var perPlayer = {};
  ids.forEach(function (id) { perPlayer[id] = 0; });
  var everyoneHasLessons = players.every(function (p) { return p.lessons.length > 0; });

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
      ok(allowedMoves.indexOf(ev.move) !== -1, et + ' move ' + ev.move + ' enabled');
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
      ok(/(run to|¡corre a)/.test(first), et + ' question sentence "' + first + '"');
    }
  });

  // fair rotation through individual players
  var counts = ids.map(function (id) { return perPlayer[id]; });
  ok(Math.max.apply(null, counts) - Math.min.apply(null, counts) <= 1, tag + ' rotation ' + counts.join('/'));
  players.forEach(function (p) {
    if (!p.lessons.length) {
      ok(r.events.every(function (ev) { return ev.target !== p.id || ev.type === 'move'; }), tag + ' no-lesson player got a question');
    }
  });
}

function checkDoors(et, ev, target, lang, env) {
  var want = target.level === 1 ? 2 : 3;
  ok(LESSON_IDS.indexOf(ev.lesson) !== -1, et + ' lesson id');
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
    } else if (ev.lesson === 'shapes') {
      ok(d.kind === 'shape' && SHAPES.indexOf(d.shape) !== -1 && /^#[0-9A-Fa-f]{6}$/.test(d.color), et + ' shape door');
    } else {
      ok(d.kind === 'color' && /^#[0-9A-Fa-f]{6}$/.test(d.color), et + ' color door');
    }
  });
  if (ev.lesson === 'numbers' && ans.kind === 'text') { tally.numeralQs++; }
  // the spoken sentence and the banner must mention the right answer
  var said = ev.say[0].text;
  if (ans.kind === 'count') { ok(new RegExp('\\b' + ans.n + ' ').test(said) || /\bun[a]? /.test(said), et + ' say has count "' + said + '"'); }
  if (ans.kind === 'text') { ok(new RegExp(' ' + ans.text + '!$').test(said), et + ' say has answer "' + said + '"'); }
}

// ---------- content checks ----------
ok(deepEq(Content.LESSONS.map(function (l) { return l.id; }), LESSON_IDS), 'LESSONS ids');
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
function between(x, lo, hi) { return x >= lo && x <= hi; }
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
