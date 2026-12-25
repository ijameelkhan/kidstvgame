/* RunPlay environment: SPACE STATION corridor.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here.

   The static layer paints open space (stars, a ringed planet, a moon) where the side walls are, and
   the scrolling wall panels have round holes in them, so the stars stay still behind the windows
   while the corridor rushes past. */
(function () {
  'use strict';

  var SPACE = '#232660';
  var PANELS = ['#F4F6FF', '#CFE8FF', '#E2DAFF'];
  var RINGS = ['#FFC93C', '#2ED3A6', '#FF6B6B'];
  var WALL_SP = 0.26;          // depth of one wall panel (one window each)
  var WIN_Y = 30, WIN_R = 205; // window centre / radius on the wall (world px)
  var WIN_DZ = 0.05;           // window half-depth (in z)
  var BAND_TOP = -250, BAND_BOT = 330;
  var N = 24;                  // points round a window
  var COS = [], SIN = [];
  (function () {
    for (var i = 0; i <= N; i++) {
      COS.push(Math.cos(-i / N * Math.PI * 2));      // negative: wound against the panel outline
      SIN.push(Math.sin(-i / N * Math.PI * 2));
    }
  })();

  /* Adds a round window outline on a side wall to the current path. The window sits in the middle of
     the un-clipped panel [full, full + WALL_SP]; points are clamped to the visible part [a, b]. */
  function holePath(g, h, side, full, a, b, grow) {
    var zc = full + WALL_SP / 2;
    var dz = WIN_DZ * grow, r = WIN_R * grow, x = side * h.WALLX;
    for (var i = 0; i <= N; i++) {
      var z = zc + dz * COS[i];
      if (z < a) { z = a; } else if (z > b) { z = b; }
      var s = h.scale(z);
      var px = h.VX + x * s, py = h.VY + (WIN_Y + r * SIN[i]) * s;
      if (i === 0) { g.moveTo(px, py); } else { g.lineTo(px, py); }
    }
    g.closePath();
  }

  function wallRect(g, h, side, z0, z1, y0, y1) {
    var s0 = h.scale(z0), s1 = h.scale(z1), x = side * h.WALLX;
    g.moveTo(h.VX + x * s0, h.VY + y0 * s0);
    g.lineTo(h.VX + x * s1, h.VY + y0 * s1);
    g.lineTo(h.VX + x * s1, h.VY + y1 * s1);
    g.lineTo(h.VX + x * s0, h.VY + y1 * s0);
    g.closePath();
  }

  function ceilRect(g, h, x0, x1, z0, z1) {
    var s0 = h.scale(z0), s1 = h.scale(z1);
    g.moveTo(h.VX + x0 * s0, h.VY + h.CEIL * s0);
    g.lineTo(h.VX + x1 * s0, h.VY + h.CEIL * s0);
    g.lineTo(h.VX + x1 * s1, h.VY + h.CEIL * s1);
    g.lineTo(h.VX + x0 * s1, h.VY + h.CEIL * s1);
    g.closePath();
  }

  /* Floating supply crate (origin on the floor under it). */
  function crate(g, h, bob, index) {
    h.oval(g, 0, -6, 62 - bob * 0.3, 14, 'rgba(31,33,64,0.22)', 0);
    var y = -250 + bob;
    h.box(g, -62, y, 124, 124, 16, h.mod(index, 2) ? h.COR : h.YEL, 8);
    h.box(g, -62, y + 46, 124, 32, 0, '#FFFDF6', 6);
    h.star(g, 0, y + 62, 13, h.PUR, 0);
    h.box(g, -20, y - 22, 40, 26, 8, '#8EE8F5', 6);          // little hover lamp on top
  }

  /* Bleep the helper robot: a hovering egg with one visor and a wobbly antenna. */
  function robot(g, h, bob, t) {
    h.oval(g, 0, -6, 58 - bob * 0.3, 13, 'rgba(31,33,64,0.22)', 0);
    var y = -230 + bob;
    h.poly(g, [-22, y + 96, 22, y + 96, 0, y + 128 + (Math.floor(t / 120) % 2) * 14], h.YEL, 6);   // thruster
    h.seg(g, 0, y - 90, 0, y - 132, h.INK, 8);
    h.circle(g, 0, y - 140, 14, (Math.floor(t / 400) % 2) ? h.COR : h.YEL, 6);
    h.oval(g, -78, y + 24, 16, 26, h.MINT, 6);               // arms
    h.oval(g, 78, y + 24, 16, 26, h.MINT, 6);
    h.oval(g, 0, y, 72, 96, '#FFFDF6', 8);                   // body
    h.box(g, -50, y - 52, 100, 58, 26, h.INK, 0);            // visor
    h.circle(g, -20, y - 24, 10, '#8EE8F5', 0);
    h.circle(g, 20, y - 24, 10, '#8EE8F5', 0);
    h.box(g, -30, y + 34, 60, 22, 10, h.MINT, 5);            // tummy badge
  }

  RunPlayRender.registerEnv({
    id: 'space',

    drawStatic: function (g, h) {
      var sd, i, p;
      h.room(g, { wall: SPACE, ceil: '#D5DBF6', floor: '#E3EEFB', back: '#C6CEF2' });

      // ---- open space behind the side walls (seen through the windows) ----
      for (sd = -1; sd <= 1; sd += 2) {
        g.save();
        g.beginPath();
        wallRect(g, h, sd, h.ZNEAR, 1, h.CEIL, h.GROUND);
        g.clip();
        var seed = sd < 0 ? 7 : 91;
        for (i = 0; i < 90; i++) {
          seed = (seed * 9301 + 49297) % 233280;
          var u = seed / 233280;
          seed = (seed * 9301 + 49297) % 233280;
          var v = seed / 233280;
          var sx = sd < 0 ? u * 820 : h.W - u * 820, sy = 150 + v * 560;
          var big = i % 9 === 0;
          if (big) { h.star(g, sx, sy, 11, i % 2 ? '#FFF6C2' : '#fff', 0); }
          else { h.circle(g, sx, sy, i % 3 ? 3 : 4.5, i % 4 ? '#fff' : '#9FE9FF', 0); }
        }
        if (sd < 0) {
          // ringed planet
          g.save();
          g.translate(345, 410);
          g.rotate(-0.32);
          g.beginPath(); g.ellipse(0, 0, 160, 34, 0, Math.PI, Math.PI * 2);   // back half of the ring
          g.strokeStyle = h.INK; g.lineWidth = 22; g.stroke();
          g.strokeStyle = '#E0A82A'; g.lineWidth = 10; g.stroke();
          h.circle(g, 0, 0, 92, '#FF9E6B', 7);
          g.save();
          g.beginPath(); g.arc(0, 0, 88, 0, Math.PI * 2); g.clip();
          h.box(g, -100, -34, 200, 22, 0, '#FFC27A', 0);
          h.box(g, -100, 16, 200, 30, 0, '#F07A5A', 0);
          g.restore();
          g.beginPath(); g.ellipse(0, 0, 160, 34, 0, 0, Math.PI);          // front half of the ring
          g.strokeStyle = h.INK; g.lineWidth = 26; g.stroke();
          g.strokeStyle = h.YEL; g.lineWidth = 14; g.stroke();
          g.restore();
          h.circle(g, 590, 330, 20, '#9D8AFB', 5);                          // a far little world
        } else {
          // moon with craters
          h.circle(g, 1610, 392, 78, '#FFF3C4', 7);
          h.circle(g, 1582, 370, 18, '#EFD98E', 4);
          h.circle(g, 1636, 420, 12, '#EFD98E', 4);
          h.circle(g, 1630, 356, 8, '#EFD98E', 3);
          h.circle(g, 1330, 350, 17, h.MINT, 5);
          // comet
          h.poly(g, [1385, 520, 1470, 475, 1478, 492], '#9FE9FF', 0);
          h.circle(g, 1385, 520, 11, '#fff', 4);
        }
        g.restore();
      }

      // ---- solid wall bands above and below the window row ----
      for (sd = -1; sd <= 1; sd += 2) {
        h.wallQuad(g, sd, h.ZNEAR, 1, h.CEIL, BAND_TOP, '#AEB9EE', 0);
        h.wallQuad(g, sd, h.ZNEAR, 1, h.CEIL, -326, '#8EE8F5', 0);       // glow strip under the ceiling
        h.wallQuad(g, sd, h.ZNEAR, 1, -300, -270, h.COR, 3);             // coolant pipe
        h.wallQuad(g, sd, h.ZNEAR, 1, BAND_BOT, h.GROUND, '#AEB9EE', 0);
        h.wallQuad(g, sd, h.ZNEAR, 1, 490, h.GROUND, '#3A3D6B', 0);      // kick board
        h.wallQuad(g, sd, h.ZNEAR, 1, BAND_TOP - 4, BAND_TOP + 4, h.INK, 0);
        h.wallQuad(g, sd, h.ZNEAR, 1, BAND_BOT - 4, BAND_BOT + 4, h.INK, 0);
        // glowing guide strip along the foot of each wall
        h.floorQuad(g, sd * 790, sd * h.WALLX, h.ZNEAR, 1, '#8EE8F5', 0);
      }

      // ---- ceiling: two long light strips ----
      for (sd = -1; sd <= 1; sd += 2) {
        h.ceilQuad(g, sd * 430, sd * 520, h.ZNEAR, 1, '#FFF6B8', 3);
      }

      // ---- far wall with the round hatch ----
      var bx0 = h.x(-h.WALLX, 1), bx1 = h.x(h.WALLX, 1), by0 = h.y(h.CEIL, 1), by1 = h.y(h.GROUND, 1);
      var cx = h.VX, cy = (by0 + by1) / 2 + 6, r = (by1 - by0) * 0.4;
      h.box(g, bx0 + 8, by0 + 8, bx1 - bx0 - 16, 14, 4, h.YEL, 2.5);       // warning strip
      for (i = 0; i < 9; i++) {
        p = bx0 + 22 + i * ((bx1 - bx0 - 44) / 8);
        h.seg(g, p - 5, by0 + 21, p + 5, by0 + 9, h.INK, 3);
      }
      h.circle(g, cx, cy, r + 9, '#8E9AD6', 4);                             // hatch frame
      h.circle(g, cx, cy, r, h.PUR, 4);
      h.circle(g, cx, cy, r * 0.5, '#8EE8F5', 3);                           // porthole
      h.circle(g, cx - r * 0.14, cy - r * 0.14, r * 0.12, '#fff', 0);
      for (i = 0; i < 6; i++) {
        var a = i * Math.PI / 3 + 0.5;
        h.circle(g, cx + Math.cos(a) * r * 0.77, cy + Math.sin(a) * r * 0.77, 3.5, h.YEL, 1.5);
      }
      for (sd = -1; sd <= 1; sd += 2) {                                     // status lamps beside it
        h.box(g, cx + sd * (r + 44) - 12, cy - 22, 24, 44, 6, '#3A3D6B', 3);
        h.circle(g, cx + sd * (r + 44), cy - 9, 5, h.MINT, 0);
        h.circle(g, cx + sd * (r + 44), cy + 9, 5, h.COR, 0);
      }
      g.strokeStyle = h.INK; g.lineWidth = 4;
      g.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
    },

    drawScroll: function (g, frame, h) {
      var scroll = frame.scroll || 0, t = frame.timeMs || 0;
      var sz = h.zOf(scroll), INK = h.INK, sd;

      // floor plates and lane lines
      h.floorBands(g, scroll, 0.13, '#CDDDF3', -790, 790);
      h.laneLines(g, '#fff', 8);

      // ceiling: cross ribs (one path) and moving light panels (one path)
      g.beginPath();
      h.forEachSlab(scroll, WALL_SP, function (k, a, b) {
        var full = k * WALL_SP - sz, z1 = Math.min(b, full + 0.03);
        if (z1 > a) { ceilRect(g, h, -h.WALLX, h.WALLX, a, z1); }
      });
      g.fillStyle = '#9AA6DF';
      g.fill();
      g.beginPath();
      h.forEachSlab(scroll, WALL_SP, function (k, a, b) {
        var full = k * WALL_SP - sz, z0 = Math.max(a, full + 0.085), z1 = Math.min(b, full + 0.205);
        if (z1 > z0) { ceilRect(g, h, -170, 170, z0, z1); }
      });
      g.fillStyle = '#B9F4FF';
      g.fill();
      g.strokeStyle = INK; g.lineWidth = 3; g.stroke();

      // wall panels, each with a round window cut out of it (the static stars show through)
      h.forEachSlab(scroll, WALL_SP, function (k, a, b) {
        var full = k * WALL_SP - sz;
        var lw = h.lw(5, a), near = h.scale(full + WALL_SP / 2) > 0.3 && b - a > WALL_SP * 0.7;
        for (sd = -1; sd <= 1; sd += 2) {
          g.beginPath();
          wallRect(g, h, sd, a, b, BAND_TOP, BAND_BOT);
          holePath(g, h, sd, full, a, b, 1);
          g.fillStyle = PANELS[h.mod(k + (sd > 0 ? 1 : 0), 3)];
          g.fill();
          g.strokeStyle = INK; g.lineWidth = lw; g.stroke();
          if (near) {                                           // painted ring round the window
            g.beginPath();
            holePath(g, h, sd, full, a, b, 1.13);
            g.strokeStyle = RINGS[h.mod(k, 3)];
            g.lineWidth = 12 * h.scale(full + WALL_SP / 2);
            g.stroke();
          }
        }
      });

      // pipe clamps (one path) and little control panels on the lower band (one path + lamps)
      g.beginPath();
      h.forEachSlab(scroll, WALL_SP, function (k, a, b) {
        var full = k * WALL_SP - sz, z1 = Math.min(b, full + 0.016);
        if (z1 > a) {
          wallRect(g, h, -1, a, z1, -312, -258);
          wallRect(g, h, 1, a, z1, -312, -258);
        }
      });
      g.fillStyle = '#3A3D6B';
      g.fill();

      g.beginPath();
      h.forEachSlab(scroll, WALL_SP, function (k, a, b) {
        var full = k * WALL_SP - sz, z0 = Math.max(a, full + 0.02), z1 = Math.min(b, full + 0.085);
        if (z1 > z0) {
          wallRect(g, h, -1, z0, z1, 365, 465);
          wallRect(g, h, 1, z0, z1, 365, 465);
        }
      });
      g.fillStyle = '#3A3D6B';
      g.fill();
      var phase = Math.floor(t / 450);
      for (var pass = 0; pass < 2; pass++) {
        g.beginPath();
        h.forEachSlab(scroll, WALL_SP, function (k, a, b) {
          var full = k * WALL_SP - sz, zc = full + 0.036 + pass * 0.03;
          if (zc - 0.011 > a && zc + 0.011 < b && h.scale(zc) > 0.28) {
            // each lamp shows in the "lit" pass or the "dim" pass, swapping over time
            var lit = h.mod(k + pass + phase, 2);
            if (lit) {
              wallRect(g, h, -1, zc - 0.011, zc + 0.011, 385, 425);
              wallRect(g, h, 1, zc - 0.011, zc + 0.011, 385, 425);
            } else {
              wallRect(g, h, -1, zc - 0.011, zc + 0.011, 415, 448);
              wallRect(g, h, 1, zc - 0.011, zc + 0.011, 415, 448);
            }
          }
        });
        g.fillStyle = pass ? h.MINT : h.YEL;
        g.fill();
      }

      // now and then: a floating crate or Bleep the helper robot, close to the wall
      h.forEachProp(scroll, 0.62, function (index, z, side) {
        var kind = h.mod(index * 2 + (side > 0 ? 1 : 0), 4);
        if (kind === 2) { return; }
        var al = h.fade(z, 0.95);
        if (al <= 0) { return; }
        var bob = Math.sin(t / 420 + index * 1.7) * 16;
        if (al < 1) { g.globalAlpha = al; }
        h.beginProp(g, side * 770, z, side < 0);
        if (kind === 1) { robot(g, h, bob, t); } else { crate(g, h, bob, index); }
        h.endProp(g);
        g.globalAlpha = 1;
      }, 0.95, -0.1);

      h.roomEdges(g);
    }
  });
})();
