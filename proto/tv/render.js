/* RunPlay prototype renderer — global RunPlayRender.
   Canvas 2D only, classic script, ES5-style syntax for old Samsung TV browsers.
   Logical stage 1920x1080, letterboxed. Static scenery is cached per environment
   in one offscreen canvas; only scrolling pieces, runners and HUD are drawn per frame. */
(function (root) {
  'use strict';

  var W = 1920, H = 1080;
  var INK = '#1F2140', PUR = '#6C4DF6', YEL = '#FFC93C', COR = '#FF6B6B';
  var MINT = '#2ED3A6', SKY = '#4FB7FF', CREAM = '#FFF8EC';
  var GREY1 = '#E4E3EC', GREY2 = '#C9C8D6', GREY3 = '#8A8CA3';
  var FONT = '"Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif';

  /* ---- perspective -------------------------------------------------------
     z: 1 = far end of the corridor, 0 = at the runners' feet (linear world depth).
     World x / y are "pixels at z = 0", measured from the vanishing point. */
  var VX = 960, VY = 400;      // vanishing point
  var K = 4.5;                 // depth strength: scale = 1 / (1 + z*K)
  var GROUND = 530;            // floor, world y  -> runners' feet at screen y 930
  var CEIL = -340;             // ceiling, world y
  var WALLX = 850;             // side walls, world x
  var LANE = 600;              // world x of lane +1
  var FEET = VY + GROUND;
  var ZNEAR = -0.12;           // behind the camera (off-screen)
  var HURDLE_H = 150, JUMP_H = 190;   // world px: hurdle height, peak jump height
  var SCROLL_TO_Z = 0.03;      // one unit of frame.scroll moves the world this much z

  function pscale(z) {
    var d = 1 + z * K;
    if (d < 0.25) { d = 0.25; }
    return 1 / d;
  }
  function PX(wx, z) { return VX + wx * pscale(z); }
  function PY(wy, z) { return VY + wy * pscale(z); }

  /* ---- canvas state ------------------------------------------------------ */
  var canvas = null, ctx = null;
  var cw = 0, ch = 0, scale = 1, ox = 0, oy = 0, contW = 0, contH = 0;
  var bgCanvas = null, bgKey = '';
  var bgStore = [];                                // [{ key, c, used }] at most BG_KEEP painted backgrounds
  var BG_KEEP = 3, bgTick = 0;
  var hasPerf = typeof performance !== 'undefined' && performance && typeof performance.now === 'function';
  function nowMs() { return hasPerf ? performance.now() : Date.now(); }
  /* Everything that is built (a canvas made, a sprite or background painted) is reported: api.onBuild(what, ms). */
  function noteBuild(what, t0) {
    api.builds++;
    if (typeof api.onBuild === 'function') { try { api.onBuild(what, nowMs() - t0); } catch (e) { /* a report only */ } }
  }
  var last = null;             // last draw call, replayed on resize
  var widthCache = {}, widthCount = 0;
  var shadeCache = {};

  /* ---- quality: backing-store resolution ---------------------------------
     The canvas backing store may be smaller than the screen and is stretched by CSS.
     All drawing stays in logical 1920x1080 units (one transform), so only sharpness changes.
     Stored in localStorage 'runplay.quality' (and 'runplay.desync'); ?q=0.667 / ?desync=1 override. */
  var QUALITY_STEPS = [1, 0.75, 2 / 3, 0.5];
  var qScale = 1, wantDesync = false, gotDesync = false;

  function snapQuality(v) {
    v = parseFloat(v);
    if (isNaN(v)) { return 1; }
    var best = 1, d = 9;
    for (var i = 0; i < QUALITY_STEPS.length; i++) {
      if (Math.abs(QUALITY_STEPS[i] - v) < d) { d = Math.abs(QUALITY_STEPS[i] - v); best = QUALITY_STEPS[i]; }
    }
    return best;
  }
  function stored(key) {
    try { return root.localStorage ? root.localStorage.getItem(key) : null; } catch (e) { return null; }
  }
  function query(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(String((root.location && root.location.search) || ''));
    return m ? m[1] : null;
  }
  function readQualitySettings(opts) {
    var q = query('q'), d = query('desync');
    if (q === null) { q = stored('runplay.quality'); }
    if (q === null && opts && opts.quality !== undefined) { q = opts.quality; }
    if (d === null) { d = stored('runplay.desync'); }
    if (d === null && opts && opts.desync !== undefined) { d = opts.desync ? '1' : '0'; }
    qScale = q === null ? 1 : snapQuality(q);
    wantDesync = d === '1' || d === 'true';
  }
  /* setQuality({ scale: 0.667, desync: false, save: true }) - scale applies at once;
     desync needs a new canvas context, so the return value is true when a page reload is needed. */
  function setQuality(o) {
    o = o || {};
    var needReload = false;
    if (o.scale !== undefined && o.scale !== null) {
      qScale = snapQuality(o.scale);
      if (o.save) { try { root.localStorage.setItem('runplay.quality', String(Math.round(qScale * 1000) / 1000)); } catch (e) {} }
    }
    if (o.desync !== undefined && o.desync !== null) {
      var want = !!o.desync;
      if (o.save) { try { root.localStorage.setItem('runplay.desync', want ? '1' : '0'); } catch (e2) {} }
      if (want !== wantDesync) { wantDesync = want; needReload = true; }
    }
    resize();
    return needReload;
  }
  function quality() {
    return { scale: Math.round(qScale * 1000) / 1000, width: cw, height: ch, desync: gotDesync, opaque: true };
  }

  var sizedFor = null, cssW = 0, cssH = 0;
  function resize() {
    if (!canvas) { return; }
    var w = root.innerWidth || 1920, h = root.innerHeight || 1080;
    var ratio = root.devicePixelRatio || 1;
    if (w * ratio > 1920) { ratio = 1920 / w; }       // never render more than 1920 wide
    ratio *= qScale;                                  // lower quality = fewer pixels, CSS stretches them
    var nw = Math.max(16, Math.round(w * ratio)), nh = Math.max(9, Math.round(h * ratio));
    // A resize event that changes nothing (TV browsers send them when their own bars or pointer come and go)
    // must not empty the canvas and every cache: that would mean repainting and rebuilding in the middle of a run.
    if (nw === cw && nh === ch && canvas.width === cw && canvas.height === ch && sizedFor === canvas &&
        cssW === w && cssH === h) { return; }
    sizedFor = canvas; cssW = w; cssH = h;
    var t0 = nowMs();
    cw = nw;
    ch = nh;
    canvas.width = cw;
    canvas.height = ch;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var s = Math.min(cw / W, ch / H);
    contW = Math.max(1, Math.round(W * s));
    scale = contW / W;
    contH = Math.max(1, Math.round(H * scale));
    ox = Math.floor((cw - contW) / 2);
    oy = Math.floor((ch - contH) / 2);
    bgKey = '';
    bgStore = [];
    warmCanvas = null;
    dropSigns();                                   // made for the old size: rebuilt (prepStep, or when next drawn)
    noteBuild('resize:' + cw + 'x' + ch, t0);
    if (last) { last.fn(last.arg); }
  }

  function init(c, opts) {
    canvas = c;
    readQualitySettings(opts);
    ctx = null;
    gotDesync = false;
    // Opaque canvas (no blending with the page). desynchronized is opt-in and feature-tested:
    // old Chromium ignores unknown attributes, and getContextAttributes says what we really got.
    try { ctx = c.getContext('2d', wantDesync ? { alpha: false, desynchronized: true } : { alpha: false }); } catch (e) { ctx = null; }
    if (!ctx) { ctx = c.getContext('2d'); }
    try {
      if (ctx.getContextAttributes) { gotDesync = !!ctx.getContextAttributes().desynchronized; }
    } catch (e2) { gotDesync = false; }
    root.addEventListener('resize', resize);
    resize();
  }

  /* Paint the cached static background, then switch to logical coordinates. */
  function bgFor(key, painter) {
    var i, e = null, t0;
    for (i = 0; i < bgStore.length; i++) { if (bgStore[i].key === key) { e = bgStore[i]; break; } }
    if (!e) {
      t0 = nowMs();
      if (bgStore.length < BG_KEEP) {
        e = { key: '', c: document.createElement('canvas'), used: 0 };
        bgStore.push(e);
      } else {                                     // repaint the one not used for longest: no new canvas
        e = bgStore[0];
        for (i = 1; i < bgStore.length; i++) { if (bgStore[i].used < e.used) { e = bgStore[i]; } }
      }
      e.c.width = contW;
      e.c.height = contH;
      var g = e.c.getContext('2d', { alpha: false }) || e.c.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      e.key = '';
      if (typeof painter === 'function') { painter(g); }
      else { painter.drawStatic(g, HELP); }               // an environment
      e.key = key;
      noteBuild('bg:' + key, t0);
    }
    e.used = ++bgTick;
    return e.c;
  }
  function begin(key, painter) {
    if (bgKey !== key || !bgCanvas) {
      bgCanvas = bgFor(key, painter);
      bgKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(bgCanvas, ox, oy);
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }

  /* Letterbox bars (also hides anything that spilled past the stage). */
  function end() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = INK;
    if (ox > 0) { ctx.fillRect(0, 0, ox, ch); ctx.fillRect(ox + contW, 0, cw - ox - contW, ch); }
    if (oy > 0) { ctx.fillRect(0, 0, cw, oy); ctx.fillRect(0, oy + contH, cw, ch - oy - contH); }
  }

  /* ---- small drawing helpers --------------------------------------------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function font(size) { return 'bold ' + Math.round(size) + 'px ' + FONT; }

  /* Text width at a given size (measured once at 100px and cached). */
  function tw(g, text, size) {
    var w = widthCache[text];
    if (w === undefined) {
      if (widthCount > 400) { widthCache = {}; widthCount = 0; }
      g.font = font(100);
      w = g.measureText(text).width;
      widthCache[text] = w;
      widthCount++;
    }
    return w * size / 100;
  }
  function fitSize(g, text, maxSize, maxW) {
    var w = tw(g, text, 100);
    if (w <= 0) { return maxSize; }
    return Math.min(maxSize, maxW / w * 100);
  }
  function text(g, str, x, y, size, fill, align) {
    g.font = font(size);
    g.textAlign = align || 'center';
    g.textBaseline = 'middle';
    g.fillStyle = fill;
    g.fillText(str, x, y + size * 0.04);
  }
  function outlineText(g, str, x, y, size, fill, lw) {
    g.font = font(size);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.lineWidth = lw;
    g.strokeText(str, x, y + size * 0.04);
    g.fillStyle = fill;
    g.fillText(str, x, y + size * 0.04);
  }

  function rr(g, x, y, w, h, r) {
    if (r > w / 2) { r = w / 2; }
    if (r > h / 2) { r = h / 2; }
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.arcTo(x + w, y, x + w, y + r, r);
    g.lineTo(x + w, y + h - r);
    g.arcTo(x + w, y + h, x + w - r, y + h, r);
    g.lineTo(x + r, y + h);
    g.arcTo(x, y + h, x, y + h - r, r);
    g.lineTo(x, y + r);
    g.arcTo(x, y, x + r, y, r);
    g.closePath();
  }
  function box(g, x, y, w, h, r, fill, lw, stroke) {
    rr(g, x, y, w, h, r);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = stroke || INK; g.lineWidth = lw; g.stroke(); }
  }
  /* Cream card with a flat offset "shadow". */
  function panel(g, x, y, w, h, r, fill, lw, drop) {
    rr(g, x, y + drop, w, h, r);
    g.fillStyle = 'rgba(31,33,64,0.28)';
    g.fill();
    box(g, x, y, w, h, r, fill, lw);
  }
  function circle(g, x, y, r, fill, lw, stroke) {
    g.beginPath();
    g.arc(x, y, r, 0, 6.2832);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = stroke || INK; g.lineWidth = lw; g.stroke(); }
  }
  function oval(g, x, y, rx, ry, fill, lw) {
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    g.beginPath();
    g.arc(0, 0, rx, 0, 6.2832);
    g.restore();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = INK; g.lineWidth = lw; g.stroke(); }
  }
  function poly(g, pts, fill, lw, stroke) {
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (var i = 2; i < pts.length; i += 2) { g.lineTo(pts[i], pts[i + 1]); }
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = stroke || INK; g.lineWidth = lw; g.stroke(); }
  }
  /* Four-point polygon without allocating an array (used many times per frame). */
  function quad(g, ax, ay, bx, by, cx, cy, dx, dy, fill, lw) {
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.lineTo(cx, cy);
    g.lineTo(dx, dy);
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = INK; g.lineWidth = lw; g.stroke(); }
  }
  function seg(g, x1, y1, x2, y2, stroke, lw) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
  function starPath(g, cx, cy, R) {
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -1.5708 + i * 0.62832;
      var r = (i % 2) ? R * 0.5 : R;
      var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i) { g.lineTo(x, y); } else { g.moveTo(x, y); }
    }
    g.closePath();
  }
  function star(g, cx, cy, R, fill, lw) {
    starPath(g, cx, cy, R);
    g.fillStyle = fill;
    g.fill();
    if (lw) { g.strokeStyle = INK; g.lineWidth = lw; g.stroke(); }
  }
  function heartPath(g, cx, cy, s) {
    g.beginPath();
    g.moveTo(cx, cy + s * 0.9);
    g.bezierCurveTo(cx - s * 1.5, cy - s * 0.1, cx - s * 0.9, cy - s * 1.15, cx, cy - s * 0.45);
    g.bezierCurveTo(cx + s * 0.9, cy - s * 1.15, cx + s * 1.5, cy - s * 0.1, cx, cy + s * 0.9);
    g.closePath();
  }
  function tick(g, x, y, r) {
    circle(g, x, y, r, MINT, 6);
    g.beginPath();
    g.moveTo(x - r * 0.45, y);
    g.lineTo(x - r * 0.1, y + r * 0.36);
    g.lineTo(x + r * 0.48, y - r * 0.34);
    g.strokeStyle = '#fff';
    g.lineWidth = r * 0.3;
    g.stroke();
  }
  /* Pip, the star host. */
  function pip(g, cx, cy, R, muted) {
    star(g, cx, cy, R, muted ? GREY2 : YEL, Math.max(4, R * 0.11));
    var e = R * 0.09;
    if (muted) {
      seg(g, cx - R * 0.27, cy - R * 0.02, cx - R * 0.1, cy - R * 0.02, INK, e);
      seg(g, cx + R * 0.1, cy - R * 0.02, cx + R * 0.27, cy - R * 0.02, INK, e);
      seg(g, cx - R * 0.1, cy + R * 0.24, cx + R * 0.1, cy + R * 0.24, INK, e);
    } else {
      circle(g, cx - R * 0.19, cy - R * 0.04, e, INK, 0);
      circle(g, cx + R * 0.19, cy - R * 0.04, e, INK, 0);
      g.beginPath();
      g.arc(cx, cy + R * 0.1, R * 0.2, 0.35, 2.79);
      g.strokeStyle = INK;
      g.lineWidth = e * 0.9;
      g.stroke();
    }
  }

  /* Darken (amt < 0) or lighten (amt > 0) a #RRGGBB colour. */
  function shade(hex, amt) {
    var key = hex + amt;
    var out = shadeCache[key];
    if (out) { return out; }
    out = hex;
    if (typeof hex === 'string' && hex.length === 7 && hex.charAt(0) === '#') {
      var n = parseInt(hex.slice(1), 16);
      if (!isNaN(n)) {
        var c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        for (var i = 0; i < 3; i++) {
          c[i] = Math.round(amt < 0 ? c[i] * (1 + amt) : c[i] + (255 - c[i]) * amt);
        }
        out = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
      }
    }
    shadeCache[key] = out;
    return out;
  }

  /* ---- environments ------------------------------------------------------ */
  function wallQuad(g, side, z0, z1, y0, y1, fill, lw) {
    var s0 = pscale(z0), s1 = pscale(z1), x = side * WALLX;
    quad(g, VX + x * s0, VY + y0 * s0, VX + x * s1, VY + y0 * s1,
         VX + x * s1, VY + y1 * s1, VX + x * s0, VY + y1 * s0, fill, lw);
  }
  function floorQuad(g, x0, x1, z0, z1, fill, lw) {
    var s0 = pscale(z0), s1 = pscale(z1);
    quad(g, VX + x0 * s0, VY + GROUND * s0, VX + x1 * s0, VY + GROUND * s0,
         VX + x1 * s1, VY + GROUND * s1, VX + x0 * s1, VY + GROUND * s1, fill, lw);
  }
  /* Calls fn(k, zNear, zFar) for every slab of depth `period` between ZNEAR and zFar,
     nearest last. k is the slab's absolute index, so colours stay attached as it moves. */
  function slabs(sz, period, zFar, fn) {
    var k0 = Math.floor((ZNEAR + sz) / period);
    var k1 = Math.floor((zFar + sz) / period);
    for (var k = k1; k >= k0; k--) {
      var a = k * period - sz, b = a + period;
      if (a < ZNEAR) { a = ZNEAR; }
      if (b > zFar) { b = zFar; }
      if (b - a > 0.0005) { fn(k, a, b); }
    }
  }
  function mod(n, m) { return ((n % m) + m) % m; }

  /* Room shell shared by the school corridor and the house hallway. */
  function roomShell(g, c) {
    g.fillStyle = c.wall;
    g.fillRect(0, 0, W, H);
    var bx0 = PX(-WALLX, 1), bx1 = PX(WALLX, 1), by0 = PY(CEIL, 1), by1 = PY(GROUND, 1);
    poly(g, [PX(-WALLX, ZNEAR), PY(CEIL, ZNEAR), PX(WALLX, ZNEAR), PY(CEIL, ZNEAR), bx1, by0, bx0, by0], c.ceil);
    poly(g, [PX(-WALLX, ZNEAR), PY(GROUND, ZNEAR), PX(WALLX, ZNEAR), PY(GROUND, ZNEAR), bx1, by1, bx0, by1], c.floor);
    g.fillStyle = c.back;
    g.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
  }
  function roomEdges(g) {
    for (var sd = -1; sd <= 1; sd += 2) {
      seg(g, PX(sd * WALLX, 1), PY(GROUND, 1), PX(sd * WALLX, ZNEAR), PY(GROUND, ZNEAR), INK, 6);
      seg(g, PX(sd * WALLX, 1), PY(CEIL, 1), PX(sd * WALLX, ZNEAR), PY(CEIL, ZNEAR), INK, 5);
    }
  }

  var LOCKER_COLS = [SKY, MINT, YEL];
  var HOUSE_DOORS = [COR, PUR, SKY, YEL];

  /* ---- environment plug-ins ------------------------------------------------
     An environment is { id, drawStatic(ctx, h), drawScroll(ctx, frame, h) }.
     See tv/envs/README.md. The three built-in ones below use the same API. */
  var ENVS = {};

  function registerEnv(def) {
    if (!def || typeof def.id !== 'string' || !def.id || typeof def.drawStatic !== 'function') { return false; }
    ENVS[def.id] = def;
    for (var bi = 0; bi < bgStore.length; bi++) { if (bgStore[bi].key === 'env:' + def.id) { bgStore[bi].key = ''; bgStore[bi].used = 0; } }
    if (bgKey === 'env:' + def.id) { bgKey = ''; }      // repaint if it replaces the one on screen
    return true;
  }

  registerEnv({
      id: 'school',
      drawStatic: function (g, h) {
        roomShell(g, { wall: '#FFEFD0', ceil: '#FFFDF6', floor: '#E9E2FF', back: '#FFE0A6' });
        var sd, i;
        // ceiling lights
        var L = [[-0.1, 0.02], [0.14, 0.26], [0.42, 0.6], [0.78, 0.95]];
        for (i = 0; i < L.length; i++) {
          var s0 = pscale(L[i][0]), s1 = pscale(L[i][1]);
          poly(g, [VX - 130 * s0, VY + CEIL * s0, VX + 130 * s0, VY + CEIL * s0,
                   VX + 130 * s1, VY + CEIL * s1, VX - 130 * s1, VY + CEIL * s1], '#FFF0A0', 3);
        }
        for (sd = -1; sd <= 1; sd += 2) {
          wallQuad(g, sd, ZNEAR, 1, -262, -228, COR, 0);          // stripe above the lockers
          wallQuad(g, sd, ZNEAR, 1, -228, 496, '#9ADFCB', 0);     // locker zone base
          wallQuad(g, sd, ZNEAR, 1, 496, GROUND, '#3A3D6B', 0);   // kick board
        }
        // far double door
        var dx0 = PX(-270, 1), dx1 = PX(270, 1), dy0 = PY(-60, 1), dy1 = PY(GROUND, 1);
        box(g, dx0, dy0, dx1 - dx0, dy1 - dy0, 6, PUR, 4);
        seg(g, VX, dy0, VX, dy1, INK, 3);
        box(g, dx0 + 10, dy0 + 10, 26, 32, 4, '#CDEBFF', 3);
        box(g, dx1 - 36, dy0 + 10, 26, 32, 4, '#CDEBFF', 3);
      },
      drawScroll: function (g, frame, h) {
        var sz = h.zOf(frame.scroll);
        slabs(sz, 0.14, 1, function (k, a, b) {
          if (mod(k, 2)) { floorQuad(g, -WALLX, WALLX, a, b, '#D9CEFF', 0); }
        });
        seg(g, PX(-300, 1), PY(GROUND, 1), PX(-300, ZNEAR), PY(GROUND, ZNEAR), '#fff', 8);
        seg(g, PX(300, 1), PY(GROUND, 1), PX(300, ZNEAR), PY(GROUND, ZNEAR), '#fff', 8);
        slabs(sz, 0.14, 1, function (k, a, b) {
          var sa = pscale(a), col = LOCKER_COLS[mod(k, 3)];
          var lw = Math.max(1.5, 5 * sa);
          var hz = a + (b - a) * 0.22, hs = pscale(hz);
          for (var sd = -1; sd <= 1; sd += 2) {
            wallQuad(g, sd, a, b, -228, 496, col, lw);
            if (sa > 0.3) {
              seg(g, VX + sd * WALLX * hs, VY + 130 * hs, VX + sd * WALLX * hs, VY + 190 * hs, INK, Math.max(2, 9 * hs));
            }
          }
        });
        roomEdges(g);
      }
  });

  registerEnv({
      id: 'house',
      drawStatic: function (g, h) {
        roomShell(g, { wall: '#BFEBD9', ceil: '#FFFDF6', floor: '#EDBE84', back: '#FFE9B8' });
        for (var sd = -1; sd <= 1; sd += 2) {
          wallQuad(g, sd, ZNEAR, 1, CEIL, -290, '#FFD9A0', 0);    // picture rail
          wallQuad(g, sd, ZNEAR, 1, 470, GROUND, '#FFFDF6', 0);   // skirting board
        }
        // far window
        var wx0 = PX(-300, 1), wx1 = PX(300, 1), wy0 = PY(-200, 1), wy1 = PY(180, 1);
        box(g, wx0, wy0, wx1 - wx0, wy1 - wy0, 6, '#CDEBFF', 4);
        seg(g, VX, wy0, VX, wy1, INK, 3);
        seg(g, wx0, (wy0 + wy1) / 2, wx1, (wy0 + wy1) / 2, INK, 3);
      },
      drawScroll: function (g, frame, h) {
        var sz = h.zOf(frame.scroll);
        slabs(sz, 0.1, 1, function (k, a, b) {
          if (mod(k, 2)) { floorQuad(g, -WALLX, WALLX, a, b, '#E0A96A', 0); }
        });
        // hallway rug
        floorQuad(g, -470, 470, ZNEAR, 1, '#B9A8FF', 5);
        slabs(sz, 0.2, 1, function (k, a, b) {
          var m = (b - a) * 0.3;
          if (b - a > 0.05) { floorQuad(g, -400, 400, a + m, b - m, '#CFC2FF', 0); }
        });
        slabs(sz, 0.3, 1, function (k, a, b) {
          var full = k * 0.3 - sz;            // un-clipped near edge of this slab
          var sa = pscale(a), lw = Math.max(1.5, 5 * sa), sd, z0, z1;
          for (sd = -1; sd <= 1; sd += 2) {
            // a room door ...
            z0 = Math.max(a, full + 0.02); z1 = Math.min(b, full + 0.15);
            if (z1 > z0) {
              wallQuad(g, sd, z0, z1, -250, 470, '#FFFDF6', lw);
              if (z1 - z0 > 0.03) {
                wallQuad(g, sd, z0 + 0.012, z1 - 0.012, -220, 470, HOUSE_DOORS[mod(k + (sd > 0 ? 2 : 0), 4)], lw * 0.8);
                var kz = z0 + 0.03, ks = pscale(kz);
                circle(g, VX + sd * WALLX * ks, VY + 150 * ks, Math.max(2, 13 * ks), YEL, Math.max(1, 4 * ks));
              }
            }
            // ... then a picture
            z0 = Math.max(a, full + 0.19); z1 = Math.min(b, full + 0.27);
            if (z1 - z0 > 0.02) {
              wallQuad(g, sd, z0, z1, -190, -20, YEL, lw);
              wallQuad(g, sd, z0 + 0.012, z1 - 0.012, -160, -50, mod(k, 2) ? '#CDEBFF' : '#FFD3D3', lw * 0.6);
            }
          }
        });
        roomEdges(g);
      }
  });

  registerEnv({
      id: 'playground',
      drawStatic: function (g, h) {
        g.fillStyle = '#BFE8FF';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#D6F1FF';
        g.fillRect(0, 250, W, 160);
        circle(g, 250, 190, 78, YEL, 7);
        var clouds = [[1640, 170, 1], [640, 250, 0.7], [1220, 290, 0.55]];
        for (var i = 0; i < clouds.length; i++) {
          var c = clouds[i], k = c[2];
          g.beginPath();
          g.arc(c[0] - 70 * k, c[1] + 10 * k, 44 * k, 1.5708, 4.7124);
          g.arc(c[0] - 20 * k, c[1] - 34 * k, 60 * k, 3.4, 5.9);
          g.arc(c[0] + 62 * k, c[1] + 4 * k, 50 * k, 4.7124, 1.5708);
          g.closePath();
          g.fillStyle = '#fff';
          g.fill();
          g.strokeStyle = INK;
          g.lineWidth = 7 * k + 2;
          g.stroke();
        }
        // far hills
        var hills = [[260, 190], [760, 150], [1250, 170], [1720, 210]];
        for (i = 0; i < hills.length; i++) { circle(g, hills[i][0], VY + 60, hills[i][1], '#5FCB8A', 6); }
        g.fillStyle = '#8EE0A0';
        g.fillRect(0, VY, W, H - VY);
        seg(g, 0, VY, W, VY, INK, 5);
        poly(g, [VX, VY, PX(WALLX, ZNEAR), PY(GROUND, ZNEAR), PX(-WALLX, ZNEAR), PY(GROUND, ZNEAR)], '#FFE39A');
      },
      drawScroll: function (g, frame, h) {
        var sz = h.zOf(frame.scroll);
        slabs(sz, 0.2, 2.6, function (k, a, b) {
          if (mod(k, 2)) {
            floorQuad(g, -5200, 5200, a, b, '#7BD692', 0);
            floorQuad(g, -WALLX, WALLX, a, b, '#FFD772', 0);
          }
        });
        seg(g, VX, VY, PX(-WALLX, ZNEAR), PY(GROUND, ZNEAR), INK, 6);
        seg(g, VX, VY, PX(WALLX, ZNEAR), PY(GROUND, ZNEAR), INK, 6);
        // side props, far to near
        var period = 0.34;
        var k0 = Math.floor((0.03 + sz) / period), k1 = Math.floor((1.9 + sz) / period);
        for (var k = k1; k >= k0; k--) {
          for (var sd = -1; sd <= 1; sd += 2) {
            var z = k * period - sz + (sd > 0 ? 0.17 : 0);
            if (z < 0.03 || z > 1.9) { continue; }
            var s = pscale(z);
            var kind = mod(k * 2 + (sd > 0 ? 1 : 0), 5);
            var wx = sd * (1180 + (mod(k, 2) ? 330 : 0));
            g.save();
            g.translate(VX + wx * s, VY + GROUND * s);
            g.scale(s * sd, s);
            if (z > 1.7) { g.globalAlpha = (1.9 - z) / 0.2; }
            prop(g, kind);
            g.restore();
          }
        }
      }
  });

  /* Playground props, origin at the ground, drawn at scale 1 (x mirrored on the left). */
  function prop(g, kind) {
    if (kind === 0 || kind === 3) {            // tree
      box(g, -24, -230, 48, 230, 12, '#B9793F', 8);
      circle(g, -70, -300, 100, kind ? '#3FBF7F' : '#5FCB8A', 8);
      circle(g, 70, -310, 110, kind ? '#3FBF7F' : '#5FCB8A', 8);
      circle(g, 0, -400, 120, kind ? '#3FBF7F' : '#5FCB8A', 8);
    } else if (kind === 1) {                   // slide
      seg(g, -120, 0, -120, -400, INK, 30);
      seg(g, -120, 0, -120, -400, SKY, 16);
      seg(g, 0, 0, 0, -400, INK, 30);
      seg(g, 0, 0, 0, -400, SKY, 16);
      for (var y = -80; y > -400; y -= 90) { seg(g, -120, y, 0, y, INK, 12); }
      poly(g, [-150, -400, 30, -400, -60, -520], YEL, 8);
      poly(g, [0, -330, 60, -330, 330, -20, 250, 0], COR, 8);
    } else if (kind === 2) {                   // swing set
      seg(g, -200, 0, -120, -470, INK, 30); seg(g, -200, 0, -120, -470, PUR, 16);
      seg(g, 200, 0, 120, -470, INK, 30); seg(g, 200, 0, 120, -470, PUR, 16);
      seg(g, -150, -470, 150, -470, INK, 34); seg(g, -150, -470, 150, -470, PUR, 20);
      seg(g, -60, -460, -60, -150, INK, 8);
      seg(g, 60, -460, 60, -150, INK, 8);
      box(g, -80, -160, 160, 34, 12, YEL, 8);
    } else {                                   // bush with flowers
      circle(g, -90, -70, 80, '#3FBF7F', 8);
      circle(g, 90, -70, 80, '#3FBF7F', 8);
      circle(g, 0, -110, 110, '#3FBF7F', 8);
      circle(g, -60, -110, 20, COR, 6);
      circle(g, 50, -150, 20, '#fff', 6);
      circle(g, 80, -60, 20, YEL, 6);
    }
  }

  /* Unknown or broken environments fall back to the school. */
  function envOf(name) {
    var e = ENVS[name];
    return (e && !e.broken) ? e : ENVS.school;
  }

  /* Helpers handed to every environment as `h`. */
  var HELP = {
    W: W, H: H, VX: VX, VY: VY, GROUND: GROUND, CEIL: CEIL, WALLX: WALLX, LANE: LANE, FEET: FEET, ZNEAR: ZNEAR,
    INK: INK, PUR: PUR, YEL: YEL, COR: COR, MINT: MINT, SKY: SKY, CREAM: CREAM, FONT: FONT,
    pt: { x: 0, y: 0, s: 1 },
    scale: pscale,
    x: PX,
    y: PY,
    project: function (wx, wy, z) {
      var s = pscale(z), pt = HELP.pt;
      pt.x = VX + wx * s; pt.y = VY + wy * s; pt.s = s;
      return pt;
    },
    zOf: function (scroll) { return (scroll || 0) * SCROLL_TO_Z; },
    lw: function (base, z) { return Math.max(1.5, base * pscale(z)); },
    fade: function (z, zFar) { return clamp((zFar - z) / 0.15, 0, 1); },
    mod: mod, clamp: clamp, shade: shade,
    forEachSlab: function (scroll, spacing, fn, zFar) {
      slabs((scroll || 0) * SCROLL_TO_Z, spacing, zFar || 1, fn);
    },
    forEachProp: function (scroll, spacing, fn, zFar, zMin) {
      var sz = (scroll || 0) * SCROLL_TO_Z;
      var far = zFar || 1, near = (zMin === undefined || zMin === null) ? 0.03 : zMin;
      var k0 = Math.floor((near + sz) / spacing) - 1, k1 = Math.floor((far + sz) / spacing);
      for (var k = k1; k >= k0; k--) {
        for (var side = -1; side <= 1; side += 2) {
          var z = k * spacing - sz + (side > 0 ? spacing / 2 : 0);
          if (z >= near && z <= far) { fn(k, z, side); }
        }
      }
    },
    beginProp: function (g, wx, z, flip) {
      var s = pscale(z);
      g.save();
      g.translate(VX + wx * s, VY + GROUND * s);
      g.scale(flip ? -s : s, s);
    },
    endProp: function (g) { g.restore(); },
    wallQuad: wallQuad,
    floorQuad: floorQuad,
    ceilQuad: function (g, x0, x1, z0, z1, fill, lw) {
      var s0 = pscale(z0), s1 = pscale(z1);
      quad(g, VX + x0 * s0, VY + CEIL * s0, VX + x1 * s0, VY + CEIL * s0,
           VX + x1 * s1, VY + CEIL * s1, VX + x0 * s1, VY + CEIL * s1, fill, lw);
    },
    room: roomShell,
    roomEdges: roomEdges,
    floorBands: function (g, scroll, spacing, fill, x0, x1, zFar) {
      var a = (x0 === undefined || x0 === null) ? -WALLX : x0, b = (x1 === undefined || x1 === null) ? WALLX : x1;
      slabs((scroll || 0) * SCROLL_TO_Z, spacing, zFar || 1, function (k, zn, zf) {
        if (mod(k, 2)) { floorQuad(g, a, b, zn, zf, fill, 0); }
      });
    },
    laneLines: function (g, color, lw, zFar) {
      var zf = zFar || 1;
      seg(g, PX(-300, zf), PY(GROUND, zf), PX(-300, ZNEAR), PY(GROUND, ZNEAR), color || '#fff', lw || 8);
      seg(g, PX(300, zf), PY(GROUND, zf), PX(300, ZNEAR), PY(GROUND, ZNEAR), color || '#fff', lw || 8);
    },
    rr: rr, box: box, circle: circle, oval: oval, poly: poly, quad: quad, seg: seg, star: star, text: text
  };

  /* Paints the cached static layer and the scrolling layer of an environment.
     A plug-in that throws is switched off and the school is drawn instead. */
  function paintEnv(g, name, frame) {
    var env = envOf(name);
    try {
      begin('env:' + env.id, env);
      if (env.drawScroll) { env.drawScroll(g, frame, HELP); }
    } catch (e) {
      if (env.id === 'school') { throw e; }
      env.broken = true;
      api.envError = env.id + ': ' + (e && e.message ? e.message : e);
      for (var i = 0; i < 12; i++) { g.restore(); }       // unwind anything it left saved
      env = ENVS.school;
      begin('env:school', env);
      env.drawScroll(g, frame, HELP);
    }
    // leave the context as the rest of the frame expects it
    g.setTransform(scale, 0, 0, scale, ox, oy);
    g.globalAlpha = 1;
    g.lineJoin = 'round';
    g.lineCap = 'round';
  }

  /* ---- runners ----------------------------------------------------------- */
  var SKINS = ['#C98B5E', '#D9A06C', '#F0C39E', '#8D5B3E'];
  var HAIRS = ['#3A2230', '#4A3020', '#2B2B3A', '#B5651D'];
  var PANTS = '#3A3D6B';

  /* Pickable looks. All original, simple designs; the player's colour is the main costume colour. */
  var AVATARS = [
    { id: 'kid', title: { en: 'Runner', es: 'Corredor' } },
    { id: 'robot', title: { en: 'Robot', es: 'Robot' } },
    { id: 'hero', title: { en: 'Superhero', es: 'Superh\u00E9roe' } },
    { id: 'fairy', title: { en: 'Fairy', es: 'Hada' } },
    { id: 'grandparent', title: { en: 'Grandparent', es: 'Abuelo' } },
    { id: 'giant', title: { en: 'Giant', es: 'Gigante' } },
    { id: 'princess', title: { en: 'Princess', es: 'Princesa' } },
    { id: 'prince', title: { en: 'Prince', es: 'Pr\u00EDncipe' } },
    { id: 'doll', title: { en: 'Doll', es: 'Mu\u00F1eca' } },
    { id: 'bear', title: { en: 'Mama Bear', es: 'Mam\u00E1 Osa' } },
    { id: 'baby', title: { en: 'Baby', es: 'Beb\u00E9' } }
  ];
  var METAL = '#B9C2D3', METAL_D = '#7C869C', METAL_L = '#E3E8F1';
  var FUR = '#A9713F', FUR_D = '#7A4E28', FUR_L = '#DDB07E', BOOT = '#5B4030';
  var LOOKS = { kid: 1, robot: 1, hero: 1, fairy: 1, grandparent: 1, giant: 1, princess: 1, prince: 1, doll: 1, bear: 1, baby: 1 };

  function look(p, idx) {
    var av = p.avatar;
    if (typeof av !== 'string' || !LOOKS.hasOwnProperty(av)) {
      av = p.kind === 'grownup' ? 'grandparent' : 'kid';          // no / unknown avatar: as before
    }
    var grown = av === 'grandparent';
    var tall = grown || p.kind === 'grownup';
    var giant = av === 'giant', bear = av === 'bear', baby = av === 'baby';
    // hair: 0 buns, 1 tuft, 2 ponytail, 3 long down the back, 4 short, 5 pigtails with bows
    var style = av === 'fairy' ? 2 : (av === 'princess' ? 3 : (av === 'prince' ? 4 : (av === 'doll' ? 5 : (giant ? 1 : idx % 3))));
    return {
      av: av,
      grown: grown,
      color: p.color || PUR,
      skin: grown ? '#EDBE98' : (bear ? FUR : SKINS[idx % SKINS.length]),
      hair: grown ? '#D5D7E0' : (bear ? FUR : HAIRS[idx % HAIRS.length]),
      style: style,
      // a giant is about 1.2x a runner of the same kind (a kid giant is a big kid)
      sc: baby ? 0.8 : (giant ? (tall ? 1.1 : 0.98) : (tall ? 0.94 : 0.82)),
      up: baby ? 0 : (tall ? 46 : (giant ? 14 : 0)),   // extra leg length
      duck: grown ? 0.46 : (giant ? (tall ? 0.56 : 0.5) : 0.42),   // how far a duck squashes: a giant must still fit under the bar
      h: baby ? 338 : 0                    // own height (pram); 0 = a standing runner
    };
  }

  function limb(g, x1, y1, x2, y2, col) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.strokeStyle = INK;
    g.lineWidth = 46;
    g.stroke();
    g.strokeStyle = col;
    g.lineWidth = 30;
    g.stroke();
  }

  /* The baby: a pram seen from behind, rolling down its lane in the player's colour. Drawn in the
     runner's local frame (origin at the ground, y up is negative). The hood is at the far end, the
     push handle nearest; a little head, a tuft of hair and a hand with a rattle peek over the rim.
     happy = 0..1 while celebrating (the rattle shakes faster). No legs, never tips over. */
  function drawPram(g, lk, idx, timeMs, sw, happy) {
    var body = lk.color, dark = shade(body, -0.26), roll = timeMs * 0.02 + idx;
    var i, x, ty;
    // wheels (seen edge-on): the far pair peeks out inside the near pair; tread marks roll
    box(g, -70, -50, 20, 44, 9, INK, 0);
    box(g, 50, -50, 20, 44, 9, INK, 0);
    seg(g, -84, -34, 84, -34, INK, 10);                                           // axle
    for (i = 0; i < 2; i++) {
      x = i ? 74 : -104;
      box(g, x, -68, 30, 68, 13, '#4A4E78', 7);
      ty = -60 + ((roll * 9) % 26 + 26) % 26;
      seg(g, x + 6, ty, x + 24, ty, INK, 5);
      if (ty + 26 < -8) { seg(g, x + 6, ty + 26, x + 24, ty + 26, INK, 5); }
    }
    // hood (far end): from behind we look into it, so the baby shows against its dark inside
    g.beginPath();
    g.arc(0, -190, 102, 3.1416, 0);
    g.closePath();
    g.fillStyle = dark;
    g.fill();
    g.strokeStyle = INK; g.lineWidth = 8; g.stroke();
    g.beginPath();
    g.arc(0, -190, 78, 3.1416, 0);
    g.closePath();
    g.fillStyle = shade(body, -0.55);
    g.fill();
    g.lineWidth = 5; g.stroke();
    // the baby: head with a tuft, and a hand with a rattle
    var wave = Math.sin(timeMs * (0.008 + 0.022 * happy) + idx) * (8 + 14 * happy);
    circle(g, 0, -212, 40, lk.skin, 7);
    poly(g, [-12, -248, -4, -272, 5, -250, 13, -266, 16, -246], lk.hair, 5);
    seg(g, 56, -206, 64 + wave * 0.5, -250 - Math.abs(wave) * 0.4, INK, 8);
    circle(g, 66 + wave * 0.5, -260 - Math.abs(wave) * 0.4, 15, YEL, 6);
    circle(g, 54, -202, 13, lk.skin, 6);
    // basket (near end) with a soft rim and a dotted trim
    box(g, -96, -196, 192, 140, 46, body, 8);
    box(g, -96, -204, 192, 30, 15, '#fff', 7);
    for (i = -2; i <= 2; i++) { circle(g, i * 34, -110, 9, '#fff', 0); }
    // push handle, nearest the viewer: tall posts and a grip above the hood
    seg(g, -88, -100, -114, -312, INK, 15);
    seg(g, 88, -100, 114, -312, INK, 15);
    seg(g, -88, -100, -114, -312, METAL_L, 6);
    seg(g, 88, -100, 114, -312, METAL_L, 6);
    box(g, -128, -330, 256, 26, 13, COR, 7);
  }

  /* Draws one runner from behind. Returns nothing; the name tag is drawn un-rotated above. */
  function drawRunner(g, p, idx, cx, ground, timeMs, tagOnly) {
    var lk = look(p, idx);
    var pose = p.pose || 'run';
    if (lk.av === 'baby' && pose === 'oops') { pose = 'run'; }     // the pram never stumbles
    var t = clamp(p.poseT === undefined || p.poseT === null ? 0.5 : p.poseT, 0, 1);
    var arc = Math.sin(Math.PI * t);
    var hold = Math.min(1, arc * 1.8);
    hold = hold * hold * (3 - 2 * hold);               // eased: no kink entering or leaving a pose
    var ph = timeMs * 0.0165 + idx * 2.1;
    var sw = Math.sin(ph);
    // the run cycle is always computed; every other pose is blended in and out of it
    // by w, so nothing snaps on the frame a pose starts or ends (poseT 0 and 1 = running)
    var dy = -Math.abs(sw) * 8, dx = 0, rot = 0, sqx = 1, sqy = 1;
    var liftL = Math.max(0, sw), liftR = Math.max(0, -sw);
    var hlx = -108, hly = -190 + sw * 46, hrx = 108, hry = -190 - sw * 46;
    var w = 0, pdy = 0, pL = 0, pR = 0, plx = hlx, ply = hly, prx = hrx, pry = hry;

    if (pose === 'jump') {
      w = hold; pdy = -arc * JUMP_H; pL = 0.75; pR = 0.55;
      plx = -118; prx = 118; ply = pry = -340;
    } else if (pose === 'duck') {
      w = hold;
      sqy = 1 - lk.duck * hold; sqx = 1 + 0.14 * hold;
      plx = -122; prx = 122; ply = pry = -200;
    } else if (pose === 'left' || pose === 'right') {
      var dir = pose === 'left' ? -1 : 1;
      w = hold; pdy = dy; pL = liftL; pR = liftR;      // legs keep running
      dx = dir * 60 * hold; rot = dir * 0.18 * hold;
      plx = hlx; prx = hrx; ply = -190 - dir * 70; pry = -190 + dir * 70;
    } else if (pose === 'oops') {
      w = Math.min(1, t * 6, (1 - t) * 6); w = w * w * (3 - 2 * w);
      rot = Math.sin(timeMs * 0.018) * 0.13 * w;
      plx = -126; prx = 126;
      ply = -300 + Math.sin(timeMs * 0.03) * 45; pry = -300 - Math.sin(timeMs * 0.03) * 45;
    } else if (pose === 'cheer') {
      w = Math.min(1, t * 6, (1 - t) * 6); w = w * w * (3 - 2 * w);
      pdy = -Math.abs(Math.sin(timeMs * 0.008 + idx)) * 36;
      plx = -120; prx = 120;
      ply = -345 + Math.sin(timeMs * 0.02) * 12; pry = -345 - Math.sin(timeMs * 0.02) * 12;
    }
    if (w > 0) {
      dy += (pdy - dy) * w;
      liftL += (pL - liftL) * w; liftR += (pR - liftR) * w;
      hlx += (plx - hlx) * w; hly += (ply - hly) * w;
      hrx += (prx - hrx) * w; hry += (pry - hry) * w;
    }

    var up = lk.up, sc = lk.sc;
    var headTop = (lk.h ? lk.h : 412 + up + (lk.grown ? 16 : 30)) * sc * sqy;
    var tagY = ground + dy - headTop - 44;
    if (lk.av === 'giant' && tagY < 236) { tagY = 236; }   // a jumping giant's name stays below the banner

    if (!tagOnly) {
      // ground ring + shadow
      if (p.highlight) {
        oval(g, cx, ground + 2, 150, 36, null, 0);
        g.globalAlpha = 0.35; g.fillStyle = lk.color; g.fill(); g.globalAlpha = 1;
        if (g.setLineDash) { g.setLineDash([26, 16]); }
        g.strokeStyle = '#fff'; g.lineWidth = 8; g.stroke();
        if (g.setLineDash) { g.setLineDash([]); }
      }
      var sh = 1 + dy / 420;
      oval(g, cx + dx, ground + 4, 100 * sc * sh, 20 * sc * sh, 'rgba(31,33,64,0.22)', 0);

      g.save();
      g.translate(cx + dx, ground + dy);
      if (rot) { g.rotate(rot); }
      g.scale(sc * sqx, sc * sqy);

      var av = lk.av, body = lk.color;
      if (av === 'baby') {
        drawPram(g, lk, idx, timeMs, sw, pose === 'cheer' ? w : 0);
        g.restore();
        return;
      }
      var robot = av === 'robot';
      var giant = av === 'giant', princess = av === 'princess', prince = av === 'prince', doll = av === 'doll', bear = av === 'bear';
      var armCol = robot ? METAL : (bear ? FUR : body);
      var handCol = robot ? METAL_D : (bear ? FUR_D : lk.skin);
      var legCol = robot ? METAL : (lk.grown ? '#8B6B4A' : (av === 'hero' ? shade(body, -0.35) : (av === 'fairy' ? lk.skin : PANTS)));
      var shoeCol = av === 'hero' ? YEL : ((robot || av === 'fairy') ? body : '#fff');
      var soleCol = av === 'hero' ? '#E0A82A' : YEL;
      var handR = giant ? 23 : 17;
      if (giant) { legCol = '#7A5A3C'; shoeCol = BOOT; soleCol = '#3E2B20'; }
      else if (princess) { legCol = lk.skin; shoeCol = body; }
      else if (prince) { legCol = shade(body, -0.45); shoeCol = BOOT; soleCol = '#3E2B20'; }
      else if (doll) { legCol = '#fff'; shoeCol = body; soleCol = shade(body, -0.3); }
      else if (bear) { legCol = FUR; shoeCol = FUR_D; soleCol = FUR_L; }

      if (av === 'fairy') {                   // fluttering wings, behind everything
        var fl = 0.8 + 0.2 * Math.sin(timeMs * 0.03 + idx);
        var wing = shade(body, 0.62);
        oval(g, -102 * fl, -268 - up, 62 * fl, 46, wing, 6);
        oval(g, 102 * fl, -268 - up, 62 * fl, 46, wing, 6);
        oval(g, -84 * fl, -198 - up, 42 * fl, 30, wing, 6);
        oval(g, 84 * fl, -198 - up, 42 * fl, 30, wing, 6);
      }

      // arms (behind the body)
      limb(g, -62, -262 - up, hlx, hly - up, armCol);
      limb(g, 62, -262 - up, hrx, hry - up, armCol);
      if (lk.grown) {                         // elbow patches
        oval(g, (-62 + hlx) / 2, (-262 + hly) / 2 - up, 11, 15, '#8B6B4A', 4);
        oval(g, (62 + hrx) / 2, (-262 + hry) / 2 - up, 11, 15, '#8B6B4A', 4);
      } else if (robot) {                     // elbow joints
        circle(g, (-62 + hlx) / 2, (-262 + hly) / 2 - up, 13, METAL_D, 5);
        circle(g, (62 + hrx) / 2, (-262 + hry) / 2 - up, 13, METAL_D, 5);
      } else if (av === 'fairy') {            // wand in the right hand
        seg(g, hrx + 3, hry - up + 14, hrx + 34, hry - up - 52, INK, 9);
        star(g, hrx + 38, hry - up - 62, 26, YEL, 5);
      }
      circle(g, hlx - 3, hly - up + 14, handR, handCol, 7);
      circle(g, hrx + 3, hry - up + 14, handR, handCol, 7);

      // legs + shoes
      for (var i = 0; i < 2; i++) {
        var lx = i ? 6 : -46, lift = i ? liftR : liftL;
        var bottom = -18 - lift * (70 + up * 0.5);
        box(g, lx, -152 - up, 40, bottom + 152 + up, 14, legCol, 7);
        if (robot) { seg(g, lx + 4, (bottom - 152 - up) / 2, lx + 36, (bottom - 152 - up) / 2, INK, 6); }   // knee joint
        if (doll) {                           // striped stockings
          for (var sy = -112 - up; sy < bottom - 18; sy += 34) { seg(g, lx + 5, sy, lx + 35, sy, COR, 9); }
        }
        if (giant) {                          // chunky boots with a cuff
          if (lift > 0.45) { oval(g, lx + 20, bottom + 8, 33, 25, soleCol, 7); }
          else { box(g, lx - 14, bottom - 26, 68, 46, 16, shoeCol, 7); seg(g, lx - 8, bottom - 22, lx + 48, bottom - 22, '#8A6748', 9); }
        } else if (lk.grown) {                       // fluffy slippers
          oval(g, lx + 20, bottom + 4, 34, 20, COR, 7);
          circle(g, lx + 20, bottom - 4, 11, '#fff', 5);
        } else if (lift > 0.45) {             // sole of the lifted shoe
          oval(g, lx + 20, bottom + 8, 27, 21, soleCol, 7);
        } else {
          box(g, lx - 8, bottom - 14, 56, 32, 15, shoeCol, 7);
        }
      }

      // torso
      if (bear) { circle(g, 0, -146 - up, 22, FUR_L, 7); }                       // little round tail
      box(g, -72, -300 - up, 144, 172, robot ? 26 : 58, bear ? FUR : body, 8);
      if (giant) {                            // tunic: belt with a buckle, a stitched patch
        box(g, -72, -214 - up, 144, 28, 0, BOOT, 7);
        box(g, -18, -220 - up, 36, 40, 8, YEL, 6);
        box(g, 14, -280 - up, 42, 42, 8, shade(body, 0.4), 6);
        seg(g, 24, -259 - up, 46, -259 - up, INK, 5);
        seg(g, 35, -270 - up, 35, -248 - up, INK, 5);
      } else if (princess || doll) {          // gown / dress: the skirt swings with the stride
        var hemY = princess ? -64 - up * 0.45 : -112 - up * 0.8;
        var half = princess ? 122 : 108, sk = sw * (princess ? 14 : 9), sy0 = -204 - up;
        g.beginPath();
        g.moveTo(-64, sy0);
        g.lineTo(64, sy0);
        g.lineTo(half + sk, hemY);
        g.quadraticCurveTo(half * 0.66 + sk, hemY + 26, half * 0.33 + sk, hemY + 2);
        g.quadraticCurveTo(sk, hemY + 28, -half * 0.33 + sk, hemY + 2);
        g.quadraticCurveTo(-half * 0.66 + sk, hemY + 26, -half + sk, hemY);
        g.closePath();
        g.fillStyle = shade(body, princess ? 0.3 : 0.36);
        g.fill();
        g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
        var bowC = princess ? YEL : '#fff', bw2 = princess ? 34 : 62, bh2 = princess ? 22 : 40;
        if (princess) { seg(g, -62, sy0, 62, sy0, YEL, 12); }                    // sash
        poly(g, [0, sy0, -bw2, sy0 - bh2, -bw2, sy0 + bh2], bowC, 6);            // bow at the back
        poly(g, [0, sy0, bw2, sy0 - bh2, bw2, sy0 + bh2], bowC, 6);
        circle(g, 0, sy0, princess ? 11 : 16, bowC, 6);
      } else if (prince) {                    // short cape to the waist, gold collar
        var pj = pose === 'jump' ? w : 0, psw = sw * 10, phem = -176 - up - pj * 40;
        g.beginPath();
        g.moveTo(-58, -292 - up);
        g.lineTo(58, -292 - up);
        g.lineTo(84 + pj * 20 + psw, phem);
        g.quadraticCurveTo(42 + psw, phem + 22, psw, phem + 2);
        g.quadraticCurveTo(-42 + psw, phem + 22, -84 - pj * 20 + psw, phem);
        g.closePath();
        g.fillStyle = shade(body, -0.32);
        g.fill();
        g.strokeStyle = INK; g.lineWidth = 8; g.stroke();
        seg(g, -46, -290 - up, 46, -290 - up, YEL, 12);
      } else if (bear) {                      // scarf and an apron bow in the player's colour
        box(g, -62, -308 - up, 124, 34, 17, body, 7);
        box(g, 22, -292 - up, 30, 74, 12, body, 7);
        poly(g, [0, -178 - up, -46, -204 - up, -46, -152 - up], body, 6);
        poly(g, [0, -178 - up, 46, -204 - up, 46, -152 - up], body, 6);
        circle(g, 0, -178 - up, 13, body, 6);
      } else if (lk.grown) {                  // cardigan hem + argyle diamonds
        g.save();
        rr(g, -72, -300 - up, 144, 172, 58);
        g.clip();
        g.fillStyle = shade(body, -0.28);
        g.fillRect(-80, -168 - up, 160, 44);
        g.restore();
        box(g, -72, -300 - up, 144, 172, 58, null, 8);
        for (var d = -1; d <= 1; d++) {
          poly(g, [d * 40, -244 - up, d * 40 + 16, -220 - up, d * 40, -196 - up, d * 40 - 16, -220 - up], '#fff', 4);
        }
      } else if (robot) {                     // back panel with lights and a vent
        box(g, -46, -272 - up, 92, 92, 14, METAL_L, 6);
        circle(g, -22, -246 - up, 9, COR, 4);
        circle(g, 0, -246 - up, 9, YEL, 4);
        circle(g, 22, -246 - up, 9, MINT, 4);
        seg(g, -26, -216 - up, 26, -216 - up, INK, 6);
        seg(g, -26, -198 - up, 26, -198 - up, INK, 6);
      } else if (av === 'hero') {             // cape: sways with the stride, billows up on a jump
        var up2 = pose === 'jump' ? w : 0;
        var sway = sw * 16, hem = -108 - up - up2 * 74, flare = 24 + up2 * 44;
        g.beginPath();
        g.moveTo(-56, -292 - up);
        g.lineTo(56, -292 - up);
        g.lineTo(76 + flare + sway, hem);
        g.quadraticCurveTo(40 + sway, hem + 30, sway, hem + 4);
        g.quadraticCurveTo(-40 + sway, hem + 30, -76 - flare + sway, hem);
        g.closePath();
        g.fillStyle = shade(body, -0.3);
        g.fill();
        g.strokeStyle = INK; g.lineWidth = 8; g.stroke();
        star(g, sway * 0.4, (-292 - up + hem) / 2 - 6, 30, YEL, 5);
      } else if (av === 'fairy') {            // petal skirt
        g.beginPath();
        g.moveTo(-64, -176 - up);
        g.lineTo(64, -176 - up);
        g.lineTo(108, -108 - up);
        g.quadraticCurveTo(72, -84 - up, 36, -106 - up);
        g.quadraticCurveTo(0, -84 - up, -36, -106 - up);
        g.quadraticCurveTo(-72, -84 - up, -108, -108 - up);
        g.closePath();
        g.fillStyle = shade(body, 0.4);
        g.fill();
        g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
        seg(g, -60, -176 - up, 60, -176 - up, YEL, 10);
      } else {                                // hood
        g.beginPath();
        g.moveTo(-50, -294);
        g.quadraticCurveTo(0, -218, 50, -294);
        g.closePath();
        g.fillStyle = shade(body, -0.14);
        g.fill();
        g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
      }

      // head
      var hy = -350 - up;
      if (robot) {
        seg(g, 0, hy - 54, 0, hy - 80, INK, 8);                                   // antenna
        circle(g, 0, hy - 86, 12, (Math.floor(timeMs / 400) % 2) ? YEL : COR, 6);
        circle(g, -64, hy + 2, 13, METAL_D, 6);                                    // side bolts
        circle(g, 64, hy + 2, 13, METAL_D, 6);
        box(g, -60, hy - 56, 120, 112, 26, METAL_L, 8);
        box(g, -60, hy - 12, 120, 26, 0, body, 6);                                 // colour band
      } else if (bear) {                      // round ears, furry head
        circle(g, -46, hy - 46, 27, FUR, 8);
        circle(g, 46, hy - 46, 27, FUR, 8);
        circle(g, -46, hy - 46, 12, FUR_L, 0);
        circle(g, 46, hy - 46, 12, FUR_L, 0);
        circle(g, 0, hy, 64, FUR, 8);
      } else {
        circle(g, -62, hy + 4, 13, lk.skin, 6);
        circle(g, 62, hy + 4, 13, lk.skin, 6);
        circle(g, 0, hy, 62, lk.skin, 8);
      }
      if (lk.grown) {
        // grey hair around a shiny bald patch, three brave hairs on top
        circle(g, 0, hy, 62, lk.hair, 8);
        seg(g, -12, hy - 60, -20, hy - 88, INK, 6);
        seg(g, 0, hy - 62, 0, hy - 94, INK, 6);
        seg(g, 12, hy - 60, 22, hy - 86, INK, 6);
        oval(g, 0, hy - 34, 27, 18, lk.skin, 6);
        seg(g, -82, hy - 4, -66, hy - 8, INK, 7);      // glasses arms
        seg(g, 82, hy - 4, 66, hy - 8, INK, 7);
      } else if (!robot && !bear) {
        if (lk.style === 0) {                 // two buns
          circle(g, -46, hy - 54, 25, lk.hair, 7);
          circle(g, 46, hy - 54, 25, lk.hair, 7);
        } else if (lk.style === 1) {          // spiky tuft
          poly(g, [-24, hy - 54, -10, hy - 86, 2, hy - 60, 16, hy - 84, 28, hy - 52], lk.hair, 7);
        }
        if (av === 'fairy') {                 // tiara points above the hair
          poly(g, [-36, hy - 50, -26, hy - 86, -12, hy - 62, 0, hy - 92, 12, hy - 62, 26, hy - 86, 36, hy - 50], YEL, 6);
        } else if (princess) {                // small tiara with one gem; long hair down the back
          poly(g, [-28, hy - 52, -20, hy - 80, -9, hy - 64, 0, hy - 90, 9, hy - 64, 20, hy - 80, 28, hy - 52], YEL, 6);
          circle(g, 0, hy - 92, 8, COR, 4);
          box(g, -58, hy, 116, 150 + sw * 6, 44, lk.hair, 8);
        } else if (prince) {                  // crown
          poly(g, [-40, hy - 46, -40, hy - 92, -20, hy - 70, 0, hy - 98, 20, hy - 70, 40, hy - 92, 40, hy - 46], YEL, 7);
          circle(g, -40, hy - 94, 7, COR, 4);
          circle(g, 0, hy - 100, 7, COR, 4);
          circle(g, 40, hy - 94, 7, COR, 4);
        } else if (doll) {                    // two bunches with bows
          oval(g, -80, hy + 26 + sw * 4, 24, 42, lk.hair, 7);
          oval(g, 80, hy + 26 - sw * 4, 24, 42, lk.hair, 7);
        }
        g.beginPath();
        g.arc(0, hy, 62, 3.1416, 0);
        g.lineTo(62, hy + 30);
        g.quadraticCurveTo(0, hy + 62, -62, hy + 30);
        g.closePath();
        g.fillStyle = lk.hair; g.fill();
        g.strokeStyle = INK; g.lineWidth = 8; g.stroke();
        if (lk.style === 0) {
          oval(g, -40, hy - 40, 12, 8, YEL, 5);
          oval(g, 40, hy - 40, 12, 8, YEL, 5);
        } else if (lk.style === 2) {          // ponytail
          box(g, -20, hy + 36, 40, 70, 20, lk.hair, 7);
          box(g, -24, hy + 34, 48, 18, 9, YEL, 5);
        }
        if (doll) {                           // bows where the bunches are tied
          poly(g, [-60, hy - 8, -84, hy - 28, -84, hy + 12], body, 5);
          poly(g, [-60, hy - 8, -40, hy - 26, -40, hy + 10], body, 5);
          poly(g, [60, hy - 8, 84, hy - 28, 84, hy + 12], body, 5);
          poly(g, [60, hy - 8, 40, hy - 26, 40, hy + 10], body, 5);
        }
        if (av === 'hero') {                  // mask band tied at the back
          poly(g, [8, hy - 2, 44, hy + 30, 22, hy + 34], shade(body, -0.3), 6);
          poly(g, [-2, hy, 16, hy + 44, -8, hy + 38], shade(body, -0.3), 6);
          box(g, -64, hy - 16, 128, 28, 12, shade(body, -0.3), 7);
          circle(g, 4, hy - 2, 11, shade(body, -0.3), 6);
        }
      }
      g.restore();
      return;
    }

    // name tag (+ mark)
    var name = String(p.name || '');
    var size = 40;
    var nw = tw(g, name, size);
    var w = nw + 56, h = 58, tx = cx + dx;
    poly(g, [tx - 16, tagY + h / 2 - 4, tx, tagY + h / 2 + 18, tx + 16, tagY + h / 2 - 4], lk.color, 6);
    box(g, tx - w / 2, tagY - h / 2, w, h, h / 2, lk.color, 6);
    g.fillStyle = lk.color;
    g.fillRect(tx - 12, tagY + h / 2 - 9, 24, 7);
    text(g, name, tx, tagY, size, '#fff');
    if (lk.av === 'baby') {
      // rides along: no marks
    } else if (pose === 'oops' || p.mark === 'oops') {
      var bw = 170, bx = tx + w / 2 + 12;
      if (bx + bw > W - 10) { bx = tx - w / 2 - 12 - bw; }
      box(g, bx, tagY - 66, bw, 64, 32, '#fff', 6);
      text(g, 'Oops!', bx + bw / 2, tagY - 34, 40, COR);
    } else if (p.mark === 'ok') {
      tick(g, tx + w / 2 + 34, tagY, 26);
    }
    if (p.cheer) { drawCheer(g, p.cheer, idx, cx + dx, ground, tx, tagY, lk.color); }
  }

  /* "Celebrate a real move": a ring of stars bursting out around one runner and a small pop
     ("Great jump!") rising above the name tag, in the player's colour.
     cheer = { t: 0..1 through the ~900 ms celebration, text: '' }. Eight stars, one pill, one text. */
  function drawCheer(g, cheer, idx, cx, ground, tx, tagY, color) {
    var t = clamp(Number(cheer.t) || 0, 0, 1);
    var out = 1 - (1 - t) * (1 - t);                    // fast out, slowing
    var a = t < 0.65 ? 1 : (1 - t) / 0.35;
    var cy = ground - 230;
    var r = 100 + 190 * out, sz = 30 - 12 * t, i, ang;
    g.globalAlpha = a;
    for (i = 0; i < 8; i++) {
      ang = i * Math.PI / 4 + idx * 0.6 + t * 0.9;
      star(g, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.82, sz, i % 3 === 0 ? '#fff' : (i % 3 === 1 ? YEL : color), 5);
    }
    var label = String(cheer.text || '+1');
    var grow = t < 0.15 ? 0.6 + 0.4 * (t / 0.15) : 1;   // pops in
    var size = Math.round(42 * grow);
    var pw = tw(g, label, size) + 52 * grow, ph = 66 * grow;
    var px = clamp(tx, pw / 2 + 10, W - pw / 2 - 10), py = tagY - 74 - 46 * out;
    box(g, px - pw / 2, py - ph / 2, pw, ph, ph / 2, '#fff', 6);
    text(g, label, px, py, size, color);
    g.globalAlpha = 1;
  }

  function drawRunners(g, players, ground, timeMs, tags) {
    for (var i = 0; i < players.length; i++) {
      drawRunner(g, players[i], i, VX + (players[i].x || 0) * LANE, ground, timeMs, tags);
    }
  }

  /* ---- obstacles --------------------------------------------------------- */
  /* Fades things in at the far wall, and out again once they are past the runners
     (z < 0: they keep growing and sliding off the bottom while fading). */
  var PASS_Z = -0.09;
  function farAlpha(z, passZ) {
    if (z < 0) { return clamp(1 - z / (passZ || PASS_Z), 0, 1); }
    return clamp((1.03 - z) / 0.1, 0, 1);
  }

  function stripedBar(g, x0, y0, w, h, a, b, m) {
    box(g, x0, y0, w, h, h / 2, m ? GREY1 : a, 0);
    var n = Math.max(2, Math.round(w / 110)), step = w / n;
    g.save();
    rr(g, x0, y0, w, h, h / 2);
    g.clip();
    g.fillStyle = m ? GREY2 : b;
    for (var i = 0; i < n; i += 2) { g.fillRect(x0 + i * step, y0, step, h); }
    g.restore();
    box(g, x0, y0, w, h, h / 2, null, 8, m ? GREY3 : INK);
  }

  function drawObstacle(g, ob, players) {
    var z = ob.z, s = pscale(z), m = !!ob.muted;
    var line = m ? GREY3 : INK;
    var lane = (ob.x !== null && ob.x !== undefined);
    var cx = lane ? ob.x * LANE : 0;
    var half = lane ? 270 : WALLX - 30;
    var i;
    // a bar is gone sooner, before it can sink onto the ducked runners
    var al = farAlpha(z, ob.kind === 'bar' ? -0.05 : PASS_Z);
    if (al <= 0) { return; }
    g.save();
    g.globalAlpha = al;
    g.translate(VX, VY + GROUND * s);
    g.scale(s, s);
    if (ob.kind === 'hurdle') {
      box(g, cx - half - 18, -HURDLE_H, 36, HURDLE_H, 12, m ? GREY1 : '#fff', 8, line);
      box(g, cx + half - 18, -HURDLE_H, 36, HURDLE_H, 12, m ? GREY1 : '#fff', 8, line);
      stripedBar(g, cx - half - 30, -HURDLE_H, half * 2 + 60, 52, '#fff', COR, m);
    } else if (ob.kind === 'bar') {
      box(g, cx - half - 20, -420, 40, 420, 14, m ? GREY2 : PUR, 8, line);
      box(g, cx + half - 20, -420, 40, 420, 14, m ? GREY2 : PUR, 8, line);
      stripedBar(g, cx - half - 34, -360, half * 2 + 68, 70, YEL, INK, m);
      // bunting under the bar
      var n = Math.max(3, Math.round(half / 90)), step = half * 2 / n;
      for (i = 0; i < n; i++) {
        var fx = cx - half + step * (i + 0.5);
        poly(g, [fx - 26, -290, fx + 26, -290, fx, -262], m ? GREY1 : (i % 2 ? MINT : COR), 6, line);
      }
    } else {
      // block-left sits on the left of each runner (arrow points right), block-right mirrors it
      var side = ob.kind === 'block-left' ? -1 : 1;
      var xs = [];
      if (lane) { xs.push(cx); }
      else if (players && players.length) { for (i = 0; i < players.length; i++) { xs.push((players[i].x || 0) * LANE); } }
      else { xs.push(0); }
      for (i = 0; i < xs.length; i++) {
        var bx = xs[i] + side * 215;
        var wood = m ? GREY1 : '#F4A259', wood2 = m ? GREY2 : '#D98236';
        box(g, bx - 86, -160, 172, 160, 18, wood, 8, line);
        box(g, bx - 78, -310, 156, 150, 18, wood, 8, line);
        seg(g, bx - 58, -135, bx + 58, -25, wood2, 14);
        seg(g, bx + 58, -135, bx - 58, -25, wood2, 14);
        // arrow sign on top, pointing to the free side
        circle(g, bx, -396, 72, m ? GREY2 : MINT, 8, line);
        var a = -side;
        g.beginPath();
        g.moveTo(bx - a * 36, -396);
        g.lineTo(bx + a * 28, -396);
        g.moveTo(bx + a * 4, -426);
        g.lineTo(bx + a * 34, -396);
        g.lineTo(bx + a * 4, -366);
        g.strokeStyle = '#fff';
        g.lineWidth = 18;
        g.stroke();
      }
    }
    g.restore();
  }

  /* ---- doors ------------------------------------------------------------- */
  var DOOR_COLS3 = [COR, YEL, SKY], DOOR_COLS2 = [COR, SKY];
  var FRUIT = {
    apple: '#F0453F', orange: '#FF9A3C', lemon: '#FFD93C', lime: '#8BD44A', pear: '#B6D94C',
    plum: '#8E5BD9', grape: '#8E5BD9', grapes: '#8E5BD9', cherry: '#D9264F', peach: '#FFB088',
    strawberry: '#F0453F', blueberry: '#4F6BE0', watermelon: '#3FBF7F', melon: '#9BE08A',
    mango: '#FFB33C', kiwi: '#9A7B4F', banana: '#FFD93C', pineapple: '#FFC93C'
  };
  var ROWS = { 1: [1], 2: [2], 3: [2, 1], 4: [2, 2], 5: [3, 2], 6: [3, 3], 7: [4, 3], 8: [4, 4], 9: [3, 3, 3], 10: [4, 3, 3] };

  function fruit(g, item, x, y, r) {
    var col = FRUIT[item] || FRUIT.apple;
    if (item === 'banana') {
      g.beginPath();
      g.arc(x, y - r * 0.3, r * 1.1, 0.3, 2.84);
      g.arc(x, y - r * 1.2, r * 1.35, 2.25, 0.89, true);
      g.closePath();
      g.fillStyle = col; g.fill();
      g.strokeStyle = INK; g.lineWidth = Math.max(4, r * 0.14); g.stroke();
      return;
    }
    circle(g, x, y + r * 0.08, r * 0.9, col, Math.max(4, r * 0.14));
    seg(g, x, y - r * 0.8, x + r * 0.12, y - r * 1.12, INK, Math.max(4, r * 0.13));
    oval(g, x + r * 0.42, y - r * 0.98, r * 0.3, r * 0.17, '#3FBF7F', Math.max(3, r * 0.1));
    g.beginPath();
    g.arc(x, y + r * 0.08, r * 0.6, 3.5, 4.3);
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = r * 0.14;
    g.stroke();
  }

  function shapeIcon(g, kind, col, x, y, r) {
    var lw = 10;
    if (kind === 'square') { box(g, x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, 14, col, lw); }
    else if (kind === 'triangle') { poly(g, [x, y - r, x + r, y + r * 0.8, x - r, y + r * 0.8], col, lw); }
    else if (kind === 'star') { star(g, x, y + r * 0.05, r * 1.1, col, lw); }
    else if (kind === 'heart') { heartPath(g, x, y + r * 0.1, r * 0.95); g.fillStyle = col; g.fill(); g.strokeStyle = INK; g.lineWidth = lw; g.stroke(); }
    else if (kind === 'diamond') { poly(g, [x, y - r * 1.05, x + r * 0.8, y, x, y + r * 1.05, x - r * 0.8, y], col, lw); }
    else { circle(g, x, y, r * 0.95, col, lw); }
  }

  /* Door sign content, centred on (0, cy) inside a bw x bh box. */
  function doorContent(g, d, cy, bw, bh) {
    var i, j;
    if (d.kind === 'count') {
      var n = clamp(Math.round(d.n || 1), 1, 10);
      var rows = ROWS[n], maxc = 0;
      for (i = 0; i < rows.length; i++) { if (rows[i] > maxc) { maxc = rows[i]; } }
      var r = Math.min(bw / (maxc * 2.3), bh / (rows.length * 2.45));
      if (r > 62) { r = 62; }
      var y0 = cy - (rows.length - 1) * r * 1.22 + r * 0.12;
      for (i = 0; i < rows.length; i++) {
        var x0 = -(rows[i] - 1) * r * 1.15;
        for (j = 0; j < rows[i]; j++) { fruit(g, d.item, x0 + j * r * 2.3, y0 + i * r * 2.44, r); }
      }
    } else if (d.kind === 'text') {
      var str = String(d.text === undefined ? '' : d.text);
      outlineText(g, str, 0, cy, Math.min(bh * 1.02, fitSize(g, str, 400, bw * 0.92)), PUR, 0.1);
      text(g, str, 0, cy, Math.min(bh * 1.02, fitSize(g, str, 400, bw * 0.92)), INK);
    } else if (d.kind === 'emoji') {
      var label = String(d.label || '');
      var cut = label.indexOf(' \u00B7 ');
      if (cut > 0) {
        // two languages: one per line so both stay big
        var l1 = label.slice(0, cut), l2 = label.slice(cut + 3);
        var ls = Math.min(fitSize(g, l1, bh * 0.27, bw), fitSize(g, l2, bh * 0.27, bw));
        text(g, String(d.emoji || ''), 0, cy - bh * 0.25, bh * 0.42, INK);
        text(g, l1, 0, cy + bh * 0.13, ls, INK);
        text(g, l2, 0, cy + bh * 0.13 + ls * 1.05, ls, '#4B3BC9');
      } else if (label) {
        text(g, String(d.emoji || ''), 0, cy - bh * 0.16, bh * 0.56, INK);
        text(g, label, 0, cy + bh * 0.33, fitSize(g, label, bh * 0.3, bw), INK);
      } else {
        text(g, String(d.emoji || ''), 0, cy, bh * 0.8, INK);
      }
    } else if (d.kind === 'shape') {
      shapeIcon(g, d.shape, d.color || PUR, 0, cy, bh * 0.44);
    } else if (d.kind === 'color') {
      // paint splat
      var c = d.color || PUR, R = bh * 0.36;
      g.beginPath();
      for (i = 0; i < 16; i++) {
        var a = i * 0.3927, rad = R * (i % 2 ? 0.92 : 1.22);
        var px = Math.cos(a) * rad * 1.15, py = cy + Math.sin(a) * rad;
        var qa = a - 0.196, qr = R * 1.12;
        if (i) { g.quadraticCurveTo(Math.cos(qa) * qr * 1.15, cy + Math.sin(qa) * qr, px, py); }
        else { g.moveTo(px, py); }
      }
      g.closePath();
      g.fillStyle = c; g.fill();
      g.strokeStyle = INK; g.lineWidth = 10; g.stroke();
      oval(g, -R * 0.4, cy - R * 0.35, R * 0.26, R * 0.15, 'rgba(255,255,255,0.6)', 0);
    }
  }

  function archPath(g, x, y, w, h, rt) {
    g.beginPath();
    g.moveTo(x, y + h);
    g.lineTo(x, y + rt);
    g.arcTo(x, y, x + rt, y, rt);
    g.lineTo(x + w - rt, y);
    g.arcTo(x + w, y, x + w, y + rt, rt);
    g.lineTo(x + w, y + h);
    g.closePath();
  }

  var DOOR_W = 470, DOOR_H = 720;

  /* ---- door signs as sprites ---------------------------------------------
     What is on a door's sign (emoji + word, a letter, fruit to count, a shape, a paint splat) used to be
     drawn again every frame at a new size as the doors came closer. On the TV that is slow for emoji:
     the JS is quick, but the browser rasterises each colour glyph afresh at every size (real TV: 33 ms
     a frame with emoji doors against 23 ms without). So each sign is drawn ONCE into small canvases
     (three sizes, so a far door is not a big picture squeezed small) and then only copied.
     prepareDoors() + prepStep() build them before the question, one per frame; a sign that was not
     prepared is built when first drawn. Sprites are freed when their question has passed. */
  var SIGN_W = 470, SIGN_H = 300;                 // stage units, centred on the sign's centre
  var SIGN_LEVELS = [1.25, 0.6, 0.3];             // perspective scales the sprites are made for
  var signCache = {}, signWant = {}, prepQueue = [], prepFor = null;
  var signStats = { built: 0, lazy: 0, drawn: 0 };
  var warmCanvas = null, warmCtx = null;

  function signKey(d) {
    return [d.kind, d.n, d.item, d.text, d.emoji, d.label, d.shape, d.color].join('|');
  }
  /* One size of one sign. Returns the level or null (no canvas here: Node tests). */
  function buildSignLevel(d, i) {
    if (typeof document === 'undefined' || !document.createElement) { return null; }
    var t0 = nowMs(), lv = null;
    try {
      var k = scale * SIGN_LEVELS[i];
      var c = document.createElement('canvas');
      c.width = Math.max(2, Math.ceil(SIGN_W * k));
      c.height = Math.max(2, Math.ceil(SIGN_H * k));
      var q = c.getContext('2d');
      if (!q) { return null; }
      q.setTransform(k, 0, 0, k, c.width / 2, c.height / 2);
      q.lineJoin = 'round';
      q.lineCap = 'round';
      doorContent(q, d, 0, DOOR_W - 110, 232);
      lv = { c: c, w: c.width / k, h: c.height / k };
    } catch (e) { return null; }
    signStats.built++;
    noteBuild('sign:' + (d.kind || '') + ':' + SIGN_LEVELS[i], t0);
    return lv;
  }
  function signLevel(d, key, i) {
    var sp = signCache[key];
    if (!sp) { sp = signCache[key] = { levels: [null, null, null] }; }
    if (!sp.levels[i]) { sp.levels[i] = buildSignLevel(d, i); }
    return sp.levels[i];
  }
  function dropSigns() {                            // sprites of the wrong size: build the wanted ones again
    signCache = {};
    prepQueue = [];
    for (var key in signWant) {
      if (signWant.hasOwnProperty(key)) { queueSign(key, signWant[key]); }
    }
  }
  function queueSign(key, d) {
    for (var i = 0; i < SIGN_LEVELS.length; i++) { prepQueue.push({ sign: d, key: key, i: i }); }
  }
  /* Everything a run needs is made BEFORE it starts, never during it:
       prepareRun(recipe, frames)  - recipe: its questions' door signs become sprites (three sizes each);
                                     frames: optional play frames (as for drawPlay) that are drawn once off screen,
                                     which paints the environment's background and warms text measuring, glyphs
                                     and shapes for the banners, obstacles and poses the run will show.
                                     null frees the sprites. Returns how many jobs wait.
       prepStep(budgetMs)          - does waiting jobs until budgetMs is used up (at least one); returns how many
                                     are left. Call once a frame during the loading bar / countdown / break.
     Sprites that are still wanted are kept from one call to the next (the same run prepared twice costs nothing),
     and nothing is freed while a run plays. Every build is reported through api.onBuild(what, ms). */
  function prepareRun(recipe, frames) {
    var want = {}, i, j, evs = (recipe && recipe.events) || [], key;
    prepQueue = [];
    for (i = 0; i < evs.length; i++) {
      var items = (evs[i] && evs[i].doors) || [];
      for (j = 0; j < items.length; j++) {
        if (!items[j]) { continue; }
        key = signKey(items[j]);
        if (!want[key]) {
          want[key] = items[j];
          var sp = signCache[key];
          for (var L = 0; L < SIGN_LEVELS.length; L++) {
            if (!sp || !sp.levels[L]) { prepQueue.push({ sign: items[j], key: key, i: L }); }
          }
        }
      }
    }
    for (key in signCache) {
      if (signCache.hasOwnProperty(key) && !want[key]) { delete signCache[key]; }
    }
    signWant = want;
    prepFor = recipe || null;
    for (i = 0; frames && i < frames.length; i++) { if (frames[i]) { prepQueue.push({ frame: frames[i] }); } }
    return prepQueue.length;
  }
  /* The older call (build g14): door lists only. */
  function prepareDoors(questions) {
    var evs = [];
    for (var i = 0; questions && i < questions.length; i++) { evs.push({ doors: questions[i] }); }
    return prepareRun(questions ? { events: evs } : null, null);
  }
  function prepStep(budgetMs) {
    var t0 = nowMs(), budget = budgetMs > 0 ? budgetMs : 0;
    while (prepQueue.length) {
      var job = prepQueue.shift();
      try {
        if (job.frame) { warmFrame(job.frame); }
        else if (signWant[job.key]) { signLevel(job.sign, job.key, job.i); }
      } catch (e) { /* one bad job must not stop the rest */ }
      if (nowMs() - t0 >= budget) { break; }
    }
    return prepQueue.length;
  }
  /* Draws a play frame into a spare canvas of the stage's size, leaving the screen and the renderer's state alone. */
  function warmFrame(frame) {
    if (!ctx || typeof document === 'undefined' || !document.createElement) { return; }
    var t0 = nowMs(), made = false;
    if (!warmCanvas || warmCanvas.width !== contW || warmCanvas.height !== contH) {
      warmCanvas = document.createElement('canvas');
      warmCanvas.width = contW; warmCanvas.height = contH;
      warmCtx = warmCanvas.getContext('2d', { alpha: false }) || warmCanvas.getContext('2d');
      made = true;
    }
    if (!warmCtx) { return; }
    var keep = { ctx: ctx, ox: ox, oy: oy, cw: cw, ch: ch, bgCanvas: bgCanvas, bgKey: bgKey,
                 ob: trail.ob, doors: trail.doors, z: trail.z, vz: trail.vz, t: trail.t, live: trail.live,
                 front: api._lastPlay.front, lz: api._lastPlay.z, tp: api.timeParts };
    ctx = warmCtx; ox = 0; oy = 0; cw = contW; ch = contH;
    api.timeParts = false;
    trail.live = false;
    try { paintPlay(frame); }
    finally {
      ctx = keep.ctx; ox = keep.ox; oy = keep.oy; cw = keep.cw; ch = keep.ch; bgCanvas = keep.bgCanvas; bgKey = keep.bgKey;
      trail.ob = keep.ob; trail.doors = keep.doors; trail.z = keep.z; trail.vz = keep.vz; trail.t = keep.t; trail.live = keep.live;
      api._lastPlay.front = keep.front; api._lastPlay.z = keep.lz; api.timeParts = keep.tp;
    }
    if (made) { noteBuild('canvas:warm', t0); }
  }
  /* Bytes of pixels held in sprites and cached backgrounds (4 per pixel). */
  function spriteBytes() {
    var n = 0, i, key;
    for (key in signCache) {
      if (!signCache.hasOwnProperty(key)) { continue; }
      for (i = 0; i < signCache[key].levels.length; i++) {
        var lv = signCache[key].levels[i];
        if (lv) { n += lv.c.width * lv.c.height * 4; }
      }
    }
    for (i = 0; i < bgStore.length; i++) { n += bgStore[i].c.width * bgStore[i].c.height * 4; }
    if (warmCanvas) { n += warmCanvas.width * warmCanvas.height * 4; }
    return n;
  }
  /* The sign of door d, centred at (0, cy), under a context already scaled by the perspective scale s. */
  function drawSign(g, d, cy, s) {
    var key = signKey(d), li = 0;
    for (var i = SIGN_LEVELS.length - 1; i > 0; i--) {
      if (SIGN_LEVELS[i] >= s * 0.98) { li = i; break; }
    }
    var sp = signCache[key], lv = sp ? sp.levels[li] : null;
    if (!lv) {
      // not prepared (a renderer used without prepareRun, or the size changed a moment ago): build this one size now
      if (!signWant[key]) { signWant[key] = d; }
      lv = signLevel(d, key, li);
      if (!lv) { doorContent(g, d, cy, DOOR_W - 110, 232); return; }   // no canvas to cache in: draw directly
      signStats.lazy++;
    }
    signStats.drawn++;
    g.drawImage(lv.c, -lv.w / 2, cy - lv.h / 2, lv.w, lv.h);
  }

  function drawDoors(g, doors, timeMs) {
    var items = doors.items || [];
    var n = items.length;
    if (!n) { return; }
    var z = doors.z, s = pscale(z);
    var reveal = (doors.reveal === null || doors.reveal === undefined) ? -1 : doors.reveal;
    var cols = n === 2 ? DOOR_COLS2 : DOOR_COLS3;
    var pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.011);
    var al = farAlpha(z);
    if (al <= 0) { return; }
    g.save();
    g.globalAlpha = al;
    g.translate(VX, VY + GROUND * s);
    g.scale(s, s);
    for (var i = 0; i < n; i++) {
      var dx = n === 1 ? 0 : (n === 2 ? (i ? 0.5 : -0.5) : (i - (n - 1) / 2)) * LANE;
      var right = reveal === i, dim = reveal >= 0 && !right;
      var col = cols[i % cols.length];
      g.save();
      g.translate(dx, 0);
      if (right) {
        // pulsing glow ring behind the right door
        g.globalAlpha = al * (0.45 + 0.4 * pulse);
        archPath(g, -DOOR_W / 2, -DOOR_H, DOOR_W, DOOR_H, 150);
        g.strokeStyle = YEL;
        g.lineWidth = 70 + 40 * pulse;
        g.stroke();
        g.globalAlpha = al;
      }
      archPath(g, -DOOR_W / 2, -DOOR_H, DOOR_W, DOOR_H, 150);
      g.fillStyle = col; g.fill();
      g.strokeStyle = INK; g.lineWidth = 10; g.stroke();
      // doorway (open, lighter) and the sign panel above it
      box(g, -DOOR_W / 2 + 40, -440, DOOR_W - 80, 440, 0, right ? '#FFF6C9' : 'rgba(255,248,236,0.72)', 8);
      archPath(g, -DOOR_W / 2 + 30, -DOOR_H + 30, DOOR_W - 60, 280, 122);
      g.fillStyle = CREAM; g.fill();
      g.strokeStyle = INK; g.lineWidth = 8; g.stroke();
      if (api.signSprites) { drawSign(g, items[i], -DOOR_H + 30 + 146, s); }
      else { doorContent(g, items[i], -DOOR_H + 30 + 146, DOOR_W - 110, 232); }
      if (dim) {
        archPath(g, -DOOR_W / 2, -DOOR_H, DOOR_W, DOOR_H, 150);
        g.fillStyle = 'rgba(31,33,64,0.55)';
        g.fill();
      } else if (right) {
        archPath(g, -DOOR_W / 2, -DOOR_H, DOOR_W, DOOR_H, 150);
        g.strokeStyle = YEL;
        g.lineWidth = 16;
        g.stroke();
        tick(g, DOOR_W / 2 - 10, -DOOR_H + 150, 54 + 6 * pulse);
      }
      g.restore();
    }
    g.restore();
  }

  /* ---- HUD + banner ------------------------------------------------------ */
  function drawHud(g, hud, players) {
    var i;
    if (hud) {
      // progress chip, top-left
      panel(g, 30, 28, 330, 112, 34, CREAM, 6, 8);
      text(g, String(hud.label || ''), 56, 66, fitSize(g, String(hud.label || ''), 36, 280), PUR, 'left');
      box(g, 54, 92, 282, 30, 15, '#E7DFCF', 5);
      var pr = clamp(hud.progress || 0, 0, 1);
      if (pr > 0.01) { box(g, 54, 92, Math.max(30, 282 * pr), 30, 15, MINT, 5); }
      // hearts chip, top-right: remaining hearts filled, lost ones crossed out
      var have = Math.max(0, hud.hearts || 0), lost = Math.max(0, hud.heartsLost || 0);
      var total = have + lost;
      if (total > 0) {
        var wchip = total * 78 + 44;
        var x0 = W - 30 - wchip;
        panel(g, x0, 28, wchip, 100, 50, CREAM, 6, 8);
        for (i = 0; i < total; i++) {
          var hx = x0 + 22 + 39 + i * 78, hy = 80;
          heartPath(g, hx, hy, 28);
          g.fillStyle = i < have ? COR : '#E7DFCF';
          g.fill();
          g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
          if (i >= have) {
            g.beginPath();
            g.moveTo(hx - 20, hy - 22); g.lineTo(hx + 20, hy + 18);
            g.moveTo(hx + 20, hy - 22); g.lineTo(hx - 20, hy + 18);
            g.strokeStyle = INK; g.lineWidth = 20; g.stroke();
            g.strokeStyle = COR; g.lineWidth = 10; g.stroke();
          }
        }
      }
    }
    // score pills along the bottom
    var n = players.length;
    var slots = n === 1 ? [30] : (n === 2 ? [30, 1470] : [30, 750, 1470]);
    for (i = 0; i < n && i < 3; i++) {
      var p = players[i], x = slots[i], y = 976, cy = y + 43;
      panel(g, x, y, 420, 86, 43, CREAM, 6, 7);
      circle(g, x + 46, cy, 30, p.color || PUR, 5);
      var nm = String(p.name || '');
      text(g, nm.charAt(0).toUpperCase(), x + 46, cy, 34, '#fff');
      text(g, nm, x + 88, cy, fitSize(g, nm, 40, 150), INK, 'left');
      if (p.avatar === 'baby') {              // rides along: no score
        heartPath(g, x + 272, cy - 2, 13);
        g.fillStyle = COR; g.fill();
        g.strokeStyle = INK; g.lineWidth = 5; g.stroke();
        text(g, 'rides along', x + 292, cy, 22, GREY3, 'left');
        continue;
      }
      star(g, x + 268, cy, 24, YEL, 5);
      text(g, String(p.stars || 0), x + 298, cy, 42, INK, 'left');
      for (var d = 0; d < 3; d++) {
        circle(g, x + 356 + d * 22, cy, 8, d < (p.level || 0) ? PUR : '#E7DFCF', 4);
      }
    }
  }

  /* Size of the call-out banner: 1 = the size up to build g13 (text up to 124 px, box up to 1200 wide).
     Everything in it - text, box, lip, the PIP SAYS tab, the star - scales together. Tune here. */
  var BANNER_SCALE = 0.78;

  function drawBanner(g, b) {
    var main = String(b.main || ''), sub = String(b.sub || ''), top = String(b.top || '');
    var muted = !!b.muted, k = api.bannerScale > 0 ? api.bannerScale : BANNER_SCALE;
    var col = muted ? GREY3 : (b.color || PUR);
    var maxW = 1070 * k;
    var ms = fitSize(g, main, (sub ? 100 : 124) * k, maxW);
    var ss = sub ? Math.min(ms * 0.62, fitSize(g, sub, 62 * k, maxW)) : 0;
    var wText = Math.max(tw(g, main, ms), sub ? tw(g, sub, ss) : 0, 300 * k);
    var w = wText + 130 * k, h = 40 * k + ms * 1.06 + (sub ? ss * 1.2 : 0) + 30 * k;
    var x = VX - w / 2, y = 38;
    rr(g, x, y + 10 * k, w, h, 46 * k);
    g.fillStyle = 'rgba(31,33,64,0.28)';
    g.fill();
    box(g, x, y, w, h, 46 * k, col, 0);                   // coloured lip along the bottom
    box(g, x, y, w, h - 14 * k, 46 * k, muted ? GREY1 : CREAM, 0);
    box(g, x, y, w, h, 46 * k, null, Math.max(6, 8 * k));
    text(g, main, VX, y + 40 * k + ms * 0.5, ms, muted ? GREY3 : INK);
    if (sub) { text(g, sub, VX, y + 40 * k + ms * 1.06 + ss * 0.5, ss, muted ? GREY3 : '#4B3BC9'); }
    if (top) {
      var tsz = 30 * k, tww = tw(g, top, tsz) + 56 * k;
      box(g, VX - tww / 2, y - 24 * k, tww, 50 * k, 25 * k, col, 6);
      text(g, top, VX, y + 1, tsz, '#fff');
    }
    pip(g, x + w - 14 * k, y + 16 * k, 54 * k, muted);
  }

  function drawPaused(g) {
    g.fillStyle = 'rgba(31,33,64,0.6)';
    g.fillRect(0, 0, W, H);
    panel(g, VX - 420, 400, 840, 260, 60, CREAM, 10, 14);
    box(g, VX - 330, 470, 44, 120, 14, PUR, 8);
    box(g, VX - 260, 470, 44, 120, 14, PUR, 8);
    text(g, 'PAUSED', VX + 70, 530, 130, INK);
  }

  /* ---- screens ----------------------------------------------------------- */
  /* The game stops sending an obstacle / doors the moment they reach the runners (z = 0),
     which made a screen-wide bar or three big doors vanish in a single frame. The renderer
     remembers the last one and carries it on past the camera at the speed it was moving,
     fading out, unless the game itself keeps sending it with z below 0. */
  var trail = { ob: null, doors: null, z: 1, vz: 0, t: 0, live: false, gob: { kind: '', z: 0, x: null, muted: false },
                gdoors: { z: 0, items: null, reveal: null } };
  function trackPassing(frame, t) {
    var cur = frame.obstacle || frame.doors;
    if (cur) {
      if (trail.live && t > trail.t && cur.z < trail.z) {
        trail.vz = clamp((cur.z - trail.z) / (t - trail.t), -0.002, -0.00005);
      } else if (!trail.live || cur.z > trail.z) {
        trail.vz = -1 / 4500;
      }
      trail.ob = frame.obstacle || null;
      trail.doors = frame.obstacle ? null : frame.doors;
      trail.z = cur.z;
      trail.t = t;
      trail.live = true;
      return false;
    }
    if (!trail.live) { return false; }
    if (trail.z > 0.06 || t < trail.t) { trail.live = false; return false; }   // removed mid-corridor: just drop it
    if (!frame.paused) { trail.z += trail.vz * 2 * clamp(t - trail.t, 0, 100); }   // whoosh past, about 0.2 s
    trail.t = t;
    if (trail.z <= PASS_Z) { trail.live = false; return false; }
    return true;
  }

  function passesInFront(ob, players) {
    if (ob.z > 0.03 || (ob.kind !== 'hurdle' && ob.kind !== 'bar')) { return false; }
    var lane = (ob.x !== null && ob.x !== undefined);
    var top = VY + (GROUND - HURDLE_H) * pscale(ob.z);         // screen y of the hurdle's top edge
    for (var i = 0; i < players.length; i++) {
      var p = players[i];
      if (lane && Math.abs(((p.x || 0) - ob.x) * LANE) > 400) { continue; }   // not in its lane
      var t = clamp(p.poseT === undefined || p.poseT === null ? 0.5 : p.poseT, 0, 1);
      var arc = Math.sin(Math.PI * t);
      var hold = Math.min(1, arc * 1.8);
      hold = hold * hold * (3 - 2 * hold);
      if (ob.kind === 'hurdle') {
        if (p.pose !== 'jump' || FEET - JUMP_H * arc * hold > top + 12) { return false; }
      } else if (p.pose !== 'duck' || hold < 0.85) {
        return false;
      }
    }
    return true;
  }

  /* Where a play frame's time goes, in ms, when api.timeParts is on (the game logs it for slow frames). */
  var parts = { env: 0, doors: 0, ob: 0, run: 0, hud: 0, banner: 0, end: 0 };
  function drawPlay(frame) {
    if (!ctx) { return; }
    last = { fn: drawPlay, arg: frame };
    paintPlay(frame);
  }
  function paintPlay(frame) {
    var g = ctx;
    var players = frame.players || [];
    var t = frame.timeMs || 0;
    var tp = api.timeParts, a = tp ? nowMs() : 0, b;
    paintEnv(g, frame.env, frame);
    if (tp) { b = nowMs(); parts.env = b - a; a = b; parts.ob = 0; }

    var ob = frame.obstacle, doors = frame.doors;
    if (trackPassing(frame, t)) {
      if (trail.ob) {
        ob = trail.gob;
        ob.kind = trail.ob.kind; ob.x = trail.ob.x; ob.muted = trail.ob.muted; ob.z = trail.z;
      } else if (trail.doors) {
        doors = trail.gdoors;
        doors.items = trail.doors.items; doors.reveal = trail.doors.reveal; doors.z = trail.z;
      }
    }

    // Doors stay behind the runners (runners go through the doorway).
    if (doors) { drawDoors(g, doors, t); }
    if (tp) { b = nowMs(); parts.doors = b - a; a = b; }
    // A hurdle or bar goes in front only once the runners it reaches are clear of it
    // (airborne above the hurdle / ducked under the bar); otherwise it stays behind them,
    // so it is never drawn across a runner who is still running. Side blocks stay behind.
    var front = ob && passesInFront(ob, players);
    if (ob && !front) { drawObstacle(g, ob, players); }
    if (tp) { b = nowMs(); parts.ob = b - a; a = b; }
    drawRunners(g, players, FEET, t, false);
    if (tp) { b = nowMs(); parts.run = b - a; a = b; }
    if (front) { drawObstacle(g, ob, players); }
    if (tp) { b = nowMs(); parts.ob += b - a; a = b; }
    api._lastPlay.front = !!front; api._lastPlay.z = ob ? ob.z : null;   // read by the test harness only
    drawRunners(g, players, FEET, t, true);        // name tags stay on top
    if (tp) { b = nowMs(); parts.run += b - a; a = b; }

    drawHud(g, frame.hud, players);
    if (tp) { b = nowMs(); parts.hud = b - a; a = b; }
    if (frame.banner) { drawBanner(g, frame.banner); }
    if (frame.paused) { drawPaused(g); }
    if (frame.runLabel) { drawRunLabel(g, String(frame.runLabel), !!frame.runStop, RUN_LABEL_Y_PLAY); }   // auto mode: below the banner, over the pause veil
    if (tp) { b = nowMs(); parts.banner = b - a; a = b; }
    end();
    if (tp) { parts.end = nowMs() - a; }
  }

  function laneX(i, n) {
    if (n === 2) { return i ? 0.5 : -0.5; }
    if (n >= 3) { return (i - 1) * 0.7; }
    return 0;
  }

  var readyFrame = { env: '', timeMs: 0, scroll: 0 };
  function drawReady(o) {
    if (!ctx) { return; }
    last = { fn: drawReady, arg: o };
    trail.live = false;
    var g = ctx, i;
    var src = o.players || [], players = [];
    var t = o.timeMs || 0;
    readyFrame.env = o.env; readyFrame.timeMs = t;
    paintEnv(g, o.env, readyFrame);
    for (i = 0; i < src.length && i < 3; i++) {
      players.push({ name: src[i].name, color: src[i].color, kind: src[i].kind, avatar: src[i].avatar,
                     x: laneX(i, Math.min(3, src.length)), pose: 'cheer', poseT: 0.5 });
    }
    drawRunners(g, players, 1010, t, false);
    drawRunners(g, players, 1010, t, true);

    var title = String(o.title || '');
    var ts = fitSize(g, title, 110, 1300);
    var w = Math.max(tw(g, title, ts) + 140, 620);
    panel(g, VX - w / 2, 44, w, 150, 50, CREAM, 8, 12);
    text(g, title, VX, 126, ts, INK);
    box(g, VX - 170, 18, 340, 54, 27, PUR, 6);
    text(g, 'GET READY!', VX, 45, 32, '#fff');

    var go = o.count === 'GO';
    var label = go ? 'GO!' : String(o.count === undefined || o.count === null ? '' : o.count);
    circle(g, VX, 372, 112, 'rgba(31,33,64,0.28)', 0);
    circle(g, VX, 360, 112, go ? MINT : YEL, 12);
    circle(g, VX, 360, 90, null, 6, '#fff');
    text(g, label, VX, 360, go ? 96 : 150, go ? '#fff' : INK);
    if (o.runLabel) { drawRunLabel(g, String(o.runLabel), !!o.runStop, RUN_LABEL_Y_READY); }   // auto mode
    end();
  }

  function paintIdleBg(g) {
    g.fillStyle = PUR;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#7C60F8';
    g.beginPath(); g.arc(1700, 140, 330, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(180, 1010, 280, 0, 6.2832); g.fill();
    var dots = [[1380, 90, 12, YEL], [1560, 330, 9, '#fff'], [760, 110, 9, MINT], [90, 420, 11, COR],
                [1850, 560, 10, MINT], [1020, 60, 7, '#fff']];
    for (var i = 0; i < dots.length; i++) { circle(g, dots[i][0], dots[i][1], dots[i][2], dots[i][3], 0); }
    pip(g, 150, 150, 86, false);
    g.font = font(120);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText('Run', 260, 156);
    g.fillStyle = YEL;
    g.fillText('Play', 260 + g.measureText('Run').width, 156);
  }

  /* QR for the phone URL, cached per URL + stage scale. Each module is a whole number
     of device pixels so edges stay crisp. Returns null if RunPlayQR is missing or fails. */
  var qrCanvas = null, qrKey = '', qrOk = false;
  function getQr(url, boxPx) {
    if (!url || typeof RunPlayQR === 'undefined' || !RunPlayQR || !RunPlayQR.draw) { return null; }
    var key = url + '|' + boxPx;
    if (qrKey === key) { return qrOk ? qrCanvas : null; }
    qrKey = key;
    qrOk = false;
    try {
      var total = 0;
      if (RunPlayQR.matrix) { total = RunPlayQR.matrix(url).length + 8; }   // + quiet zone
      var px = boxPx;
      if (total > 8) { px = Math.max(1, Math.floor(boxPx / total)) * total; }
      if (!qrCanvas) { qrCanvas = document.createElement('canvas'); }
      qrCanvas.width = px;
      qrCanvas.height = px;
      var q = qrCanvas.getContext('2d');
      q.fillStyle = '#fff';
      q.fillRect(0, 0, px, px);
      RunPlayQR.draw(q, url, 0, 0, px);
      qrOk = true;
    } catch (e) {
      qrOk = false;
    }
    return qrOk ? qrCanvas : null;
  }

  function statusPill(g, connected, x, y, centred) {
    var st = connected ? 'Phone connected' : 'Waiting for phone\u2026';
    var sw = tw(g, st, 50) + 130;
    if (centred) { x -= sw / 2; }
    box(g, x, y, sw, 84, 42, connected ? MINT : '#4B3BC9', 6);
    circle(g, x + 46, y + 42, 14, connected ? '#fff' : YEL, 5);
    text(g, st, x + sw / 2 + 26, y + 42, 50, '#fff');
  }

  function drawIdle(o) {
    if (!ctx) { return; }
    last = { fn: drawIdle, arg: o };
    trail.live = false;
    o = o || {};
    var g = ctx;
    var url = String(o.parentUrl || '');
    var QR = 460;
    var qr = getQr(url, Math.floor(QR * scale));
    begin('idle', paintIdleBg);

    if (qr) {
      // QR layout: scan on the right, typed address as the fallback underneath
      text(g, 'Scan with your', 110, 340, 112, '#fff', 'left');
      text(g, 'phone camera', 110, 462, 112, YEL, 'left');
      statusPill(g, !!o.phoneConnected, 110, 548, false);
      var cx0 = 1300, cy0 = 60;
      panel(g, cx0, cy0, QR + 60, QR + 60, 44, '#fff', 10, 14);
      // blit 1:1 in device pixels, centred in the card
      var dx = Math.round(ox + (cx0 + 30 + QR / 2) * scale - qr.width / 2);
      var dy = Math.round(oy + (cy0 + 30 + QR / 2) * scale - qr.height / 2);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(qr, dx, dy);
      g.imageSmoothingEnabled = true;
      g.setTransform(scale, 0, 0, scale, ox, oy);

      panel(g, 50, 668, W - 100, 170, 56, CREAM, 10, 14);
      text(g, 'or type:', 100, 753, 60, GREY3, 'left');
      var lw = tw(g, 'or type:', 60) + 40;
      text(g, url, 100 + lw + (W - 200 - lw) / 2, 753, fitSize(g, url, 130, W - 200 - lw), INK);
    } else {
      text(g, 'On your phone, open:', VX, 350, 84, '#fff');
      panel(g, 50, 430, W - 100, 250, 60, CREAM, 10, 14);
      if (url) { text(g, url, VX, 555, fitSize(g, url, 190, W - 220), INK); }
      else { text(g, 'Finding this TV\u2019s address\u2026', VX, 555, 90, GREY3); }
      statusPill(g, !!o.phoneConnected, VX, 730, true);
    }

    if (o.needsTap) {
      var msg = 'Press OK on the remote to turn sound on';
      var ms = fitSize(g, msg, 64, 1300);
      var w = tw(g, msg, ms) + 250;
      panel(g, VX - w / 2, 876, w, 130, 65, YEL, 8, 12);
      circle(g, VX - w / 2 + 82, 941, 46, '#fff', 7);
      text(g, 'OK', VX - w / 2 + 82, 941, 38, INK);
      text(g, msg, VX + 60, 941, ms, INK);
    }
    end();
  }

  function paintResultsBg(g) {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, W, H);
    circle(g, VX, -260, 640, '#FFEFB0', 0);
    var cols = [COR, SKY, MINT, YEL, PUR], seed = 7;
    for (var i = 0; i < 46; i++) {
      seed = (seed * 9301 + 49297) % 233280;
      var x = seed / 233280 * W;
      seed = (seed * 9301 + 49297) % 233280;
      var y = seed / 233280 * H;
      g.save();
      g.translate(x, y);
      g.rotate(i * 0.7);
      box(g, -16, -7, 32, 14, 7, cols[i % 5], 4);
      g.restore();
    }
  }

  /* Small front-facing face for the results cards. */
  function face(g, p, idx, cx, cy, r) {
    var lk = look(p, idx), k = r / 100;
    circle(g, cx, cy, r, '#fff', 8);
    g.save();
    g.translate(cx, cy);
    g.scale(k, k);
    if (lk.av === 'robot') {
      seg(g, 0, -52, 0, -74, INK, 8);
      circle(g, 0, -80, 11, YEL, 6);
      circle(g, -64, 6, 13, METAL_D, 6);
      circle(g, 64, 6, 13, METAL_D, 6);
      box(g, -60, -52, 120, 112, 26, METAL_L, 7);
      box(g, -42, -22, 84, 44, 18, INK, 0);
      circle(g, -20, 0, 10, lk.color, 0);
      circle(g, 20, 0, 10, lk.color, 0);
      seg(g, -18, 40, 18, 40, INK, 7);
      g.restore();
      return;
    }
    circle(g, -62, 8, 14, lk.skin, 6);
    circle(g, 62, 8, 14, lk.skin, 6);
    if (lk.av === 'fairy' || lk.av === 'princess' || lk.av === 'prince') { poly(g, [-36, -46, -26, -82, -12, -58, 0, -88, 12, -58, 26, -82, 36, -46], YEL, 6); }
    if (lk.av === 'bear') { circle(g, -46, -44, 26, FUR, 7); circle(g, 46, -44, 26, FUR, 7); }
    if (lk.av === 'doll') { oval(g, -78, 30, 22, 38, lk.hair, 6); oval(g, 78, 30, 22, 38, lk.hair, 6); }
    if (!lk.grown && lk.style === 0 && lk.av !== 'bear') { circle(g, -48, -52, 24, lk.hair, 6); circle(g, 48, -52, 24, lk.hair, 6); }
    circle(g, 0, 4, 62, lk.skin, 7);
    g.beginPath();
    if (lk.grown) {
      g.arc(0, 4, 62, 3.3, 3.9); g.lineTo(-38, -30); g.closePath();
      g.moveTo(38, -30); g.arc(0, 4, 62, 5.52, 6.12); g.closePath();
    } else {
      g.arc(0, 4, 62, 3.25, 6.17);
      g.quadraticCurveTo(0, -52, -61, -3);
      g.closePath();
    }
    g.fillStyle = lk.hair; g.fill();
    g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
    if (lk.av === 'hero') {                       // eye mask
      box(g, -58, -10, 116, 36, 16, shade(lk.color, -0.3), 6);
      circle(g, -22, 8, 11, '#fff', 0);
      circle(g, 22, 8, 11, '#fff', 0);
    }
    circle(g, -22, 8, 8, INK, 0);
    circle(g, 22, 8, 8, INK, 0);
    if (lk.grown) {
      circle(g, -22, 8, 19, null, 5);
      circle(g, 22, 8, 19, null, 5);
      seg(g, -3, 8, 3, 8, INK, 5);
      seg(g, -22, 38, 22, 38, lk.hair, 14);     // moustache
    } else {
      g.beginPath();
      g.arc(0, 22, 20, 0.3, 2.84);
      g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
    }
    g.restore();
  }

  function drawResults(o) {
    if (!ctx) { return; }
    last = { fn: drawResults, arg: o };
    trail.live = false;
    o = o || {};
    var g = ctx, players = o.players || [];
    begin('results', paintResultsBg);
    text(g, 'Great run!', VX + 7, 128, 150, INK);
    text(g, 'Great run!', VX, 120, 150, PUR);
    var title = String(o.title || '');
    if (title) { text(g, title, VX, 228, fitSize(g, title, 56, 1400), INK); }

    var n = Math.min(3, players.length);
    var cwid = 520, gap = 50;
    var x0 = VX - (n * cwid + (n - 1) * gap) / 2;
    for (var i = 0; i < n; i++) {
      var p = players[i], x = x0 + i * (cwid + gap), y = 290, col = p.color || PUR;
      panel(g, x, y, cwid, 590, 50, '#fff', 8, 14);
      g.save();
      rr(g, x, y, cwid, 590, 50);
      g.clip();
      g.fillStyle = col;
      g.fillRect(x, y, cwid, 170);
      g.restore();
      seg(g, x, y + 170, x + cwid, y + 170, INK, 8);
      box(g, x, y, cwid, 590, 50, null, 8);
      face(g, p, i, x + 96, y + 86, 62);
      var nm = String(p.name || '');
      outlineText(g, nm, x + 320, y + 84, fitSize(g, nm, 84, 310), '#fff', 10);

      star(g, x + 150, y + 310, 92, YEL, 10);
      text(g, String(p.stars || 0), x + 365, y + 300, 170, INK);
      text(g, (p.stars === 1) ? 'star' : 'stars', x + 365, y + 400, 44, GREY3);

      var oops = p.oops || 0;
      var msg = oops ? (oops + ' oops') : 'No oops!';
      box(g, x + 70, y + 468, cwid - 140, 80, 40, oops ? '#FFE1E1' : '#D5F7EC', 6);
      text(g, msg, x + cwid / 2, y + 508, 46, oops ? '#D93B3B' : '#11876A');
    }
    text(g, 'Play again? Send a new run from the phone.', VX, 975, 50, INK);
    end();
  }

  /* ---- auto mode (kids start runs with the TV remote) ----------------------
     drawAuto(view): view.screen = home | who | long | next | end | nofamily.
     Everything a screen shows comes in the view; the game owns the logic. */
  var GREEN = '#23C55E', GREEN_OFF = '#B9B6C7';

  function paintAutoDay(g) {
    g.fillStyle = '#BFE6FF';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#A9DD8F';
    g.fillRect(0, 562, W, H - 562);
  }
  function paintAutoHome(g) {
    paintAutoDay(g);
    circle(g, 1690, 170, 86, YEL, 10);
    oval(g, VX, 640, 1100, 150, '#8FD07A', 10);
    g.fillStyle = '#A9DD8F';
    g.fillRect(0, 640, W, H - 640);
    poly(g, [VX, 520, 1460, H + 20, 460, H + 20], '#F2D28B', 10);
  }
  function paintAutoNight(g) {
    var steps = 12;
    for (var i = 0; i < steps; i++) {
      var u = i / (steps - 1);
      var r = Math.round(44 + (71 - 44) * u), gg = Math.round(42 + (64 - 42) * u), b = Math.round(85 + (127 - 85) * u);
      g.fillStyle = 'rgb(' + r + ',' + gg + ',' + b + ')';
      g.fillRect(0, Math.floor(H * i / steps), W, Math.ceil(H / steps) + 1);
    }
    var dots = [[210, 150, 7], [520, 80, 5], [1500, 120, 7], [1760, 300, 5], [140, 620, 5], [1820, 760, 7], [330, 930, 5], [1600, 960, 5]];
    for (var d = 0; d < dots.length; d++) { circle(g, dots[d][0], dots[d][1], dots[d][2], '#fff', 0); }
  }

  /* Hint strip, bottom-left: [[key, label], ...] */
  function drawHints(g, hints, y, size) {
    if (!hints || !hints.length) { return; }
    var s = size || 34, pad = 22, gap = 14, i;
    var hgt = s * 1.9, wsum = pad;
    function keyW(k) { return k === '<>' ? s * 2.5 : (k === 'v' ? s * 1.5 : tw(g, k, s * 0.9) + s); }
    for (i = 0; i < hints.length; i++) {
      wsum += keyW(String(hints[i][0])) + gap + tw(g, String(hints[i][1]), s) + gap * 2;
    }
    wsum += pad - gap * 2;
    var x = 40;
    box(g, x, y, wsum, hgt, hgt / 2, 'rgba(255,255,255,0.88)', 5);
    var cx = x + pad;
    for (i = 0; i < hints.length; i++) {
      var key = String(hints[i][0]), kw = keyW(key), my = y + hgt / 2, a = s * 0.36;
      box(g, cx, y + hgt * 0.16, kw, hgt * 0.68, 12, INK, 0);
      if (key === '<>') {                          // arrows are drawn: a TV font may not have the glyphs
        poly(g, [cx + kw * 0.2, my, cx + kw * 0.2 + a * 1.3, my - a, cx + kw * 0.2 + a * 1.3, my + a], '#fff', 0);
        poly(g, [cx + kw * 0.8, my, cx + kw * 0.8 - a * 1.3, my - a, cx + kw * 0.8 - a * 1.3, my + a], '#fff', 0);
      } else if (key === 'v') {
        poly(g, [cx + kw / 2, my + a * 0.8, cx + kw / 2 - a, my - a * 0.6, cx + kw / 2 + a, my - a * 0.6], '#fff', 0);
      } else {
        text(g, key, cx + kw / 2, my, s * 0.9, '#fff');
      }
      cx += kw + gap;
      text(g, String(hints[i][1]), cx, y + hgt / 2, s, INK, 'left');
      cx += tw(g, String(hints[i][1]), s) + gap * 2;
    }
  }

  /* "Run 2 of 5 · Candy Run" chip (+ hints) over a run or its Ready screen. */
  var RUN_LABEL_Y_READY = 28, RUN_LABEL_Y_PLAY = 256, RUN_STOP_W = 150, RUN_CHIP_H = 62;
  /* Width of the run label chip. Measured when there is a canvas, estimated otherwise (Node tests). */
  function runLabelWidth(g, label) {
    if (g) { return tw(g, label, fitSize(g, label, 36, 560)) + 56; }
    return Math.min(560, label.length * 19) + 56;
  }
  /* The small "Stop" pill sits right after the label, in the same style. */
  function runStopRect(g, label, y) {
    return { x: 30 + runLabelWidth(g, label) + 14, y: y, w: RUN_STOP_W, h: RUN_CHIP_H };
  }
  function drawRunLabel(g, label, showStop, y) {
    if (!label) { return; }
    var s = fitSize(g, label, 36, 560);
    var w = runLabelWidth(g, label);
    box(g, 30, y, w, RUN_CHIP_H, 26, '#fff', 6);
    text(g, label, 30 + w / 2, y + RUN_CHIP_H / 2, s, INK);
    if (showStop) {                                // only while the pointer is in use: a remote in pointer mode has no Back key
      var r = runStopRect(g, label, y);
      box(g, r.x, r.y, r.w, r.h, 26, '#fff', 6);
      box(g, r.x + 24, r.y + 20, 22, 22, 5, COR, 0);
      text(g, 'Stop', r.x + 24 + 22 + (r.w - 60) / 2, r.y + r.h / 2, 36, INK);
    }
  }

  /* Top-left Back / Home / Stop button of the auto screens (a pointer has no Back key). */
  var BACK_X = 40, BACK_Y = 34, BACK_W = 290, BACK_H = 100;
  function drawBackButton(g, label, focused) {
    if (!label) { return; }
    if (focused) { focusRing(g, BACK_X, BACK_Y, BACK_W, BACK_H, 44); }
    box(g, BACK_X, BACK_Y + 7, BACK_W, BACK_H, 44, 'rgba(31,33,64,0.28)', 0);
    box(g, BACK_X, BACK_Y, BACK_W, BACK_H, 44, '#fff', 8);
    poly(g, [BACK_X + 44, BACK_Y + BACK_H / 2, BACK_X + 84, BACK_Y + 26, BACK_X + 84, BACK_Y + BACK_H - 26], INK, 0);
    text(g, String(label), BACK_X + 100 + (BACK_W - 124) / 2, BACK_Y + BACK_H / 2, fitSize(g, String(label), 52, BACK_W - 130), INK);
  }

  /* Where the picker puts person i of n (shared by the drawing and the hit boxes). */
  function whoLayout(n) {
    var rows = n > 6 ? 2 : 1;
    var cols = rows === 1 ? n : Math.ceil(n / 2);
    var r = rows === 1 ? 104 : 76, pitch = Math.min(rows === 1 ? 306 : 290, 1780 / Math.max(1, cols));
    if (pitch < r * 2.5) { r = pitch / 2.5; }
    return { rows: rows, cols: cols, r: r, pitch: pitch, ns: rows === 1 ? 44 : 30,
      startY: rows === 1 ? 850 : 900, startSize: rows === 1 ? 64 : 54,
      at: function (i) {
        var row = i < cols ? 0 : 1, col = row ? i - cols : i, inRow = row ? n - cols : cols;
        return { x: VX + (col - (inRow - 1) / 2) * pitch, y: rows === 1 ? 440 : (row ? 640 : 330) };
      } };
  }
  var LONG_W = 500, LONG_H = 380, LONG_GAP = 60, LONG_Y = 320;
  var NIGHT_W = 1420;

  /* Hit boxes of an auto screen, in the 1920x1080 stage: [{ id, i, x, y, w, h }]. A later box wins.
     ids: face, start, size, panel, all, back, pause, stop. No drawing, no canvas: also runs in Node. */
  function autoZones(o) {
    o = o || {};
    var z = [], i, s = String(o.screen || 'home');
    if (s === 'run') {
      // only the Stop pill; the game asks for it only while the pill is on screen
      var sr = runStopRect(ctx, String(o.label || ''), o.ready ? RUN_LABEL_Y_READY : RUN_LABEL_Y_PLAY);
      z.push({ id: 'stop', i: 0, x: sr.x - 10, y: sr.y - 12, w: sr.w + 24, h: sr.h + 24 });
      return z;
    }
    if (s === 'home' || s === 'end' || s === 'nofamily') { z.push({ id: 'all', i: 0, x: 0, y: 0, w: W, h: H }); }
    if (s === 'who' && !o.loading) {
      var people = o.people || [], L = whoLayout(people.length);
      var half = Math.min(L.pitch / 2, L.r * 1.5), top = L.r * 1.1 + 40;
      for (i = 0; i < people.length; i++) {
        var c = L.at(i);
        z.push({ id: 'face', i: i, x: c.x - half, y: c.y - top, w: half * 2, h: top + L.r * 1.1 + 42 + L.ns * 2.3 });
      }
      z.push({ id: 'start', i: 0, x: VX - 380, y: L.startY - L.startSize * 0.93 - 22, w: 760, h: L.startSize * 1.85 + 44 });
    } else if (s === 'long') {
      var n = (o.sizes || []).length, x0 = VX - (n * LONG_W + (n - 1) * LONG_GAP) / 2;
      for (i = 0; i < n; i++) {
        z.push({ id: 'size', i: i, x: x0 + i * (LONG_W + LONG_GAP) - LONG_GAP / 2, y: LONG_Y - 30, w: LONG_W + LONG_GAP, h: LONG_H + 60 });
      }
    } else if (s === 'next') {
      z.push({ id: 'panel', i: 0, x: VX - NIGHT_W / 2, y: 150, w: NIGHT_W, h: 690 });
    }
    if (o.back) { z.push({ id: 'back', i: 0, x: BACK_X - 14, y: BACK_Y - 14, w: BACK_W + 28, h: BACK_H + 30 }); }
    return z;
  }

  function focusRing(g, x, y, w, h, r) {
    box(g, x - 9, y - 9, w + 18, h + 18, r + 9, null, 14, '#fff');
    box(g, x - 22, y - 22, w + 44, h + 44, r + 22, null, 14, PUR);
  }

  function playTri(g, x, y, s, fill) {
    poly(g, [x - s * 0.4, y - s * 0.5, x + s * 0.5, y, x - s * 0.4, y + s * 0.5], fill, 0);
  }

  function greenButton(g, label, cy, size, on, focused) {
    var w = tw(g, label, size) + size * 2.6, h = size * 1.85, x = VX - w / 2, y = cy - h / 2;
    if (focused) { focusRing(g, x, y, w, h, h / 2); }
    box(g, x, y, w, h, h / 2, on ? GREEN : GREEN_OFF, Math.max(8, size * 0.14));
    playTri(g, x + size * 0.95, cy, size * 0.62, '#fff');
    text(g, label, VX + size * 0.45, cy, size, '#fff');
  }

  function qrCard(g, url, x, y, QR, lines) {
    var qr = getQr(url, Math.floor(QR * scale));
    var hgt = QR + 40 + lines.length * 36 + 14;
    panel(g, x, y, QR + 40, hgt, 30, '#fff', 8, 10);
    if (qr) {
      var dx = Math.round(ox + (x + 20 + QR / 2) * scale - qr.width / 2);
      var dy = Math.round(oy + (y + 20 + QR / 2) * scale - qr.height / 2);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(qr, dx, dy);
      g.imageSmoothingEnabled = true;
      g.setTransform(scale, 0, 0, scale, ox, oy);
    } else if (url) {
      text(g, 'On a phone, open', x + 20 + QR / 2, y + QR / 2 - 10, 26, GREY3);
      text(g, url, x + 20 + QR / 2, y + QR / 2 + 36, fitSize(g, url, 30, QR - 10), INK);
    }
    for (var i = 0; i < lines.length; i++) {
      text(g, lines[i], x + 20 + QR / 2, y + QR + 44 + i * 36, fitSize(g, lines[i], 28, QR + 16), INK);
    }
  }

  /* One person: coloured disc with the face, name underneath. */
  function autoPerson(g, p, idx, cx, cy, r, nameSize) {
    var k = p.focus ? 1.1 : 1, rr2 = r * k;
    if (p.focus) {                                 // the focus ring is never dimmed
      circle(g, cx, cy, rr2 + 19, null, 14, '#fff');
      circle(g, cx, cy, rr2 + 33, null, 14, PUR);
    } else if (p.on) {
      circle(g, cx, cy, rr2 + 16, null, 14, GREEN);
    }
    g.globalAlpha = p.dim ? 0.5 : 1;
    circle(g, cx, cy, rr2 + 4, p.color || PUR, 9);
    face(g, p, idx, cx, cy, rr2 * 0.8);
    var nm = String(p.name || '');
    text(g, nm, cx, cy + r * 1.1 + 42 + nameSize * 0.75, fitSize(g, nm, nameSize, r * 2.7), INK);
    if (p.rider) { text(g, 'rides along', cx, cy + r * 1.1 + 42 + nameSize * 1.7, nameSize * 0.72, '#3B3760'); }
    g.globalAlpha = 1;
    if (p.on) { tick(g, cx + rr2 * 0.74, cy - rr2 * 0.74, Math.max(24, r * 0.3)); }
  }

  /* Row of "face, name, star N" for the between-runs and end panels. */
  function scoreRow(g, players, cy) {
    var n = Math.min(3, players.length), pitch = 360;
    for (var i = 0; i < n; i++) {
      var p = players[i], cx = VX + (i - (n - 1) / 2) * pitch;
      circle(g, cx, cy, 70, p.color || PUR, 8);
      face(g, p, typeof p.idx === 'number' ? p.idx : i, cx, cy, 56);
      var nm = String(p.name || ''), num = String(p.stars || 0);
      var ns = fitSize(g, nm, 46, 200);
      var wn = tw(g, nm, ns), wnum = tw(g, num, 50), full = wn + 16 + 50 + 10 + wnum;
      var x = cx - full / 2;
      text(g, nm, x, cy + 116, ns, INK, 'left');
      star(g, x + wn + 16 + 25, cy + 114, 26, YEL, 5);
      text(g, num, x + wn + 16 + 50 + 10, cy + 116, 50, INK, 'left');
    }
  }

  function drawAuto(o) {
    if (!ctx) { return; }
    last = { fn: drawAuto, arg: o };
    trail.live = false;
    o = o || {};
    var g = ctx, i, s = String(o.screen || 'home');
    var t = o.timeMs || 0;

    if (s === 'home') {
      begin('autohome', paintAutoHome);
      pip(g, VX - 330, 150, 78, false);
      text(g, 'RunPlay', VX + 50, 150, 136, INK);
      text(g, 'with Pip', VX + 50, 258, 50, '#3B3760');
      var pulse = 22 + 8 * Math.sin(t / 380);
      var bl = 'Press OK to play', bs = 84;
      var bw = tw(g, bl, bs) + bs * 2.6, bh = bs * 1.85;
      box(g, VX - bw / 2 - pulse, 690 - bh / 2 - pulse, bw + pulse * 2, bh + pulse * 2, bh / 2 + pulse, 'rgba(255,255,255,0.75)', 0);
      greenButton(g, bl, 690, bs, true, false);
      qrCard(g, String(o.parentUrl || ''), 1556, 640, 280, ['Grown-ups: scan', 'to set up a run']);
    } else if (s === 'who') {
      begin('autoday', paintAutoDay);
      text(g, 'Who\u2019s playing?', VX, 112, 92, INK);
      var people = o.people || [];
      if (o.loading) {
        text(g, 'Finding your family\u2026', VX, 480, 64, '#3B3760');
      } else {
        text(g, 'Pick up to ' + (o.max || 3), VX, 198, 44, '#3B3760');
        var n = people.length, L = whoLayout(n);
        for (var pass = 0; pass < 2; pass++) {       // the focused one last, on top
          for (i = 0; i < n; i++) {
            if (!!people[i].focus !== (pass === 1)) { continue; }
            var c = L.at(i);
            autoPerson(g, people[i], i, c.x, c.y, L.r, L.ns);
          }
        }
        var cnt = o.count || 0;
        greenButton(g, cnt ? ('Start with ' + cnt) : 'Pick someone', L.startY, L.startSize, !!o.canStart, !!o.startFocus);
      }
    } else if (s === 'long') {
      begin('autoday', paintAutoDay);
      text(g, 'How long?', VX, 112, 92, INK);
      var sizes = o.sizes || [], cwid = LONG_W, chgt = LONG_H, gap = LONG_GAP;
      var x0 = VX - (sizes.length * cwid + (sizes.length - 1) * gap) / 2;
      for (i = 0; i < sizes.length; i++) {
        var z = sizes[i], x = x0 + i * (cwid + gap), y = LONG_Y, f = o.focus === i;
        if (f) { x -= 15; y -= 12; }
        var ww = f ? cwid + 30 : cwid, hh = f ? chgt + 24 : chgt;
        if (f) { focusRing(g, x, y, ww, hh, 56); }
        panel(g, x, y, ww, hh, 56, '#fff', 9, f ? 0 : 12);
        for (var st = 0; st <= i; st++) { star(g, x + ww / 2 + (st - i / 2) * 104, y + 110, 50, YEL, 8); }
        text(g, String(z.label || ''), x + ww / 2, y + 232, 70, INK);
        text(g, String(z.sub || ''), x + ww / 2, y + 312, fitSize(g, String(z.sub || ''), 38, ww - 50), '#4A4660');
      }
    } else if (s === 'next' || s === 'end') {
      begin('autonight', paintAutoNight);
      var pw = NIGHT_W, ph = s === 'next' ? 690 : 720, px = VX - pw / 2, py = s === 'next' ? 150 : 130;
      if (s === 'next' && o.panelFocus) { focusRing(g, px, py, pw, ph, 70); }
      panel(g, px, py, pw, ph, 70, '#fff', 9, 14);
      var players = o.players || [];
      if (s === 'next') {
        var head = String(o.title || 'Run') + ' \u2014 done!';
        text(g, head, VX, py + 92, fitSize(g, head, 76, pw - 120), INK);
        scoreRow(g, players, py + 250);
        box(g, px + 70, py + 440, pw - 140, 130, 46, '#F1EEFF', 0);
        var line = 'Next: ' + String(o.nextName || '') + '  \u00B7  Catch your breath!';
        var ls = fitSize(g, line, 48, pw - 140 - 200);
        var lw2 = tw(g, line, ls), ringX = VX - lw2 / 2 - 20;
        circle(g, ringX, py + 505, 46, '#fff', 12, '#D9D2FB');
        var frac = clamp(o.frac || 0, 0, 1);
        if (frac > 0.001) {
          g.beginPath();
          g.arc(ringX, py + 505, 46, -1.5708, -1.5708 + 6.2832 * frac);
          g.strokeStyle = PUR; g.lineWidth = 12; g.stroke();
        }
        text(g, String(o.secs === undefined ? '' : o.secs), ringX, py + 505, 46, INK);
        text(g, line, ringX + 46 + 34, py + 505, ls, INK, 'left');
        var total = o.total || 0, dw = 74, dg = 20, dx0 = VX - (total * dw + (total - 1) * dg) / 2;
        for (i = 0; i < total; i++) {
          box(g, dx0 + i * (dw + dg), py + 612, dw, 26, 13, i < (o.done || 0) ? GREEN : (i === (o.done || 0) ? PUR : '#D9D6E6'), 0);
        }
      } else {
        // a water drop
        g.beginPath();
        g.moveTo(VX, py + 44);
        g.quadraticCurveTo(VX + 62, py + 124, VX + 44, py + 156);
        g.arc(VX, py + 138, 47, 0.39, 2.75);
        g.quadraticCurveTo(VX - 62, py + 124, VX, py + 44);
        g.closePath();
        g.fillStyle = SKY; g.fill();
        g.strokeStyle = INK; g.lineWidth = 8; g.stroke();
        var h3 = 'Great running! Time for a drink.';
        text(g, h3, VX, py + 262, fitSize(g, h3, 72, pw - 120), INK);
        scoreRow(g, players, py + 400);
        box(g, px + 70, py + 580, pw - 140, 100, 46, '#EAF8EE', 0);
        var sum = String(o.summary || '');
        text(g, sum, VX, py + 630, fitSize(g, sum, 48, pw - 220), INK);
      }
    } else {                                       // nofamily
      begin('autoday', paintAutoDay);
      panel(g, 150, 190, 1060, 560, 70, '#fff', 9, 14);
      pip(g, 290, 320, 78, false);
      text(g, 'Ask a grown-up', 400, 290, 78, INK, 'left');
      text(g, 'to set up the family', 400, 380, 62, INK, 'left');
      text(g, 'on the phone.', 400, 458, 62, INK, 'left');
      text(g, 'Scan the code, add who plays,', 230, 590, 44, '#4A4660', 'left');
      text(g, 'then press OK here to try again.', 230, 650, 44, '#4A4660', 'left');
      qrCard(g, String(o.parentUrl || ''), 1330, 190, 400, ['Grown-ups: scan me']);
    }
    drawBackButton(g, o.back, !!o.backFocus);
    drawHints(g, o.hints, 986, 34);
    if (o.pointerAt) {                             // our own marker: the browser's cursor can be tiny on a TV
      var mx = o.pointerAt.x, my = o.pointerAt.y;
      circle(g, mx, my, 34, 'rgba(255,201,60,0.35)', 8, INK);
      circle(g, mx, my, 34, null, 4, YEL);
      circle(g, mx, my, 7, INK, 0);
    }
    end();
  }

  var api = {
    prepareRun: prepareRun,
    prepareDoors: prepareDoors,
    prepStep: prepStep,
    spriteBytes: spriteBytes,
    onBuild: null,              // function (what, ms): called for every canvas / sprite / background built
    builds: 0,
    timeParts: false,           // true: drawPlay fills .parts with the ms spent in each part of the frame
    parts: parts,
    bannerScale: 0,             // > 0 overrides BANNER_SCALE (for trying sizes / comparing)
    signSprites: true,          // false: draw door signs directly every frame (the old way; for comparing)
    _signStats: signStats,
    autoZones: autoZones,
    init: init,
    drawIdle: drawIdle,
    drawAuto: drawAuto,
    drawReady: drawReady,
    drawPlay: drawPlay,
    drawResults: drawResults,
    AVATARS: AVATARS,
    setQuality: setQuality,
    quality: quality,
    registerEnv: registerEnv,
    envIds: function () { var out = []; for (var k in ENVS) { if (ENVS.hasOwnProperty(k)) { out.push(k); } } return out; },
    envError: '',
    // extras (not in the contract, safe to ignore)
    resize: resize,
    _lastPlay: { front: false, z: null },
    perspectiveScale: pscale,
    SCROLL_TO_Z: SCROLL_TO_Z
  };
  root.RunPlayRender = api;
})(typeof window !== 'undefined' ? window : this);
