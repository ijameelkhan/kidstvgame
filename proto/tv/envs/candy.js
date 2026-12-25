/* RunPlay environment "candy": Candy Land.
   An outdoor path of pastel wafer tiles through a sweet landscape: pink-and-cream sky, cotton-candy
   clouds, ice-cream-scoop hills, lollipop trees, candy canes, gumdrops, cupcakes and doughnut arches
   on both sides, and a chocolate river along the left.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here. */
(function () {
  'use strict';

  var TILE = 0.2;            // depth of one wafer tile
  var FLOOR_FAR = 2.6;       // tiles / frosting bands are drawn out to here
  var PROP_GAP = 0.3;        // one prop per side every this much depth
  var PROP_FAR = 1.7;
  var RIV_IN = -960;         // chocolate river, left of the track (world x)
  var RIV_OUT = -1290;

  var C_SKY_TOP = '#FF9DC7', C_SKY_MID = '#FFCFE2', C_SKY_LOW = '#FFF3DC';
  var C_GROUND = '#C8F2E1', C_GROUND2 = '#AEE8CF';      // mint frosting meadow
  var C_PATH = '#FFF6DE', C_WAFER = '#FFE1A6', C_PINKWAFER = '#FFD3E1', C_JOINT = '#E8B56E';
  var C_CHOC = '#8B5A3C', C_CHOC2 = '#A9744F', C_DOUGH = '#F4B76A';
  var C_PINK = '#FF7FB0', C_LILAC = '#B79CFF', C_RED = '#FF4D6D';
  var POPS = ['#FF7FB0', '#2ED3A6', '#FFC93C', '#B79CFF'];
  var DROPS = ['#FF6B6B', '#4FB7FF', '#B79CFF', '#2ED3A6'];
  var PI = Math.PI;

  /* ---- static layer helpers ---------------------------------------------- */

  /* A lumpy blob of circles with one ink outline around the lot. c = [dx, dy, r, ...] */
  function blob(g, h, x, y, k, c, fill, lw) {
    var i;
    g.fillStyle = h.INK;
    for (i = 0; i < c.length; i += 3) {
      g.beginPath();
      g.arc(x + c[i] * k, y + c[i + 1] * k, c[i + 2] * k + lw, 0, PI * 2);
      g.fill();
    }
    g.fillStyle = fill;
    for (i = 0; i < c.length; i += 3) {
      g.beginPath();
      g.arc(x + c[i] * k, y + c[i + 1] * k, c[i + 2] * k, 0, PI * 2);
      g.fill();
    }
  }
  var CLOUD = [-95, 12, 46, -40, -28, 58, 30, -36, 52, 92, 6, 48, 20, 22, 54, -48, 26, 44];

  function cloud(g, h, x, y, k, fill, light) {
    blob(g, h, x, y, k, CLOUD, fill, 6);
    // a few spun-sugar wisps
    g.strokeStyle = light;
    g.lineWidth = 7 * k;
    g.beginPath();
    g.arc(x - 44 * k, y - 22 * k, 30 * k, 3.6, 5.4);
    g.stroke();
    g.beginPath();
    g.arc(x + 34 * k, y - 26 * k, 26 * k, 3.7, 5.5);
    g.stroke();
    g.beginPath();
    g.arc(x + 4 * k, y + 30 * k, 34 * k, 0.5, 2.2);
    g.stroke();
  }

  /* One ice-cream-scoop hill: a ball, a sauce cap with drips, sprinkles and (maybe) a cherry. */
  function scoop(g, h, x, r, fill, sauce, cherry) {
    var cy = h.VY + r * 0.12, i;
    h.circle(g, x, cy, r, fill, 6);
    var a0 = PI * 1.24, a1 = PI * 1.76;
    var x0 = x + Math.cos(a0) * r, y0 = cy + Math.sin(a0) * r;
    var x1 = x + Math.cos(a1) * r;
    var w = (x1 - x0) / 6, lo = y0 + r * 0.2, hi = y0 + r * 0.02;
    g.beginPath();
    g.arc(x, cy, r, a0, a1);
    for (i = 0; i < 3; i++) {
      var bx = x1 - w * (2 * i);
      g.bezierCurveTo(bx - w * 0.1, lo + (i === 1 ? r * 0.12 : 0), bx - w * 0.9, lo + (i === 1 ? r * 0.12 : 0), bx - w, hi);
      g.bezierCurveTo(bx - w * 1.3, hi - r * 0.1, bx - w * 1.7, hi - r * 0.1, bx - w * 2, i === 2 ? y0 : hi);
    }
    g.closePath();
    g.fillStyle = sauce;
    g.fill();
    g.strokeStyle = h.INK;
    g.lineWidth = 6;
    g.stroke();
    // sprinkles on the ball, below the sauce
    var cols = ['#FF4D6D', '#4FB7FF', '#FFC93C', '#fff', '#6C4DF6'];
    for (i = 0; i < 7; i++) {
      var sx = x + r * (-0.72 + 0.24 * i), sy = cy - r * (0.2 + 0.17 * ((i * 3) % 4) * (1 - Math.abs(i - 3) / 5));
      if (sy > h.VY - 12) { continue; }
      var d = (i % 2) ? 1 : -1;
      h.seg(g, sx - 7, sy - 4 * d, sx + 7, sy + 4 * d, cols[i % 5], 6);
    }
    if (cherry) {
      g.beginPath();
      g.moveTo(x + 4, cy - r - 30);
      g.quadraticCurveTo(x + 14, cy - r - 70, x + 40, cy - r - 78);
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();
      h.circle(g, x, cy - r - 14, 26, C_RED, 6);
      h.circle(g, x - 8, cy - r - 22, 6, '#fff', 0);
    }
  }

  /* ---- scrolling helpers ------------------------------------------------- */

  /* Adds a floor rectangle to the current path (no fill: many of them share one fill call). */
  function addFloor(g, h, x0, x1, z0, z1) {
    var s0 = h.scale(z0), s1 = h.scale(z1);
    var y0 = h.VY + h.GROUND * s0, y1 = h.VY + h.GROUND * s1;
    g.moveTo(h.VX + x0 * s0, y0);
    g.lineTo(h.VX + x1 * s0, y0);
    g.lineTo(h.VX + x1 * s1, y1);
    g.lineTo(h.VX + x0 * s1, y1);
    g.closePath();
  }
  /* Adds a glossy swirl (a pointed oval lying on the floor) to the current path. */
  function addLens(g, h, wx, z, w) {
    var s = h.scale(z), cx = h.VX + wx * s, cy = h.VY + h.GROUND * s;
    var t = 30 * s * h.clamp(s * 1.6, 0.35, 1);
    g.moveTo(cx - w * s, cy);
    g.quadraticCurveTo(cx, cy - t, cx + w * s, cy);
    g.quadraticCurveTo(cx, cy + t, cx - w * s, cy);
  }
  function addRay(g, h, wx) {
    g.moveTo(h.VX, h.VY);
    g.lineTo(h.x(wx, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
  }

  /* Props: origin at the ground, drawn as if at the runners; `near` adds the small details. */
  function lollipop(g, h, col, near) {
    h.box(g, -13, -300, 26, 300, 12, '#fff', 8);
    h.circle(g, 0, -400, 135, col, 9);
    if (near) {
      g.beginPath();
      g.arc(0, -400, 92, 0.3, 4.6);
      g.arc(-12, -400, 50, 4.6, 8.2);
      g.strokeStyle = '#fff';
      g.lineWidth = 20;
      g.stroke();
    }
  }
  function cane(g, h, near) {
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(0, -380);
    g.arc(70, -380, 70, PI, PI * 2.05);
    g.strokeStyle = h.INK;
    g.lineWidth = 66;
    g.stroke();
    g.strokeStyle = '#fff';
    g.lineWidth = 50;
    g.stroke();
    g.lineCap = 'butt';
    g.setLineDash([36, 44]);
    g.lineDashOffset = -30;
    g.strokeStyle = C_RED;
    g.stroke();
    g.setLineDash([]);
    g.lineCap = 'round';
  }
  function dome(g, x, w, t) {
    g.moveTo(x - w, 0);
    g.bezierCurveTo(x - w * 0.95, -t * 1.32, x + w * 0.95, -t * 1.32, x + w, 0);
    g.closePath();
  }
  function gumdrops(g, h, index, near) {
    g.strokeStyle = h.INK;
    g.lineWidth = 9;
    g.beginPath();
    dome(g, 90, 120, 210);
    g.fillStyle = DROPS[h.mod(index, 4)];
    g.fill();
    g.stroke();
    g.beginPath();
    dome(g, -90, 105, 150);
    g.fillStyle = DROPS[h.mod(index + 1, 4)];
    g.fill();
    g.stroke();
    if (near) {                                              // sugar sparkle
      g.beginPath();
      g.arc(90, -80, 70, 3.5, 4.5);
      g.moveTo(-135, -70);
      g.arc(-90, -60, 52, 3.4, 4.3);
      g.strokeStyle = '#fff';
      g.lineWidth = 14;
      g.stroke();
    }
  }
  function cupcake(g, h, index, near) {
    h.quad(g, -105, 0, 105, 0, 150, -170, -150, -170, h.mod(index, 2) ? '#4FB7FF' : C_LILAC, 9);
    if (near) {                                              // pleats in the paper case
      g.beginPath();
      g.moveTo(-52, -8); g.lineTo(-74, -162);
      g.moveTo(0, -8); g.lineTo(0, -162);
      g.moveTo(52, -8); g.lineTo(74, -162);
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();
    }
    g.beginPath();                                           // piped frosting, three tiers
    g.moveTo(-170, -190);
    g.bezierCurveTo(-200, -270, -110, -290, -95, -270);
    g.bezierCurveTo(-130, -350, -50, -372, -40, -350);
    g.bezierCurveTo(-40, -420, 40, -420, 40, -350);
    g.bezierCurveTo(50, -372, 130, -350, 95, -270);
    g.bezierCurveTo(110, -290, 200, -270, 170, -190);
    g.bezierCurveTo(180, -150, -180, -150, -170, -190);
    g.closePath();
    g.fillStyle = h.mod(index, 2) ? '#FFC1DA' : '#FFF8EC';
    g.fill();
    g.strokeStyle = h.INK;
    g.lineWidth = 9;
    g.stroke();
    if (near) { h.circle(g, 0, -420, 34, C_RED, 8); }
  }
  function doughnutArch(g, h, index, near) {
    g.lineCap = 'butt';
    g.beginPath();
    g.arc(0, 0, 215, PI, PI * 2);
    g.strokeStyle = h.INK;
    g.lineWidth = 168;
    g.stroke();
    g.strokeStyle = C_DOUGH;
    g.lineWidth = 150;
    g.stroke();
    g.beginPath();
    g.arc(0, 0, 250, PI * 1.07, PI * 1.93);
    g.strokeStyle = h.mod(index, 2) ? C_PINK : C_CHOC;
    g.lineWidth = 72;
    g.stroke();
    g.lineCap = 'round';
    if (near) {                                              // sprinkles
      g.beginPath();
      g.moveTo(-222, -128); g.lineTo(-200, -146);
      g.moveTo(-120, -212); g.lineTo(-128, -238);
      g.moveTo(-10, -262); g.lineTo(18, -256);
      g.moveTo(110, -232); g.lineTo(120, -206);
      g.moveTo(196, -150); g.lineTo(222, -140);
      g.strokeStyle = '#fff';
      g.lineWidth = 13;
      g.stroke();
    }
  }

  RunPlayRender.registerEnv({
    id: 'candy',

    drawStatic: function (g, h) {
      var W = h.W, H = h.H, VX = h.VX, VY = h.VY;
      // sky: strawberry pink at the top melting into cream at the horizon
      var sky = g.createLinearGradient(0, 0, 0, VY);
      sky.addColorStop(0, C_SKY_TOP);
      sky.addColorStop(0.55, C_SKY_MID);
      sky.addColorStop(1, C_SKY_LOW);
      g.fillStyle = sky;
      g.fillRect(0, 0, W, VY + 2);

      // a lemon-drop sun with a soft ring
      h.circle(g, 300, 240, 100, '#FFE3B0', 0);
      h.circle(g, 300, 240, 76, h.YEL, 7);
      g.beginPath();
      g.arc(300, 240, 48, 3.5, 4.9);
      g.strokeStyle = '#fff';
      g.lineWidth = 10;
      g.stroke();

      // cotton-candy clouds
      cloud(g, h, 1640, 205, 1, '#FFC4DF', '#FFE3F0');
      cloud(g, h, 690, 262, 0.72, '#C4E9FF', '#E6F6FF');
      cloud(g, h, 1235, 300, 0.56, '#FFF8EC', '#FFD9E8');
      cloud(g, h, 70, 318, 0.5, '#D9CCFF', '#EFE9FF');

      // ice-cream-scoop hills, back row then front row
      scoop(g, h, 470, 235, '#FFF1C4', C_CHOC, true);
      scoop(g, h, 1500, 255, '#FFB3CF', '#FFF8EC', false);
      scoop(g, h, 1030, 185, '#BFE6FF', C_PINK, false);
      scoop(g, h, 130, 175, '#A8ECD3', C_PINK, false);
      scoop(g, h, 800, 135, '#C9B8FF', '#FFE08A', true);
      scoop(g, h, 1225, 120, '#FFD9A0', C_CHOC, false);
      scoop(g, h, 1810, 185, '#A8ECD3', '#FFF8EC', true);

      // frosting meadow, chocolate river, wafer path
      g.fillStyle = C_GROUND;
      g.fillRect(0, VY, W, H - VY);
      h.seg(g, 0, VY, W, VY, h.INK, 5);
      var yN = h.y(h.GROUND, h.ZNEAR);
      h.poly(g, [VX, VY, h.x(RIV_IN, h.ZNEAR), yN, h.x(RIV_OUT, h.ZNEAR), yN], C_CHOC);
      h.poly(g, [VX, VY, h.x(h.WALLX, h.ZNEAR), yN, h.x(-h.WALLX, h.ZNEAR), yN], C_PATH);
    },

    drawScroll: function (g, frame, h) {
      var sz = h.zOf(frame.scroll);
      var WALLX = h.WALLX, ZNEAR = h.ZNEAR;
      var k0 = Math.floor((ZNEAR + sz) / TILE), k1 = Math.floor((FLOOR_FAR + sz) / TILE);
      var k, a, b, c;

      // frosting bands beside the path (one fill), leaving the river open
      g.beginPath();
      for (k = k1; k >= k0; k--) {
        if (!h.mod(k, 2)) { continue; }
        a = Math.max(ZNEAR, k * TILE - sz); b = Math.min(FLOOR_FAR, (k + 1) * TILE - sz);
        if (b - a < 0.0005) { continue; }
        addFloor(g, h, -5200, RIV_OUT, a, b);
        addFloor(g, h, RIV_IN, -WALLX, a, b);
        addFloor(g, h, WALLX, 5200, a, b);
      }
      g.fillStyle = C_GROUND2;
      g.fill();

      // wafer tiles: cream, wafer, cream, pink wafer ... (one fill per colour)
      for (c = 1; c <= 3; c += 2) {
        g.beginPath();
        for (k = k1; k >= k0; k--) {
          if (h.mod(k, 4) !== c) { continue; }
          a = Math.max(ZNEAR, k * TILE - sz); b = Math.min(FLOOR_FAR, (k + 1) * TILE - sz);
          if (b - a < 0.0005) { continue; }
          addFloor(g, h, -WALLX, WALLX, a, b);
        }
        g.fillStyle = c === 1 ? C_WAFER : C_PINKWAFER;
        g.fill();
      }

      // biscuit joints between tiles, and slow swirls on the chocolate river (one fill each)
      g.beginPath();
      for (k = k1; k >= k0; k--) {
        a = k * TILE - sz;
        if (a < ZNEAR + 0.01 || a > 1.3) { continue; }
        addFloor(g, h, -WALLX, WALLX, a - 0.003, a + 0.003);
      }
      g.fillStyle = C_JOINT;
      g.fill();
      g.beginPath();
      for (k = k1; k >= k0; k--) {
        a = k * TILE - sz + 0.05;
        if (a < ZNEAR + 0.01 || a > 1.6) { continue; }
        addLens(g, h, h.mod(k, 2) ? RIV_OUT + 115 : RIV_IN - 110, a, 78);
        addLens(g, h, h.mod(k, 2) ? RIV_IN - 80 : RIV_OUT + 80, a + 0.1, 46);
      }
      g.fillStyle = C_CHOC2;
      g.fill();

      // piped-icing lane lines, then the ink edges of the path and the river banks
      g.beginPath();
      addRay(g, h, -300);
      addRay(g, h, 300);
      g.strokeStyle = '#FF9EC4';
      g.lineWidth = 8;
      g.stroke();
      g.beginPath();
      addRay(g, h, -WALLX);
      addRay(g, h, WALLX);
      addRay(g, h, RIV_IN);
      addRay(g, h, RIV_OUT);
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();

      // side props, far to near
      var p0 = Math.floor((0.03 + sz) / PROP_GAP) - 1, p1 = Math.floor((PROP_FAR + sz) / PROP_GAP);
      for (k = p1; k >= p0; k--) {
        for (var side = -1; side <= 1; side += 2) {
          var z = k * PROP_GAP - sz + (side > 0 ? PROP_GAP / 2 : 0);
          if (z < 0.03 || z > PROP_FAR) { continue; }
          var kind = h.mod(k * 5 + (side > 0 ? 3 : 0), 6);
          var half = kind === 5 ? 300 : (kind === 2 || kind === 4) ? 215 : 140;
          var wx = side > 0 ? 1150 + half + (h.mod(k, 2) ? 260 : 0) : RIV_OUT - 70 - half - (h.mod(k, 2) ? 0 : 220);
          var near = h.scale(z) > 0.3;
          h.beginProp(g, wx, z, side < 0);
          if (z > PROP_FAR - 0.15) { g.globalAlpha = h.fade(z, PROP_FAR); }
          if (kind === 0 || kind === 3) { lollipop(g, h, POPS[h.mod(k + kind, 4)], near); }
          else if (kind === 1) { cane(g, h, near); }
          else if (kind === 2) { gumdrops(g, h, k, near); }
          else if (kind === 4) { cupcake(g, h, k, near); }
          else { doughnutArch(g, h, k, near); }
          h.endProp(g);
        }
      }
    }
  });
})();
