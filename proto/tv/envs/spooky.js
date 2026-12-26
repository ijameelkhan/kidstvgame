/* RunPlay environment "spooky": SPOOKY NIGHT (spooky-fun, never scary).
   A moonlit pale path through a friendly haunted night: a deep purple sky with a big moon and stars,
   a crooked little house with a smiling face on a hill, a wobbly picket fence along the path, and
   smiling ghosts, jack-o'-lantern pumpkins, bubbling cauldrons, crooked lantern trees and lamp posts
   rushing past on both sides, with a few candy-coloured bats flapping overhead.
   Original designs only. Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here. */
(function () {
  'use strict';

  /* ---- colours ------------------------------------------------------------ */
  var SKY_TOP = '#2A2870', SKY_MID = '#5B3FA8', SKY_LOW = '#D97FC0';
  var GRASS = '#5D4FB0', GRASS_BAND = '#6A5CC0';     // the night meadow beside the path
  var TRACK = '#E4DCFB', TRACK_BAND = '#CFC4F3';     // moonlit path: light, so runners and shoes show
  var LANE_C = '#FFB86B';
  var FENCE = '#F1EAFF';
  var ORANGE = '#FF9A3C', ORANGE_D = '#E07A1A', GLOW = '#FFE98A';
  var GREEN = '#3FBF7F', GOO = '#7BE38A', GOO_L = '#C9F8CF';
  var POT = '#3A3D6B', POT_RIM = '#8A8FD0';
  var BARK = '#A77BD6';
  var BAT = '#C3A8FF';
  var GHOSTS = ['#FFFFFF', '#E6FBFF', '#FFF0F8'];
  var POPS = ['#FF7FB0', '#2ED3A6', '#FFC93C', '#4FB7FF'];
  var PI = Math.PI, TAU = 6.2832;

  /* ---- layout ------------------------------------------------------------- */
  var BAND = 0.24, FLOOR_FAR = 2.1;
  var FENCE_X = 965, FENCE_GAP = 0.12, FENCE_FAR = 1.02, FENCE_H = 175;
  var SPACING = 0.4, Z_FAR = 1.6, Z_MIN = -0.1;
  var NEAR_SCALE = 0.28;                             // smaller than this: simplified drawing
  // kinds: 0 pumpkin, 1 ghost, 2 tree, 3 cauldron, 4 pumpkin pair, 5 lamp post
  var SEQ = [1, 0, 2, 3, 1, 4, 5, 2, 0];
  var HALF = [170, 150, 170, 190, 250, 110];

  /* fixed shapes (built once, never per frame) */
  var STEM = [-18, -216, 22, -218, 36, -272, 6, -264];
  var EYE_L = [-84, -128, -30, -128, -57, -176];
  var EYE_R = [84, -128, 30, -128, 57, -176];
  var LAMP = [-46, -430, 46, -430, 60, -520, -60, -520];
  var LAMP_CAP = [-74, -520, 74, -520, 0, -590];

  /* bats: a small fixed set, positions from frame.timeMs */
  var BATS = 4;
  var BX = [120, 760, 1380, 1900], BY = [236, 300, 212, 330], BS = [0.05, -0.036, 0.042, -0.055], BK = [1.25, 0.9, 1.05, 0.8];

  var G = null, HH = null, T = 0, SZ = 0;            // set at the top of each draw call

  /* ---- small path helpers (sub-paths only: no beginPath, no fill) ----------- */
  function sub(g, p) {
    g.moveTo(p[0], p[1]);
    for (var i = 2; i < p.length; i += 2) { g.lineTo(p[i], p[i + 1]); }
    g.closePath();
  }
  function dot(g, x, y, r) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }
  function egg(g, x, y, rx, ry) {
    var kx = rx * 0.5523, ky = ry * 0.5523;
    g.moveTo(x + rx, y);
    g.bezierCurveTo(x + rx, y + ky, x + kx, y + ry, x, y + ry);
    g.bezierCurveTo(x - kx, y + ry, x - rx, y + ky, x - rx, y);
    g.bezierCurveTo(x - rx, y - ky, x - kx, y - ry, x, y - ry);
    g.bezierCurveTo(x + kx, y - ry, x + rx, y - ky, x + rx, y);
    g.closePath();
  }
  function ink(g, fill, lw) {
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = HH.INK; g.lineWidth = lw; g.stroke(); }
  }
  /* Adds a floor rectangle to the current path. */
  function addFloor(g, x0, x1, z0, z1) {
    var h = HH, s0 = h.scale(z0), s1 = h.scale(z1);
    var y0 = h.VY + h.GROUND * s0, y1 = h.VY + h.GROUND * s1;
    g.moveTo(h.VX + x0 * s0, y0);
    g.lineTo(h.VX + x1 * s0, y0);
    g.lineTo(h.VX + x1 * s1, y1);
    g.lineTo(h.VX + x0 * s1, y1);
    g.closePath();
  }

  /* ---- props, origin at the ground, size as if at the runners --------------- */
  function pumpkin(g, near) {
    g.beginPath();
    egg(g, 0, -112, 165, 112);
    ink(g, ORANGE, 9);
    if (near) {                                      // ribs
      g.beginPath();
      g.moveTo(-62, -214); g.quadraticCurveTo(-128, -112, -62, -10);
      g.moveTo(62, -214); g.quadraticCurveTo(128, -112, 62, -10);
      g.strokeStyle = ORANGE_D; g.lineWidth = 8; g.stroke();
      HH.poly(g, STEM, GREEN, 7);
    }
    g.beginPath();                                   // a happy glowing face
    sub(g, EYE_L); sub(g, EYE_R);
    g.moveTo(-92, -96);
    g.quadraticCurveTo(0, -4, 92, -96);
    g.quadraticCurveTo(0, -58, -92, -96);
    g.closePath();
    ink(g, GLOW, near ? 6 : 0);
  }

  function pumpkinPair(g, near) {
    g.save();
    g.translate(150, 0);
    g.scale(0.58, 0.58);
    pumpkin(g, near);
    g.restore();
    g.save();
    g.translate(-70, 0);
    pumpkin(g, near);
    g.restore();
  }

  function ghost(g, near, idx) {
    var bob = Math.sin(T * 0.004 + idx * 1.9) * 20 - 34;
    var wave = Math.sin(T * 0.009 + idx) * 14;
    HH.oval(g, 0, -8, 96, 20, '#4A3E99', 0);         // soft shadow: it floats
    if (near) {                                      // little arms, one waving
      g.beginPath();
      dot(g, -116, -214 + bob, 30);
      dot(g, 118, -262 + bob + wave, 30);
      ink(g, GHOSTS[HH.mod(idx, 3)], 9);
    }
    g.beginPath();
    g.moveTo(-112, -92 + bob);
    g.lineTo(-112, -306 + bob);
    g.arc(0, -306 + bob, 112, PI, TAU);
    g.lineTo(112, -92 + bob);
    g.quadraticCurveTo(75, -30 + bob, 37, -92 + bob);
    g.quadraticCurveTo(0, -30 + bob, -37, -92 + bob);
    g.quadraticCurveTo(-75, -30 + bob, -112, -92 + bob);
    g.closePath();
    ink(g, GHOSTS[HH.mod(idx, 3)], 9);
    g.beginPath();                                   // big friendly eyes
    egg(g, -40, -318 + bob, 15, 21);
    egg(g, 40, -318 + bob, 15, 21);
    ink(g, HH.INK, 0);
    if (near) {
      g.beginPath();                                 // rosy cheeks
      dot(g, -72, -272 + bob, 17); dot(g, 72, -272 + bob, 17);
      ink(g, '#FFB3CF', 0);
      g.beginPath();                                 // smile
      g.arc(0, -276 + bob, 34, 0.3, 2.84);
      g.strokeStyle = HH.INK; g.lineWidth = 9; g.stroke();
    }
  }

  function tree(g, near, idx) {
    g.beginPath();                                   // branches
    g.moveTo(6, -240); g.quadraticCurveTo(96, -300, 150, -430);
    g.moveTo(-4, -300); g.quadraticCurveTo(-100, -350, -128, -480);
    g.moveTo(20, -380); g.lineTo(44, -540);
    if (near) {                                      // far away: branches and trunk share two strokes
      g.strokeStyle = HH.INK; g.lineWidth = 44; g.stroke();
      g.strokeStyle = BARK; g.lineWidth = 28; g.stroke();
      g.beginPath();
    }
    g.moveTo(0, -8); g.quadraticCurveTo(-40, -200, 20, -384);   // crooked trunk
    g.strokeStyle = HH.INK; g.lineWidth = 72; g.stroke();
    g.strokeStyle = BARK; g.lineWidth = 56; g.stroke();
    if (near) { HH.seg(g, 150, -426, 150, -352, HH.INK, 7); }
    HH.circle(g, 150, -312, 46, POPS[HH.mod(idx, 4)], near ? 8 : 0);   // a paper lantern
    if (near) {
      g.beginPath();
      g.arc(150, -312, 26, 3.5, 4.7);
      g.strokeStyle = '#fff'; g.lineWidth = 9; g.stroke();
    }
  }

  function cauldron(g, near, idx) {
    var i, u;
    if (near) {
      g.beginPath();
      g.rect(-124, -86, 44, 86); g.rect(80, -86, 44, 86);
      ink(g, POT, 8);
    }
    g.beginPath();
    g.moveTo(-158, -214);
    g.bezierCurveTo(-210, -10, 210, -10, 158, -214);
    g.closePath();
    ink(g, POT, 9);
    g.beginPath();
    egg(g, 0, -214, 178, 40);
    ink(g, POT_RIM, 9);
    g.beginPath();
    egg(g, 0, -216, 138, 24);
    ink(g, GOO, near ? 6 : 0);
    if (!near) { return; }
    g.beginPath();                                   // a shine on the pot
    g.moveTo(-126, -168); g.quadraticCurveTo(-130, -112, -98, -80);
    g.strokeStyle = POT_RIM; g.lineWidth = 14; g.stroke();
    g.beginPath();                                   // bubbles drifting up
    for (i = 0; i < 3; i++) {
      u = ((T * 0.0006 + i * 0.37 + idx * 0.21) % 1);
      dot(g, -70 + i * 70 + Math.sin(u * 6 + i) * 14, -250 - u * 190, 30 - u * 16);
    }
    ink(g, GOO_L, 6);
  }

  function lampPost(g, near, idx) {
    HH.box(g, -15, -430, 30, 430, 12, '#B7A6F5', 8);
    if (near) { HH.box(g, -42, -26, 84, 26, 10, '#B7A6F5', 8); }
    HH.poly(g, LAMP, GLOW, 8);
    HH.poly(g, LAMP_CAP, POPS[HH.mod(idx + 1, 4)], 8);
    if (near) {
      g.beginPath();
      g.moveTo(0, -436); g.lineTo(0, -514);
      g.strokeStyle = HH.INK; g.lineWidth = 6; g.stroke();
    }
  }

  /* ---- per-frame loop bodies (defined once: nothing is allocated per frame) ---- */
  function sideBand(index, zNear, zFar) {
    if (HH.mod(index, 2)) {
      addFloor(G, -5200, -HH.WALLX, zNear, zFar);
      addFloor(G, HH.WALLX, 5200, zNear, zFar);
    }
  }
  function trackBand(index, zNear, zFar) {
    if (HH.mod(index, 2)) { addFloor(G, -HH.WALLX, HH.WALLX, zNear, zFar); }
  }
  /* A rail quad, wound the same way as the pickets on either side (so the shared fill has no holes). */
  function rail(g, side, ax, ay, bx, by, cx, cy, dx, dy) {
    g.moveTo(ax, ay);
    if (side < 0) { g.lineTo(bx, by); g.lineTo(cx, cy); g.lineTo(dx, dy); }
    else { g.lineTo(dx, dy); g.lineTo(cx, cy); g.lineTo(bx, by); }
    g.closePath();
  }
  /* The wobbly fence: pickets that lean this way and that, joined by two rails.
     pass 0 adds the far part to the current path, pass 1 the near part (which gets an outline). */
  function fencePath(pass) {
    var h = HH, g = G;
    var k0 = Math.floor((h.ZNEAR + 0.02 + SZ) / FENCE_GAP), k1 = Math.floor((FENCE_FAR + SZ) / FENCE_GAP);
    var k, z, s, side, x, y, t, zb, sb, xb, yb, tb, nearPart;
    for (k = k1; k >= k0; k--) {
      z = k * FENCE_GAP - SZ;
      if (z < h.ZNEAR + 0.02 || z > FENCE_FAR) { continue; }
      s = h.scale(z);
      nearPart = s > 0.36;
      if ((pass === 1) !== nearPart) { continue; }
      t = (h.mod(k, 3) - 1) * 26;                    // lean of this picket
      zb = z + FENCE_GAP;                            // the next picket, farther away
      sb = h.scale(zb);
      tb = (h.mod(k + 1, 3) - 1) * 26;
      y = h.VY + h.GROUND * s;
      yb = h.VY + h.GROUND * sb;
      for (side = -1; side <= 1; side += 2) {
        x = h.VX + side * FENCE_X * s;
        if (zb <= FENCE_FAR) {                       // two rails to the next picket
          xb = h.VX + side * FENCE_X * sb;
          rail(g, side, x + t * 0.36 * s, y - 62 * s, xb + tb * 0.36 * sb, yb - 62 * sb,
               xb + tb * 0.5 * sb, yb - 86 * sb, x + t * 0.5 * s, y - 86 * s);
          rail(g, side, x + t * 0.7 * s, y - 122 * s, xb + tb * 0.7 * sb, yb - 122 * sb,
               xb + tb * 0.83 * sb, yb - 146 * sb, x + t * 0.83 * s, y - 146 * s);
        }
        g.moveTo(x - 17 * s, y);                     // the picket, with a pointed top
        g.lineTo(x + 17 * s, y);
        g.lineTo(x + (t + 17) * s, y - FENCE_H * s);
        g.lineTo(x + t * 1.15 * s, y - (FENCE_H + 34) * s);
        g.lineTo(x + (t - 17) * s, y - FENCE_H * s);
        g.closePath();
      }
    }
  }
  function propAt(index, z, side) {
    var h = HH, g = G;
    var kind = SEQ[h.mod(index * 2 + (side > 0 ? 5 : 0), SEQ.length)];
    var near = h.scale(z) > NEAR_SCALE;
    var wx = side * (1160 + HALF[kind] + (h.mod(index + (side > 0 ? 1 : 0), 2) ? 240 : 0));
    h.beginProp(g, wx, z, side < 0);
    if (z > Z_FAR - 0.15) { g.globalAlpha = h.fade(z, Z_FAR); }
    if (kind === 0) { pumpkin(g, near); }
    else if (kind === 1) { ghost(g, near, index); }
    else if (kind === 2) { tree(g, near, index); }
    else if (kind === 3) { cauldron(g, near, index); }
    else if (kind === 4) { pumpkinPair(g, near); }
    else { lampPost(g, near, index); }
    h.endProp(g);
  }

  /* ---- static layer pieces --------------------------------------------------- */
  function farTree(g, h, x, k) {
    var y = h.VY + 2;
    g.beginPath();
    g.moveTo(x, y); g.quadraticCurveTo(x - 8 * k, y - 40 * k, x + 4 * k, y - 78 * k);
    g.moveTo(x, y - 46 * k); g.lineTo(x + 30 * k, y - 84 * k);
    g.moveTo(x - 2 * k, y - 56 * k); g.lineTo(x - 28 * k, y - 96 * k);
    g.moveTo(x + 4 * k, y - 78 * k); g.lineTo(x + 8 * k, y - 112 * k);
    g.strokeStyle = h.INK; g.lineWidth = 13 * k + 4; g.stroke();
    g.strokeStyle = '#8468CF'; g.lineWidth = 13 * k - 2; g.stroke();
  }
  function cloud(g, h, x, y, k, fill) {
    g.beginPath();
    g.arc(x - 70 * k, y + 10 * k, 44 * k, 1.5708, 4.7124);
    g.arc(x - 20 * k, y - 34 * k, 60 * k, 3.4, 5.9);
    g.arc(x + 62 * k, y + 4 * k, 50 * k, 4.7124, 1.5708);
    g.closePath();
    g.fillStyle = fill; g.fill();
    g.strokeStyle = h.INK; g.lineWidth = 6; g.stroke();
  }
  /* The crooked house: two round windows and a door make a friendly face. Origin at its base. */
  function house(g, h) {
    h.poly(g, [74, 6, 68, -196, 128, -200, 134, 6], '#7A5BD6', 5);            // leaning tower
    h.poly(g, [52, -192, 104, -300, 146, -196], h.MINT, 5);
    h.box(g, 88, -162, 26, 38, 12, GLOW, 4);
    h.poly(g, [-66, -150, -64, -212, -36, -214, -36, -176], '#7A5BD6', 5);     // chimney
    h.poly(g, [-86, 6, -78, -124, 76, -130, 84, 6], '#9A7BF0', 5);            // the house
    h.poly(g, [-104, -118, -8, -212, 96, -128], '#FF7FB0', 5);                // roof
    h.circle(g, -38, -78, 20, GLOW, 4);                                        // windows = eyes
    h.circle(g, 30, -82, 20, GLOW, 4);
    h.seg(g, -38, -97, -38, -59, h.INK, 3); h.seg(g, -57, -78, -19, -78, h.INK, 3);
    h.seg(g, 30, -101, 30, -63, h.INK, 3); h.seg(g, 11, -82, 49, -82, h.INK, 3);
    g.beginPath();                                                             // door = a smile
    g.moveTo(-34, -40); g.lineTo(26, -42); g.arc(-4, -40, 30, 0, PI); g.closePath();
    g.fillStyle = '#FFB86B'; g.fill();
    g.strokeStyle = h.INK; g.lineWidth = 4; g.stroke();
  }

  RunPlayRender.registerEnv({
    id: 'spooky',

    // Painted once into a cached layer: sky, stars, moon, clouds, hills, the house, meadow, path.
    drawStatic: function (ctx, h) {
      var g = ctx, i, seed = 11, VY = h.VY;
      function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
      G = ctx; HH = h;

      var sky = g.createLinearGradient(0, 0, 0, VY);
      sky.addColorStop(0, SKY_TOP);
      sky.addColorStop(0.6, SKY_MID);
      sky.addColorStop(1, SKY_LOW);
      g.fillStyle = sky;
      g.fillRect(0, 0, h.W, VY + 2);

      g.beginPath();                                                           // stars
      for (i = 0; i < 54; i++) { dot(g, rnd() * 1920, 20 + rnd() * 300, 1.6 + rnd() * 2.6); }
      g.fillStyle = '#FFF6C9'; g.fill();
      h.star(g, 220, 150, 15, h.YEL, 3);
      h.star(g, 905, 250, 12, '#FF9EC4', 3);
      h.star(g, 1180, 120, 14, h.MINT, 3);
      h.star(g, 560, 215, 12, h.YEL, 3);
      h.star(g, 640, 90, 11, h.SKY, 3);

      h.circle(g, 1500, 215, 178, 'rgba(255,255,255,0.10)', 0);                // the big moon
      h.circle(g, 1500, 215, 142, 'rgba(255,255,255,0.14)', 0);
      h.circle(g, 1500, 215, 108, '#FFF6D6', 7);
      g.beginPath();
      dot(g, 1462, 180, 22); dot(g, 1540, 250, 16); dot(g, 1528, 168, 10); dot(g, 1458, 262, 11);
      g.fillStyle = '#F2E2AE'; g.fill();

      cloud(g, h, 1320, 300, 0.72, '#8B79E0');
      cloud(g, h, 170, 300, 0.6, '#7867D0');

      h.oval(g, 1560, VY + 70, 560, 150, '#4A3D98', 6);                        // far hills
      h.oval(g, 470, VY + 60, 440, 150, '#3F3488', 6);                         // the hill of the house
      g.save();
      g.translate(1748, VY - 66);                                              // clear of the HUD and banners
      g.rotate(-0.045);
      g.scale(0.74, 0.74);
      house(g, h);
      g.restore();

      farTree(g, h, 60, 1); farTree(g, h, 880, 0.75); farTree(g, h, 1120, 0.9);
      farTree(g, h, 1345, 1.05); farTree(g, h, 420, 0.85);
      var pk = [690, 0.9, 1235, 1, 1420, 0.7, 1610, 1.1, 150, 0.8];            // tiny far pumpkins
      for (i = 0; i < pk.length; i += 2) {
        h.oval(g, pk[i], VY - 9 * pk[i + 1], 17 * pk[i + 1], 12 * pk[i + 1], ORANGE, 3);
        h.seg(g, pk[i], VY - 21 * pk[i + 1], pk[i] + 3, VY - 27 * pk[i + 1], GREEN, 4);
      }

      // the meadow and the moonlit path
      g.fillStyle = GRASS;
      g.fillRect(0, VY, h.W, h.H - VY);
      h.seg(g, 0, VY, h.W, VY, h.INK, 5);
      h.poly(g, [h.VX, VY, h.x(h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR),
                 h.x(-h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR)], TRACK, 0);
    },

    // Painted every frame: path and meadow bands, lane lines, the fence, side props and the bats.
    drawScroll: function (ctx, frame, h) {
      var g = ctx, i, x, y, k, f, d;
      G = ctx; HH = h; T = frame.timeMs || 0; SZ = h.zOf(frame.scroll);

      g.beginPath();
      h.forEachSlab(frame.scroll, BAND, sideBand, FLOOR_FAR);
      g.fillStyle = GRASS_BAND; g.fill();
      g.beginPath();
      h.forEachSlab(frame.scroll, BAND, trackBand, FLOOR_FAR);
      g.fillStyle = TRACK_BAND; g.fill();

      g.beginPath();                                   // lane lines
      g.moveTo(h.VX, h.VY); g.lineTo(h.x(-300, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
      g.moveTo(h.VX, h.VY); g.lineTo(h.x(300, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
      g.strokeStyle = LANE_C; g.lineWidth = 8; g.stroke();
      g.beginPath();                                   // ink edges of the path
      g.moveTo(h.VX, h.VY); g.lineTo(h.x(-h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
      g.moveTo(h.VX, h.VY); g.lineTo(h.x(h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
      g.strokeStyle = h.INK; g.lineWidth = 6; g.stroke();

      g.beginPath();                                   // fence, far part: one fill
      fencePath(0);
      g.fillStyle = FENCE; g.fill();
      g.beginPath();                                   // fence, near part: outline under one fill
      fencePath(1);
      g.strokeStyle = h.INK; g.lineWidth = 9; g.stroke();
      g.fillStyle = FENCE; g.fill();

      h.forEachProp(frame.scroll, SPACING, propAt, Z_FAR, Z_MIN);

      g.beginPath();                                   // bats: one path, one fill, one stroke
      for (i = 0; i < BATS; i++) {
        k = BK[i];
        x = h.mod(BX[i] + T * BS[i], 2200) - 140;
        y = BY[i] + Math.sin(T * 0.002 + i * 1.3) * 16;
        f = Math.sin(T * 0.012 + i * 1.7);
        for (d = -1; d <= 1; d += 2) {
          g.moveTo(x + d * 6 * k, y - 8 * k);
          g.lineTo(x + d * 62 * k, y - (20 + 24 * f) * k);
          g.lineTo(x + d * 50 * k, y + (4 - 12 * f) * k);
          g.lineTo(x + d * 36 * k, y - (4 + 8 * f) * k);
          g.lineTo(x + d * 22 * k, y + (12 - 4 * f) * k);
          g.lineTo(x + d * 6 * k, y + 10 * k);
          g.closePath();
          g.moveTo(x + d * 4 * k, y - 10 * k);         // ear
          g.lineTo(x + d * 16 * k, y - 28 * k);
          g.lineTo(x + d * 17 * k, y - 6 * k);
          g.closePath();
        }
        dot(g, x, y, 17 * k);
      }
      g.strokeStyle = h.INK; g.lineWidth = 7; g.stroke();
      g.fillStyle = BAT; g.fill();
      g.beginPath();                                   // their little eyes
      for (i = 0; i < BATS; i++) {
        k = BK[i];
        x = h.mod(BX[i] + T * BS[i], 2200) - 140;
        y = BY[i] + Math.sin(T * 0.002 + i * 1.3) * 16;
        dot(g, x - 7 * k, y - 2 * k, 4.6 * k); dot(g, x + 7 * k, y - 2 * k, 4.6 * k);
      }
      g.fillStyle = '#fff'; g.fill();
    }
  });
})();
