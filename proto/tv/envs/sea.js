/* RunPlay environment "sea": under the sea. A pale sandy path across the seabed, blue-green water
   that gets lighter toward the surface, coral, swaying seaweed, rocks, shells and a treasure pot
   rushing past on both sides, bubbles rising, and fish, a turtle and a jellyfish far away.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here. */
(function () {
  'use strict';

  var SAND = '#EDCB8C', SAND2 = '#E2BC76';          // seabed beside the path, and its stripes
  var PATH = '#FFF5DA', PATH2 = '#FFE7B2';          // the running path, and its stripes
  var WATER = ['#C9F7EF', '#93E6E4', '#62CFE0', '#3FB6D8', '#2A9DCB'];   // surface -> deep
  var CORAL = ['#FF6B6B', '#FF9EC4', '#FF9F45', '#B79CFF'];
  var WEED = ['#34C07A', '#2ED3A6'];
  var ZFAR = 1.9;                                   // props appear (faded in) at this depth
  var PI = Math.PI, TAU = 6.2832;

  /* Shared by the per-frame callbacks below, so no closures are built while drawing. */
  var cg = null, ch = null, ct = 0, bx0 = 0, bx1 = 0;

  /* Adds one floor stripe to the current path (every other slab). */
  function bandPath(index, zNear, zFar) {
    if (!ch.mod(index, 2)) { return; }
    var s0 = ch.scale(zNear), s1 = ch.scale(zFar);
    var y0 = ch.VY + ch.GROUND * s0, y1 = ch.VY + ch.GROUND * s1;
    cg.moveTo(ch.VX + bx0 * s0, y0);
    cg.lineTo(ch.VX + bx1 * s0, y0);
    cg.lineTo(ch.VX + bx1 * s1, y1);
    cg.lineTo(ch.VX + bx0 * s1, y1);
    cg.closePath();
  }

  function fillStroke(g, fill, lw) {
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = ch.INK;
    g.lineWidth = lw;
    g.stroke();
  }

  /* ---- side props: origin at the base, y negative = up, size as if at the runners ---- */

  function blade(g, x, w, hh, sway) {
    var tip = sway * hh / 420;
    g.moveTo(x - w, 0);
    g.bezierCurveTo(x - w + 34, -hh * 0.35, x - w - 34 + tip * 0.5, -hh * 0.7, x + tip, -hh);
    g.bezierCurveTo(x + w - 34 + tip * 0.5, -hh * 0.7, x + w + 34, -hh * 0.35, x + w, 0);
    g.closePath();
  }
  function weed(g, index, tall) {
    var sway = Math.sin(ct * 0.0016 + index * 1.7) * 46;
    g.beginPath();
    blade(g, -62, 22, tall ? 300 : 210, sway);
    blade(g, 0, 26, tall ? 430 : 300, sway);
    blade(g, 60, 22, tall ? 340 : 180, sway);
    fillStroke(g, WEED[ch.mod(index, 2)], 8);
  }
  function branchCoral(g, index) {
    g.beginPath();
    g.moveTo(0, -26); g.lineTo(0, -180);
    g.moveTo(0, -110); g.lineTo(-84, -190); g.lineTo(-84, -270);
    g.moveTo(-84, -190); g.lineTo(-140, -226);
    g.moveTo(0, -180); g.lineTo(14, -310);
    g.moveTo(0, -140); g.lineTo(90, -206); g.lineTo(90, -262);
    g.strokeStyle = ch.INK;
    g.lineWidth = 58;
    g.stroke();
    g.strokeStyle = CORAL[ch.mod(index, 4)];
    g.lineWidth = 42;
    g.stroke();
  }
  function tube(g, x, w, hh) {
    g.moveTo(x - w * 0.36, 0);
    g.lineTo(x - w * 0.5, -hh);
    g.lineTo(x + w * 0.5, -hh);
    g.lineTo(x + w * 0.36, 0);
    g.closePath();
  }
  function tubeCoral(g, index, tiny) {
    g.beginPath();
    tube(g, -78, 70, 170);
    tube(g, 74, 64, 130);
    tube(g, 0, 84, 260);
    fillStroke(g, CORAL[ch.mod(index + 2, 4)], 8);
    if (tiny) { return; }
    g.beginPath();                                   // the dark openings
    g.moveTo(-96, -170); g.lineTo(-60, -170);
    g.moveTo(58, -130); g.lineTo(90, -130);
    g.moveTo(-24, -260); g.lineTo(24, -260);
    g.lineWidth = 20;
    g.stroke();
  }
  function rock(g, fill) {
    g.beginPath();
    g.moveTo(-120, 0);
    g.quadraticCurveTo(-140, -96, -54, -116);
    g.quadraticCurveTo(10, -180, 76, -106);
    g.quadraticCurveTo(150, -84, 126, 0);
    g.closePath();
    fillStroke(g, fill, 8);
  }
  function shell(g, x, near) {
    g.beginPath();
    g.moveTo(x - 52, -38);
    g.arc(x, -38, 52, PI, TAU);
    g.lineTo(x + 16, 0);
    g.lineTo(x - 16, 0);
    g.closePath();
    fillStroke(g, '#FFD9E6', 7);
    if (near) {
      g.beginPath();
      g.moveTo(x, -6); g.lineTo(x, -84);
      g.moveTo(x - 6, -6); g.lineTo(x - 30, -74);
      g.moveTo(x + 6, -6); g.lineTo(x + 30, -74);
      g.lineWidth = 4;
      g.stroke();
    }
  }
  function pot(g, near, tiny) {
    g.beginPath();                                   // gold heaped in the mouth
    g.moveTo(-18, -196); g.arc(-44, -196, 26, 0, TAU);
    g.moveTo(70, -196); g.arc(44, -196, 26, 0, TAU);
    g.moveTo(8, -226); g.arc(-18, -226, 26, 0, TAU);
    g.moveTo(50, -230); g.arc(24, -230, 26, 0, TAU);
    fillStroke(g, ch.YEL, 6);
    g.beginPath();                                   // round clay body
    g.moveTo(-62, -184);
    g.bezierCurveTo(-150, -150, -140, -8, -64, 0);
    g.lineTo(64, 0);
    g.bezierCurveTo(140, -8, 150, -150, 62, -184);
    g.closePath();
    fillStroke(g, '#E9824F', 8);
    if (tiny) { return; }
    ch.box(g, -84, -204, 168, 40, 16, '#F6A368', 8);
    if (near) {
      ch.star(g, 96, -270, 20 + 7 * Math.sin(ct * 0.006), '#FFF8EC', 5);
    }
  }

  /* What stands at each prop position; the treasure pot comes round once in eight. */
  function propFn(index, z, side) {
    var g = cg, h = ch, s = h.scale(z);
    var wx = 1180 + (h.mod(index, 2) ? 330 : 0);
    if ((wx - 200) * s > h.W / 2 + 10) { return; }           // already off the screen
    var kind = h.mod(index * 3 + (side > 0 ? 4 : 0), 8);
    var near = s > 0.3, tiny = s < 0.17;
    var tint = (index >> 3) + kind;                           // so the same kind changes colour each time round
    var a = h.fade(z, ZFAR);
    if (a < 1) { g.globalAlpha = a; }
    h.beginProp(g, side * wx, z, side < 0);
    if (kind === 0) { weed(g, tint, true); }
    else if (kind === 1) { branchCoral(g, tint); }
    else if (kind === 2) { rock(g, '#93A6CF'); if (!tiny) { shell(g, -150, near); } }
    else if (kind === 3) { tubeCoral(g, tint, tiny); }
    else if (kind === 4) { weed(g, tint, false); if (near) { h.star(g, 130, -44, 46, h.COR, 7); } }
    else if (kind === 5) { pot(g, near, tiny); }
    else if (kind === 6) { branchCoral(g, tint); }
    else { rock(g, '#B4A6E8'); if (!tiny) { h.star(g, -150, -48, 50, h.YEL, 7); } }
    h.endProp(g);
    if (a < 1) { g.globalAlpha = 1; }
  }

  /* ---- far-away swimmers (screen pixels, dir = +1 swims right) ---- */

  function fish(g, x, y, k, dir, fill) {
    var wag = Math.sin(ct * 0.009 + x * 0.01) * 7 * k;
    g.beginPath();
    g.moveTo(x - dir * 40 * k, y);
    g.quadraticCurveTo(x, y - 40 * k, x + dir * 46 * k, y);
    g.quadraticCurveTo(x, y + 40 * k, x - dir * 40 * k, y);
    g.closePath();
    g.moveTo(x - dir * 32 * k, y);
    g.lineTo(x - dir * 70 * k, y - 26 * k + wag);
    g.lineTo(x - dir * 58 * k, y + wag);
    g.lineTo(x - dir * 70 * k, y + 26 * k + wag);
    g.closePath();
    fillStroke(g, fill, 5);
  }
  function eye(g, x, y, r) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }
  function turtle(g, x, y, k, dir) {
    var flap = Math.sin(ct * 0.004) * 12 * k;
    g.beginPath();                                   // head and two flippers
    g.moveTo(x + dir * 86 * k, y - 4 * k);
    g.arc(x + dir * 66 * k, y - 4 * k, 20 * k, 0, TAU);
    g.moveTo(x + dir * 36 * k, y + 6 * k);
    g.lineTo(x + dir * 6 * k, y + 54 * k + flap);
    g.lineTo(x - dir * 4 * k, y + 8 * k);
    g.closePath();
    g.moveTo(x - dir * 36 * k, y + 6 * k);
    g.lineTo(x - dir * 76 * k, y + 32 * k - flap * 0.5);
    g.lineTo(x - dir * 54 * k, y);
    g.closePath();
    fillStroke(g, '#9BE8A6', 5);
    g.beginPath();                                   // shell
    g.moveTo(x - 58 * k, y + 12 * k);
    g.bezierCurveTo(x - 58 * k, y - 58 * k, x + 58 * k, y - 58 * k, x + 58 * k, y + 12 * k);
    g.closePath();
    fillStroke(g, '#2FAE70', 5);
    g.beginPath();                                   // shell plates and the eye
    g.moveTo(x - 20 * k, y - 36 * k); g.lineTo(x - 28 * k, y + 8 * k);
    g.moveTo(x + 20 * k, y - 36 * k); g.lineTo(x + 28 * k, y + 8 * k);
    g.moveTo(x + dir * 72 * k, y - 9 * k); g.lineTo(x + dir * 72 * k, y - 8 * k);
    g.lineWidth = 5 * k;
    g.stroke();
  }
  function jelly(g, x, y, k) {
    var p = 1 + 0.09 * Math.sin(ct * 0.004), i, tx;
    g.beginPath();                                   // tentacles
    for (i = -1; i <= 1; i++) {
      tx = x + i * 22 * k;
      g.moveTo(tx, y + 4 * k);
      g.quadraticCurveTo(tx + 14 * k * Math.sin(ct * 0.003 + i), y + 36 * k, tx, y + 64 * k);
    }
    g.strokeStyle = ch.INK;
    g.lineWidth = 5;
    g.stroke();
    g.beginPath();                                   // bell with a scalloped rim
    g.moveTo(x - 46 * k * p, y + 8 * k);
    g.bezierCurveTo(x - 46 * k * p, y - 62 * k, x + 46 * k * p, y - 62 * k, x + 46 * k * p, y + 8 * k);
    g.quadraticCurveTo(x + 23 * k * p, y - 8 * k, x, y + 8 * k);
    g.quadraticCurveTo(x - 23 * k * p, y - 8 * k, x - 46 * k * p, y + 8 * k);
    g.closePath();
    fillStroke(g, '#FF9EC4', 5);
  }

  /* Bubbles: column x, top-of-rise start y, rise height, radius, speed (px per ms), phase. */
  var BUB = [
    90, 640, 700, 15, 0.060, 0,     210, 560, 620, 9, 0.085, 310,   330, 500, 560, 12, 0.070, 150,
    470, 400, 440, 7, 0.050, 420,   1450, 400, 440, 7, 0.055, 90,   1590, 500, 560, 12, 0.075, 260,
    1720, 560, 620, 9, 0.090, 30,   1830, 640, 700, 15, 0.062, 380, 150, 600, 660, 6, 0.100, 200,
    1780, 600, 660, 6, 0.095, 480
  ];
  function bubbles(g) {
    var i, rise, u, r, x, y;
    g.beginPath();
    for (i = 0; i < BUB.length; i += 6) {
      rise = BUB[i + 2];
      u = ((ct * BUB[i + 4] + BUB[i + 5] * 3) % rise) / rise;          // 0 at the bottom, 1 at the top
      r = BUB[i + 3] * Math.min(1, u * 8) * Math.min(1, (1 - u) * 10 + 0.05);   // grows in, shrinks out
      if (r < 1) { continue; }
      x = BUB[i] + Math.sin(ct * 0.002 + i) * 10;
      y = BUB[i + 1] - u * rise;
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, TAU);
    }
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fill();
    g.strokeStyle = '#FFFFFF';
    g.lineWidth = 3;
    g.stroke();
  }

  /* A band of water from a wavy top edge down to the bottom of the stage. */
  function waterBand(g, y, amp, len, phase, fill) {
    g.beginPath();
    g.moveTo(0, 1080);
    for (var x = 0; x <= 1920; x += 40) { g.lineTo(x, y + amp * Math.sin(x / len + phase)); }
    g.lineTo(1920, 1080);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }

  RunPlayRender.registerEnv({
    id: 'sea',

    // Painted once into a cached layer: water, sun rays, the far reef and the bare seabed.
    drawStatic: function (ctx, h) {
      var i;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.fillStyle = WATER[0];
      ctx.fillRect(0, 0, h.W, h.H);
      waterBand(ctx, 70, 12, 90, 0, WATER[1]);
      waterBand(ctx, 170, 10, 120, 1.3, WATER[2]);
      waterBand(ctx, 262, 8, 150, 2.6, WATER[3]);
      waterBand(ctx, 338, 6, 180, 0.7, WATER[4]);
      // soft sun rays from the surface
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      var rays = [140, 260, 420, 250,  760, 860, 800, 660,  1280, 1420, 1640, 1440,  1700, 1760, 1900, 1810];
      for (i = 0; i < rays.length; i += 4) {
        h.quad(ctx, rays[i], 0, rays[i + 1], 0, rays[i + 2], h.VY, rays[i + 3], h.VY, 'rgba(255,255,255,0.13)', 0);
      }
      // far reef on the horizon, with a few little weeds and corals on it
      cg = ctx; ch = h; ct = 0;
      var tufts = [330, 0.34, 0, 610, 0.26, 1, 1275, 0.28, 6, 1560, 0.36, 4];      // x, size, kind
      for (i = 0; i < tufts.length; i += 3) {
        ctx.save();
        ctx.translate(tufts[i], h.VY - 14);
        ctx.scale(tufts[i + 1], tufts[i + 1]);
        if (tufts[i + 2] === 0 || tufts[i + 2] === 4) { weed(ctx, i, tufts[i + 2] === 0); }
        else { branchCoral(ctx, tufts[i + 2]); }
        ctx.restore();
      }
      var reef = [150, 170, 470, 110, 760, 70, 1150, 70, 1420, 120, 1760, 180];
      for (i = 0; i < reef.length; i += 2) { h.circle(ctx, reef[i], h.VY + 70, reef[i + 1], '#2787BB', 6); }
      // seabed and the pale path running to the horizon
      ctx.fillStyle = SAND;
      ctx.fillRect(0, h.VY, h.W, h.H - h.VY);
      h.seg(ctx, 0, h.VY, h.W, h.VY, h.INK, 5);
      h.poly(ctx, [h.VX, h.VY, h.x(h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR),
                   h.x(-h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR)], PATH, 0);
      ctx.restore();
    },

    // Painted every frame: the moving sand stripes, side props, swimmers and bubbles.
    drawScroll: function (ctx, frame, h) {
      cg = ctx; ch = h; ct = frame.timeMs || 0;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // sand stripes: one path for the seabed, one for the path
      bx0 = -5200; bx1 = 5200;
      ctx.beginPath();
      h.forEachSlab(frame.scroll, 0.2, bandPath, 2.6);
      ctx.fillStyle = SAND2;
      ctx.fill();
      bx0 = -h.WALLX; bx1 = h.WALLX;
      ctx.beginPath();
      h.forEachSlab(frame.scroll, 0.2, bandPath, 2.6);
      ctx.fillStyle = PATH2;
      ctx.fill();

      // lane lines, then the inked edges of the path
      var yn = h.y(h.GROUND, h.ZNEAR);
      ctx.beginPath();
      ctx.moveTo(h.VX, h.VY); ctx.lineTo(h.x(-300, h.ZNEAR), yn);
      ctx.moveTo(h.VX, h.VY); ctx.lineTo(h.x(300, h.ZNEAR), yn);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(h.VX, h.VY); ctx.lineTo(h.x(-h.WALLX, h.ZNEAR), yn);
      ctx.moveTo(h.VX, h.VY); ctx.lineTo(h.x(h.WALLX, h.ZNEAR), yn);
      ctx.strokeStyle = h.INK;
      ctx.lineWidth = 6;
      ctx.stroke();

      // friendly swimmers far away in the water (they wrap round off-screen)
      var t = ct;
      var ax = h.mod(t * 0.045 + 900, 2300) - 190, ay = 300 + Math.sin(t * 0.0013) * 14;
      var bx = 2110 - h.mod(t * 0.032 + 1400, 2300), by = 352 + Math.sin(t * 0.0017 + 2) * 10;
      var jx = h.mod(t * 0.008 + 150, 2300) - 190, jy = 250 + Math.sin(t * 0.0011) * 24;
      fish(ctx, ax, ay, 1, 1, '#FF9F45');
      fish(ctx, bx, by, 0.7, -1, h.YEL);
      turtle(ctx, 2130 - h.mod(t * 0.018 + 200, 2340), 215 + Math.sin(t * 0.0008) * 18, 1, -1);
      jelly(ctx, jx, jy, 1);
      ctx.beginPath();                               // all the eyes in one go
      eye(ctx, ax + 24, ay - 5, 5);
      eye(ctx, bx - 17, by - 4, 4);
      eye(ctx, jx - 15, jy - 16, 5);
      eye(ctx, jx + 15, jy - 16, 5);
      ctx.fillStyle = h.INK;
      ctx.fill();

      h.forEachProp(frame.scroll, 0.34, propFn, ZFAR, -0.1);
      bubbles(ctx);
    }
  });
})();
