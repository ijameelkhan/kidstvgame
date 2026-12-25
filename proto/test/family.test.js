'use strict';
/*
 * Tests for the family every phone shares, kept on the Mac (GET/PUT/POST /api/family in server.js).
 * Run from proto/:  node test/family.test.js
 *
 * Starts its OWN copy of server.js on a free port with the copy pointed at a temporary folder
 * (env RUNPLAY_FAMILY_FILE), so the live server and the real proto/.cache are never touched.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('node:child_process');

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '\n       ' + JSON.stringify(detail) : '')); }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

const GOOD = {
  family: [
    { id: 'p1', name: 'Testa', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2, lessons: ['letters', 'animals'], avatar: 'robot' },
    { id: 'p1766700000000', name: 'Testo', color: '#4fb7ff', kind: 'grownup', mode: 'funny', level: 3, lessons: [] }
  ],
  settings: { playerIds: ['p1'], env: 'jungle', lang: 'both', minutes: 2, moves: ['jump', 'duck'] }
};
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function withPlayer(change) { const d = clone(GOOD); change(d.family[0], d); return d; }

(async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runplay-family-'));
  const file = path.join(dir, 'sub', 'family.json');   // the folder does not exist yet: the server must create it
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  let log = '';
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(port), RUNPLAY_FAMILY_FILE: file }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });

  // A write without its own baseRev is sent on top of whatever is saved right now.
  async function send(method, body, raw) {
    const opt = { method, headers: {} };
    if (!raw && body && typeof body === 'object' && !Array.isArray(body) && !('baseRev' in body)) {
      const cur = await (await fetch(base + '/api/family')).json();
      body = Object.assign({}, body, { baseRev: cur.rev });
    }
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = raw ? body : JSON.stringify(body); }
    const res = await fetch(base + '/api/family', opt);
    let json = null;
    try { json = await res.json(); } catch (e) { /* HEAD etc. */ }
    return { status: res.status, json, headers: res.headers };
  }
  const get = () => send('GET');
  async function rejected(name, body, raw, status) {
    const r = await send('POST', body, raw);
    check(name, r.status === (status || 400) && r.json && r.json.ok === false, { status: r.status, json: r.json });
  }

  try {
    for (let i = 0; i < 100; i++) {       // wait for the server to answer
      try { await fetch(base + '/api/info'); break; } catch (e) { await new Promise((r) => setTimeout(r, 50)); }
      if (i === 99) { throw new Error('the test server did not start:\n' + log); }
    }

    console.log('Nothing saved yet');
    let r = await get();
    check('missing file: ok with family null and rev 0', r.status === 200 && r.json.ok === true && r.json.family === null && r.json.rev === 0, r);
    check('same headers as the other /api routes', r.headers.get('cache-control') === 'no-store' &&
      r.headers.get('access-control-allow-origin') === '*' && /application\/json/.test(r.headers.get('content-type')));

    console.log('A valid family');
    const before = Date.now();
    r = await send('POST', GOOD);
    check('POST is accepted', r.status === 200 && r.json.ok === true && r.json.count === 2 && r.json.savedAt >= before, r);
    const rev1 = r.json.rev;
    check('and answers with a rev', Number.isSafeInteger(rev1) && rev1 > 0, r.json);
    r = await get();
    check('GET gives that rev', r.json.rev === rev1, r.json);
    check('GET gives the same family back', JSON.stringify(r.json.family) === JSON.stringify(GOOD.family), r.json);
    check('and the same settings', JSON.stringify(r.json.settings) === JSON.stringify(GOOD.settings), r.json);
    check('with the time it was saved', r.json.savedAt >= before && r.json.savedAt <= Date.now());
    check('the file is where it was pointed', fs.existsSync(file));
    check('the file is private to this user', (fs.statSync(file).mode & 0o077) === 0, fs.statSync(file).mode.toString(8));
    check('no temporary file is left behind', fs.readdirSync(path.dirname(file)).join(',') === 'family.json', fs.readdirSync(path.dirname(file)));
    const two = clone(GOOD); two.family.pop(); two.settings = null;
    r = await send('PUT', two);
    check('PUT works too, replaces the copy and moves the rev on by one', r.status === 200 && r.json.count === 1 && r.json.rev === rev1 + 1, r);
    r = await get();
    check('settings may be null', r.json.family.length === 1 && r.json.settings === null, r.json);
    r = await send('POST', { family: [] });
    check('an empty family is allowed', r.status === 200 && r.json.count === 0, r);
    r = await send('POST', { family: [{ id: 'a', name: 'Solo' }] });
    check('only id and name are required', r.status === 200, r);
    const twelve = { family: [] };
    for (let i = 0; i < 12; i++) { twelve.family.push({ id: 'k' + i, name: 'Kid ' + i }); }
    r = await send('POST', twelve);
    check('12 people are accepted', r.status === 200 && r.json.count === 12, r);

    console.log('Two phones (rev and 409)');
    const start = (await get()).json.rev;
    const fromA = { family: [{ id: 'a1', name: 'Phone A' }], settings: { env: 'sea' }, baseRev: start };
    const fromB = { family: [{ id: 'b1', name: 'Phone B' }], settings: { env: 'snow' }, baseRev: start };
    r = await send('PUT', fromA);
    check('the first phone in is saved', r.status === 200 && r.json.rev === start + 1, r);
    r = await send('PUT', fromB);
    check('the second, still on the old rev, gets 409', r.status === 409 && r.json.ok === false && r.json.conflict === true, r);
    check('with the current copy and its rev', r.json.rev === start + 1 && r.json.family[0].name === 'Phone A' &&
      r.json.settings.env === 'sea' && r.json.savedAt > 0, r.json);
    check('and nothing was changed by it', (await get()).json.family[0].name === 'Phone A');
    r = await send('PUT', Object.assign({}, fromB, { baseRev: r.json.rev }));
    check('sending again on the new rev wins', r.status === 200 && r.json.rev === start + 2 && (await get()).json.family[0].name === 'Phone B', r);
    r = await send('PUT', Object.assign({}, fromA, { baseRev: start + 99 }));
    check('a rev from the future is a conflict too', r.status === 409 && r.json.rev === start + 2, r);
    r = await send('PUT', Object.assign({}, fromA, { baseRev: 0 }));
    check('baseRev 0 does not overwrite a saved family', r.status === 409, r);
    await rejected('baseRev missing', JSON.stringify({ family: [] }), true);
    await rejected('baseRev as text', { family: [], baseRev: String(start + 2) });
    await rejected('baseRev negative', { family: [], baseRev: -1 });
    await rejected('baseRev with a fraction', { family: [], baseRev: 1.5 });
    await rejected('baseRev null', { family: [], baseRev: null });
    await rejected('baseRev enormous', '{"family":[],"baseRev":1e400}', true);
    const same = (await get()).json.rev;
    const jobs = [];
    for (let i = 0; i < 20; i++) { jobs.push(send('POST', { family: [{ id: 'r' + i, name: 'Racer ' + i }], baseRev: same })); }
    const done = await Promise.all(jobs);
    const won = done.filter((x) => x.status === 200);
    const lost = done.filter((x) => x.status === 409);
    const after = await get();
    check('twenty saves at once on one rev: exactly one wins', won.length === 1 && lost.length === 19, done.map((x) => x.status));
    check('the losers are all told the winner', lost.every((x) => x.json.rev === same + 1 && /^Racer \d+$/.test(x.json.family[0].name) &&
      x.json.family[0].name === after.json.family[0].name), after.json);
    check('and the file is one whole family at rev + 1', after.json.rev === same + 1 && after.json.family.length === 1, after.json);
    await rejected('an invalid family is refused before the rev is even looked at', { family: 'x', baseRev: 12345 });

    await send('POST', GOOD);                                  // the copy every rejected write below must leave alone
    const kept = fs.readFileSync(file, 'utf8');

    console.log('Too big');
    const big = clone(GOOD); big.settings = null; big.family[0].lessons = []; big.pad = 'x'.repeat(17 * 1024);
    await rejected('a body over 16 KB is refused (413)', big, false, 413);
    const bigName = withPlayer((p) => { p.name = 'N'.repeat(17 * 1024); });
    await rejected('a 17 KB name is refused (413), not clamped and stored', bigName, false, 413);
    const thirteen = clone(twelve); thirteen.family.push({ id: 'k12', name: 'Kid 12' });
    await rejected('13 people', thirteen);
    await rejected('settings over 4 KB', { family: GOOD.family, settings: { env: 'x'.repeat(5000) } });
    const manyLessons = withPlayer((p) => { p.lessons = []; for (let i = 0; i < 25; i++) { p.lessons.push('l' + i); } });
    await rejected('25 lessons for one person', manyLessons);

    console.log('Wrong types');
    await rejected('not JSON at all', '{"family": [', true);
    await rejected('an empty body', '', true);
    await rejected('a list instead of an object', [GOOD.family]);
    await rejected('JSON null', 'null', true);
    await rejected('family missing', { settings: {} });
    await rejected('family is an object', { family: { 0: GOOD.family[0] } });
    await rejected('family is text', { family: 'everyone' });
    await rejected('a person is text', { family: ['Testa'] });
    await rejected('a person is null', { family: [null] });
    await rejected('a person is a list', { family: [[]] });
    await rejected('an extra top-level field', { family: [], settings: null, extra: 1 });
    await rejected('an unknown field on a person', withPlayer((p) => { p.lang = 'en'; }));
    await rejected('id missing', withPlayer((p) => { delete p.id; }));
    await rejected('id is a number', withPlayer((p) => { p.id = 7; }));
    await rejected('name missing', withPlayer((p) => { delete p.name; }));
    await rejected('name is a number', withPlayer((p) => { p.name = 12; }));
    await rejected('name is an object', withPlayer((p) => { p.name = { toString: 'x' }; }));
    await rejected('level as text', withPlayer((p) => { p.level = '2'; }));
    await rejected('level out of range', withPlayer((p) => { p.level = 4; }));
    await rejected('kind not known', withPlayer((p) => { p.kind = 'robot'; }));
    await rejected('mode not known', withPlayer((p) => { p.mode = 'silly'; }));
    await rejected('lessons is text', withPlayer((p) => { p.lessons = 'letters'; }));
    await rejected('a lesson is a number', withPlayer((p) => { p.lessons = [1]; }));
    await rejected('avatar is a list', withPlayer((p) => { p.avatar = ['robot']; }));
    await rejected('colour by name', withPlayer((p) => { p.color = 'red'; }));
    await rejected('short colour', withPlayer((p) => { p.color = '#fff'; }));
    await rejected('colour null', withPlayer((p) => { p.color = null; }));
    await rejected('two people with one id', withPlayer((p, d) => { d.family[1].id = p.id; }));
    await rejected('settings is a list', { family: GOOD.family, settings: [] });
    await rejected('settings is text', { family: GOOD.family, settings: 'fast' });
    await rejected('an unknown setting', { family: GOOD.family, settings: { volume: 11 } });
    await rejected('minutes as text', { family: GOOD.family, settings: { minutes: '2' } });
    await rejected('record not true/false', { family: GOOD.family, settings: { record: 'yes' } });
    await rejected('playerIds with a bad id', { family: GOOD.family, settings: { playerIds: ['p 1'] } });

    console.log('Hostile strings');
    await rejected('colour carrying CSS', withPlayer((p) => { p.color = '#FF6B6B;background:url(http://x/)'; }));
    await rejected('colour with a newline after it', withPlayer((p) => { p.color = '#FF6B6B\n'; }));
    await rejected('id as a path', withPlayer((p) => { p.id = '../../etc/passwd'; }));
    await rejected('id with a space', withPlayer((p) => { p.id = 'p 1'; }));
    await rejected('id with markup', withPlayer((p) => { p.id = '<b>'; }));
    await rejected('id of 25 characters', withPlayer((p) => { p.id = 'a'.repeat(25); }));
    await rejected('empty id', withPlayer((p) => { p.id = ''; }));
    await rejected('lesson with markup', withPlayer((p) => { p.lessons = ['<img src=x onerror=alert(1)>']; }));
    await rejected('avatar as a path', withPlayer((p) => { p.avatar = '../x'; }));
    await rejected('env with markup', { family: GOOD.family, settings: { env: '"><script>' } });
    await rejected('a name of only control characters', withPlayer((p) => { p.name = '\u0000\u0007\n\t '; }));
    await rejected('a name of only angle brackets', withPlayer((p) => { p.name = '<<>>'; }));
    await rejected('__proto__ smuggled onto a person',
      '{"family":[{"id":"p1","name":"Testa","__proto__":{"admin":true}}]}', true);
    await rejected('__proto__ smuggled onto the body', '{"family":[],"__proto__":{"family":[]}}', true);
    await rejected('constructor smuggled into settings', '{"family":[],"settings":{"constructor":{"prototype":{}}}}', true);
    check('none of the refused writes changed the copy', fs.readFileSync(file, 'utf8') === kept);
    r = await get();
    check('and GET still gives the last good family', JSON.stringify(r.json.family) === JSON.stringify(GOOD.family));

    r = await send('POST', withPlayer((p) => { p.name = '  <script>alert(1)</script>\u0000Tes\u0007ta\n '; }));
    const g1 = await get();
    check('markup and control characters are taken out of a name', r.status === 200 && g1.json.family[0].name === 'scriptalert(1)/scriptTesta', g1.json.family[0]);
    r = await send('POST', withPlayer((p) => { p.name = 'A'.repeat(500); }));
    const g2 = await get();
    check('a long name is clamped to 40', r.status === 200 && g2.json.family[0].name === 'A'.repeat(40), g2.json.family[0]);
    r = await send('POST', withPlayer((p) => { p.name = '\uD83D\uDE00'.repeat(60); }));
    const g3 = await get();
    check('clamping does not cut an emoji in half', r.status === 200 && g3.json.family[0].name === '\uD83D\uDE00'.repeat(40), g3.json.family[0].name.length);
    r = await send('POST', withPlayer((p) => { p.name = "Robert'); DROP TABLE kids;--"; }));
    const g4 = await get();
    check('quotes and semicolons in a name are just text', r.status === 200 && g4.json.family[0].name === "Robert'); DROP TABLE kids;--");

    console.log('Other methods');
    r = await send('DELETE');
    check('DELETE is refused', r.status === 405, r.status);
    r = await send('HEAD');
    check('HEAD works like GET without a body', r.status === 200, r.status);
    const o = await fetch(base + '/api/family', { method: 'OPTIONS' });
    check('OPTIONS answers like the other routes', o.status === 204, o.status);

    console.log('The file on disk');
    fs.writeFileSync(file, '{"v":1,"family":[{"id":"p1","na');
    r = await get();
    check('a damaged file reads as nothing saved', r.status === 200 && r.json.ok === true && r.json.family === null && r.json.rev === 0, r.json);
    const stale = await send('POST', Object.assign({}, GOOD, { baseRev: 3 }));
    check('over a damaged file an old rev is a conflict that says rev 0', stale.status === 409 && stale.json.rev === 0 && stale.json.family === null, stale);
    fs.writeFileSync(file, JSON.stringify({ v: 1, savedAt: 5, family: [{ id: 'p1', name: 'Testa', color: 'red;x' }], settings: null }));
    r = await get();
    check('a file edited into something invalid is not served', r.json.family === null, r.json);
    fs.writeFileSync(file, JSON.stringify({ v: 1, rev: 'x', savedAt: 5, family: [], settings: null }));
    check('nor one without a proper rev', (await get()).json.family === null);
    fs.writeFileSync(file, JSON.stringify({ v: 1, savedAt: 5, family: 'x'.repeat(40000) }));
    r = await get();
    check('an oversized file is not served', r.json.family === null);
    fs.rmSync(file);
    fs.mkdirSync(file);
    r = await get();
    check('a folder in its place reads as nothing saved', r.json.family === null, r.json);
    r = await send('POST', GOOD);
    check('and a write that cannot land answers 500 without crashing', r.status === 500 && r.json.ok === false, r);
    fs.rmdirSync(file);
    r = await send('POST', GOOD);
    const g5 = await get();
    check('saving works again afterwards', r.status === 200 && g5.json.family.length === 2);
    check('a save over a lost file gets a rev no phone has seen', r.json.rev > after.json.rev + 20, { rev: r.json.rev, before: after.json.rev });
    check('still no temporary file left behind', fs.readdirSync(path.dirname(file)).join(',') === 'family.json', fs.readdirSync(path.dirname(file)));

    console.log('The server log');
    check('no name is ever printed', !/Testa|Testo|Racer|Solo|Kid \d|Robert|script|Phone [AB]/.test(log), log.split('\n').filter((l) => /family/.test(l)).slice(0, 3));
    check('a save is noted without names', /\[family\] saved rev \d+ \(2 people, \d+ bytes\)/.test(log));
  } catch (e) {
    fail++;
    console.log('  FAIL the test run itself broke: ' + (e && e.stack ? e.stack : e));
  } finally {
    child.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* leave it */ }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}());
