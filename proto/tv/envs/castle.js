/* RunPlay environment: CASTLE - a bright great-hall corridor.
   Warm stone-block walls, a red carpet runner, arched windows, pennants, torches, shields,
   a friendly suit of armour and a treasure chest. Original designs only.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here. */
(function () {
  'use strict';

  var STONE = '#F4DFB6', STONE_D = '#E3C48E', JOINT = '#D9B982', DADO = '#D8B47E';
  var FLOOR = '#EFE7DA', FLOOR_D = '#DDD2C0';
  var CARPET = '#C9334B', CARPET_L = '#D94560', GOLD = '#FFC93C';
  var WOOD = '#B9763F', WOOD_D = '#8F5527', BEAM = '#C48A52';
  var SKYC = '#BFE8FF', METAL = '#C9D2E2', METAL_L = '#E6EBF4';
  var FLAGS = ['#4FB7FF', '#2ED3A6', '#FFC93C', '#9D8AFB', '#FF8FB8'];
  var SHIELDS = ['#2ED3A6', '#6C4DF6', '#4FB7FF', '#FF8FB8'];
  var COURSES = [-225, -110, 5, 120, 235, 350];          // world y of the horizontal stone joints
  var ARC_C = [0.866, 0.5, 0, -0.5, -0.866], ARC_S = [0.5, 0.866, 1, 0.866, 0.5];
  var SP = 0.24;                                         // depth of one wall bay
  var CARPET_X = 480, TRIM_X = 436;

  var G = null, HH = null, SZ = 0, T = 0;                // set at the top of each draw call

  /* points on a side wall, clamped so nothing goes behind the camera or through the far wall */
  function cz(z) { return z < HH.ZNEAR ? HH.ZNEAR : (z > 1 ? 1 : z); }
  function mv(side, z, wy) { var s = HH.scale(cz(z)); G.moveTo(HH.VX + side * HH.WALLX * s, HH.VY + wy * s); }
  function ln(side, z, wy) { var s = HH.scale(cz(z)); G.lineTo(HH.VX + side * HH.WALLX * s, HH.VY + wy * s); }
  function paint(fill, lw) {
    if (fill) { G.fillStyle = fill; G.fill(); }
    if (lw) { G.strokeStyle = HH.INK; G.lineWidth = lw; G.stroke(); }
  }
  /* adds a floor / ceiling rectangle to the current path */
  function flatRect(x0, x1, z0, z1, wy) {
    var s0 = HH.scale(z0), s1 = HH.scale(z1), VX = HH.VX, VY = HH.VY;
    G.moveTo(VX + x0 * s0, VY + wy * s0);
    G.lineTo(VX + x1 * s0, VY + wy * s0);
    G.lineTo(VX + x1 * s1, VY + wy * s1);
    G.lineTo(VX + x0 * s1, VY + wy * s1);
    G.closePath();
  }

  /* ---- wall pieces (zc = centre depth of the bay) -------------------------- */
  function windowPath(side, zc) {
    var z0 = zc - 0.066, z1 = zc + 0.066, i;
    G.beginPath();
    mv(side, z0, 170);
    ln(side, z0, -110);
    for (i = 0; i < 5; i++) { ln(side, zc - 0.066 * ARC_C[i], -110 - 130 * ARC_S[i]); }
    ln(side, z1, -110);
    ln(side, z1, 170);
    G.closePath();
  }
  function drawWindow(side, zc, lw, near) {
    windowPath(side, zc);
    paint(SKYC, lw);
    if (!near) { return; }
    G.beginPath();                                       // mullion and cross bar
    mv(side, zc, -238); ln(side, zc, 170);
    mv(side, zc - 0.066, -110); ln(side, zc + 0.066, -110);
    G.strokeStyle = HH.INK; G.lineWidth = lw * 0.7; G.stroke();
    HH.wallQuad(G, side, cz(zc - 0.08), cz(zc + 0.08), 170, 200, '#FFF6DF', lw);   // sill
  }
  function drawBanner(side, zc, col, lw, near) {
    var z0 = zc - 0.05, z1 = zc + 0.05;
    G.beginPath();
    mv(side, z0, -262); ln(side, z1, -262); ln(side, z1, 150); ln(side, zc, 92); ln(side, z0, 150);
    G.closePath();
    paint(col, lw);
    if (!near) { return; }
    G.beginPath();                                       // a cream diamond
    mv(side, zc, -190); ln(side, zc + 0.028, -110); ln(side, zc, -30); ln(side, zc - 0.028, -110);
    G.closePath();
    paint('#FFF8EC', 0);
    G.beginPath();                                       // hanging rod
    mv(side, z0 - 0.012, -262); ln(side, z1 + 0.012, -262);
    G.strokeStyle = HH.INK; G.lineWidth = lw * 1.5; G.stroke();
  }
  function drawShield(side, zc, col, lw, near) {
    var z0 = zc - 0.05, z1 = zc + 0.05;
    G.beginPath();
    mv(side, z0, -215); ln(side, z1, -215); ln(side, z1, -60); ln(side, zc, 60); ln(side, z0, -60);
    G.closePath();
    paint(col, lw);
    if (!near) { return; }
    G.beginPath();                                       // a plain chevron
    mv(side, z0, -150); ln(side, zc, -90); ln(side, z1, -150);
    ln(side, z1, -100); ln(side, zc, -40); ln(side, z0, -100);
    G.closePath();
    paint('#FFF8EC', 0);
  }
  function drawTorch(side, zc, index, lw, near) {
    var z = cz(zc), s = HH.scale(z);
    var wx = HH.VX + side * HH.WALLX * s, hx = HH.VX + side * (HH.WALLX - 62) * s;
    var by = HH.VY - 10 * s;                             // top of the handle = base of the flame
    var fl = Math.sin(T * 0.011 + index * 2.1), fl2 = Math.sin(T * 0.017 + index);
    var fh = (118 + 16 * fl) * s, fw = (36 + 4 * fl2) * s, tip = hx + 9 * fl2 * s;
    if (near) { HH.circle(G, hx, by - 55 * s, 120 * s, '#FBEBC0', 0); }   // warm glow
    HH.seg(G, wx, HH.VY + 70 * s, hx, by, HH.INK, Math.max(2, 24 * s));
    if (near) { HH.seg(G, wx, HH.VY + 70 * s, hx, by, WOOD, 12 * s); }
    G.beginPath();
    G.moveTo(hx - fw, by - fw * 0.6);
    G.quadraticCurveTo(hx - fw, by - fh * 0.6, tip, by - fh);
    G.quadraticCurveTo(hx + fw, by - fh * 0.6, hx + fw, by - fw * 0.6);
    G.quadraticCurveTo(hx + fw, by + fw * 0.5, hx, by + fw * 0.5);
    G.quadraticCurveTo(hx - fw, by + fw * 0.5, hx - fw, by - fw * 0.6);
    paint('#FF8A3C', lw);
    if (near) { HH.oval(G, hx, by - fw * 0.5, fw * 0.5, fw * (0.8 + 0.12 * fl), '#FFE066', 0); }
  }

  /* ---- floor props (drawn between beginProp / endProp, size as at the runners) ---- */
  function drawArmour(index, near) {
    var g = G, h = HH;
    if (!near) {                                         // far away: one silhouette and the plume
      g.beginPath();
      g.rect(-36, -120, 28, 120); g.rect(8, -120, 28, 120);
      g.rect(-76, -248, 152, 138);
      g.moveTo(52, -292); g.arc(0, -292, 52, 0, 6.2832);
      paint(METAL_L, 7);
      h.poly(g, [-14, -340, 0, -392, 22, -356, 14, -338], FLAGS[h.mod(index, 5)], 0);
      return;
    }
    g.beginPath();                                       // legs, feet and arms in one go
    g.rect(-36, -120, 28, 104); g.rect(8, -120, 28, 104);
    g.rect(-44, -22, 40, 22); g.rect(4, -22, 40, 22);
    g.rect(-76, -236, 24, 96); g.rect(52, -236, 24, 96);
    paint(METAL, 7);
    h.box(g, -54, -248, 108, 138, 26, METAL_L, 7);       // body
    h.circle(g, 0, -292, 52, METAL_L, 7);                // helmet
    h.poly(g, [-14, -340, 0, -392, 22, -356, 14, -338], FLAGS[h.mod(index, 5)], 6);   // plume
    h.box(g, -36, -312, 72, 34, 14, '#3A3D6B', 0);       // visor opening with friendly eyes
    g.beginPath();
    g.arc(-15, -295, 8, 0, 6.2832); g.arc(15, -295, 8, 0, 6.2832);
    g.fillStyle = '#fff'; g.fill();
    g.beginPath();
    g.arc(0, -272, 14, 0.5, 2.64);                       // smile
    g.strokeStyle = h.INK; g.lineWidth = 5; g.stroke();
    h.seg(g, 94, -8, 94, -392, h.INK, 11);               // a spear, held on the wall side
    h.poly(g, [94, -446, 112, -400, 94, -382, 76, -400], METAL_L, 6);
  }
  function drawChest(near) {
    var g = G, h = HH;
    h.poly(g, [-74, -96, -60, -176, 74, -176, 86, -96], WOOD_D, 7);      // open lid
    h.oval(g, 0, -100, 64, 34, h.YEL, near ? 6 : 0);                     // gold
    h.box(g, -80, -96, 160, 96, 12, WOOD, 7);                            // chest
    if (!near) { return; }
    g.beginPath();
    g.rect(-52, -96, 18, 96); g.rect(34, -96, 18, 96);
    paint(h.YEL, 5);
    h.circle(g, 0, -56, 15, h.YEL, 5);                                   // lock
  }

  /* ---- per-frame loop bodies (defined once: nothing is allocated per frame) ---- */
  function floorSlab(index, zNear, zFar) {
    if (HH.mod(index, 2)) {
      flatRect(-HH.WALLX, -CARPET_X, zNear, zFar, HH.GROUND);
      flatRect(CARPET_X, HH.WALLX, zNear, zFar, HH.GROUND);
    }
  }
  function carpetSlab(index, zNear, zFar) {
    if (HH.mod(index, 2)) { flatRect(-TRIM_X, TRIM_X, zNear, zFar, HH.GROUND); }
  }
  function beamSlab(index, zNear, zFar) {
    var z0 = index * 0.3 - SZ + 0.1, z1 = z0 + 0.05;
    if (z0 < zNear) { z0 = zNear; }
    if (z1 > zFar) { z1 = zFar; }
    if (z1 - z0 > 0.004) { flatRect(-HH.WALLX, HH.WALLX, z0, z1, HH.CEIL); }
  }
  function jointSlab(index, zNear) {
    var full = index * SP - SZ, j, z, side, top;
    if (zNear > 0.62) { return; }                        // too small to see
    for (j = 0; j <= COURSES.length; j++) {
      z = full + ((j + index) % 2 ? SP * 0.5 : 0);
      if (z < HH.ZNEAR || z > 1) { continue; }
      top = j ? COURSES[j - 1] : HH.CEIL;
      for (side = -1; side <= 1; side += 2) {
        mv(side, z, top);
        ln(side, z, j < COURSES.length ? COURSES[j] : 400);
      }
    }
  }
  function wallSlab(index, zNear) {
    var zc = index * SP - SZ + SP * 0.5, side, kind, k4;
    var s = HH.scale(cz(zc)), near = s > 0.4, lw = s < 0.23 ? 0 : Math.max(1.5, 5 * s);
    for (side = -1; side <= 1; side += 2) {
      k4 = index + (side > 0 ? 2 : 0);
      kind = HH.mod(k4, 4);
      if (kind === 0) { drawWindow(side, zc, lw, near); }
      else if (kind === 1) { drawTorch(side, zc, index, lw, near); }
      else if (kind === 2) { drawBanner(side, zc, FLAGS[HH.mod((k4 - kind) / 4 + (side > 0 ? 2 : 0), 5)], lw, near); }
      else { drawShield(side, zc, SHIELDS[HH.mod((k4 - kind) / 4 + (side > 0 ? 1 : 0), 4)], lw, near); }
    }
  }
  function propAt(index, z, side) {
    var near = HH.scale(z) > 0.4;
    HH.beginProp(G, side * 772, z, side < 0);
    if (HH.mod(index + (side > 0 ? 1 : 0), 2)) { drawChest(near); } else { drawArmour(index, near); }
    HH.endProp(G);
  }

  RunPlayRender.registerEnv({
    id: 'castle',

    drawStatic: function (ctx, h) {
      var side, i, s, x, y;
      G = ctx; HH = h;
      h.room(ctx, { wall: STONE, ceil: '#FFF1CF', floor: FLOOR, back: '#F8E2B4' });

      for (side = -1; side <= 1; side += 2) {
        // horizontal stone joints (they point at the vanishing point, so they never move)
        for (i = 0; i < COURSES.length; i++) {
          h.seg(ctx, h.x(side * h.WALLX, 1), h.y(COURSES[i], 1),
                h.x(side * h.WALLX, h.ZNEAR), h.y(COURSES[i], h.ZNEAR), JOINT, 3);
        }
        h.wallQuad(ctx, side, h.ZNEAR, 1, 400, h.GROUND, DADO, 0);           // darker base course
        h.seg(ctx, h.x(side * h.WALLX, 1), h.y(400, 1), h.x(side * h.WALLX, h.ZNEAR), h.y(400, h.ZNEAR), h.INK, 4);
        h.ceilQuad(ctx, side * 470, side * 400, h.ZNEAR, 1, BEAM, 3);        // long ceiling beams
      }

      // the red carpet runner with gold edges
      h.floorQuad(ctx, -CARPET_X, CARPET_X, h.ZNEAR, 1, GOLD, 0);
      h.floorQuad(ctx, -TRIM_X, TRIM_X, h.ZNEAR, 1, CARPET, 0);
      for (side = -1; side <= 1; side += 2) {
        h.seg(ctx, h.x(side * CARPET_X, 1), h.y(h.GROUND, 1), h.x(side * CARPET_X, h.ZNEAR), h.y(h.GROUND, h.ZNEAR), h.INK, 5);
        h.seg(ctx, h.x(side * TRIM_X, 1), h.y(h.GROUND, 1), h.x(side * TRIM_X, h.ZNEAR), h.y(h.GROUND, h.ZNEAR), h.INK, 3);
      }

      // far wall: stone courses, the big wooden double door, two pennants
      s = h.scale(1);
      var bx0 = h.x(-h.WALLX, 1), bx1 = h.x(h.WALLX, 1), gy = h.y(h.GROUND, 1);
      for (i = 0; i < COURSES.length; i++) {
        y = h.y(COURSES[i], 1);
        h.seg(ctx, bx0 + 2, y, bx1 - 2, y, JOINT, 2);
      }
      var r = 300 * s, top = h.y(-40, 1);
      ctx.beginPath();
      ctx.moveTo(h.VX - r - 9, gy);
      ctx.lineTo(h.VX - r - 9, top);
      ctx.arc(h.VX, top, r + 9, Math.PI, 0);
      ctx.lineTo(h.VX + r + 9, gy);
      ctx.closePath();
      paint('#FFF6DF', 3);                                                   // stone surround
      ctx.beginPath();
      ctx.moveTo(h.VX - r, gy);
      ctx.lineTo(h.VX - r, top);
      ctx.arc(h.VX, top, r, Math.PI, 0);
      ctx.lineTo(h.VX + r, gy);
      ctx.closePath();
      paint(WOOD, 4);
      h.seg(ctx, h.VX, top - r, h.VX, gy, h.INK, 4);
      for (side = -1; side <= 1; side += 2) {
        h.seg(ctx, h.VX + side * r * 0.52, top - r * 0.82, h.VX + side * r * 0.52, gy - 2, WOOD_D, 2.5);
        h.seg(ctx, h.VX + side * r, top + 8, h.VX + side * r * 0.62, top + 8, h.INK, 4);      // hinges
        h.seg(ctx, h.VX + side * r, gy - 22, h.VX + side * r * 0.62, gy - 22, h.INK, 4);
        h.circle(ctx, h.VX + side * 13, top + 44, 6.5, GOLD, 2.5);                             // ring handles
        x = h.VX + side * 112;
        h.poly(ctx, [x - 15, 352, x + 15, 352, x + 15, 420, x, 406, x - 15, 420], side < 0 ? h.SKY : h.MINT, 3);
        h.seg(ctx, x - 20, 352, x + 20, 352, h.INK, 4);
      }
    },

    drawScroll: function (ctx, frame, h) {
      var scroll = frame.scroll || 0;
      G = ctx; HH = h; SZ = h.zOf(scroll); T = frame.timeMs || 0;

      ctx.beginPath();                                   // flagstones either side of the carpet
      h.forEachSlab(scroll, 0.14, floorSlab);
      ctx.fillStyle = FLOOR_D; ctx.fill();
      ctx.beginPath();                                   // lighter bands on the carpet
      h.forEachSlab(scroll, 0.14, carpetSlab);
      ctx.fillStyle = CARPET_L; ctx.fill();
      ctx.beginPath();                                   // lane lines, re-painted over the bands
      ctx.moveTo(h.x(-300, 1), h.y(h.GROUND, 1)); ctx.lineTo(h.x(-300, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
      ctx.moveTo(h.x(300, 1), h.y(h.GROUND, 1)); ctx.lineTo(h.x(300, h.ZNEAR), h.y(h.GROUND, h.ZNEAR));
      ctx.strokeStyle = '#F28A9A'; ctx.lineWidth = 6; ctx.stroke();

      ctx.beginPath();                                   // cross beams on the ceiling
      h.forEachSlab(scroll, 0.3, beamSlab);
      ctx.fillStyle = BEAM; ctx.fill();
      ctx.strokeStyle = h.INK; ctx.lineWidth = 3; ctx.stroke();

      ctx.beginPath();                                   // upright joints of the stone blocks
      h.forEachSlab(scroll, SP, jointSlab);
      ctx.strokeStyle = JOINT; ctx.lineWidth = 3; ctx.stroke();

      h.forEachSlab(scroll, SP, wallSlab, 1 + SP);       // windows, torches, banners, shields
      h.roomEdges(ctx);                                  // before the props: they stand in front of the edges
      h.forEachProp(scroll, 0.9, propAt, 1, -0.09);      // armour and treasure chests
    }
  });
})();
