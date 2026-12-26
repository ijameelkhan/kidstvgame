/* RunPlay prototype: turns Settings into a Recipe (see CONTRACT.md).
   Classic script: defines the global RunPlayRecipe; also loads in Node. */
var RunPlayRecipe = (function () {
  'use strict';

  var C = (typeof module !== 'undefined' && typeof require === 'function')
    ? require('./content.js')
    : window.RunPlayContent;

  var FIRST_T = 4000;
  var MIN_GAP = 1500;
  var END_MARGIN = 3000;
  var LEAD = { 1: 5500, 2: 4500, 3: 3800 };
  var TRICK_RATE = { 1: 0, 2: 0.15, 3: 0.25 };
  var MAX_MAIN = 34;
  var SHORT_NAME = 12;
  var ALL_SHARE = 0.5;        // share of events addressed to everybody
  var QUESTION_SHARE = 0.8;   // of individual events; 0.5 * 0.8 = 40% questions overall
  var TOUCH_ALL_SHARE = 0.25; // of 'everybody' call-outs, when somebody in the run has the body lesson

  // ---------- seeded random ----------
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randInt(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
  function shuffle(rng, arr) {
    var out = arr.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  // ---------- small helpers ----------
  function levelOf(p) { return (p.level === 1 || p.level === 3) ? p.level : 2; }
  function isLang(l) { return l === 'en' || l === 'es' || l === 'both'; }
  function nameOf(p) {
    var n = String(p.name == null ? '' : p.name).replace(/\s+/g, ' ').trim();
    return n || String(p.id);
  }
  function shortName(name) {
    if (name.length <= SHORT_NAME) { return name; }
    var first = name.split(' ')[0];
    return first.length <= SHORT_NAME ? first : first.slice(0, SHORT_NAME);
  }
  function upper(s) { return String(s).toUpperCase(); }
  function fit(candidates) {
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].length <= MAX_MAIN) { return candidates[i]; }
    }
    return candidates[candidates.length - 1].slice(0, MAX_MAIN);
  }
  function capEs(s) {            // capitalise the first letter after the opening mark
    return s.charAt(0) === '¡' ? '¡' + s.charAt(1).toUpperCase() + s.slice(2)
                               : s.charAt(0).toUpperCase() + s.slice(1);
  }
  function esTo(item) {          // "al gato", "a la vaca", "a las uvas"
    return item.art === 'el' ? 'al ' + item.es : 'a ' + item.art + ' ' + item.es;
  }
  function playPlayers(players) {
    return players.filter(function (p) { return p.mode !== 'funny'; });
  }
  function groupLevel(players) { // lowest level among play players, 2 if none
    var play = playPlayers(players);
    if (!play.length) { return 2; }
    var lv = 3;
    play.forEach(function (p) { lv = Math.min(lv, levelOf(p)); });
    return lv;
  }
  /* One language for the whole run: settings.lang. Old saved settings have no run language but may
     carry a language per player; then the run uses what an 'everybody' call-out used to get
     (Spanish if every play player was Spanish, both if any was both, else English).
     Nothing usable at all -> 'en'. Never throws. */
  function runLang(settings, players) {
    if (isLang(settings.lang)) { return settings.lang; }
    var group = playPlayers(players);
    if (!group.length) { group = players; }
    group = group.filter(function (p) { return isLang(p.lang); });
    if (!group.length) { return 'en'; }
    var allEs = true, anyBoth = false;
    group.forEach(function (p) {
      if (p.lang !== 'es') { allEs = false; }
      if (p.lang === 'both') { anyBoth = true; }
    });
    if (allEs) { return 'es'; }
    return anyBoth ? 'both' : 'en';
  }
  function topFor(lang) {
    return lang === 'es' ? 'PIP DICE' : (lang === 'both' ? 'PIP SAYS · PIP DICE' : 'PIP SAYS');
  }
  function validLessons(p) {
    var out = [];
    var mine = p.lessons || [];
    C.LESSONS.forEach(function (l) { if (mine.indexOf(l.id) !== -1) { out.push(l.id); } });
    return out;
  }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i]; } }
    return null;
  }

  // ---------- moves ----------
  function pickMove(rng, moves) {
    var mv = pick(rng, moves);
    if (mv === 'dodge') { mv = rng() < 0.5 ? 'left' : 'right'; }
    return mv;
  }
  function isBaseMove(move) { return move === 'jump' || move === 'duck' || move === 'left' || move === 'right'; }
  function isHold(move) { return C.HOLD_MOVES.indexOf(move) !== -1; }
  function pickAnyMove(rng, moves, actions, share) {
    if (actions.length && rng() < share) { return pick(rng, actions); }
    return pickMove(rng, moves);
  }
  /* The body part of a 'touch' call-out: never the part of the touch before it, whoever that was for. */
  function pickPart(rng, lastAnswer) {
    var memo = ':body';
    var part = pick(rng, C.BODY_PARTS);
    for (var tries = 0; tries < 4 && part.id === lastAnswer[memo]; tries++) { part = pick(rng, C.BODY_PARTS); }
    lastAnswer[memo] = part.id;
    return part;
  }
  function moveText(move, target, lang, trick, part) {
    // target: null for 'all', else a player. part: the body part of a 'touch'. Returns { main, sub, say }.
    var w = C.MOVES[move];
    // the wording of one form; banner = true prefers the short banner form when the move has one
    function form(l, key, banner) {
      var src = (banner && w[l].ban) ? w[l].ban : w[l];
      return part ? src[key].split('{part}').join(part[l]) : src[key];
    }
    var en, es, enMain, esMain, esEcho, esSub;
    if (trick) {
      en = form('en', 'solo'); es = form('es', 'solo');
      enMain = upper(form('en', 'solo', true)); esMain = upper(form('es', 'solo', true));
      esEcho = es; esSub = esMain;
    } else if (!target) {
      en = 'Pip says, ' + form('en', 'all');
      es = 'Pip dice: ' + form('es', 'all');
      enMain = upper(form('en', 'all', true)); esMain = upper(form('es', 'all', true));
      esEcho = capEs(form('es', 'all')); esSub = esMain;
    } else {
      var n = nameOf(target), s = shortName(n);
      var enOne = form('en', 'one', true), esOne = form('es', 'one', true);
      en = 'Pip says, ' + n + ', ' + form('en', 'one');
      es = 'Pip dice: ¡' + n + ', ' + form('es', 'one') + '!';
      var enTry = [upper(n + ', ' + enOne), upper(s + ', ' + enOne)];
      var esTry = [upper('¡' + n + ', ' + esOne + '!'), upper('¡' + s + ', ' + esOne + '!')];
      if (w.en.min) { enTry.push(upper(s + ', ' + form('en', 'min'))); }
      if (w.es.min) { esTry.push(upper('¡' + s + ', ' + form('es', 'min') + '!')); }
      enMain = fit(enTry);
      esMain = fit(esTry);
      esEcho = form('es', 'solo'); esSub = upper(form('es', 'solo', true));
    }
    if (lang === 'es') { return { main: esMain, sub: '', say: [{ lang: 'es', text: es }] }; }
    if (lang === 'both') {
      return { main: enMain, sub: esSub,
               say: [{ lang: 'en', text: en }, { lang: 'es', text: esEcho }] };
    }
    return { main: enMain, sub: '', say: [{ lang: 'en', text: en }] };
  }

  // ---------- questions ----------
  function emojiLabel(item, lang) {
    return lang === 'es' ? item.es : (lang === 'both' ? item.en + ' · ' + item.es : item.en);
  }

  /* Each option: { key, door, w } where w holds the wording if it is the answer:
     enSay / esSay complete the sentence after the name; enLong, enShort, esLong, esShort are banner forms. */
  function numberOptions(rng, level) {
    var max = C.NUMBER_MAX[level];
    var opts = [], n;
    if (rng() < 0.5) {
      var item = pick(rng, C.COUNT_ITEMS);
      var top = Math.min(max, C.COUNT_MAX);
      for (n = 1; n <= top; n++) {
        var enN = n + ' ' + (n === 1 ? item.one.en : item.many.en);
        var esN = n === 1 ? item.esOne + ' ' + item.one.es : n + ' ' + item.many.es;
        var esB = n + ' ' + (n === 1 ? item.one.es : item.many.es);
        opts.push({ key: 'c' + n, door: { kind: 'count', n: n, item: item.id }, w: {
          enSay: 'run to the door with ' + enN + '!', esSay: '¡corre a la puerta con ' + esN + '!',
          enLong: enN + '!', enShort: enN + '!', esLong: '¡' + esB + '!', esShort: '¡' + esB + '!'
        } });
      }
    } else {
      for (n = 1; n <= max; n++) {
        opts.push({ key: 't' + n, door: { kind: 'text', text: String(n) }, w: {
          enSay: 'run to the number ' + n + '!', esSay: '¡corre al número ' + n + '!',
          enLong: 'number ' + n + '!', enShort: n + '!', esLong: '¡número ' + n + '!', esShort: '¡' + n + '!'
        } });
      }
    }
    return opts;
  }
  function letterOptions(level) {
    var opts = [];
    for (var i = 0; i < C.LETTER_COUNT[level]; i++) {
      var ch = C.LETTERS.charAt(i);
      opts.push({ key: ch, door: { kind: 'text', text: ch }, w: {
        enSay: 'run to the letter ' + ch + '!', esSay: '¡corre a la letra ' + ch + '!',
        enLong: 'letter ' + ch + '!', enShort: ch + '!', esLong: '¡letra ' + ch + '!', esShort: '¡' + ch + '!'
      } });
    }
    return opts;
  }
  function namedWording(item) {
    return {
      enSay: 'run to the ' + item.en + '!', esSay: '¡corre ' + esTo(item) + '!',
      enLong: 'find the ' + item.en + '!', enShort: item.en + '!',
      esLong: '¡' + item.art + ' ' + item.es + '!', esShort: '¡' + item.es + '!'
    };
  }
  function emojiOptions(list, lang) {
    return list.map(function (item) {
      return { key: item.id, w: namedWording(item),
               door: { kind: 'emoji', emoji: item.emoji, label: emojiLabel(item, lang) } };
    });
  }
  function shapeOptions(rng) {
    var cols = shuffle(rng, C.SHAPE_COLORS);
    return C.SHAPES.map(function (item, i) {
      return { key: item.id, w: namedWording(item),
               door: { kind: 'shape', shape: item.id, color: cols[i % cols.length] } };
    });
  }
  function colorOptions() {
    return C.COLORS.map(function (item) {
      return { key: item.id, door: { kind: 'color', color: item.color }, w: {
        enSay: 'run to the ' + item.en + ' door!', esSay: '¡corre a la puerta ' + item.esF + '!',
        enLong: item.en + ' door!', enShort: item.en + '!',
        esLong: '¡puerta ' + item.esF + '!', esShort: '¡' + item.es + '!'
      } };
    });
  }
  /* The words of one place (C.PLACE_WORDS, by environment id). A place with no usable set of its own
     falls back to the first environment's words, then to the animals, so a question can always be built. */
  function placeWords(env) {
    var sets = C.PLACE_WORDS || {};
    var has = Object.prototype.hasOwnProperty;
    if (has.call(sets, env) && sets[env] && sets[env].length >= 3) { return sets[env]; }
    var first = C.ENVS[0].id;
    if (has.call(sets, first) && sets[first] && sets[first].length >= 3) { return sets[first]; }
    return C.ANIMALS;
  }
  /* Opposites: every word of every pair, each knowing its pair. Doors are { kind: 'art' }. */
  function oppositeOptions(lang) {
    var opts = [];
    C.OPPOSITES.forEach(function (pair, pi) {
      pair.forEach(function (item) {
        opts.push({ key: item.id, pair: pi, sentence: 'find',
                    door: { kind: 'art', art: item.id, label: emojiLabel(item, lang) }, w: {
          enSay: 'find ' + item.enFind + '!', esSay: '¡busca ' + item.esFind + '!',
          enLong: 'find ' + item.enFind + '!', enShort: item.en + '!',
          esLong: '¡' + item.esFind + '!', esShort: '¡' + item.es + '!'
        } });
      });
    });
    return opts;
  }
  function optionsFor(rng, lesson, level, lang, env) {
    if (lesson === 'numbers') { return numberOptions(rng, level); }
    if (lesson === 'letters') { return letterOptions(level); }
    if (lesson === 'animals') { return emojiOptions(C.ANIMALS, lang); }
    if (lesson === 'fruits') { return emojiOptions(C.FRUITS, lang); }
    if (lesson === 'vehicles') { return emojiOptions(C.VEHICLES, lang); }
    if (lesson === 'places') { return emojiOptions(placeWords(env), lang); }
    if (lesson === 'shapes') { return shapeOptions(rng); }
    return colorOptions();
  }

  function buildQuestion(rng, player, lesson, lang, lastAnswer, env) {
    var level = levelOf(player);
    var opposites = lesson === 'opposites';
    var nDoors = level === 1 ? 2 : 3;
    var pool = shuffle(rng, opposites ? oppositeOptions(lang) : optionsFor(rng, lesson, level, lang, env));
    var memo = player.id + ':' + lesson;
    var ai = 0;
    if (pool.length > nDoors && pool[0].key === lastAnswer[memo]) { ai = 1; }  // do not ask the same thing twice in a row
    var answer = pool[ai];
    lastAnswer[memo] = answer.key;
    var chosen = [answer];
    var i;
    if (opposites) {
      // the answer, its opposite and, at level 3, one word of another pair
      for (i = 0; i < pool.length; i++) {
        if (i !== ai && pool[i].pair === answer.pair) { chosen.push(pool[i]); }
      }
      for (i = 0; level === 3 && i < pool.length && chosen.length < 3; i++) {
        if (pool[i].pair !== answer.pair) { chosen.push(pool[i]); }
      }
    } else {
      for (i = 0; i < pool.length && chosen.length < nDoors; i++) {
        if (i !== ai) { chosen.push(pool[i]); }
      }
    }
    chosen = shuffle(rng, chosen);

    var w = answer.w, n = nameOf(player), s = shortName(n);
    var enMain = fit([upper(n + ': ' + w.enLong), upper(n + ': ' + w.enShort),
                      upper(s + ': ' + w.enLong), upper(s + ': ' + w.enShort)]);
    var esMain = fit([upper(n + ': ' + w.esLong), upper(n + ': ' + w.esShort),
                      upper(s + ': ' + w.esLong), upper(s + ': ' + w.esShort)]);
    var enSay = n + ', ' + w.enSay, esSay = n + ', ' + w.esSay;
    var main, sub, say;
    if (lang === 'es') {
      main = esMain; sub = ''; say = [{ lang: 'es', text: esSay }];
    } else if (lang === 'both') {
      main = enMain; sub = fit([upper(w.esLong), upper(w.esShort)]);
      say = [{ lang: 'en', text: enSay }, { lang: 'es', text: capEs(w.esSay) }];
    } else {
      main = enMain; sub = ''; say = [{ lang: 'en', text: enSay }];
    }
    return {
      main: main, sub: sub, say: say,
      doors: chosen.map(function (o) { return o.door; }),
      answer: chosen.indexOf(answer)
    };
  }

  // ---------- build ----------
  function clonePlayer(p) {
    var out = {};
    Object.keys(p).forEach(function (k) { out[k] = Array.isArray(p[k]) ? p[k].slice() : p[k]; });
    return out;
  }

  function build(settings) {
    settings = settings || defaultSettings();
    var seed = (typeof settings.seed === 'number' && isFinite(settings.seed)) ? Math.floor(settings.seed) : 1;
    var rng = mulberry32(seed);
    var minutes = (settings.minutes === 1 || settings.minutes === 3) ? settings.minutes : 2;
    var durationMs = minutes * 60000;
    var envDef = byId(C.ENVS, settings.env) || C.ENVS[0];
    var players = (settings.players || []).slice(0, 3).map(clonePlayer);
    var lang = runLang(settings, players);   // the same for every event of the run
    // the TV still reads player.lang, so every player carries the run language
    players.forEach(function (p) {
      p.lang = lang;
      // avatar is passed through for the TV; anything that is not a known id is dropped (default look)
      if (p.avatar !== undefined && !(typeof p.avatar === 'string' && byId(C.AVATARS || [], p.avatar))) { delete p.avatar; }
      // a baby rides along: not on camera (same mode the camera page checks), never called by name, never an oops
      if (p.avatar === 'baby') { p.mode = 'funny'; p.rider = true; }
    });

    var moves = [];
    var wanted = Array.isArray(settings.moves) ? settings.moves : [];
    // Actions (clap, spin and so on) are on unless the settings say 'no-actions': saved settings list only the
    // groups they had, so a list without a word about actions gets them.
    var actionsOn = wanted.indexOf(C.ACTIONS_OFF) === -1;
    if (wanted.indexOf('jump') !== -1) { moves.push('jump'); }
    if (wanted.indexOf('duck') !== -1) { moves.push('duck'); }
    if (wanted.indexOf('dodge') !== -1) { moves.push('dodge'); }
    if (!moves.length) { moves = ['jump', 'duck', 'dodge']; }

    var funnyIds = players.filter(function (p) { return p.mode === 'funny' && !p.rider; })
                          .map(function (p) { return p.id; });
    var allLevel = groupLevel(players);
    var rotation = shuffle(rng, players).filter(function (p) { return !p.rider; }), rotPos = 0;
    // somebody who is called by name has the body lesson: 'everybody' call-outs may be a touch as well
    var bodyAll = rotation.some(function (p) { return validLessons(p).indexOf('body') !== -1; });
    var lessonOrder = {}, lessonPos = {}, lastAnswer = {};
    players.forEach(function (p) {
      lessonOrder[p.id] = shuffle(rng, validLessons(p));
      lessonPos[p.id] = 0;
    });

    var events = [];
    var t = FIRST_T;
    var streak = 0, lastToAll = null, lastMove = '';
    var variety = moves.length > 1 || moves[0] === 'dodge';
    while (players.length) {
      var toAll = rng() < ALL_SHARE;
      // no more than two 'all' or two by-name call-outs in a row
      if (streak >= 2 && toAll === lastToAll) { toAll = !toAll; }
      var who = toAll ? null : rotation[rotPos % rotation.length];
      var level = who ? levelOf(who) : allLevel;
      var hitT = t + LEAD[level];
      if (hitT > durationMs - END_MARGIN) { break; }
      if (who) { rotPos++; }
      streak = (toAll === lastToAll) ? streak + 1 : 1;
      lastToAll = toAll;

      var ev = { t: t, hitT: hitT, type: 'move', target: who ? who.id : 'all',
                 banner: null, say: null, funnyOops: [], trick: false };
      var order = who ? lessonOrder[who.id] : [];
      var lesson = '';
      if (who && order.length && rng() < QUESTION_SHARE) {
        lesson = order[lessonPos[who.id] % order.length];
        lessonPos[who.id]++;
      }
      if (lesson && lesson !== 'body') {
        var q = buildQuestion(rng, who, lesson, lang, lastAnswer, envDef.id);
        ev.type = 'question';
        ev.banner = { top: topFor(lang), main: q.main, sub: q.sub };
        ev.say = q.say;
        ev.lesson = lesson;
        ev.doors = q.doors;
        ev.answer = q.answer;
      } else {
        var mv, part = null;
        if (lesson === 'body' || (!who && bodyAll && rng() < TOUCH_ALL_SHARE)) {
          // the body lesson is a move, not a door: "touch your knees!"
          mv = 'touch';
          part = pickPart(rng, lastAnswer);
        } else {
          var acts = actionsOn ? C.ACTIONS[level] : [];
          var share = C.ACTION_SHARE[level];
          mv = pickAnyMove(rng, moves, acts, share);
          for (var tries = 0; tries < 4 && (variety || acts.length) &&
               (mv === lastMove || (isHold(mv) && isHold(lastMove))); tries++) {
            mv = pickAnyMove(rng, moves, acts, share);
          }
          // never two holds (freeze / tiptoe) one after the other, and a hold must end before the run does
          if (isHold(mv) && (isHold(lastMove) || hitT + C.HOLD_MS[level] > durationMs - END_MARGIN)) {
            mv = lastMove === 'clap' ? 'stomp' : 'clap';
          }
        }
        lastMove = mv;
        // never open the run with a trick call
        var trick = rng() < TRICK_RATE[level] && events.length > 0;
        var m = moveText(mv, who, lang, trick, part);
        ev.banner = { top: trick ? '' : topFor(lang), main: m.main, sub: m.sub };
        ev.say = m.say;
        ev.move = mv;
        ev.trick = trick;
        if (C.MOVES[mv] && !isBaseMove(mv)) { ev.action = true; }
        if (part) { ev.part = part.id; }
        if (isHold(mv)) { ev.holdMs = C.HOLD_MS[level]; }
      }
      if (ev.trick) {
        ev.funnyOops = funnyIds.slice();
      } else if (who && who.mode === 'funny' && rng() < 0.5) {
        ev.funnyOops = [who.id];
      }
      events.push(ev);
      // a hold is over before the next call-out starts
      t = hitT + (ev.holdMs || 0) + MIN_GAP + randInt(rng, 0, 10) * 100;
    }

    return {
      v: 1,
      id: 'r-' + seed,
      title: envDef.runTitle,
      env: envDef.id,
      lang: lang,
      durationMs: durationMs,
      players: players,
      events: events
    };
  }

  function defaultSettings() {
    return {
      env: 'school',
      minutes: 2,
      lang: 'en',
      moves: ['jump', 'duck', 'dodge'],
      seed: 12345,
      players: [
        { id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', mode: 'play',
          level: 2, lessons: ['letters', 'animals'] },
        { id: 'p2', name: 'Zayn', color: '#4FB7FF', kind: 'kid', mode: 'play',
          level: 1, lessons: ['numbers'] },
        { id: 'p3', name: 'Grandpa', color: '#2ED3A6', kind: 'grownup', mode: 'funny',
          level: 3, lessons: ['animals'] }
      ]
    };
  }

  return { build: build, defaultSettings: defaultSettings };
})();

if (typeof module !== 'undefined') { module.exports = RunPlayRecipe; } else { window.RunPlayRecipe = RunPlayRecipe; }
