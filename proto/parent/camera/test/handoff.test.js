/* Plain Node, no dependencies:  node proto/parent/camera/test/handoff.test.js
   Checks the "#import=" link that carries the family from the plain-http phone page to the secure one
   (encode / decode / validation in parent/app.js). Whatever comes back from decode() is then cleaned
   again by the page exactly like stored data; that part needs the page and is checked in a browser. */
'use strict';
const H = require('../../app.js');
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '\n       ' + JSON.stringify(detail) : '')); }
}
const b64 = (obj) => Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)).toString('base64url');
const link = (obj) => H.PREFIX + b64(obj);
// same content whatever the order of the fields
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v);
const family = [
  { id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', mode: 'play', level: 2, lessons: ['numbers', 'colors'], avatar: 'hero' },
  { id: 'p2', name: 'Zoë Ñandú', color: '#4FB7FF', kind: 'kid', mode: 'play', level: 1, lessons: [] },
  { id: 'p3', name: 'Grandpa', color: '#2ED3A6', kind: 'grownup', mode: 'funny', level: 3, lessons: [], avatar: 'grandparent' }
];
const settings = { playerIds: ['p1', 'p2'], env: 'space', minutes: 2, lang: 'both', moves: ['jump', 'duck', 'dodge'], record: true, camera: true };

console.log('Round trip');
const enc = H.encode({ family: family, lastSettings: settings });
check('encodes to URL-fragment-safe text', /^[A-Za-z0-9_-]+$/.test(enc), enc.slice(0, 40));
const dec = H.decode(H.PREFIX + enc);
check('decodes to the same family (accents kept) and settings',
  dec.ok && canon(dec.family) === canon(family) && canon(dec.lastSettings) === canon(settings), dec);
const six = [];
for (let i = 0; i < 6; i++) {
  six.push({ id: 'p' + (1700000000000 + i), name: 'Abcdefghijkl', color: '#6C4DF6', kind: 'grownup', mode: 'funny', level: 3,
    lessons: ['numbers', 'letters', 'colors', 'shapes', 'animals'], avatar: 'grandparent' });
}
const big = H.encode({ family: six, lastSettings: settings });
check('a full family of 6 fits (' + (big.length + H.PREFIX.length) + ' of ' + H.MAX_CHARS + ' characters)', big.length > 0 && H.decode(H.PREFIX + big).ok);
check('missing settings are fine', H.decode(link({ v: 1, family: family })).ok && JSON.stringify(H.decode(link({ v: 1, family: family })).lastSettings) === '{}');
check('unknown fields are dropped, not passed on', (function () {
  const d = H.decode(link({ v: 1, family: [{ name: 'A', evil: '<script>', other: 1 }], lastSettings: { minutes: 1, other: { deep: true } }, extra: 1 }));
  return d.ok && JSON.stringify(d.family) === '[{"name":"A"}]' && JSON.stringify(d.lastSettings) === '{"minutes":1}';
}()));

console.log('Oversized');
const many = [];
for (let i = 0; i < 12; i++) { many.push({ id: 'p' + i, name: 'N'.repeat(40), color: '#6C4DF6', lessons: new Array(24).fill('abcdefghijklmnopqrstuvwx') }); }
check('encode refuses data too big to carry (returns "")', H.encode({ family: many, lastSettings: {} }) === '');
check('decode refuses a fragment over the limit',
  H.decode(H.PREFIX + 'A'.repeat(H.MAX_CHARS)).ok === false && H.decode(H.PREFIX + 'A'.repeat(H.MAX_CHARS)).error === 'too long');
check('more than 12 people is refused', !H.decode(link({ v: 1, family: new Array(13).fill({ name: 'A' }) })).ok);
check('a 41-letter name is refused', !H.decode(link({ v: 1, family: [{ name: 'A'.repeat(41) }] })).ok);
check('too many lessons is refused', !H.decode(link({ v: 1, family: [{ name: 'A', lessons: new Array(25).fill('x') }] })).ok);

console.log('Malformed');
[['no prefix', enc], ['empty', ''], ['prefix only', H.PREFIX], ['not a string', 42], ['null', null], ['percent signs', H.PREFIX + '%7B%7D'],
  ['spaces', H.PREFIX + 'abc def'], ['query-style tail', H.PREFIX + enc + '&x=1'], ['not base64 of JSON', H.PREFIX + b64('hello there')],
  ['broken UTF-8', H.PREFIX + Buffer.from([0xff, 0xfe, 0x7b]).toString('base64url')], ['truncated', H.PREFIX + enc.slice(0, enc.length - 7)]
].forEach(function (c) {
  let d;
  try { d = H.decode(c[1]); } catch (e) { d = { threw: String(e) }; }
  check(c[0] + ' -> refused without throwing', d && d.ok === false, d);
});

console.log('Wrong types and hostile values');
const bad = {
  'JSON array instead of object': [1, 2],
  'wrong version': { v: 2, family: family },
  'no version': { family: family },
  'family not a list': { v: 1, family: { 0: { name: 'A' } } },
  'empty family': { v: 1, family: [] },
  'member is a string': { v: 1, family: ['Aisha'] },
  'member is null': { v: 1, family: [null] },
  'name is a number': { v: 1, family: [{ name: 7 }] },
  'name is an object': { v: 1, family: [{ name: { toString: 1 } }] },
  'name only spaces': { v: 1, family: [{ name: '   ' }] },
  'id with odd characters': { v: 1, family: [{ name: 'A', id: 'p1"><img src=x>' }] },
  'colour that is not #rrggbb': { v: 1, family: [{ name: 'A', color: 'red' }] },
  'colour carrying CSS': { v: 1, family: [{ name: 'A', color: '#fff;background:url(https://example.com/x)' }] },
  'kind unknown': { v: 1, family: [{ name: 'A', kind: 'admin' }] },
  'level as text': { v: 1, family: [{ name: 'A', level: '2' }] },
  'lessons not a list': { v: 1, family: [{ name: 'A', lessons: 'numbers' }] },
  'lesson with odd characters': { v: 1, family: [{ name: 'A', lessons: ['num bers'] }] },
  'avatar is an object': { v: 1, family: [{ name: 'A', avatar: {} }] },
  'settings is a list': { v: 1, family: family, lastSettings: [] },
  'settings is text': { v: 1, family: family, lastSettings: 'x' },
  'minutes out of range': { v: 1, family: family, lastSettings: { minutes: 30 } },
  'record as text': { v: 1, family: family, lastSettings: { record: 'yes' } },
  'camera as number': { v: 1, family: family, lastSettings: { camera: 1 } },
  'playerIds not a list': { v: 1, family: family, lastSettings: { playerIds: 'p1' } },
  'playerId with odd characters': { v: 1, family: family, lastSettings: { playerIds: ['p 1'] } },
  'moves with a non-string': { v: 1, family: family, lastSettings: { moves: ['jump', 3] } },
  'one bad member spoils the lot': { v: 1, family: [family[0], { name: 'B', color: 'x' }] }
};
Object.keys(bad).forEach(function (k) {
  let d;
  try { d = H.decode(link(bad[k])); } catch (e) { d = { threw: String(e) }; }
  check(k + ' -> refused', d && d.ok === false, d);
});
check('angle brackets and control characters are stripped from names', (function () {
  const d = H.decode(link({ v: 1, family: [{ name: '<b>Al\u0000i\n</b>' }] }));
  return d.ok && d.family[0].name === 'bAli/b';
}()));
check('prototype keys do not leak in', (function () {
  const d = H.decode(H.PREFIX + b64('{"v":1,"family":[{"name":"A","__proto__":{"kind":"grownup"},"constructor":{"x":1}}],"lastSettings":{"__proto__":{"camera":true}}}'));
  return d.ok && d.family[0].kind === undefined && d.lastSettings.camera === undefined && Object.keys(d.family[0]).join() === 'name';
}()));

console.log('\n' + pass + ' of ' + (pass + fail) + ' checks passed');
process.exit(fail ? 1 : 0);
