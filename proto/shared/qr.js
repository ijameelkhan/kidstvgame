/*
 * RunPlayQR - small dependency-free QR code encoder.
 *
 * Scope: byte mode (UTF-8), error correction level M, versions 1..10
 * (up to 213 bytes). Classic script (global RunPlayQR), also loadable in Node.
 * Syntax is kept to plain ES5/ES2015 so it runs on old TV browsers.
 *
 *   RunPlayQR.matrix(text)                -> boolean[][] (true = dark), no quiet zone
 *   RunPlayQR.draw(ctx, text, x, y, size) -> draws into a white square, returns module count
 */
var RunPlayQR = (function () {
  'use strict';

  var MIN_VERSION = 1;
  var MAX_VERSION = 10;
  var QUIET = 4;

  // Level M block structure per version:
  // [ecCodewordsPerBlock, group1Blocks, group1DataCodewords, group2Blocks, group2DataCodewords]
  var EC_M = [
    null,
    [10, 1, 16, 0, 0],
    [16, 1, 28, 0, 0],
    [26, 1, 44, 0, 0],
    [18, 2, 32, 0, 0],
    [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0],
    [18, 4, 31, 0, 0],
    [22, 2, 38, 2, 39],
    [22, 3, 36, 2, 37],
    [26, 4, 43, 1, 44]
  ];

  // Alignment pattern centre coordinates per version.
  var ALIGN = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
  ];

  // ---------- GF(256), primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D) ----------
  var EXP = [];
  var LOG = [];
  (function () {
    var v = 1;
    var i;
    for (i = 0; i < 255; i++) {
      EXP[i] = v;
      LOG[v] = i;
      v <<= 1;
      if (v & 0x100) { v ^= 0x11D; }
    }
    for (i = 255; i < 512; i++) { EXP[i] = EXP[i - 255]; }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) { return 0; }
    return EXP[LOG[a] + LOG[b]];
  }

  // Generator polynomial with roots a^0 .. a^(degree-1).
  // Returned highest-order first, WITHOUT the leading 1 (length = degree).
  function rsGenerator(degree) {
    var poly = [1];
    var i, j, next;
    for (i = 0; i < degree; i++) {
      next = [];
      for (j = 0; j <= poly.length; j++) { next[j] = 0; }
      for (j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly.slice(1);
  }

  // Remainder of data(x) * x^degree divided by the generator.
  function rsRemainder(data, gen) {
    var degree = gen.length;
    var rem = [];
    var i, j, factor;
    for (i = 0; i < degree; i++) { rem[i] = 0; }
    for (i = 0; i < data.length; i++) {
      factor = data[i] ^ rem[0];
      rem.shift();
      rem.push(0);
      if (factor !== 0) {
        for (j = 0; j < degree; j++) { rem[j] ^= gfMul(gen[j], factor); }
      }
    }
    return rem;
  }

  // ---------- text -> bytes ----------
  function utf8Bytes(text) {
    var str = String(text);
    var out = [];
    var i, c, d;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        d = str.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) {
          c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00);
          i++;
        }
      }
      if (c >= 0xD800 && c <= 0xDFFF) { c = 0xFFFD; } // lone surrogate
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      } else if (c < 0x10000) {
        out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
      } else {
        out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 0x3F),
          0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
      }
    }
    return out;
  }

  function dataCodewordCount(version) {
    var e = EC_M[version];
    return e[1] * e[2] + e[3] * e[4];
  }

  function charCountBits(version) {
    return version <= 9 ? 8 : 16;
  }

  function chooseVersion(byteLength) {
    var v, needBits;
    for (v = MIN_VERSION; v <= MAX_VERSION; v++) {
      needBits = 4 + charCountBits(v) + byteLength * 8;
      if (needBits <= dataCodewordCount(v) * 8) { return v; }
    }
    throw new Error('RunPlayQR: text too long (' + byteLength +
      ' bytes); the maximum is 213 bytes (version 10, level M)');
  }

  // ---------- data codewords ----------
  function buildDataCodewords(bytes, version) {
    var capacity = dataCodewordCount(version);
    var bits = [];
    var i, pad;

    function push(value, length) {
      var k;
      for (k = length - 1; k >= 0; k--) { bits.push((value >>> k) & 1); }
    }

    push(4, 4); // byte mode indicator 0100
    push(bytes.length, charCountBits(version));
    for (i = 0; i < bytes.length; i++) { push(bytes[i], 8); }

    // terminator (up to 4 zero bits), then pad to a byte boundary
    for (i = 0; i < 4 && bits.length < capacity * 8; i++) { bits.push(0); }
    while (bits.length % 8 !== 0) { bits.push(0); }

    var out = [];
    for (i = 0; i < bits.length; i += 8) {
      out.push((bits[i] << 7) | (bits[i + 1] << 6) | (bits[i + 2] << 5) | (bits[i + 3] << 4) |
        (bits[i + 4] << 3) | (bits[i + 5] << 2) | (bits[i + 6] << 1) | bits[i + 7]);
    }
    pad = 0xEC;
    while (out.length < capacity) {
      out.push(pad);
      pad = pad === 0xEC ? 0x11 : 0xEC;
    }
    return out;
  }

  // Split into blocks, add EC, interleave.
  function buildFinalCodewords(data, version) {
    var e = EC_M[version];
    var ecLen = e[0];
    var gen = rsGenerator(ecLen);
    var dataBlocks = [];
    var ecBlocks = [];
    var pos = 0;
    var maxData = 0;
    var g, b, len, block, i;

    for (g = 0; g < 2; g++) {
      for (b = 0; b < e[1 + g * 2]; b++) {
        len = e[2 + g * 2];
        block = data.slice(pos, pos + len);
        pos += len;
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, gen));
        if (len > maxData) { maxData = len; }
      }
    }

    var out = [];
    for (i = 0; i < maxData; i++) {
      for (b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) { out.push(dataBlocks[b][i]); }
      }
    }
    for (i = 0; i < ecLen; i++) {
      for (b = 0; b < ecBlocks.length; b++) { out.push(ecBlocks[b][i]); }
    }
    return out;
  }

  // ---------- matrix construction ----------
  function makeGrid(size, value) {
    var rows = [];
    var r, c, row;
    for (r = 0; r < size; r++) {
      row = [];
      for (c = 0; c < size; c++) { row.push(value); }
      rows.push(row);
    }
    return rows;
  }

  // modules[row][col]; isFunc marks function modules (not data, not masked)
  function setFunc(m, x, y, dark) {
    m.modules[y][x] = !!dark;
    m.isFunc[y][x] = true;
  }

  function drawFinder(m, cx, cy) {
    var dx, dy, x, y, dist;
    for (dy = -4; dy <= 4; dy++) {
      for (dx = -4; dx <= 4; dx++) {
        x = cx + dx;
        y = cy + dy;
        if (x < 0 || x >= m.size || y < 0 || y >= m.size) { continue; }
        dist = Math.max(Math.abs(dx), Math.abs(dy));
        // 3x3 dark core, light ring, dark ring, light separator
        setFunc(m, x, y, dist !== 2 && dist !== 4);
      }
    }
  }

  function drawAlignment(m, cx, cy) {
    var dx, dy;
    for (dy = -2; dy <= 2; dy++) {
      for (dx = -2; dx <= 2; dx++) {
        setFunc(m, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  function bchFormat(data5) {
    var rem = data5;
    var i;
    for (i = 0; i < 10; i++) { rem = (rem << 1) ^ ((rem >>> 9) * 0x537); }
    return ((data5 << 10) | rem) ^ 0x5412;
  }

  function bchVersion(version) {
    var rem = version;
    var i;
    for (i = 0; i < 12; i++) { rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25); }
    return (version << 12) | rem;
  }

  function drawFormat(m, mask) {
    var size = m.size;
    // level M has format bits 00
    var bits = bchFormat((0 << 3) | mask);
    var i;
    function bit(k) { return ((bits >>> k) & 1) === 1; }

    // copy 1, around the top-left finder
    for (i = 0; i <= 5; i++) { setFunc(m, 8, i, bit(i)); }
    setFunc(m, 8, 7, bit(6));
    setFunc(m, 8, 8, bit(7));
    setFunc(m, 7, 8, bit(8));
    for (i = 9; i < 15; i++) { setFunc(m, 14 - i, 8, bit(i)); }

    // copy 2, split between top-right and bottom-left
    for (i = 0; i < 8; i++) { setFunc(m, size - 1 - i, 8, bit(i)); }
    for (i = 8; i < 15; i++) { setFunc(m, 8, size - 15 + i, bit(i)); }

    setFunc(m, 8, size - 8, true); // dark module
  }

  function drawVersion(m, version) {
    if (version < 7) { return; }
    var bits = bchVersion(version);
    var i, dark, a, b;
    for (i = 0; i < 18; i++) {
      dark = ((bits >>> i) & 1) === 1;
      a = m.size - 11 + (i % 3);
      b = Math.floor(i / 3);
      setFunc(m, a, b, dark);
      setFunc(m, b, a, dark);
    }
  }

  function drawFunctionPatterns(m, version) {
    var size = m.size;
    var i, j, pos, n;

    // timing patterns
    for (i = 0; i < size; i++) {
      setFunc(m, 6, i, i % 2 === 0);
      setFunc(m, i, 6, i % 2 === 0);
    }

    drawFinder(m, 3, 3);
    drawFinder(m, size - 4, 3);
    drawFinder(m, 3, size - 4);

    pos = ALIGN[version];
    n = pos.length;
    for (i = 0; i < n; i++) {
      for (j = 0; j < n; j++) {
        // skip the three finder corners
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) {
          continue;
        }
        drawAlignment(m, pos[i], pos[j]);
      }
    }

    drawFormat(m, 0); // reserves the area; rewritten per mask
    drawVersion(m, version);
  }

  function placeCodewords(m, codewords) {
    var size = m.size;
    var total = codewords.length * 8;
    var i = 0;
    var right, vert, j, x, y, upward;
    for (right = size - 1; right >= 1; right -= 2) {
      if (right === 6) { right = 5; } // skip the vertical timing column
      for (vert = 0; vert < size; vert++) {
        for (j = 0; j < 2; j++) {
          x = right - j;
          upward = ((right + 1) & 2) === 0;
          y = upward ? size - 1 - vert : vert;
          if (!m.isFunc[y][x]) {
            if (i < total) {
              m.modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
            }
            // remainder bits stay light (0)
            i++;
          }
        }
      }
    }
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

  // XOR the mask onto data modules (applying twice undoes it).
  function applyMask(m, mask) {
    var x, y;
    for (y = 0; y < m.size; y++) {
      for (x = 0; x < m.size; x++) {
        if (!m.isFunc[y][x] && maskBit(mask, x, y)) {
          m.modules[y][x] = !m.modules[y][x];
        }
      }
    }
  }

  // ---------- penalty rules ----------
  function linePenalty(line) {
    // N1: runs of 5+ same colour -> 3 + (run - 5)
    // N3: 1:1:3:1:1 finder-like pattern with 4 light modules on either side -> 40
    var n = line.length;
    var score = 0;
    var run = 1;
    var i;
    for (i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) {
        run++;
      } else {
        if (run >= 5) { score += 3 + (run - 5); }
        run = 1;
      }
    }
    for (i = 0; i + 11 <= n; i++) {
      if (line[i] && !line[i + 1] && line[i + 2] && line[i + 3] && line[i + 4] &&
          !line[i + 5] && line[i + 6] &&
          !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10]) {
        score += 40;
      }
      if (!line[i] && !line[i + 1] && !line[i + 2] && !line[i + 3] &&
          line[i + 4] && !line[i + 5] && line[i + 6] && line[i + 7] && line[i + 8] &&
          !line[i + 9] && line[i + 10]) {
        score += 40;
      }
    }
    return score;
  }

  function penalty(m) {
    var size = m.size;
    var mod = m.modules;
    var score = 0;
    var dark = 0;
    var x, y, col, c, k;

    for (y = 0; y < size; y++) {
      score += linePenalty(mod[y]);
      for (x = 0; x < size; x++) { if (mod[y][x]) { dark++; } }
    }
    for (x = 0; x < size; x++) {
      col = [];
      for (y = 0; y < size; y++) { col.push(mod[y][x]); }
      score += linePenalty(col);
    }

    // N2: 2x2 blocks of one colour -> 3 each
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        c = mod[y][x];
        if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) {
          score += 3;
        }
      }
    }

    // N4: dark/light balance -> 10 per 5% step away from 50%
    k = Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size));
    score += k * 10;
    return score;
  }

  // ---------- public ----------
  function build(text) {
    var bytes = utf8Bytes(text);
    var version = chooseVersion(bytes.length);
    var size = 17 + 4 * version;
    var m = {
      size: size,
      modules: makeGrid(size, false),
      isFunc: makeGrid(size, false)
    };
    var data = buildDataCodewords(bytes, version);
    var codewords = buildFinalCodewords(data, version);
    var best = -1;
    var bestScore = Infinity;
    var mask, score;

    drawFunctionPatterns(m, version);
    placeCodewords(m, codewords);

    for (mask = 0; mask < 8; mask++) {
      applyMask(m, mask);
      drawFormat(m, mask);
      score = penalty(m);
      if (score < bestScore) {
        bestScore = score;
        best = mask;
      }
      applyMask(m, mask); // undo
    }

    applyMask(m, best);
    drawFormat(m, best);
    return m.modules;
  }

  function matrix(text) {
    return build(text);
  }

  function draw(ctx, text, x, y, size) {
    var mod = build(text);
    var n = mod.length;
    var total = n + QUIET * 2;
    var cell = Math.floor(size / total);
    var r, c, off;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#000000';

    if (cell >= 1) {
      // whole-pixel modules, centred; the leftover only widens the quiet zone
      off = Math.floor((size - cell * n) / 2);
      for (r = 0; r < n; r++) {
        for (c = 0; c < n; c++) {
          if (mod[r][c]) { ctx.fillRect(x + off + c * cell, y + off + r * cell, cell, cell); }
        }
      }
    } else {
      // too small for whole pixels; draw fractional modules
      cell = size / total;
      off = QUIET * cell;
      for (r = 0; r < n; r++) {
        for (c = 0; c < n; c++) {
          if (mod[r][c]) { ctx.fillRect(x + off + c * cell, y + off + r * cell, cell, cell); }
        }
      }
    }
    return n;
  }

  return {
    matrix: matrix,
    draw: draw
  };
})();

if (typeof module !== 'undefined') { module.exports = RunPlayQR; } else if (typeof window !== 'undefined') { window.RunPlayQR = RunPlayQR; }
