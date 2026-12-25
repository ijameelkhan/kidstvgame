'use strict';
/*
 * Tests for shared/qr.js. Run from proto/:  node test/qr.test.js
 *
 * Everything here reads the finished matrix the way a scanner would
 * (own tables, own GF arithmetic, own function-module map), so it checks
 * the encoder's output rather than its internals.
 */
var path = require('path');
var QR = require(path.join(__dirname, '..', 'shared', 'qr.js'));

var failures = 0;
var checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.log('  FAIL: ' + msg);
  }
}

// ---- reference tables (level M) ----
var EC_M = {
  1: [10, 1, 16, 0, 0], 2: [16, 1, 28, 0, 0], 3: [26, 1, 44, 0, 0], 4: [18, 2, 32, 0, 0],
  5: [24, 2, 43, 0, 0], 6: [16, 4, 27, 0, 0], 7: [18, 4, 31, 0, 0], 8: [22, 2, 38, 2, 39],
  9: [22, 3, 36, 2, 37], 10: [26, 4, 43, 1, 44]
};
var ALIGN = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
};
var BYTE_CAPACITY_M = { 1: 14, 2: 26, 3: 42, 4: 62, 5: 84, 6: 106, 7: 122, 8: 152, 9: 180, 10: 213 };

// ---- GF(256) for the syndrome check ----
var EXP = [], LOG = [];
(function () {
  var v = 1;
  for (var i = 0; i < 255; i++) {
    EXP[i] = v; LOG[v] = i;
    v <<= 1;
    if (v & 0x100) { v ^= 0x11D; }
  }
})();
function gfMul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[(LOG[a] + LOG[b]) % 255]; }

function syndromes(block, ecLen) {
  var out = [];
  for (var i = 0; i < ecLen; i++) {
    var acc = 0;
    for (var j = 0; j < block.length; j++) { acc = gfMul(acc, EXP[i]) ^ block[j]; }
    out.push(acc);
  }
  return out;
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return (x * y) % 2 + (x * y) % 3 === 0;
    case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
    default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
  }
}

// BCH(15,5) remainder check: a valid 15-bit word is divisible by 0x537.
function bchRemainder(word, poly, wordBits, polyBits) {
  for (var i = wordBits - 1; i >= polyBits - 1; i--) {
    if ((word >>> i) & 1) { word ^= poly << (i - (polyBits - 1)); }
  }
  return word;
}

var FINDER = [
  '1111111',
  '1000001',
  '1011101',
  '1011101',
  '1011101',
  '1000001',
  '1111111'
];

function utf8(text) { return Array.prototype.slice.call(Buffer.from(text, 'utf8')); }

// Which modules are function patterns (as a scanner would compute them).
function functionMap(version) {
  var size = 17 + 4 * version;
  var f = [];
  var x, y, i, j;
  for (y = 0; y < size; y++) { f.push([]); for (x = 0; x < size; x++) { f[y].push(false); } }
  for (y = 0; y < 9; y++) { for (x = 0; x < 9; x++) { f[y][x] = true; } }            // TL finder + format
  for (y = 0; y < 9; y++) { for (x = size - 8; x < size; x++) { f[y][x] = true; } }   // TR
  for (y = size - 8; y < size; y++) { for (x = 0; x < 9; x++) { f[y][x] = true; } }   // BL (+ dark module)
  for (i = 0; i < size; i++) { f[6][i] = true; f[i][6] = true; }                      // timing
  var pos = ALIGN[version], n = pos.length;
  for (i = 0; i < n; i++) {
    for (j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) { continue; }
      for (y = -2; y <= 2; y++) { for (x = -2; x <= 2; x++) { f[pos[j] + y][pos[i] + x] = true; } }
    }
  }
  if (version >= 7) {
    for (y = 0; y < 6; y++) {
      for (x = size - 11; x < size - 8; x++) { f[y][x] = true; f[x][y] = true; }
    }
  }
  return f;
}

function checkOne(label, text, expectVersion) {
  console.log(label + ' (' + utf8(text).length + ' bytes)');
  var before = failures;
  var m = QR.matrix(text);
  var size = m.length;
  var bytes = utf8(text);
  var x, y, i, j;

  // --- shape ---
  ok(Array.isArray(m) && size > 0, 'matrix is an array');
  var version = (size - 17) / 4;
  ok(version === Math.floor(version) && version >= 1 && version <= 10, 'size = 17+4v, got ' + size);
  var square = true, bools = true;
  for (y = 0; y < size; y++) {
    if (!Array.isArray(m[y]) || m[y].length !== size) { square = false; continue; }
    for (x = 0; x < size; x++) { if (typeof m[y][x] !== 'boolean') { bools = false; } }
  }
  ok(square, 'matrix is square');
  ok(bools, 'all cells are booleans');
  if (!square || version !== Math.floor(version)) { return; }

  // --- smallest version that fits is chosen ---
  var want = 0;
  for (i = 1; i <= 10; i++) { if (bytes.length <= BYTE_CAPACITY_M[i]) { want = i; break; } }
  ok(version === want, 'smallest fitting version: want ' + want + ', got ' + version);
  if (expectVersion) { ok(version === expectVersion, 'expected version ' + expectVersion + ', got ' + version); }

  // --- finder patterns + separators ---
  var corners = [[0, 0], [size - 7, 0], [0, size - 7]];
  corners.forEach(function (c) {
    var good = true;
    for (y = 0; y < 7; y++) {
      for (x = 0; x < 7; x++) {
        if (m[c[1] + y][c[0] + x] !== (FINDER[y].charAt(x) === '1')) { good = false; }
      }
    }
    ok(good, 'finder pattern at x=' + c[0] + ' y=' + c[1]);
    // separator: the ring just outside the 7x7, where inside the symbol
    var sep = true;
    for (i = -1; i <= 7; i++) {
      [[c[0] + i, c[1] - 1], [c[0] + i, c[1] + 7], [c[0] - 1, c[1] + i], [c[0] + 7, c[1] + i]].forEach(function (p) {
        if (p[0] >= 0 && p[0] < size && p[1] >= 0 && p[1] < size && m[p[1]][p[0]]) { sep = false; }
      });
    }
    ok(sep, 'light separator around finder at x=' + c[0] + ' y=' + c[1]);
  });

  // --- timing patterns ---
  var timing = true;
  for (i = 8; i <= size - 9; i++) {
    if (m[6][i] !== (i % 2 === 0) || m[i][6] !== (i % 2 === 0)) { timing = false; }
  }
  ok(timing, 'timing patterns alternate on row 6 and column 6');

  // --- alignment patterns ---
  var pos = ALIGN[version], n = pos.length, align = true;
  for (i = 0; i < n; i++) {
    for (j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) { continue; }
      for (y = -2; y <= 2; y++) {
        for (x = -2; x <= 2; x++) {
          if (m[pos[j] + y][pos[i] + x] !== (Math.max(Math.abs(x), Math.abs(y)) !== 1)) { align = false; }
        }
      }
    }
  }
  ok(align, 'alignment patterns');

  // --- dark module ---
  ok(m[size - 8][8] === true, 'dark module at (8, size-8)');

  // --- format info: two copies, read MSB (bit 14) first ---
  var c1 = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]];
  var c2 = [];
  for (i = 0; i < 7; i++) { c2.push([8, size - 1 - i]); }
  for (i = 0; i < 8; i++) { c2.push([size - 8 + i, 8]); }
  function readWord(coords) {
    var w = 0;
    for (var k = 0; k < coords.length; k++) { w = (w << 1) | (m[coords[k][1]][coords[k][0]] ? 1 : 0); }
    return w;
  }
  var f1 = readWord(c1), f2 = readWord(c2);
  ok(f1 === f2, 'both format info copies agree (' + f1.toString(2) + ' vs ' + f2.toString(2) + ')');
  var raw = f1 ^ 0x5412;
  ok(bchRemainder(raw, 0x537, 15, 11) === 0, 'format info BCH(15,5) check is valid');
  var ecBits = (raw >>> 13) & 3;
  var mask = (raw >>> 10) & 7;
  ok(ecBits === 0, 'format EC bits are 00 (level M), got ' + ecBits.toString(2));

  // --- version info (v7+) ---
  if (version >= 7) {
    var v1 = 0, v2 = 0;
    for (i = 17; i >= 0; i--) {
      var a = size - 11 + (i % 3), b = Math.floor(i / 3);
      v1 = (v1 << 1) | (m[b][a] ? 1 : 0); // top-right block
      v2 = (v2 << 1) | (m[a][b] ? 1 : 0); // bottom-left block
    }
    ok(v1 === v2, 'both version info copies agree');
    ok((v1 >>> 12) === version, 'version info encodes version ' + version + ', got ' + (v1 >>> 12));
    ok(bchRemainder(v1, 0x1F25, 18, 13) === 0, 'version info BCH(18,6) check is valid');
    if (version === 7) { ok(v1 === 0x07C94, 'version 7 info equals the published 0x07C94'); }
  }

  // --- unmask and read the codewords in zigzag order ---
  var func = functionMap(version);
  var bits = [];
  for (var right = size - 1; right >= 1; right -= 2) {
    if (right === 6) { right = 5; }
    for (var vert = 0; vert < size; vert++) {
      for (j = 0; j < 2; j++) {
        x = right - j;
        var upward = ((right + 1) & 2) === 0;
        y = upward ? size - 1 - vert : vert;
        if (!func[y][x]) { bits.push((m[y][x] !== maskBit(mask, x, y)) ? 1 : 0); }
      }
    }
  }
  var e = EC_M[version];
  var ecLen = e[0];
  var blockLens = [];
  for (i = 0; i < e[1]; i++) { blockLens.push(e[2]); }
  for (i = 0; i < e[3]; i++) { blockLens.push(e[4]); }
  var totalCw = blockLens.reduce(function (s, v) { return s + v + ecLen; }, 0);
  ok(Math.floor(bits.length / 8) === totalCw,
    'data area holds ' + totalCw + ' codewords, found ' + Math.floor(bits.length / 8));
  var remainderOk = true;
  for (i = totalCw * 8; i < bits.length; i++) { if (bits[i] !== 0) { remainderOk = false; } }
  ok(remainderOk, 'remainder bits are zero before masking');

  var cw = [];
  for (i = 0; i < totalCw; i++) {
    var v = 0;
    for (j = 0; j < 8; j++) { v = (v << 1) | bits[i * 8 + j]; }
    cw.push(v);
  }

  // --- de-interleave ---
  var blocks = blockLens.map(function () { return []; });
  var p = 0;
  var maxLen = Math.max.apply(null, blockLens);
  for (i = 0; i < maxLen; i++) {
    for (j = 0; j < blocks.length; j++) { if (i < blockLens[j]) { blocks[j].push(cw[p++]); } }
  }
  for (i = 0; i < ecLen; i++) {
    for (j = 0; j < blocks.length; j++) { blocks[j].push(cw[p++]); }
  }

  // --- Reed-Solomon self-check: every block has all-zero syndromes ---
  blocks.forEach(function (blk, idx) {
    var s = syndromes(blk, ecLen);
    var zero = s.every(function (q) { return q === 0; });
    ok(zero, 'RS block ' + idx + ' (' + blk.length + ' codewords, ' + ecLen + ' EC) has zero syndromes');
  });
  // and the check itself is not vacuous: flipping one bit breaks it
  var broken = blocks[0].slice();
  broken[0] ^= 1;
  ok(!syndromes(broken, ecLen).every(function (q) { return q === 0; }), 'RS check detects a corrupted codeword');

  // --- decode the payload ---
  var data = [];
  blocks.forEach(function (blk, idx) { data = data.concat(blk.slice(0, blockLens[idx])); });
  var dbits = [];
  data.forEach(function (byte) { for (var k = 7; k >= 0; k--) { dbits.push((byte >>> k) & 1); } });
  var at = 0;
  function take(nb) { var w = 0; for (var k = 0; k < nb; k++) { w = (w << 1) | dbits[at++]; } return w; }
  ok(take(4) === 4, 'mode indicator is 0100 (byte)');
  var len = take(version <= 9 ? 8 : 16);
  ok(len === bytes.length, 'character count ' + len + ' equals byte length ' + bytes.length);
  var got = [];
  for (i = 0; i < len; i++) { got.push(take(8)); }
  ok(Buffer.from(got).toString('utf8') === text, 'payload decodes back to the input text');
  // terminator + padding
  var termLen = Math.min(4, dbits.length - at);
  ok(take(termLen) === 0, 'terminator is zero');
  while (at % 8 !== 0) { if (take(1) !== 0) { ok(false, 'bit padding is zero'); } }
  var padOk = true, expectPad = 0xEC;
  while (at < dbits.length) {
    if (take(8) !== expectPad) { padOk = false; }
    expectPad = expectPad === 0xEC ? 0x11 : 0xEC;
  }
  ok(padOk, 'pad codewords alternate 0xEC / 0x11');

  console.log('  v' + version + ' ' + size + 'x' + size + ', mask ' + mask + ', ' + blocks.length +
    ' block(s): ' + (failures === before ? 'ok' : 'FAILED'));
}

function rep(ch, n) { var s = ''; while (s.length < n) { s += ch; } return s; }

var LONG_URL = 'http://192.168.18.2:8080/parent/?room=living-room-tv&session=4f9c2b7e-1a3d-4e5f-9b8a-0c1d2e3f4a5b' +
  '&child=amina&lang=en&return=%2Flibrary%2Fgames%2Frun-and-play';

checkOne('parent URL', 'http://192.168.18.2:8080/parent/');
checkOne('one char', 'A', 1);
checkOne('long URL', LONG_URL);
checkOne('UTF-8 accents', 'Café crème à Zürich — ñandú, žluťoučký kůň, 日本語, 🙂');
checkOne('empty string', '', 1);

// every version boundary: largest text that fits v, and the first byte that spills to v+1
for (var ver = 1; ver <= 10; ver++) {
  checkOne('capacity v' + ver, rep('x', BYTE_CAPACITY_M[ver]), ver);
  if (ver < 10) { checkOne('capacity v' + ver + ' + 1', rep('x', BYTE_CAPACITY_M[ver] + 1), ver + 1); }
}

// too long -> clear Error
console.log('too long');
var threw = null;
try { QR.matrix(rep('x', 214)); } catch (err) { threw = err; }
ok(threw instanceof Error && /too long/i.test(threw.message), 'throws a clear Error for 214 bytes');

// draw(): white square, quiet zone, returns module count
console.log('draw()');
(function () {
  var calls = [];
  var ctx = {
    fillStyle: '',
    fillRect: function (x, y, w, h) { calls.push({ style: String(this.fillStyle).toLowerCase(), x: x, y: y, w: w, h: h }); }
  };
  var text = 'http://192.168.18.2:8080/parent/';
  var m = QR.matrix(text);
  var n = QR.draw(ctx, text, 10, 20, 400);
  ok(n === m.length, 'draw returns the module count');
  var bg = calls[0];
  ok(bg && /^#f{3}(f{3})?$|white/.test(bg.style) && bg.x === 10 && bg.y === 20 && bg.w === 400 && bg.h === 400,
    'first fill is the white background square');
  var dark = 0, inside = true, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, cell = 0;
  for (var i = 1; i < calls.length; i++) {
    var c = calls[i];
    cell = c.w;
    if (!/^#0{3}(0{3})?$|black/.test(c.style) || c.w !== c.h) { inside = false; }
    minX = Math.min(minX, c.x); minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w); maxY = Math.max(maxY, c.y + c.h);
  }
  m.forEach(function (row) { row.forEach(function (v) { if (v) { dark++; } }); });
  ok(calls.length - 1 === dark, 'one dark fill per dark module');
  ok(inside, 'modules are black squares');
  var q = 4 * cell;
  ok(minX - 10 >= q && minY - 20 >= q && 410 - maxX >= q && 420 - maxY >= q,
    'at least a 4-module quiet zone on every side');
  ok(maxX - minX === n * cell, 'symbol spans n modules');
})();

console.log('');
if (failures) {
  console.log(failures + ' of ' + checks + ' checks FAILED');
  process.exit(1);
}
console.log('all ' + checks + ' checks passed');
