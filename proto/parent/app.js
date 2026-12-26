/* RunPlay prototype — phone page (Agent PARENT).
   Classic script, ES2015 + async/await only. Renders from one state object. */

/* Handoff: carrying the family from the plain-http page to the secure (https) page of the same Mac.
   The two addresses are different origins, so they do not share saved data. The data travels in the
   URL FRAGMENT (#import=...), which browsers never send to a server. Everything read back is treated
   as untrusted: strict shape and character checks here, then the same cleaning as stored data.
   Pure functions, no DOM: also loaded by node for the tests (parent/camera/test/handoff.test.js). */
(function (scope) {
  'use strict';
  var PREFIX = '#import=';
  var MAX_CHARS = 6000;          // longest fragment accepted (a full family of 6 is about 1500)
  var MAX_PEOPLE = 12;
  var MAX_LIST = 24;
  var ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  var COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
  var WORD_RE = /^[A-Za-z0-9_-]{1,24}$/;

  function plain(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function toB64Url(text) {
    return btoa(unescape(encodeURIComponent(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64Url(b) {
    var t = b.replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) { t += '='; }
    return decodeURIComponent(escape(atob(t)));
  }
  function words(list) {
    if (!Array.isArray(list) || list.length > MAX_LIST) { return null; }
    for (var i = 0; i < list.length; i++) { if (typeof list[i] !== 'string' || !WORD_RE.test(list[i])) { return null; } }
    return list.slice();
  }
  // One family member: only known fields, only expected types. null = reject the whole import.
  function person(p) {
    if (!plain(p) || typeof p.name !== 'string') { return null; }
    var name = p.name.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
    if (!name || name.length > 40) { return null; }
    var out = { name: name };
    if (p.id !== undefined) { if (typeof p.id !== 'string' || !ID_RE.test(p.id)) { return null; } out.id = p.id; }
    if (p.color !== undefined) { if (typeof p.color !== 'string' || !COLOR_RE.test(p.color)) { return null; } out.color = p.color; }
    if (p.kind !== undefined) { if (p.kind !== 'kid' && p.kind !== 'grownup') { return null; } out.kind = p.kind; }
    if (p.mode !== undefined) { if (p.mode !== 'play' && p.mode !== 'funny') { return null; } out.mode = p.mode; }
    if (p.level !== undefined) { if (p.level !== 1 && p.level !== 2 && p.level !== 3) { return null; } out.level = p.level; }
    if (p.lessons !== undefined) { var l = words(p.lessons); if (!l) { return null; } out.lessons = l; }
    if (p.avatar !== undefined) { if (typeof p.avatar !== 'string' || !WORD_RE.test(p.avatar)) { return null; } out.avatar = p.avatar; }
    return out;
  }
  function settings(x) {
    if (x === undefined || x === null) { return {}; }
    if (!plain(x)) { return null; }
    var out = {};
    if (x.playerIds !== undefined) {
      if (!Array.isArray(x.playerIds) || x.playerIds.length > MAX_PEOPLE) { return null; }
      for (var i = 0; i < x.playerIds.length; i++) { if (typeof x.playerIds[i] !== 'string' || !ID_RE.test(x.playerIds[i])) { return null; } }
      out.playerIds = x.playerIds.slice();
    }
    if (x.env !== undefined) { if (typeof x.env !== 'string' || !WORD_RE.test(x.env)) { return null; } out.env = x.env; }
    if (x.lang !== undefined) { if (typeof x.lang !== 'string' || !WORD_RE.test(x.lang)) { return null; } out.lang = x.lang; }
    if (x.minutes !== undefined) { if (x.minutes !== 1 && x.minutes !== 2 && x.minutes !== 3) { return null; } out.minutes = x.minutes; }
    if (x.moves !== undefined) { var m = words(x.moves); if (!m) { return null; } out.moves = m; }
    if (x.record !== undefined) { if (typeof x.record !== 'boolean') { return null; } out.record = x.record; }
    if (x.camera !== undefined) { if (typeof x.camera !== 'boolean') { return null; } out.camera = x.camera; }
    return out;
  }
  // -> text for after "#import=", or '' when it would be too long to carry
  function encode(data) {
    var body;
    try { body = toB64Url(JSON.stringify({ v: 1, family: (data && data.family) || [], lastSettings: (data && data.lastSettings) || {} })); }
    catch (e) { return ''; }
    return body.length + PREFIX.length <= MAX_CHARS ? body : '';
  }
  // hash = the whole location.hash. -> { ok: true, family, lastSettings } or { ok: false, error }
  function decode(hash) {
    if (typeof hash !== 'string' || hash.indexOf(PREFIX) !== 0) { return { ok: false, error: 'not an import link' }; }
    if (hash.length > MAX_CHARS) { return { ok: false, error: 'too long' }; }
    var body = hash.slice(PREFIX.length);
    if (!body || !/^[A-Za-z0-9_-]+$/.test(body)) { return { ok: false, error: 'unexpected characters' }; }
    var data;
    try { data = JSON.parse(fromB64Url(body)); } catch (e) { return { ok: false, error: 'not readable' }; }
    if (!plain(data) || data.v !== 1) { return { ok: false, error: 'wrong kind of data' }; }
    if (!Array.isArray(data.family) || !data.family.length || data.family.length > MAX_PEOPLE) { return { ok: false, error: 'no family in it' }; }
    var family = [];
    for (var i = 0; i < data.family.length; i++) {
      var p = person(data.family[i]);
      if (!p) { return { ok: false, error: 'a family member is not valid' }; }
      family.push(p);
    }
    var last = settings(data.lastSettings);
    if (!last) { return { ok: false, error: 'the settings are not valid' }; }
    return { ok: true, family: family, lastSettings: last };
  }
  var api = { PREFIX: PREFIX, MAX_CHARS: MAX_CHARS, encode: encode, decode: decode };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { scope.RunPlayHandoff = api; }
}(typeof window !== 'undefined' ? window : this));

(function () {
  'use strict';
  if (typeof document === 'undefined') { return; }   // loaded by node for the handoff tests

  var Handoff = window.RunPlayHandoff;
  var root = document.getElementById('app');

  function fatal(title, lines) {
    if (!root) { return; }
    root.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'fatal';
    var h1 = document.createElement('h1');
    h1.textContent = title;
    box.appendChild(h1);
    lines.forEach(function (t) {
      var p = document.createElement('p');
      p.textContent = t;
      box.appendChild(p);
    });
    root.appendChild(box);
  }

  var Recipe = window.RunPlayRecipe;
  var Content = window.RunPlayContent;
  var missing = [];
  if (!Content || !Content.LESSONS || !Content.ENVS) { missing.push('RunPlayContent (/shared/content.js)'); }
  if (!Recipe || typeof Recipe.build !== 'function' || typeof Recipe.defaultSettings !== 'function') {
    missing.push('RunPlayRecipe (/shared/recipe.js)');
  }
  if (missing.length) {
    fatal('RunPlay could not start', [
      'Missing: ' + missing.join(' and ') + '.',
      'Check that the server is running and serving the /shared/ folder, then reload this page.'
    ]);
    return;
  }

  // ---------- constants ----------
  var MAX_FAMILY = 6;
  var MAX_RUNNERS = 3;
  var NAME_MAX = 12;
  var COLORS = ['#FF6B6B', '#4FB7FF', '#2ED3A6', '#FFC93C', '#6C4DF6', '#FF8FC7', '#FF9A3C'];
  // one language per run, picked on the Run screen (not per runner)
  var LANGS = [{ id: 'en', label: 'English' }, { id: 'es', label: 'Español' }, { id: 'both', label: 'Both' }];
  var LANG_NOTES = { en: 'Pip speaks English.', es: 'Pip habla español.', both: 'Pip says it in English, then in Spanish.' };
  function isLang(l) { return l === 'en' || l === 'es' || l === 'both'; }
  // looks a runner can pick (ids from RunPlayContent.AVATARS; the TV draws them)
  var AVATAR_ICONS = { kid: '\uD83C\uDFC3', robot: '\uD83E\uDD16', hero: '\uD83E\uDDB8', fairy: '\uD83E\uDDDA', grandparent: '\uD83D\uDC74', giant: '\uD83E\uDDD4', princess: '\uD83D\uDC78', prince: '\uD83E\uDD34', doll: '\uD83C\uDF8E', bear: '\uD83D\uDC3B', baby: '\uD83D\uDC76' };
  var AVATARS = Array.isArray(Content.AVATARS) ? Content.AVATARS : [];
  function isAvatar(id) { return typeof id === 'string' && AVATARS.some(function (a) { return a.id === id; }); }
  // what the TV shows: the picked avatar, else the default look for a kid or a grown-up
  function avatarOf(p) {
    var id = isAvatar(p.avatar) ? p.avatar : (p.kind === 'grownup' ? 'grandparent' : 'kid');
    for (var i = 0; i < AVATARS.length; i++) { if (AVATARS[i].id === id) { return AVATARS[i]; } }
    return null;
  }
  var LEVELS = [{ id: 1, label: 'Easy' }, { id: 2, label: 'Medium' }, { id: 3, label: 'Hard' }];
  // The move groups come from the shared content (Jump, Duck, Dodge, Actions). In the saved settings the Actions
  // group is ON unless the list holds ACTIONS_OFF ('no-actions'): families saved before actions existed get them.
  var ACTIONS_OFF = Content.ACTIONS_OFF || 'no-actions';
  var BASE_MOVES = ['jump', 'duck', 'dodge'];
  var MOVES = (Content.MOVE_SETTINGS || [{ id: 'jump', title: { en: 'Jump' } }, { id: 'duck', title: { en: 'Duck' } }, { id: 'dodge', title: { en: 'Dodge' } }])
    .map(function (m) { return { id: m.id, label: (m.title && m.title.en) || m.id }; });
  function moveOn(moves, id) { return id === 'actions' ? moves.indexOf(ACTIONS_OFF) === -1 : moves.indexOf(id) !== -1; }
  var ENV_ICONS = { school: '\uD83C\uDFEB', playground: '\uD83C\uDF33', house: '\uD83C\uDFE0',
    space: '\uD83D\uDE80', jungle: '\uD83E\uDD96', sea: '\uD83D\uDC20', candy: '\uD83C\uDF6D',
    castle: '\uD83C\uDFF0', snow: '\u26C4', pirate: '\uD83C\uDFF4\u200D\u2620\uFE0F', spooky: '\uD83D\uDC7B' };
  var KEY_FAMILY = 'runplay.family';
  var KEY_SETTINGS = 'runplay.lastSettings';
  var ICONS = {
    run: '<svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="13" r="10"/><path d="M11 9l6 4-6 4z" fill="currentColor"/></svg>',
    family: '<svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="3.5"/><circle cx="18.5" cy="10.5" r="2.5"/><path d="M2.5 21c.6-4 3.2-6 6.5-6s5.900 2 6.500 6M17 16c3-.4 5.500 1.200 6.200 4.500"/></svg>',
    now: '<svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="20" height="13" rx="3"/><path d="M9 22h8"/></svg>'
  };

  // ---------- storage ----------
  function load(key) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function save(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: keep going */ }
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function lessonIds() { return Content.LESSONS.map(function (l) { return l.id; }); }
  function envIds() { return Content.ENVS.map(function (e) { return e.id; }); }

  // Runners have no language of their own; a `lang` stored by an older version is dropped here.
  function cleanPlayer(p, i) {
    if (!p || typeof p !== 'object') { return null; }
    var name = String(p.name || '').trim().slice(0, NAME_MAX);
    if (!name) { return null; }
    var known = lessonIds();
    var kind = p.kind === 'grownup' ? 'grownup' : 'kid';
    var out = {
      id: String(p.id || ('p' + (Date.now() + i))),
      name: name,
      color: typeof p.color === 'string' ? p.color : COLORS[i % COLORS.length],
      kind: kind,
      mode: kind === 'grownup' && p.mode === 'funny' ? 'funny' : 'play',
      level: (p.level === 1 || p.level === 3) ? p.level : 2,
      lessons: (Array.isArray(p.lessons) ? p.lessons : []).filter(function (id, idx, arr) {
        return known.indexOf(id) !== -1 && arr.indexOf(id) === idx;
      })
    };
    if (isAvatar(p.avatar)) { out.avatar = p.avatar; }   // none stored (older family data) -> default look
    return out;
  }

  // The two cleaning steps every saved value goes through, whether it comes from this page's own
  // storage or from an "#import=" link.
  function cleanFamily(raw) {
    if (Array.isArray(raw)) { return raw.map(cleanPlayer).filter(Boolean).slice(0, MAX_FAMILY); }
    return ((Recipe.defaultSettings().players) || []).map(cleanPlayer).filter(Boolean);
  }
  function cleanRun(last, family) {
    var defaults = Recipe.defaultSettings();
    last = (last && typeof last === 'object') ? last : {};
    var envs = envIds();
    var ids = family.map(function (p) { return p.id; });
    var sel = Array.isArray(last.playerIds) ? last.playerIds : ids.slice(0, MAX_RUNNERS);
    sel = sel.filter(function (id) { return ids.indexOf(id) !== -1; }).slice(0, MAX_RUNNERS);
    var given = Array.isArray(last.moves) ? last.moves : (defaults.moves || []);
    var moves = given.filter(function (m, i) { return BASE_MOVES.indexOf(m) !== -1 && given.indexOf(m) === i; });
    if (!moves.length) { moves = BASE_MOVES.slice(); }
    if (given.indexOf(ACTIONS_OFF) !== -1) { moves.push(ACTIONS_OFF); }   // the only way actions are off
    var env = envs.indexOf(last.env) !== -1 ? last.env : (envs.indexOf(defaults.env) !== -1 ? defaults.env : envs[0]);
    var minutes = [1, 2, 3].indexOf(last.minutes) !== -1 ? last.minutes
      : ([1, 2, 3].indexOf(defaults.minutes) !== -1 ? defaults.minutes : 2);
    var lang = isLang(last.lang) ? last.lang : (isLang(defaults.lang) ? defaults.lang : 'en');
    return { playerIds: sel, env: env, minutes: minutes, lang: lang, moves: moves, record: last.record === true, camera: last.camera === true };
  }

  // ---------- "#import=": the family arriving from the plain-http page ----------
  var pendingImport = null;   // { family, run } waiting for the "bring it over?" answer
  var importNote = '';
  function sameFamily(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function takeImport() {
    var hash = String(window.location.hash || '');
    if (hash.indexOf(Handoff.PREFIX) !== 0) { return; }
    // the names must not linger in the address bar or the history
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* older browsers: leave it */ }
    var got = Handoff.decode(hash);
    if (!got.ok) { importNote = 'The family could not be brought over from the other page (' + got.error + ').'; return; }
    var family = cleanFamily(got.family);            // same cleaning as stored data
    if (!family.length) { importNote = 'The family could not be brought over from the other page.'; return; }
    var data = { family: family, run: cleanRun(got.lastSettings, family) };
    var stored = load(KEY_FAMILY);
    var mine = Array.isArray(stored) ? cleanFamily(stored) : null;
    if (!mine || sameFamily(mine, cleanFamily(null)) || sameFamily(mine, family)) {   // nothing of the owner's to lose
      save(KEY_FAMILY, data.family);
      save(KEY_SETTINGS, data.run);
      return;
    }
    pendingImport = data;
  }
  var cameFromImport = String(window.location.hash || '').indexOf(Handoff.PREFIX) === 0;   // read by the Mac sync below
  try { takeImport(); } catch (e) { importNote = 'The family could not be brought over from the other page.'; }

  function initialState() {
    var family = cleanFamily(load(KEY_FAMILY));
    return {
      tab: 'run',
      family: family,
      run: cleanRun(load(KEY_SETTINGS), family),
      editing: null,        // { draft, isNew, error, confirmRemove }
      conn: 'connecting',   // 'connecting' | 'open' | 'lost'
      tvCount: 0,
      status: null,         // last status message from the TV
      lastRecipe: null,     // last recipe we sent (for colours and "play again")
      sending: false,
      sendError: '',
      runHint: '',
      nowError: '',
      judged: {}            // playerId -> timestamp until which the button shows "sent"
    };
  }

  var state = initialState();

  function persist() {
    save(KEY_FAMILY, state.family);
    save(KEY_SETTINGS, state.run);
    macTouch();
  }

  // ---------- the family lives on the Mac (GET/PUT /api/family) ----------
  // Saved data belongs to one browser: a second phone, or this phone's Home Screen app, would start
  // empty. So the Mac keeps the family and the run settings, with a rev number that goes up on every
  // save, and each phone follows it. What is stored in this browser stays as the copy to carry on from
  // when the Mac cannot be reached: nothing here ever waits for the Mac, and "Send to TV" never does.
  // The Mac's answer is treated as untrusted: it goes through the same strict check as an "#import="
  // link (Handoff.decode) and then the same cleaning as stored data (cleanFamily / cleanRun).
  var KEY_MAC = 'runplay.macSync';   // localStorage: { rev: the Mac's rev this phone last matched, dirty: a change not yet on the Mac }
  var MAC_EVERY_MS = 20000;          // how often a visible page looks for the other phone's changes
  var MAC_WAIT_MS = 8000;            // give up on one request after this long (a sleeping Mac)
  var mac = { rev: null, dirty: false, busy: false, again: false, failed: false, ask: null, deferred: false,
    timer: null, lastTry: 0, toast: null, toastTimer: null };
  (function () {
    var kept = load(KEY_MAC);
    if (kept && typeof kept === 'object' && macRev(kept.rev) > 0) { mac.rev = kept.rev; }
    mac.dirty = !!kept && typeof kept === 'object' && kept.dirty === true;
  }());

  function macRev(x) { return (typeof x === 'number' && isFinite(x) && x >= 0 && Math.floor(x) === x && x < 9007199254740991) ? x : -1; }
  function macKeep() { save(KEY_MAC, { rev: mac.rev, dirty: mac.dirty }); }
  function macNames(family) { return family.map(function (p) { return p.name; }).join(', ') || 'nobody yet'; }
  function macStarter() { return cleanFamily(null); }
  function macUntouched() { return !state.family.length || sameFamily(state.family, macStarter()); }
  // What goes to the Mac, as text: the family through the usual cleaning, and the run settings.
  function macSnapshotOf(family, run) {
    return JSON.stringify({
      family: family.map(cleanPlayer).filter(Boolean),
      settings: { playerIds: run.playerIds.slice(), env: run.env, lang: run.lang, minutes: run.minutes,
        moves: run.moves.slice(), record: run.record === true, camera: run.camera === true }
    });
  }
  function macSnapshot() { return macSnapshotOf(state.family, state.run); }
  // The Mac's answer -> { family, run }, or null when there is nothing usable in it.
  function macRead(data) {
    try {
      if (!data || typeof data !== 'object' || !Array.isArray(data.family)) { return null; }
      var empty = data.family.length === 0;            // a family with nobody in it is allowed; the settings are still checked
      var packed = Handoff.encode({ family: empty ? [{ name: 'x' }] : data.family, lastSettings: data.settings || {} });
      var got = Handoff.decode(Handoff.PREFIX + packed);   // the same strict check as the "#import=" link
      if (!got.ok) { return null; }
      var family = empty ? [] : cleanFamily(got.family);   // the same cleaning as stored data
      if (!empty && !family.length) { return null; }
      return { family: family, run: cleanRun(got.lastSettings, family) };
    } catch (e) { return null; }
  }
  // One request to the Mac -> { status, data }. Rejects when it cannot be reached or takes too long.
  function macFetch(method, body) {
    var opt = { method: method, cache: 'no-store' };
    var ctl = null;
    if (body !== undefined) { opt.headers = { 'Content-Type': 'application/json' }; opt.body = body; }
    try { if (typeof AbortController === 'function') { ctl = new AbortController(); opt.signal = ctl.signal; } } catch (e) { ctl = null; }
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error('The Mac did not answer'));
        if (ctl) { try { ctl.abort(); } catch (e) { /* already over */ } }
      }, MAC_WAIT_MS);
      fetch('/api/family', opt).then(function (res) {
        return res.json().then(function (data) { return { status: res.status, data: data }; },
          function () { return { status: res.status, data: null }; });
      }).then(function (out) { clearTimeout(timer); resolve(out); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }
  // Send this phone's family on top of rev `baseRev`. If another phone saved first (409) and
  // `again` is set, send it once more on top of theirs: the change just made on this phone wins.
  function macPush(baseRev, again) {
    var snap = macSnapshot();
    var body = JSON.parse(snap);
    body.baseRev = baseRev;
    return macFetch('PUT', JSON.stringify(body)).then(function (out) {
      var rev = out.data ? macRev(out.data.rev) : -1;
      if (out.status === 200 && out.data && out.data.ok === true && rev > 0) {
        mac.rev = rev;
        mac.dirty = macSnapshot() !== snap;            // something else changed while this was on its way
        macKeep();
        if (mac.dirty) { mac.again = true; }
        return null;
      }
      if (out.status === 409 && again && rev >= 0) { return macPush(rev, false); }
      throw new Error('The Mac answered ' + out.status);
    });
  }
  // Take the Mac's copy. Never under the family editor or while a run is being sent: then it waits.
  function macAdopt(remote, rev, tell) {
    if (state.editing || state.sending) { mac.deferred = true; return false; }
    var changed = macSnapshotOf(remote.family, remote.run) !== macSnapshot();
    state.family = remote.family;
    state.run = remote.run;
    save(KEY_FAMILY, state.family);
    save(KEY_SETTINGS, state.run);
    mac.rev = rev;
    mac.dirty = false;
    macKeep();
    if (changed) {
      if (tell) { macToast('Updated from the other phone'); }
      if (state.tab !== 'now') { render(); }           // the Now playing screen is left exactly as it is
    }
    return true;
  }
  // Look at what the Mac has and settle who follows whom.
  function macPull() {
    return macFetch('GET').then(function (out) {
      var rev = out.data ? macRev(out.data.rev) : -1;
      if (out.status !== 200 || !out.data || out.data.ok !== true || rev < 0) { throw new Error('The Mac answered ' + out.status); }
      var remote = rev > 0 ? macRead(out.data) : null;
      if (!remote) { return macPush(rev, false); }     // nothing (usable) on the Mac yet: this phone's family goes up
      if (mac.rev === null) {                          // this browser has never matched the Mac
        if (sameFamily(remote.family, state.family)) {
          // same people: a phone that has just changed something, or was just handed its settings by
          // the other page, keeps its own settings; otherwise the Mac's are taken
          if (!cameFromImport && !mac.dirty) { macAdopt(remote, rev, false); return null; }
          if (macSnapshotOf(remote.family, remote.run) === macSnapshot()) { mac.rev = rev; mac.dirty = false; macKeep(); return null; }
          return macPush(rev, false);
        }
        if (macUntouched()) { macAdopt(remote, rev, false); return null; }                 // nothing of the owner's to lose here
        if (sameFamily(remote.family, macStarter())) { return macPush(rev, false); }       // nothing of anyone's to lose there
        if (state.editing || state.sending) { mac.deferred = true; return null; }
        mac.ask = { remote: remote, rev: rev };        // two different real families: the owner chooses, once
        if (macOnListScreen()) { render(); }
        return null;
      }
      if (rev === mac.rev || mac.dirty) { return null; }   // nothing new; or a change made meanwhile goes up next
      macAdopt(remote, rev, true);                         // the other phone saved something
      return null;
    });
  }
  function macRun(job) {
    mac.busy = true;
    mac.lastTry = Date.now();
    var p;
    try { p = job(); } catch (e) { p = Promise.reject(e); }
    p.then(function () { mac.failed = false; }, function () { mac.failed = true; }).then(function () {
      mac.busy = false;
      macPaint();
      if (mac.again) { mac.again = false; macSync(); }
    });
  }
  function macSync() {
    if (mac.ask) { return; }
    if (mac.busy) { mac.again = true; return; }
    macRun(function () { return (mac.rev !== null && mac.dirty) ? macPush(mac.rev, true) : macPull(); });
  }
  // Every saved change on this phone: remember it is not on the Mac yet, and send it shortly.
  function macTouch() {
    mac.dirty = true;
    macKeep();
    if (mac.timer) { clearTimeout(mac.timer); }
    mac.timer = setTimeout(function () { mac.timer = null; macSync(); }, 400);
    macPaint();
  }
  function macWake() {
    if (document.hidden || state.editing || Date.now() - mac.lastTry < 1500) { return; }
    macSync();
  }
  function macOnListScreen() { return !!els.main && !state.editing && state.tab !== 'now'; }
  function macAfterRender() {
    if (mac.deferred && !state.editing && !state.sending) {
      mac.deferred = false;
      setTimeout(macSync, 0);
    }
  }
  function macAnswer(useMac) {
    var a = mac.ask;
    if (!a || mac.busy || state.sending) { return; }
    mac.ask = null;
    if (useMac) {
      macAdopt(a.remote, a.rev, false);
      render();
      macSync();
    } else {
      mac.dirty = true;
      macKeep();
      render();
      macRun(function () { return macPush(a.rev, true); });
    }
  }
  function macAskCard() {
    if (!mac.ask) { return null; }
    return h('div', { 'class': 'card importcard', 'data-box': 'mac-ask' }, [
      h('b', { text: 'Use the family saved on the Mac?' }),
      h('p', { text: 'On the Mac: ' + macNames(mac.ask.remote.family) + '. On this phone: ' + macNames(state.family) +
        '. Every phone then shares the one you choose.' }),
      h('div', { 'class': 'row2' }, [
        btn('btn small', { 'data-act': 'mac-use', onclick: function () { macAnswer(true); } }, 'Use the Mac’s'),
        btn('btn ghost small', { 'data-act': 'mac-keep', onclick: function () { macAnswer(false); } }, 'Keep this phone’s')
      ])
    ]);
  }
  function macStatusText() {
    if (mac.ask) { return 'Not saved yet — choose a family at the top'; }
    if (mac.rev !== null && !mac.dirty && !mac.failed) { return 'Saved on the Mac · shared with other phones'; }
    if (!mac.failed && (mac.busy || mac.timer)) { return 'Saving on the Mac…'; }
    return 'Not saved yet — will retry';
  }
  function macStatus() {
    return h('p', { 'class': 'note macstatus', 'data-box': 'mac-status', role: 'status', text: macStatusText() });
  }
  // Redraw only the status line (a save can finish while anything is on screen).
  function macPaint() {
    var el = document.querySelector('[data-box="mac-status"]');
    if (el) { el.textContent = macStatusText(); }
  }
  function macToast(text) {
    if (mac.toastTimer) { clearTimeout(mac.toastTimer); }
    if (mac.toast && mac.toast.parentNode) { mac.toast.parentNode.removeChild(mac.toast); }
    mac.toast = h('div', { 'class': 'mactoast', 'data-box': 'mac-toast', role: 'status', text: text });
    document.body.appendChild(mac.toast);
    mac.toastTimer = setTimeout(function () {
      if (mac.toast && mac.toast.parentNode) { mac.toast.parentNode.removeChild(mac.toast); }
      mac.toast = null;
    }, 6000);
  }
  setTimeout(macSync, 0);                                   // on load
  setInterval(function () { if (!document.hidden && !state.editing) { macSync(); } }, MAC_EVERY_MS);
  document.addEventListener('visibilitychange', macWake);   // back from another app or the lock screen
  window.addEventListener('pageshow', macWake);
  window.addEventListener('focus', macWake);

  // ---------- tiny DOM helper ----------
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    var k;
    if (attrs) {
      for (k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) { continue; }
        var v = attrs[k];
        if (v === null || v === undefined || v === false) { continue; }
        if (k === 'class') { el.className = v; }
        else if (k === 'text') { el.textContent = v; }
        else if (k === 'html') { el.innerHTML = v; }   // only ever used with the static ICONS strings
        else if (k === 'style') { el.style.cssText = v; }
        else if (k.slice(0, 2) === 'on') { el.addEventListener(k.slice(2), v); }
        else if (k === 'disabled') { el.disabled = true; }
        else { el.setAttribute(k, v === true ? '' : v); }
      }
    }
    if (kids !== undefined && kids !== null) {
      (Array.isArray(kids) ? kids : [kids]).forEach(function (c) {
        if (c === null || c === undefined || c === false) { return; }
        el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return el;
  }
  function btn(cls, attrs, kids) {
    var a = attrs || {};
    a.type = 'button';
    a['class'] = cls;
    return h('button', a, kids);
  }
  function avatar(p) {
    var name = (p && p.name) || '?';
    var icon = (p && isAvatar(p.avatar)) ? (AVATAR_ICONS[p.avatar] || '') : '';
    return h('span', { 'class': 'av' + (icon ? ' pic' : ''), style: 'background:' + ((p && p.color) || '#6C4DF6'), text: icon || name.charAt(0) });
  }

  // ---------- lookups / labels ----------
  function byId(id) {
    for (var i = 0; i < state.family.length; i++) { if (state.family[i].id === id) { return state.family[i]; } }
    return null;
  }
  function labelOf(list, id) {
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i].label; } }
    return String(id);
  }
  function title(obj) {
    if (!obj) { return ''; }
    if (obj.title && typeof obj.title === 'object') { return obj.title.en || obj.title.es || obj.id; }
    return obj.title || obj.id;
  }
  function lessonObj(id) {
    for (var i = 0; i < Content.LESSONS.length; i++) { if (Content.LESSONS[i].id === id) { return Content.LESSONS[i]; } }
    return { id: id, title: { en: id }, icon: '' };
  }
  function lessonNames(p) {
    if (!p.lessons.length) { return 'Moves only'; }
    return p.lessons.map(function (id) { return title(lessonObj(id)); }).join(', ');
  }
  function selectedPlayers() {
    return state.run.playerIds.map(byId).filter(Boolean);
  }
  function fmtTime(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000));
    var r = s % 60;
    return Math.floor(s / 60) + ':' + (r < 10 ? '0' : '') + r;
  }

  // ---------- network ----------
  function post(to, msg) {
    return fetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: to, msg: msg })
    }).then(function (res) {
      if (!res.ok) { throw new Error('Server answered ' + res.status); }
      return res.json();
    });
  }

  var TV_MISSING = 'TV is not connected — open the TV page first';

  // ---------- camera scoring ----------
  var KEY_PENDING_RUN = 'runplay.pendingRun';   // sessionStorage: the run waiting for GO on the camera page
  // Browsers give a page the camera only on a secure address (https, or localhost on the Mac itself).
  function cameraReady() {
    return window.isSecureContext === true && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }
  function canGoSecure() { return window.location.protocol === 'http:'; }
  // The same phone page on the Mac's https address, with the family and settings in the fragment.
  function secureUrl() {
    var run = clone(state.run);
    run.camera = true;                                // that is why they are going there
    var data = Handoff.encode({ family: state.family, lastSettings: run });
    return 'https://' + window.location.hostname + '/parent/' + (data ? Handoff.PREFIX + data : '');
  }
  function openSecure() { window.location.href = secureUrl(); }
  function acceptImport(yes) {
    var data = pendingImport;
    pendingImport = null;
    if (yes && data) {
      state.family = data.family;
      state.run = data.run;
      persist();
    }
    render();
  }
  // "Score with camera" is on: do NOT start the run. Keep it for the camera page, where the parent
  // tags the players and presses GO; meanwhile tell the TV who is about to play ("prepare").
  function handRunToCamera(recipe, players) {
    try {
      window.sessionStorage.setItem(KEY_PENDING_RUN, JSON.stringify({ recipe: recipe, record: state.run.record === true, createdAt: Date.now() }));
    } catch (e) {
      state.sendError = 'This browser would not keep the run for the camera page. Switch "Score with camera" off, or leave private browsing.';
      render();
      return;
    }
    state.sending = true;
    render();
    var gone = false;
    function goCamera() { if (!gone) { gone = true; window.location.href = 'camera/?from=remote'; } }
    post('tv', {
      type: 'prepare', title: recipe.title || 'Run', env: recipe.env,
      players: players.map(function (p) {
        var look = avatarOf(p);
        return { id: p.id, name: p.name, color: p.color, avatar: look ? look.id : null, kind: p.kind };
      })
    }).then(goCamera, goCamera);                      // the camera page works whether or not the TV heard this
    window.setTimeout(goCamera, 1200);
  }

  function sendRun(minutesOverride) {
    if (state.sending) { return; }
    var players = selectedPlayers();
    if (!players.length) {
      state.sendError = 'Pick at least one runner first.';
      render();
      return;
    }
    var recipe;
    try {
      recipe = Recipe.build({
        env: state.run.env,
        minutes: minutesOverride || state.run.minutes,
        lang: state.run.lang,
        moves: state.run.moves.slice(),
        seed: Date.now() % 1000000,
        players: clone(players)
      });
    } catch (e) {
      state.sendError = 'Could not build the run: ' + (e && e.message ? e.message : e);
      render();
      return;
    }
    state.sendError = '';
    if (state.run.camera === true && cameraReady()) { handRunToCamera(recipe, players); return; }
    state.sending = true;
    render();
    post('tv', { type: 'run', recipe: recipe, record: state.run.record === true }).then(function (out) {
      state.sending = false;
      if (!out || !out.delivered) {
        state.sendError = TV_MISSING;
        render();
        return;
      }
      state.lastRecipe = recipe;
      state.nowError = '';
      state.judged = {};
      // Show "getting ready" straight away; the TV's own status replaces this within a moment.
      state.status = {
        type: 'status', state: 'ready', title: recipe.title || 'Run', tMs: 0, durationMs: recipe.durationMs || 0,
        eventIndex: -1, banner: '',
        scores: (recipe.players || []).map(function (p) { return { id: p.id, name: p.name, stars: 0, oops: 0 }; })
      };
      state.tab = 'now';
      render();
      window.scrollTo(0, 0);
    }).catch(function () {
      state.sending = false;
      state.sendError = 'Could not reach the RunPlay server. Is it still running on the Mac, and is this phone on the same Wi-Fi?';
      render();
    });
  }

  function sendToTv(msg, onFail) {
    post('tv', msg).then(function (out) {
      if (!out || !out.delivered) { throw new Error(TV_MISSING); }
      if (state.nowError) { state.nowError = ''; renderNowIfVisible(); }
    }).catch(function (e) {
      state.nowError = (e && e.message === TV_MISSING) ? TV_MISSING : 'That did not reach the TV. Check the Wi-Fi and try again.';
      if (onFail) { onFail(); }
      renderNowIfVisible();
    });
  }

  function connect() {
    if (typeof EventSource === 'undefined') { state.conn = 'lost'; return; }
    var es;
    try { es = new EventSource('/api/events?role=parent'); } catch (e) { state.conn = 'lost'; return; }
    es.onopen = function () { state.conn = 'open'; renderChip(); };
    es.onerror = function () { state.conn = 'lost'; state.tvCount = 0; renderChip(); };   // browser reconnects by itself
    es.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') { return; }
      if (state.conn !== 'open') { state.conn = 'open'; }
      if (msg.type === 'presence') {
        state.tvCount = Number(msg.tv) || 0;
        renderChip();
      } else if (msg.type === 'status') {
        var before = state.status ? state.status.state : '';
        state.status = msg;
        if (msg.state !== 'playing') { state.judged = {}; }
        if (before !== msg.state) { renderTabbar(); }
        renderNowIfVisible();
      }
    };
  }

  // ---------- shell ----------
  var els = {};

  function buildShell() {
    root.innerHTML = '';
    els.chipText = h('span', { text: '' });
    els.chip = h('div', { 'class': 'tvchip' }, [h('i', { 'class': 'dot' }), els.chipText]);
    els.top = h('header', { 'class': 'top' }, [
      h('div', { 'class': 'brand' }, [h('i'), 'RunPlay']),
      els.chip
    ]);
    els.main = h('main');
    els.tabIn = h('div', { 'class': 'in' });
    els.tabbar = h('nav', { 'class': 'tabbar' }, els.tabIn);
    root.appendChild(els.top);
    root.appendChild(els.main);
    root.appendChild(els.tabbar);
  }

  function renderChip() {
    var on = state.conn === 'open' && state.tvCount > 0;
    els.chip.className = 'tvchip' + (on ? ' on' : (state.conn === 'lost' ? ' off' : ''));
    els.chipText.textContent = on ? 'TV connected' : (state.conn === 'lost' ? 'Reconnecting…' : 'Waiting for TV…');
  }

  function isLive() {
    var s = state.status && state.status.state;
    return s === 'ready' || s === 'playing' || s === 'paused';
  }

  function renderTabbar() {
    els.tabbar.style.display = state.editing ? 'none' : '';
    els.tabIn.innerHTML = '';
    [['run', 'Run'], ['family', 'Family'], ['now', 'Now playing']].forEach(function (t) {
      els.tabIn.appendChild(btn('tab' + (state.tab === t[0] ? ' on' : ''), {
        'data-tab': t[0],
        'aria-current': state.tab === t[0] ? 'page' : null,
        onclick: function () { go(t[0]); }
      }, [
        h('span', { html: ICONS[t[0]] }),
        h('span', { text: t[1] }),
        (t[0] === 'now' && isLive() && state.tab !== 'now') ? h('i', { 'class': 'live' }) : null
      ]));
    });
  }

  function go(tab) {
    state.tab = tab;
    state.editing = null;
    state.runHint = '';
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    renderChip();
    renderTabbar();
    nowRefs = null;
    els.main.innerHTML = '';
    els.main.className = state.editing ? 'noTabs' : '';
    els.main.style.paddingTop = '';
    els.top.style.display = state.editing ? 'none' : '';
    if (state.editing) { renderEditor(); }
    else if (state.tab === 'family') { renderFamily(); }
    else if (state.tab === 'now') { renderNow(); }
    else { renderRun(); }
    macAfterRender();
  }

  // ---------- Family ----------
  function renderFamily() {
    var m = els.main;
    var askCard = macAskCard();
    if (askCard) { m.appendChild(askCard); }
    m.appendChild(h('h2', { 'class': 'title', text: 'Family' }));
    m.appendChild(h('p', { 'class': 'sub', text: 'Everyone who might run. Tap a runner to change their lessons and level.' }));
    state.family.forEach(function (p) {
      var pills = [h('span', { 'class': 'pill' + (p.kind === 'grownup' ? ' g' : ''),
        text: p.avatar === 'baby' ? 'Rides along' : (p.kind === 'grownup' ? (p.mode === 'funny' ? 'Grown-up · Funny runner' : 'Grown-up · Playing along') : 'Kid') }),
        h('span', { 'class': 'pill', text: labelOf(LEVELS, p.level) })];
      var look = avatarOf(p);
      if (look) { pills.push(h('span', { 'class': 'pill look', text: (AVATAR_ICONS[look.id] || '') + ' ' + title(look) })); }
      m.appendChild(btn('card kid', { 'data-edit': p.id, onclick: function () { openEditor(p.id); } }, [
        avatar(p),
        h('span', { 'class': 'txt' }, [
          h('span', { 'class': 'nm', style: 'display:block', text: p.name }),
          h('span', { 'class': 'meta', style: 'display:block', text: lessonNames(p) }),
          h('span', { style: 'display:block' }, pills)
        ]),
        h('span', { 'class': 'chev', text: '›' })
      ]));
    });
    if (!state.family.length) {
      m.appendChild(h('p', { 'class': 'note', text: 'No runners yet. Add the first one below.' }));
    }
    if (state.family.length < MAX_FAMILY) {
      m.appendChild(btn('add', { 'data-edit': 'new', onclick: function () { openEditor(null); } },
        [h('b', { text: '+' }), 'Add a runner']));
    } else {
      m.appendChild(h('p', { 'class': 'note', text: 'That is the most this prototype stores (' + MAX_FAMILY + '). Remove someone to add another.' }));
    }
    m.appendChild(h('p', { 'class': 'note', text: 'Up to ' + MAX_RUNNERS + ' runners play at once — pick them on the Run tab.' }));
    m.appendChild(macStatus());
  }

  function openEditor(id) {
    var existing = id ? byId(id) : null;
    var used = state.family.map(function (p) { return p.color; });
    var freeColor = COLORS.filter(function (c) { return used.indexOf(c) === -1; })[0] || COLORS[0];
    state.editing = {
      isNew: !existing,
      error: '',
      confirmRemove: false,
      draft: existing ? clone(existing) : {
        id: 'p' + Date.now(), name: '', color: freeColor, kind: 'kid', mode: 'play', level: 1, lessons: ['numbers']
          .filter(function (l) { return lessonIds().indexOf(l) !== -1; })
      }
    };
    render();
    window.scrollTo(0, 0);
  }

  function closeEditor() {
    state.editing = null;
    render();
    window.scrollTo(0, 0);
  }

  function saveEditor() {
    var ed = state.editing;
    var d = ed.draft;
    var name = String(d.name || '').trim();
    if (!name) { ed.error = 'Please type a name.'; render(); focusName(); return; }
    if (name.length > NAME_MAX) { ed.error = 'Keep the name to ' + NAME_MAX + ' letters or fewer.'; render(); focusName(); return; }
    d.name = name;
    if (d.kind !== 'grownup') { d.mode = 'play'; }
    var found = false;
    state.family = state.family.map(function (p) {
      if (p.id === d.id) { found = true; return d; }
      return p;
    });
    if (!found) {
      state.family.push(d);
      if (state.run.playerIds.length < MAX_RUNNERS) { state.run.playerIds.push(d.id); }
    }
    persist();
    closeEditor();
  }

  function removeMember() {
    var ed = state.editing;
    if (!ed.confirmRemove) { ed.confirmRemove = true; render(); return; }
    var id = ed.draft.id;
    state.family = state.family.filter(function (p) { return p.id !== id; });
    state.run.playerIds = state.run.playerIds.filter(function (x) { return x !== id; });
    persist();
    closeEditor();
  }

  function focusName() {
    var el = document.getElementById('nameField');
    if (el) { el.focus(); }
  }

  function seg(options, current, onPick, name) {
    return h('div', { 'class': 'seg', role: 'group' }, options.map(function (o) {
      return btn(o.id === current ? 'on' : '', {
        'data-seg': name + ':' + o.id,
        'aria-pressed': o.id === current ? 'true' : 'false',
        onclick: function () { onPick(o.id); }
      }, o.label);
    }));
  }

  function renderEditor() {
    var m = els.main;
    var ed = state.editing;
    var d = ed.draft;
    function set(key, value) {
      d[key] = value;
      ed.confirmRemove = false;
      render();
    }
    m.style.paddingTop = 'calc(6px + env(safe-area-inset-top))';
    m.appendChild(h('div', { 'class': 'navbar' }, [
      btn('', { style: 'text-align:left', onclick: closeEditor }, 'Cancel'),
      h('span', { 'class': 't', text: ed.isNew ? 'New runner' : 'Edit runner' }),
      btn('', { style: 'text-align:right', 'data-act': 'save-top', onclick: saveEditor }, 'Save')
    ]));
    var av = avatar({ name: d.name || '?', color: d.color, avatar: d.avatar });
    m.appendChild(h('div', { 'class': 'preview' }, av));

    m.appendChild(h('div', { 'class': 'flabel' }, ['Name', h('small', { text: 'Pip says it out loud · max ' + NAME_MAX })]));
    var input = h('input', {
      id: 'nameField', 'class': 'field' + (ed.error ? ' bad' : ''), type: 'text', maxlength: String(NAME_MAX),
      placeholder: 'First name', autocomplete: 'off', autocapitalize: 'words', autocorrect: 'off', spellcheck: 'false',
      enterkeyhint: 'done', 'aria-label': 'Name',
      oninput: function () {
        d.name = input.value;
        av.textContent = (input.value.trim() || '?').charAt(0);
        if (ed.error) { ed.error = ''; input.className = 'field'; if (errEl) { errEl.style.display = 'none'; } }
      },
      onkeydown: function (e) { if (e.key === 'Enter' || e.keyCode === 13) { input.blur(); } }
    });
    input.value = d.name || '';
    m.appendChild(input);
    var errEl = ed.error ? h('div', { 'class': 'ferr', role: 'alert', text: ed.error }) : null;
    if (errEl) { m.appendChild(errEl); }

    m.appendChild(h('div', { 'class': 'flabel', text: 'Who is this?' }));
    m.appendChild(seg([{ id: 'kid', label: 'Kid' }, { id: 'grownup', label: 'Grown-up' }], d.kind, function (v) {
      d.mode = v === 'grownup' ? (d.kind === 'grownup' ? d.mode : 'funny') : 'play';
      set('kind', v);
    }, 'kind'));

    if (d.kind === 'grownup') {
      m.appendChild(h('div', { 'class': 'flabel' }, ['Grown-up mode']));
      m.appendChild(seg([{ id: 'funny', label: 'Funny runner' }, { id: 'play', label: 'Playing along' }], d.mode,
        function (v) { set('mode', v); }, 'mode'));
      m.appendChild(h('p', { 'class': 'note', text: d.mode === 'funny'
        ? 'A comic character on the TV who gets things wrong on purpose. Kids love correcting them.'
        : 'Plays for real, just like the kids.' }));
    }

    m.appendChild(h('div', { 'class': 'flabel', text: 'Colour' }));
    m.appendChild(h('div', { 'class': 'sw' }, COLORS.map(function (c) {
      return btn(c === d.color ? 'sel' : '', {
        'aria-label': 'Colour ' + c, 'aria-pressed': c === d.color ? 'true' : 'false',
        onclick: function () { set('color', c); }
      }, h('i', { style: 'background:' + c }));
    })));

    if (AVATARS.length) {
      var look = avatarOf(d);
      m.appendChild(h('div', { 'class': 'flabel' }, ['Avatar', h('small', { text: 'how they look on the TV' })]));
      m.appendChild(h('div', { 'class': 'envs looks' }, AVATARS.map(function (a) {
        var sel = !!look && look.id === a.id;
        return btn('env' + (sel ? ' sel' : ''), {
          'data-avatar': a.id, 'aria-pressed': sel ? 'true' : 'false',
          onclick: function () { set('avatar', a.id); }
        }, [
          h('span', { 'class': 'pic', text: AVATAR_ICONS[a.id] || '\uD83C\uDFC3' }),
          h('span', { 'class': 'nm', text: title(a) }),
          h('span', { 'class': 'check', text: '✓' })
        ]);
      })));
    }

    m.appendChild(h('div', { 'class': 'flabel', text: 'Level' }));
    m.appendChild(seg(LEVELS, d.level, function (v) { set('level', v); }, 'level'));

    m.appendChild(h('div', { 'class': 'flabel' }, ['Lessons', h('small', { text: 'tap to remove' })]));
    if (d.lessons.length) {
      m.appendChild(h('div', { 'class': 'chips' }, d.lessons.map(function (id) {
        var l = lessonObj(id);
        return btn('ochip', {
          'aria-label': 'Remove ' + title(l),
          onclick: function () { set('lessons', d.lessons.filter(function (x) { return x !== id; })); }
        }, [(l.icon ? l.icon + ' ' : '') + title(l), h('span', { 'class': 'x', text: '×' })]);
      })));
    } else {
      m.appendChild(h('div', { 'class': 'empty', text: 'No lessons — this runner only gets moves (jump, duck, dodge).' }));
    }
    var rest = Content.LESSONS.filter(function (l) { return d.lessons.indexOf(l.id) === -1; });
    if (rest.length) {
      m.appendChild(h('div', { 'class': 'flabel' }, ['Add a lesson']));
      m.appendChild(h('div', { 'class': 'chips' }, rest.map(function (l) {
        return btn('ochip off', {
          'aria-label': 'Add ' + title(l),
          onclick: function () { set('lessons', d.lessons.concat([l.id])); }
        }, [h('span', { 'class': 'plus', text: '+' }), (l.icon ? l.icon + ' ' : '') + title(l)]);
      })));
    }

    var stack = h('div', { 'class': 'stack' }, [
      btn('btn', { 'data-act': 'save', onclick: saveEditor }, ed.isNew ? 'Add runner' : 'Save')
    ]);
    if (!ed.isNew) {
      stack.appendChild(btn('btn danger small' + (ed.confirmRemove ? ' armed' : ''), { 'data-act': 'remove', onclick: removeMember },
        ed.confirmRemove ? 'Tap again to remove ' + (d.name || 'runner') : 'Remove from family'));
    }
    m.appendChild(stack);
  }

  // ---------- Run ----------
  function togglePlayer(id) {
    var ids = state.run.playerIds;
    var i = ids.indexOf(id);
    state.runHint = '';
    if (i !== -1) {
      ids.splice(i, 1);
    } else if (ids.length >= MAX_RUNNERS) {
      state.runHint = 'Up to ' + MAX_RUNNERS + ' runners at a time. Tap one to take them out first.';
    } else {
      ids.push(id);
    }
    state.sendError = '';
    persist();
    render();
  }

  function toggleMove(id) {
    var mv = state.run.moves;
    state.runHint = '';
    if (id === 'actions') {
      // stored the other way round: the list holds 'no-actions' while the group is off
      var off = mv.indexOf(ACTIONS_OFF);
      if (off !== -1) { mv.splice(off, 1); } else { mv.push(ACTIONS_OFF); }
      persist();
      render();
      return;
    }
    var i = mv.indexOf(id);
    if (i !== -1) {
      var baseOn = mv.filter(function (m) { return BASE_MOVES.indexOf(m) !== -1; }).length;
      if (baseOn === 1) { state.runHint = 'Keep at least one of Jump, Duck and Dodge switched on.'; render(); return; }
      mv.splice(i, 1);
    } else {
      mv.push(id);
    }
    persist();
    render();
  }

  function renderRun() {
    var m = els.main;
    var r = state.run;
    var players = selectedPlayers();
    var camOk = cameraReady();
    var askCard = macAskCard();
    if (askCard) { m.appendChild(askCard); }
    if (pendingImport) {
      m.appendChild(h('div', { 'class': 'card importcard', 'data-box': 'import' }, [
        h('b', { text: 'Bring your family over from the other page?' }),
        h('p', { text: 'From the other page: ' + pendingImport.family.map(function (p) { return p.name; }).join(', ') +
          '. It would replace the family saved here: ' + state.family.map(function (p) { return p.name; }).join(', ') + '.' }),
        h('div', { 'class': 'row2' }, [
          btn('btn small', { 'data-act': 'import-yes', onclick: function () { acceptImport(true); } }, 'Bring it over'),
          btn('btn ghost small', { 'data-act': 'import-no', onclick: function () { acceptImport(false); } }, 'Keep what is here')
        ])
      ]));
    } else if (importNote) {
      m.appendChild(h('p', { 'class': 'note', role: 'status', text: importNote }));
    }
    if (!camOk && canGoSecure()) {
      m.appendChild(h('div', { 'class': 'securebar', 'data-box': 'secure' }, [
        h('span', { text: 'For camera scoring, use the secure page' }),
        btn('', { 'data-act': 'secure-top', onclick: openSecure }, 'Open')
      ]));
    }
    m.appendChild(h('h2', { 'class': 'title', text: 'Build a run' }));

    m.appendChild(h('div', { 'class': 'label' }, ["Who's playing", h('small', { text: players.length + ' of ' + MAX_RUNNERS })]));
    if (state.family.length) {
      var full = r.playerIds.length >= MAX_RUNNERS;
      m.appendChild(h('div', { 'class': 'who' }, state.family.map(function (p) {
        var sel = r.playerIds.indexOf(p.id) !== -1;
        return btn('kchip' + (sel ? ' sel' : (full ? ' dim' : '')), {
          'data-player': p.id, 'aria-pressed': sel ? 'true' : 'false', onclick: function () { togglePlayer(p.id); }
        }, [avatar(p), h('span', { 'class': 'nm', text: p.name }), h('span', { 'class': 'check', text: '✓' })]);
      })));
    } else {
      m.appendChild(btn('add', { onclick: function () { go('family'); } }, [h('b', { text: '+' }), 'Add your family first']));
    }

    m.appendChild(h('div', { 'class': 'label', text: 'Where' }));
    m.appendChild(h('div', { 'class': 'envs' }, Content.ENVS.map(function (e) {
      var sel = r.env === e.id;
      return btn('env' + (sel ? ' sel' : ''), {
        'aria-pressed': sel ? 'true' : 'false',
        onclick: function () { r.env = e.id; persist(); render(); }
      }, [
        h('span', { 'class': 'pic', text: ENV_ICONS[e.id] || '\uD83C\uDFC3' }),
        h('span', { 'class': 'nm', text: title(e) }),
        h('span', { 'class': 'check', text: '✓' })
      ]);
    })));

    m.appendChild(h('div', { 'class': 'label', text: 'How long' }));
    m.appendChild(seg([{ id: 1, label: '1 min' }, { id: 2, label: '2 min' }, { id: 3, label: '3 min' }], r.minutes,
      function (v) { r.minutes = v; persist(); render(); }, 'minutes'));

    m.appendChild(h('div', { 'class': 'label' }, ['Language', h('small', { text: LANG_NOTES[r.lang] })]));
    m.appendChild(seg(LANGS, r.lang, function (v) { r.lang = v; persist(); render(); }, 'lang'));

    m.appendChild(h('div', { 'class': 'label', text: 'Moves' }));
    m.appendChild(h('div', { 'class': 'chips' }, MOVES.map(function (mv) {
      var on = moveOn(r.moves, mv.id);
      return btn('ochip' + (on ? '' : ' off'), {
        'aria-pressed': on ? 'true' : 'false', onclick: function () { toggleMove(mv.id); }
      }, (on ? '✓ ' : '') + mv.label);
    })));
    if (state.runHint) { m.appendChild(h('p', { 'class': 'note', role: 'status', text: state.runHint })); }

    if (players.length) {
      m.appendChild(h('div', { 'class': 'label', text: 'In this run' }));
      m.appendChild(h('div', { 'class': 'card sumcard' }, players.map(function (p) {
        var bits = [];
        if (p.kind === 'grownup' && p.mode === 'funny') { bits.push('Funny runner'); }
        bits.push(lessonNames(p));
        bits.push(labelOf(LEVELS, p.level));
        return h('div', { 'class': 'sumrow' }, [
          avatar(p),
          h('div', null, [h('b', { text: p.name }), h('span', { text: ' · ' + bits.join(' · ') })])
        ]);
      })));
    }

    var can = players.length > 0 && !state.sending;
    var wrap = h('div', { 'class': 'sendwrap' });
    var errBox = null;
    if (state.sendError) {
      // above the button, so it cannot hide behind the tab bar or the fold
      errBox = h('div', { 'class': 'error', role: 'alert', style: 'margin:0 0 12px', text: state.sendError });
      wrap.appendChild(errBox);
    }
    // "Record this run": the TV keeps a run log (frame times, call-out timing) and saves it on the Mac.
    var recOn = r.record === true;
    wrap.appendChild(h('label', { 'class': 'recswitch' + (recOn ? ' on' : '') }, [
      h('input', {
        type: 'checkbox', 'data-act': 'record', checked: recOn ? 'checked' : null,
        onchange: function (e) { r.record = !!e.target.checked; persist(); render(); }
      }),
      h('span', { 'class': 'recknob', 'aria-hidden': 'true' }),
      h('span', { 'class': 'rectext' }, [
        h('b', { text: 'Record this run' }),
        h('small', { text: 'Saves a run log on the TV side for diagnosis' })
      ])
    ]));
    // "Score with camera": this phone opens its camera; the run starts when the parent presses GO there.
    var camOn = camOk && r.camera === true;
    if (camOk) {
      wrap.appendChild(h('label', { 'class': 'recswitch cam' + (camOn ? ' on' : '') }, [
        h('input', {
          type: 'checkbox', 'data-act': 'camera', checked: camOn ? 'checked' : null,
          onchange: function (e) { r.camera = !!e.target.checked; persist(); render(); }
        }),
        h('span', { 'class': 'recknob', 'aria-hidden': 'true' }),
        h('span', { 'class': 'rectext' }, [
          h('b', { text: 'Score with camera' }),
          h('small', { text: camOn ? 'Next: point this phone at the players, tap who is who, then press GO'
            : 'This phone watches the players and scores for real' })
        ])
      ]));
    } else {
      wrap.appendChild(h('div', { 'class': 'recswitch cam off', 'data-box': 'camera-off' }, [
        h('span', { 'class': 'recknob', 'aria-hidden': 'true' }),
        h('span', { 'class': 'rectext' }, [
          h('b', { text: 'Score with camera' }),
          h('small', { text: canGoSecure()
            ? 'Phones only allow the camera on the secure page. Your family comes with you. The phone warns about the certificate the first time: choose Show Details, then visit this website.'
            : 'This browser does not give web pages the camera.' }),
          canGoSecure() ? btn('securebtn', { 'data-act': 'secure', onclick: openSecure }, 'Open the secure page') : null
        ])
      ]));
    }
    wrap.appendChild(btn('btn', { 'data-act': 'send', disabled: !can, onclick: function () { sendRun(0); } },
      state.sending ? 'Sending…' : (camOn ? 'Next: set up the camera' : 'Send to TV')));
    if (!players.length && state.family.length) {
      wrap.appendChild(h('p', { 'class': 'note', style: 'text-align:center', text: 'Pick at least one runner.' }));
    }
    wrap.appendChild(btn('linkbtn', { 'data-act': 'test', disabled: !can, onclick: function () { sendRun(1); } },
      'Run a 1-minute test'));
    m.appendChild(wrap);
    if (errBox && errBox.scrollIntoView) {
      try { errBox.scrollIntoView({ block: 'center' }); } catch (e) { errBox.scrollIntoView(); }
    }
  }

  // ---------- Now playing ----------
  var nowRefs = null;   // live DOM references so status ticks update in place (no rebuild under a finger)

  function renderNowIfVisible() {
    if (state.tab !== 'now' || state.editing) { return; }
    var sig = nowSignature();
    if (nowRefs && nowRefs.sig === sig) { updateNow(); return; }
    nowRefs = null;
    els.main.innerHTML = '';
    renderNow();
  }

  function scoresOf(st) { return (st && Array.isArray(st.scores)) ? st.scores : []; }

  function nowSignature() {
    var st = state.status;
    if (!st) { return 'none'; }
    var view = (st.state === 'ready' || st.state === 'playing' || st.state === 'paused') ? 'live' : st.state;
    return view + '|' + scoresOf(st).map(function (s) { return s.id + ':' + s.name; }).join(',') + '|' + (state.nowError ? 'e' : '');
  }

  function colorFor(id) {
    var list = state.lastRecipe && state.lastRecipe.players ? state.lastRecipe.players : [];
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i].color; } }
    var p = byId(id);
    return p ? p.color : '#6C4DF6';
  }

  function judge(id) {
    if (!state.status || state.status.state !== 'playing') { return; }
    state.judged[id] = Date.now() + 1600;
    updateNow();
    sendToTv({ type: 'judge', playerId: id }, function () { delete state.judged[id]; });
    window.setTimeout(function () {
      if (state.judged[id] && state.judged[id] <= Date.now()) { delete state.judged[id]; }
      if (state.tab === 'now' && nowRefs) { updateNow(); }
    }, 1650);
  }

  function renderNow() {
    var m = els.main;
    var st = state.status;
    var view = !st ? 'idle' : st.state;
    m.appendChild(h('h2', { 'class': 'title', text: view === 'results' ? 'Results' : 'Now playing' }));

    if (view === 'results') { renderResults(m, st); nowRefs = { sig: nowSignature(), results: true }; return; }

    if (view !== 'ready' && view !== 'playing' && view !== 'paused') {
      m.appendChild(h('div', { 'class': 'card idlecard' }, [
        h('div', { 'class': 'big', text: '\uD83D\uDCFA' }),
        h('h3', { text: 'Nothing is playing' }),
        h('p', { text: state.tvCount > 0 ? 'The TV is ready. Build a run and send it over.'
          : 'Open the TV page first, then build a run and send it over.' }),
        btn('btn', { onclick: function () { go('run'); } }, 'Build a run')
      ]));
      if (state.nowError) { m.appendChild(h('div', { 'class': 'error', role: 'alert', text: state.nowError })); }
      nowRefs = { sig: nowSignature(), idle: true };
      return;
    }

    var refs = { sig: nowSignature(), judges: {} };
    refs.pill = h('span', { text: '' });
    refs.title = h('h3', { text: '' });
    refs.fill = h('i');
    refs.t0 = h('span', { text: '0:00' });
    refs.t1 = h('span', { text: '0:00' });
    refs.banner = h('div', { text: '' });
    refs.pause = btn('pause', { 'data-act': 'pause', onclick: function () {
      var s = state.status && state.status.state;
      if (s === 'playing') { sendToTv({ type: 'control', action: 'pause' }); }
      else if (s === 'paused') { sendToTv({ type: 'control', action: 'resume' }); }
    } }, 'Pause');
    refs.stop = btn('stop', { 'data-act': 'stop', onclick: function () { sendToTv({ type: 'control', action: 'stop' }); } }, '■ Stop');

    m.appendChild(h('div', { 'class': 'np' }, [
      h('span', { 'class': 'livepill' }, [h('i'), refs.pill]),
      refs.title,
      h('div', { 'class': 'bar' }, refs.fill),
      h('div', { 'class': 'times' }, [refs.t0, refs.t1]),
      h('div', { 'class': 'bannerbox' }, [h('small', { text: 'On the TV now' }), refs.banner]),
      h('div', { 'class': 'ctrl' }, [refs.pause, refs.stop])
    ]));
    if (state.nowError) { m.appendChild(h('div', { 'class': 'error', role: 'alert', text: state.nowError })); }

    m.appendChild(h('div', { 'class': 'label' }, ['Someone got it wrong?', h('small', { text: 'tap their button' })]));
    scoresOf(st).forEach(function (s) {
      var what = h('span', { 'class': 'what', style: 'display:block', text: '' });
      var score = h('span', { 'class': 'score', style: 'display:block', text: '' });
      var b = btn('judge', { 'data-judge': s.id, onclick: function () { judge(s.id); } }, [
        avatar({ name: s.name, color: colorFor(s.id), avatar: (byId(s.id) || {}).avatar }),
        h('span', { 'class': 'txt' }, [what, score]),
        h('span', { 'class': 'oopsmark', text: '✗' })
      ]);
      refs.judges[s.id] = { b: b, what: what, score: score };
      m.appendChild(b);
    });
    refs.hint = h('p', { 'class': 'note', text: '' });
    m.appendChild(refs.hint);
    nowRefs = refs;
    updateNow();
  }

  function updateNow() {
    var refs = nowRefs;
    var st = state.status;
    if (!refs || !st || refs.idle || refs.results) { return; }
    var s = st.state;
    var dur = Number(st.durationMs) || 0;
    var t = Math.min(Number(st.tMs) || 0, dur || Infinity);
    refs.pill.textContent = s === 'ready' ? 'Get ready' : (s === 'paused' ? 'Paused' : 'Live on TV');
    refs.title.textContent = st.title || (state.lastRecipe && state.lastRecipe.title) || 'Run';
    refs.fill.style.width = (dur > 0 ? Math.max(0, Math.min(100, (t / dur) * 100)) : 0).toFixed(1) + '%';
    refs.t0.textContent = fmtTime(t);
    refs.t1.textContent = dur > 0 ? fmtTime(dur) : '–:––';
    refs.banner.textContent = st.banner ? String(st.banner) : (s === 'ready' ? '3 · 2 · 1 · GO!' : (s === 'paused' ? 'Paused' : 'Running…'));
    refs.pause.textContent = s === 'paused' ? '▶ Resume' : '❚❚ Pause';
    refs.pause.disabled = s === 'ready';
    var playing = s === 'playing';
    var now = Date.now();
    scoresOf(st).forEach(function (sc) {
      var j = refs.judges[sc.id];
      if (!j) { return; }
      var sent = playing && state.judged[sc.id] && state.judged[sc.id] > now;
      j.b.disabled = !playing;
      j.b.className = 'judge' + (sent ? ' sent' : '');
      j.what.textContent = sent ? 'Oops sent for ' + sc.name + ' ✓' : sc.name + ' got it wrong';
      j.score.textContent = '★ ' + (Number(sc.stars) || 0) + '   ·   Oops ' + (Number(sc.oops) || 0);
    });
    refs.hint.textContent = playing ? 'Counts for the call-out on screen (or the one just gone).'
      : (s === 'paused' ? 'Paused — resume to keep scoring.' : 'Buttons switch on when the run starts.');
  }

  function renderResults(m, st) {
    var total = 0;
    scoresOf(st).forEach(function (s) { total += Number(s.stars) || 0; });
    m.appendChild(h('div', { 'class': 'np' }, [
      h('span', { 'class': 'livepill' }, [h('i'), h('span', { text: 'Finished' })]),
      h('h3', { text: st.title || 'Run' }),
      h('div', { 'class': 'bannerbox' }, [h('small', { text: 'Team stars' }), h('div', { text: '★ ' + total })])
    ]));
    scoresOf(st).forEach(function (s) {
      m.appendChild(h('div', { 'class': 'card resrow' }, [
        avatar({ name: s.name, color: colorFor(s.id), avatar: (byId(s.id) || {}).avatar }),
        h('span', { 'class': 'nm', text: s.name }),
        h('span', { style: 'text-align:right' }, [
          h('span', { 'class': 'stars', style: 'display:block', text: '★ ' + (Number(s.stars) || 0) }),
          h('span', { 'class': 'oops', style: 'display:block', text: 'Oops ' + (Number(s.oops) || 0) })
        ])
      ]));
    });
    if (state.sendError) { m.appendChild(h('div', { 'class': 'error', role: 'alert', text: state.sendError })); }
    m.appendChild(h('div', { 'class': 'stack' }, [
      btn('btn', { disabled: state.sending || !selectedPlayers().length, onclick: function () { sendRun(0); } },
        state.sending ? 'Sending…' : 'Play again'),
      btn('btn ghost', { onclick: function () { go('run'); } }, 'Change the run')
    ]));
  }

  // ---------- go ----------
  try {
    buildShell();
    render();
    connect();
  } catch (e) {
    fatal('RunPlay hit a problem', [String(e && e.message ? e.message : e), 'Reload the page to try again.']);
  }
}());
