/* RunPlay environment: PIRATE BEACH. A wooden jetty along a sunny beach, a friendly ship on the
   horizon, palms, treasure chests, barrels, crabs, a rowing boat, a treasure-map sign and a parrot.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here.
   drawScroll batches shapes of one colour into one path, so a frame stays near 60 fills/strokes. */
(function () {
  'use strict';

  var SKY_TOP = '#8FD8FF', SKY_LOW = '#C6EEFF';
  var SEA = '#25C2C9', SEA_LIGHT = '#6FE0DC';
  var SAND = '#FFE7A0', SAND_BAND = '#FFDA7E';
  var WOOD = '#F2C48A', WOOD_BAND = '#E8B577', WOOD_DARK = '#B9793F';
  var LEAF = '#3FBF7F', LEAF_2 = '#5FCB8A';
  var SEA_Y = 442;                 // screen y where the sand ends (ground at z = 2.6)
  var ZFAR_FLOOR = 2.6, ZFAR_PROP = 1.7, ZMIN_PROP = -0.06;

  /* Which prop stands at each position (palms are the most common). */
  var SEQ = [0, 1, 3, 0, 4, 5, 0, 2, 6, 3];

  /* ---- small path helpers (they add to the current path, nothing is allocated) ---- */
  function paint(ctx, fill, lw, ink) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (lw) { ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke(); }
  }
  function dot(ctx, x, y, r) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, 6.2832);
  }
  function rect(ctx, x, y, w, hh) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + hh);
    ctx.lineTo(x, y + hh);
    ctx.closePath();
  }
  /* A leaf from (cx, cy) to its tip (cx + dx, cy + dy), bulging upward. */
  function leaf(ctx, cx, cy, dx, dy, lift) {
    var mx = cx + dx * 0.5, my = cy + dy * 0.5;
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(mx, my - lift, cx + dx, cy + dy);
    ctx.quadraticCurveTo(mx, my - lift * 0.15, cx, cy);
  }

  /* ---- props: origin at the base on the sand, y negative = up, scale 1 = at the runners.
     `near` adds the small details; t is frame.timeMs for tiny idle wiggles. ---- */
  function palm(ctx, h, near, alt) {
    ctx.beginPath();                                           // leaning trunk
    ctx.moveTo(-34, 0);
    ctx.quadraticCurveTo(-30, -300, 28, -520);
    ctx.lineTo(82, -512);
    ctx.quadraticCurveTo(34, -300, 34, 0);
    ctx.closePath();
    paint(ctx, WOOD_DARK, 8, h.INK);
    ctx.beginPath();                                           // five fronds
    leaf(ctx, 55, -520, -290, 60, 150);
    leaf(ctx, 55, -520, 290, 60, 150);
    leaf(ctx, 55, -520, -220, -130, 110);
    leaf(ctx, 55, -520, 220, -130, 110);
    leaf(ctx, 55, -520, 0, -220, 0);
    ctx.lineJoin = 'round';
    paint(ctx, alt ? LEAF : LEAF_2, 8, h.INK);
    if (near) {
      ctx.beginPath();                                         // coconuts
      dot(ctx, 30, -500, 26);
      dot(ctx, 82, -494, 26);
      paint(ctx, '#8A5A2B', 7, h.INK);
    }
  }

  function chest(ctx, h, near, t) {
    if (near) { h.box(ctx, -170, -330, 340, 150, 60, '#A8622C', 8); }   // open lid
    ctx.beginPath();                                           // gold heap
    dot(ctx, -90, -200, 44);
    dot(ctx, 0, -226, 50);
    dot(ctx, 92, -200, 44);
    dot(ctx, -44, -190, 40);
    dot(ctx, 48, -190, 40);
    paint(ctx, h.YEL, 7, h.INK);
    h.box(ctx, -170, -180, 340, 180, 18, '#D08A45', 8);         // body
    if (near) {
      ctx.beginPath();                                         // gold bands and lock
      rect(ctx, -120, -176, 40, 172);
      rect(ctx, 80, -176, 40, 172);
      rect(ctx, -34, -130, 68, 70);
      paint(ctx, h.YEL, 6, h.INK);
      var tw = 0.75 + 0.25 * Math.sin(t / 260);
      h.star(ctx, 120, -290, 34 * tw, '#fff', 5);              // sparkle
    }
  }

  function barrels(ctx, h, near) {
    ctx.beginPath();
    ctx.moveTo(-170, 0);                                       // back barrel
    ctx.quadraticCurveTo(-200, -120, -170, -240);
    ctx.lineTo(-30, -240);
    ctx.quadraticCurveTo(0, -120, -30, 0);
    ctx.closePath();
    paint(ctx, '#C98B4E', 8, h.INK);
    ctx.beginPath();
    ctx.moveTo(-10, 0);                                        // front barrel
    ctx.quadraticCurveTo(-44, -100, -10, -200);
    ctx.lineTo(150, -200);
    ctx.quadraticCurveTo(184, -100, 150, 0);
    ctx.closePath();
    paint(ctx, '#D99A56', 8, h.INK);
    if (near) {
      ctx.beginPath();                                         // hoops
      rect(ctx, -22, -160, 184, 26);
      rect(ctx, -22, -66, 184, 26);
      rect(ctx, -182, -196, 164, 24);
      paint(ctx, '#8C93A8', 6, h.INK);
    }
  }

  function crab(ctx, h, near, t) {
    var bob = Math.sin(t / 170) * 8;
    var wave = Math.sin(t / 210) * 14;
    ctx.beginPath();                                           // legs
    ctx.moveTo(-90, -60); ctx.lineTo(-150, -20); ctx.lineTo(-140, 0);
    ctx.moveTo(-60, -50); ctx.lineTo(-96, -6); ctx.lineTo(-84, 0);
    ctx.moveTo(90, -60); ctx.lineTo(150, -20); ctx.lineTo(140, 0);
    ctx.moveTo(60, -50); ctx.lineTo(96, -6); ctx.lineTo(84, 0);
    ctx.moveTo(-100, -100 + bob); ctx.lineTo(-170, -170 + bob - wave);   // arms
    ctx.moveTo(100, -100 + bob); ctx.lineTo(170, -170 + bob + wave);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    paint(ctx, null, 22, h.INK);
    if (near) { paint(ctx, null, 9, '#FF8F8F'); }
    ctx.beginPath();                                           // claws
    dot(ctx, -178, -186 + bob - wave, 46);
    dot(ctx, 178, -186 + bob + wave, 46);
    paint(ctx, h.COR, 8, h.INK);
    h.oval(ctx, 0, -92 + bob, 130, 78, h.COR, 8);              // body
    if (near) {
      ctx.beginPath();                                         // eyes
      dot(ctx, -44, -176 + bob, 30);
      dot(ctx, 44, -176 + bob, 30);
      paint(ctx, '#fff', 7, h.INK);
      ctx.beginPath();
      dot(ctx, -38, -176 + bob, 12);
      dot(ctx, 50, -176 + bob, 12);
      paint(ctx, h.INK, 0, null);
      ctx.beginPath();                                         // smile
      ctx.arc(0, -96 + bob, 44, 0.5, 2.64);
      paint(ctx, null, 8, h.INK);
    }
  }

  function boat(ctx, h, near) {
    if (near) {
      ctx.beginPath();                                         // two oars standing in the boat
      ctx.moveTo(-70, -120); ctx.lineTo(-150, -350);
      ctx.moveTo(90, -120); ctx.lineTo(150, -350);
      ctx.lineCap = 'round';
      paint(ctx, null, 26, h.INK);
      paint(ctx, null, 12, WOOD);
      ctx.beginPath();
      dot(ctx, -158, -372, 40);
      dot(ctx, 158, -372, 40);
      paint(ctx, WOOD, 8, h.INK);
    }
    ctx.beginPath();                                           // hull
    ctx.moveTo(-290, -150);
    ctx.lineTo(290, -150);
    ctx.quadraticCurveTo(260, 0, 170, 0);
    ctx.lineTo(-170, 0);
    ctx.quadraticCurveTo(-260, 0, -290, -150);
    ctx.closePath();
    paint(ctx, h.SKY, 8, h.INK);
    h.box(ctx, -304, -172, 608, 46, 20, h.CREAM, 8);            // rim
    if (near) {
      ctx.beginPath();                                         // a stripe along the hull
      ctx.moveTo(-250, -70);
      ctx.lineTo(250, -70);
      paint(ctx, null, 14, h.YEL);
    }
  }

  function sign(ctx, h, near) {
    h.box(ctx, -22, -330, 44, 330, 12, WOOD_DARK, 8);           // post
    ctx.save();
    ctx.rotate(-0.06);
    h.box(ctx, -190, -470, 380, 250, 22, '#FFF1C9', 8);         // the map
    if (near) {
      ctx.beginPath();                                         // dotted path to the X
      ctx.moveTo(-140, -280); ctx.lineTo(-112, -300);
      ctx.moveTo(-84, -322); ctx.lineTo(-52, -334);
      ctx.moveTo(-18, -338); ctx.lineTo(16, -330);
      ctx.moveTo(44, -352); ctx.lineTo(64, -378);
      ctx.lineCap = 'round';
      paint(ctx, null, 12, h.INK);
      ctx.beginPath();                                         // X marks the spot
      ctx.moveTo(80, -440); ctx.lineTo(150, -380);
      ctx.moveTo(150, -440); ctx.lineTo(80, -380);
      paint(ctx, null, 18, h.COR);
      ctx.beginPath();                                         // a little island on the map
      ctx.arc(-110, -390, 40, 3.1416, 6.2832);
      ctx.closePath();
      paint(ctx, LEAF_2, 6, h.INK);
    }
    ctx.restore();
  }

  function parrot(ctx, h, near, t) {
    ctx.beginPath();                                           // perch
    rect(ctx, -18, -330, 36, 330);
    rect(ctx, -150, -350, 300, 34);
    paint(ctx, WOOD_DARK, 8, h.INK);
    var bob = Math.sin(t / 240) * 6;
    if (near) {
      ctx.beginPath();                                         // tail
      ctx.moveTo(-40, -420 + bob);
      ctx.lineTo(-150, -250 + bob);
      ctx.lineTo(-84, -250 + bob);
      ctx.lineTo(10, -400 + bob);
      ctx.closePath();
      ctx.lineJoin = 'round';
      paint(ctx, h.SKY, 8, h.INK);
    }
    h.oval(ctx, 0, -470 + bob, 92, 124, h.COR, 8);             // body
    if (near) {
      ctx.beginPath();                                         // wing
      ctx.moveTo(-70, -520 + bob);
      ctx.quadraticCurveTo(10, -470 + bob, -30, -380 + bob);
      ctx.quadraticCurveTo(-110, -420 + bob, -70, -520 + bob);
      paint(ctx, h.YEL, 7, h.INK);
      ctx.beginPath();                                         // beak
      ctx.moveTo(62, -560 + bob);
      ctx.quadraticCurveTo(150, -560 + bob, 120, -480 + bob);
      ctx.lineTo(70, -510 + bob);
      ctx.closePath();
      paint(ctx, h.YEL, 7, h.INK);
      ctx.beginPath();                                         // eye
      dot(ctx, 30, -540 + bob, 24);
      paint(ctx, '#fff', 6, h.INK);
      ctx.beginPath();
      dot(ctx, 36, -540 + bob, 10);
      paint(ctx, h.INK, 0, null);
    }
  }

  /* ---- static layer pieces ---- */
  function cloud(ctx, h, x, y, k) {
    ctx.beginPath();
    ctx.arc(x - 80 * k, y + 8 * k, 40 * k, 1.5708, 4.7124);
    ctx.arc(x - 30 * k, y - 30 * k, 52 * k, 3.5, 5.6);
    ctx.arc(x + 40 * k, y - 22 * k, 44 * k, 4.1, 6.1);
    ctx.arc(x + 86 * k, y + 8 * k, 40 * k, 4.7124, 1.5708);
    ctx.closePath();
    paint(ctx, '#fff', 6 * k + 2, h.INK);
  }

  function ship(ctx, h, x, y) {
    var i;
    ctx.save();
    ctx.translate(x, y);
    // masts
    h.box(ctx, -66, -250, 12, 200, 5, WOOD_DARK, 5);
    h.box(ctx, 50, -220, 12, 170, 5, WOOD_DARK, 5);
    // main sail: red and white stripes
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-126, -226);
    ctx.lineTo(6, -226);
    ctx.quadraticCurveTo(26, -160, 6, -92);
    ctx.lineTo(-126, -92);
    ctx.quadraticCurveTo(-106, -160, -126, -226);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = h.COR;
    for (i = 0; i < 3; i++) { ctx.fillRect(-140, -226 + i * 54, 180, 27); }
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(-126, -226);
    ctx.lineTo(6, -226);
    ctx.quadraticCurveTo(26, -160, 6, -92);
    ctx.lineTo(-126, -92);
    ctx.quadraticCurveTo(-106, -160, -126, -226);
    ctx.closePath();
    paint(ctx, null, 5, h.INK);
    // second sail: blue and white stripes
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(14, -196);
    ctx.lineTo(104, -196);
    ctx.quadraticCurveTo(120, -146, 104, -98);
    ctx.lineTo(14, -98);
    ctx.quadraticCurveTo(28, -146, 14, -196);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = h.SKY;
    for (i = 0; i < 2; i++) { ctx.fillRect(0, -196 + i * 50, 130, 25); }
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(14, -196);
    ctx.lineTo(104, -196);
    ctx.quadraticCurveTo(120, -146, 104, -98);
    ctx.lineTo(14, -98);
    ctx.quadraticCurveTo(28, -146, 14, -196);
    ctx.closePath();
    paint(ctx, null, 5, h.INK);
    // flag: plain purple with a yellow star
    h.poly(ctx, [-54, -250, 14, -238, -54, -214], h.PUR, 4);
    h.star(ctx, -38, -237, 9, h.YEL, 0);
    h.poly(ctx, [62, -220, 104, -210, 62, -198], h.YEL, 4);
    // hull
    ctx.beginPath();
    ctx.moveTo(-170, -70);
    ctx.lineTo(-110, -52);
    ctx.lineTo(110, -52);
    ctx.lineTo(176, -84);
    ctx.quadraticCurveTo(160, 0, 110, 0);
    ctx.lineTo(-104, 0);
    ctx.quadraticCurveTo(-150, 0, -170, -70);
    ctx.closePath();
    paint(ctx, '#C98B4E', 6, h.INK);
    ctx.beginPath();
    ctx.moveTo(-158, -40);
    ctx.lineTo(160, -40);
    paint(ctx, null, 8, h.YEL);
    ctx.beginPath();
    dot(ctx, -70, -18, 8);
    dot(ctx, -10, -18, 8);
    dot(ctx, 50, -18, 8);
    paint(ctx, SKY_LOW, 4, h.INK);
    // the sea in front of the hull
    ctx.beginPath();
    ctx.moveTo(-200, 2);
    for (i = 0; i < 8; i++) { ctx.quadraticCurveTo(-175 + i * 50, -14, -150 + i * 50, 2); }
    ctx.lineTo(200, 16);
    ctx.lineTo(-200, 16);
    ctx.closePath();
    paint(ctx, SEA, 0, null);
    ctx.beginPath();
    ctx.moveTo(-200, 2);
    for (i = 0; i < 8; i++) { ctx.quadraticCurveTo(-175 + i * 50, -14, -150 + i * 50, 2); }
    paint(ctx, null, 4, '#fff');
    ctx.restore();
  }

  function island(ctx, h, x, y) {
    ctx.beginPath();
    ctx.arc(x, y + 26, 90, 3.45, 5.97);
    ctx.closePath();
    paint(ctx, SAND_BAND, 5, h.INK);
    h.box(ctx, x - 5, y - 74, 10, 56, 4, WOOD_DARK, 4);
    ctx.beginPath();
    leaf(ctx, x, y - 74, -46, 14, 26);
    leaf(ctx, x, y - 74, 46, 14, 26);
    leaf(ctx, x, y - 74, -30, -26, 14);
    leaf(ctx, x, y - 74, 30, -26, 14);
    paint(ctx, LEAF, 4, h.INK);
  }

  RunPlayRender.registerEnv({
    id: 'pirate',

    drawStatic: function (ctx, h) {
      var i, a;
      // sky
      ctx.fillStyle = SKY_TOP;
      ctx.fillRect(0, 0, h.W, h.H);
      ctx.fillStyle = SKY_LOW;
      ctx.fillRect(0, 270, h.W, 140);
      // big sun with rays
      ctx.save();
      ctx.translate(1590, 330);
      ctx.beginPath();
      for (i = 0; i < 12; i++) {
        a = i * 0.5236;
        ctx.moveTo(Math.cos(a - 0.1) * 118, Math.sin(a - 0.1) * 118);
        ctx.lineTo(Math.cos(a) * 168, Math.sin(a) * 168);
        ctx.lineTo(Math.cos(a + 0.1) * 118, Math.sin(a + 0.1) * 118);
        ctx.closePath();
      }
      ctx.lineJoin = 'round';
      paint(ctx, '#FFE07A', 5, h.INK);
      h.circle(ctx, 0, 0, 100, h.YEL, 7);
      ctx.restore();
      cloud(ctx, h, 760, 330, 0.7);
      cloud(ctx, h, 1250, 356, 0.5);
      // sea
      ctx.fillStyle = SEA;
      ctx.fillRect(0, h.VY, h.W, SEA_Y - h.VY + 4);
      ctx.fillStyle = SEA_LIGHT;
      for (i = 0; i < 16; i++) {
        ctx.fillRect(40 + i * 124 + (i % 3) * 22, h.VY + 12 + (i % 2) * 12, 56, 5);
      }
      h.seg(ctx, 0, h.VY, h.W, h.VY, h.INK, 5);
      island(ctx, h, 1290, h.VY);
      ship(ctx, h, 350, h.VY + 20);
      // sand, with a wavy line of foam where it meets the sea
      ctx.fillStyle = SAND;
      ctx.fillRect(0, SEA_Y, h.W, h.H - SEA_Y);
      ctx.beginPath();
      ctx.moveTo(0, SEA_Y);
      for (i = 0; i < 32; i++) { ctx.quadraticCurveTo(30 + i * 60, SEA_Y - 12, 60 + i * 60, SEA_Y); }
      paint(ctx, null, 7, '#fff');
      // the jetty runs on to the horizon as a pier
      var x0 = h.x(-h.WALLX, h.ZNEAR), x1 = h.x(h.WALLX, h.ZNEAR), y = h.y(h.GROUND, h.ZNEAR);
      h.poly(ctx, [h.VX, h.VY, x1, y, x0, y], WOOD, 0);
    },

    drawScroll: function (ctx, frame, h) {
      var scroll = frame.scroll, t = frame.timeMs || 0;
      var G = h.GROUND, VX = h.VX, VY = h.VY, WX = h.WALLX;

      // sand ripples: every other slab, all in one path
      ctx.beginPath();
      h.forEachSlab(scroll, 0.26, function (index, zNear, zFar) {
        if (!h.mod(index, 2)) { return; }
        var s0 = h.scale(zNear), s1 = h.scale(zFar);
        ctx.rect(0, VY + G * s1, h.W, G * (s0 - s1));
      }, ZFAR_FLOOR);
      paint(ctx, SAND_BAND, 0, null);

      // planks: the whole jetty, then every other plank darker, in two paths
      ctx.beginPath();
      ctx.moveTo(VX, VY);
      ctx.lineTo(h.x(WX, h.ZNEAR), h.y(G, h.ZNEAR));
      ctx.lineTo(h.x(-WX, h.ZNEAR), h.y(G, h.ZNEAR));
      ctx.closePath();
      paint(ctx, WOOD, 0, null);
      ctx.beginPath();
      h.forEachSlab(scroll, 0.13, function (index, zNear, zFar) {
        if (!h.mod(index, 2)) { return; }
        var s0 = h.scale(zNear), s1 = h.scale(zFar);
        ctx.moveTo(VX - WX * s0, VY + G * s0);
        ctx.lineTo(VX + WX * s0, VY + G * s0);
        ctx.lineTo(VX + WX * s1, VY + G * s1);
        ctx.lineTo(VX - WX * s1, VY + G * s1);
        ctx.closePath();
      }, ZFAR_FLOOR);
      paint(ctx, WOOD_BAND, 0, null);

      // lane lines and the jetty's edges
      ctx.beginPath();
      ctx.moveTo(h.x(-300, ZFAR_FLOOR), h.y(G, ZFAR_FLOOR));
      ctx.lineTo(h.x(-300, h.ZNEAR), h.y(G, h.ZNEAR));
      ctx.moveTo(h.x(300, ZFAR_FLOOR), h.y(G, ZFAR_FLOOR));
      ctx.lineTo(h.x(300, h.ZNEAR), h.y(G, h.ZNEAR));
      ctx.lineCap = 'butt';
      paint(ctx, null, 8, '#FFF8EC');
      ctx.beginPath();
      ctx.moveTo(VX, VY);
      ctx.lineTo(h.x(-WX, h.ZNEAR), h.y(G, h.ZNEAR));
      ctx.moveTo(VX, VY);
      ctx.lineTo(h.x(WX, h.ZNEAR), h.y(G, h.ZNEAR));
      paint(ctx, null, 6, h.INK);

      // mooring posts along both edges, all in one path
      ctx.beginPath();
      h.forEachProp(scroll, 0.26, function (index, z, side) {
        var s = h.scale(z);
        var x = VX + side * 905 * s, y = VY + G * s;
        rect(ctx, x - 26 * s, y - 100 * s, 52 * s, 100 * s);
      }, 1.5, ZMIN_PROP);
      ctx.lineJoin = 'round';
      paint(ctx, WOOD_DARK, 4, h.INK);

      // things on the sand, far to near
      h.forEachProp(scroll, 0.4, function (index, z, side) {
        var kind = SEQ[h.mod(index * 3 + (side > 0 ? 4 : 0), 10)];
        var near = h.scale(z) > 0.34;
        var wx = side * (kind === 0 ? 1260 : (h.mod(index, 2) ? 1480 : 1230));
        if ((Math.abs(wx) - 330) * h.scale(z) > 980) { return; }             // already off the screen
        h.beginProp(ctx, wx, z, side < 0);
        if (z > ZFAR_PROP - 0.15) { ctx.globalAlpha = h.fade(z, ZFAR_PROP); }
        if (kind === 0) { palm(ctx, h, near, h.mod(index, 2)); }
        else if (kind === 1) { chest(ctx, h, near, t); }
        else if (kind === 2) { barrels(ctx, h, near); }
        else if (kind === 3) { crab(ctx, h, near, t + index * 500); }
        else if (kind === 4) { boat(ctx, h, near); }
        else if (kind === 5) { sign(ctx, h, near); }
        else { parrot(ctx, h, near, t + index * 300); }
        h.endProp(ctx);
      }, ZFAR_PROP, ZMIN_PROP);
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'miter';
    }
  });
})();
