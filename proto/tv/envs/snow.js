/* RunPlay environment "snow": SNOW WORLD.
   An outdoor packed-snow path with pale-blue ice bands, snowy mountains on the horizon, and
   snow-capped pines, igloos, snowmen, a sled, a signpost and penguins rushing past on both sides,
   under a light fall of snowflakes.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here. */
(function () {
  'use strict';

  /* ---- colours ------------------------------------------------------------ */
  var SNOW = '#EEF4FF';        // the snow field beside the path
  var SNOW_BAND = '#DCE8FB';   // its moving stripes
  var TRACK = '#C3D0F6';       // packed snow path (soft lilac-blue: white shoes must show on it)
  var ICE = '#A9C4F3';         // pale-blue ice bands
  var LANE = '#FFFFFF';
  var PINE_A = '#2FA98C', PINE_B = '#3FBF7F';
  var WOOD = '#B9793F';
  var ORANGE = '#FF9A3C';
  var NAVY = '#39407A';
  var HATS = ['#FF6B6B', '#FFC93C', '#2ED3A6'];

  /* ---- props: fixed shapes (built once, never per frame) -------------------- */
  var PINE = [0, -480, 78, -360, 46, -360, 118, -235, 70, -235, 155, -100,
              -155, -100, -70, -235, -118, -235, -46, -360, -78, -360];
  var PINE_S1 = [0, -480, 50, -403, 24, -388, 0, -405, -24, -388, -50, -403];
  var PINE_S2 = [46, -360, 92, -280, 62, -266, 30, -286, 0, -266, -30, -286, -62, -266, -92, -280, -46, -360];
  var PINE_S3 = [70, -235, 127, -145, 92, -130, 52, -152, 0, -130, -52, -152, -92, -130, -127, -145, -70, -235];
  var FLIP_R = [62, -200, 140, -118, 124, -88, 70, -128];
  var FLIP_L = [-62, -200, -150, -246, -162, -212, -74, -146];      // raised: a little wave
  var BEAK = [-18, -224, 18, -224, 0, -198];
  var NOSE = [0, -232, 0, -210, 52, -218];
  var ARROW_R = [-34, -334, 108, -334, 160, -292, 108, -250, -34, -250];
  var ARROW_L = [34, -222, -108, -222, -160, -180, -108, -138, 34, -138];

  // kinds: 0 pine, 1 snowman, 2 igloo, 3 penguin, 4 sled, 5 signpost
  var SEQ = [0, 1, 0, 2, 3, 0, 4, 5, 3];
  var HALF = [155, 170, 235, 135, 250, 165];       // half widths, to keep props off the track
  var SPACING = 0.4, Z_FAR = 1.6, Z_MIN = -0.1;
  var NEAR_SCALE = 0.26;                           // smaller than this: simplified drawing

  /* ---- snowflakes: a small fixed set, positions from frame.timeMs ----------- */
  var FLAKES = 22;
  var FX = [], FY = [], FR = [], FS = [], FP = [];
  (function () {
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < FLAKES; i++) {
      FX.push(40 + (1840 * (i + rnd() * 0.8)) / FLAKES);
      FY.push(rnd() * 1120);
      FR.push(4 + rnd() * 4.5);
      FS.push(0.045 + rnd() * 0.06);               // px per ms
      FP.push(rnd() * 6.28);
    }
  })();

  /* ---- small path helpers (sub-paths only: no beginPath, no fill) ----------- */
  function sub(g, p) {
    g.moveTo(p[0], p[1]);
    for (var i = 2; i < p.length; i += 2) { g.lineTo(p[i], p[i + 1]); }
    g.closePath();
  }
  function dot(g, x, y, r) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, 6.2832);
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
  function slab(g, x, y, w, hh) {                  // plain rectangle sub-path
    g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + hh); g.lineTo(x, y + hh); g.closePath();
  }
  /* Fill with an ink outline. */
  function ink(g, fill, lw, INK) {
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (lw) { g.strokeStyle = INK; g.lineWidth = lw; g.stroke(); }
  }
  /* Outline first, fill on top: several overlapping sub-paths read as one outlined shape. */
  function inkUnder(g, fill, lw, INK) {
    g.strokeStyle = INK; g.lineWidth = lw * 2; g.stroke();
    g.fillStyle = fill; g.fill();
  }

  /* ---- props, origin at the ground, size as if at the runners --------------- */
  function pine(g, h, near, alt) {
    if (near) { h.box(g, -24, -112, 48, 112, 8, WOOD, 8); }
    h.poly(g, PINE, alt ? PINE_B : PINE_A, 8);
    g.beginPath();
    sub(g, PINE_S1); sub(g, PINE_S2); sub(g, PINE_S3);
    ink(g, '#fff', near ? 6 : 0, h.INK);
  }

  function snowman(g, h, near, idx) {
    if (near) {                                    // stick arms
      g.beginPath();
      g.moveTo(-70, -130); g.lineTo(-165, -200); g.moveTo(-130, -174); g.lineTo(-150, -150);
      g.moveTo(70, -130); g.lineTo(168, -180); g.moveTo(132, -162); g.lineTo(150, -200);
      g.strokeStyle = h.INK; g.lineWidth = 10; g.stroke();
    }
    g.beginPath();                                 // two snowballs as one outline
    g.arc(0, -95, 95, -1.0726, 4.2142);
    g.arc(0, -225, 65, 2.3438, 7.081);
    g.closePath();
    ink(g, '#fff', 8, h.INK);
    g.beginPath();                                 // scarf
    slab(g, -54, -184, 108, 30); slab(g, 20, -170, 30, 74);
    if (near) { inkUnder(g, h.COR, 7, h.INK); } else { ink(g, h.COR, 0, h.INK); }
    g.beginPath();                                 // hat
    slab(g, -64, -284, 128, 22); slab(g, -42, -350, 84, 70);
    inkUnder(g, HATS[h.mod(idx, 3)] === h.COR ? h.PUR : HATS[h.mod(idx, 3)], 7, h.INK);
    if (near) {
      g.beginPath();                               // eyes and buttons
      dot(g, -22, -240, 8); dot(g, 22, -240, 8); dot(g, 0, -128, 9); dot(g, 0, -88, 9); dot(g, 0, -48, 9);
      ink(g, h.INK, 0, h.INK);
      h.poly(g, NOSE, ORANGE, 5);
    }
  }

  function igloo(g, h, near) {
    g.beginPath();
    g.moveTo(-235, 0); g.arc(0, 0, 235, 3.1416, 6.2832); g.closePath();
    ink(g, '#E4EEFF', 8, h.INK);
    if (near) {                                    // ice bricks
      g.beginPath();
      g.moveTo(-214, -92); g.lineTo(214, -92); g.moveTo(-166, -164); g.lineTo(166, -164);
      g.moveTo(-150, -6); g.lineTo(-150, -92); g.moveTo(172, -6); g.lineTo(172, -92);
      g.moveTo(-100, -92); g.lineTo(-100, -164); g.moveTo(0, -92); g.lineTo(0, -164); g.moveTo(100, -92); g.lineTo(100, -164);
      g.moveTo(-40, -164); g.lineTo(-40, -228); g.moveTo(56, -164); g.lineTo(56, -226);
      g.strokeStyle = '#A9BDEA'; g.lineWidth = 6; g.stroke();
      g.beginPath();                               // the entrance tunnel
      g.moveTo(-65, 0); g.lineTo(-65, -72); g.arc(30, -72, 95, 3.1416, 6.2832); g.lineTo(125, 0); g.closePath();
      ink(g, '#CBDCFA', 8, h.INK);
    }
    g.beginPath();
    g.moveTo(-28, 0); g.lineTo(-28, -66); g.arc(30, -66, 58, 3.1416, 6.2832); g.lineTo(88, 0); g.closePath();
    ink(g, '#34407F', near ? 6 : 0, h.INK);
  }

  function penguin(g, h, near, idx, t) {
    g.scale(0.82, 0.82);
    g.rotate(Math.sin(t * 0.005 + idx * 1.7) * 0.07);          // a friendly waddle
    g.beginPath();
    egg(g, 0, -122, 86, 116); dot(g, 0, -236, 68); sub(g, FLIP_R); sub(g, FLIP_L);
    inkUnder(g, NAVY, 8, h.INK);
    g.beginPath();                                 // white tummy and face
    egg(g, 0, -106, 58, 88); dot(g, -24, -234, 34); dot(g, 24, -234, 34);
    ink(g, '#fff', 0, h.INK);
    g.beginPath();                                 // beak and feet
    sub(g, BEAK); egg(g, -40, -8, 36, 15); egg(g, 40, -8, 36, 15);
    if (near) { inkUnder(g, ORANGE, 6, h.INK); } else { ink(g, ORANGE, 0, h.INK); }
    if (near) {
      g.beginPath();
      dot(g, -24, -244, 9); dot(g, 24, -244, 9);
      ink(g, h.INK, 0, h.INK);
      g.beginPath();                               // bobble hat
      g.moveTo(-54, -284); g.arc(0, -284, 54, 3.1416, 6.2832); g.closePath();
      slab(g, -62, -292, 124, 22); dot(g, 0, -348, 17);
      inkUnder(g, HATS[h.mod(idx, 3)], 7, h.INK);
    }
  }

  function sled(g, h, near) {
    g.scale(1.3, 1.3);
    g.beginPath();                                 // runner and legs
    g.moveTo(-170, -12); g.lineTo(120, -12); g.quadraticCurveTo(186, -12, 190, -84);
    g.moveTo(-110, -12); g.lineTo(-110, -70); g.moveTo(60, -12); g.lineTo(60, -70);
    g.strokeStyle = h.INK; g.lineWidth = 24; g.stroke();
    g.strokeStyle = h.COR; g.lineWidth = 11; g.stroke();
    h.box(g, -152, -104, 264, 38, 12, '#F2B45A', 8);          // seat
    if (near) {
      h.seg(g, 190, -84, 112, -98, h.INK, 6);                 // rope
      h.box(g, -110, -168, 100, 66, 12, h.MINT, 8);           // a parcel riding along
      h.seg(g, -60, -166, -60, -104, h.YEL, 10);
    }
  }

  function signpost(g, h, near) {
    h.box(g, -16, -366, 32, 366, 8, WOOD, 8);
    if (near) {
      h.poly(g, ARROW_R, h.COR, 8);
      h.poly(g, ARROW_L, h.SKY, 8);
      g.beginPath();                               // snow on top, snowball marks on the boards
      slab(g, -40, -348, 146, 16); dot(g, 0, -368, 22);
      dot(g, 20, -292, 12); dot(g, 62, -292, 12); dot(g, 104, -292, 12);
      dot(g, -20, -180, 12); dot(g, -62, -180, 12); dot(g, -104, -180, 12);
      ink(g, '#fff', 0, h.INK);
    } else {
      g.beginPath();
      sub(g, ARROW_R); sub(g, ARROW_L);
      inkUnder(g, h.COR, 8, h.INK);
    }
  }

  /* ---- per-frame callbacks (defined once: nothing is allocated per frame) ---- */
  var G = null, HH = null, T = 0;

  function bandFn(index, zNear, zFar) {
    if (HH.mod(index, 2)) {
      HH.floorQuad(G, -5200, 5200, zNear, zFar, SNOW_BAND, 0);
      HH.floorQuad(G, -HH.WALLX, HH.WALLX, zNear, zFar, ICE, 0);
    }
  }

  function propFn(index, z, side) {
    var g = G, h = HH;
    var kind = SEQ[h.mod(index + (side > 0 ? 4 : 0), SEQ.length)];
    var half = HALF[kind];
    var wx = 1165 + half + (h.mod(index, 2) ? 250 : 0);
    var s = h.scale(z);
    if (h.VX + (wx - half * 1.15) * s > h.W + 12) { return; }  // already off the screen edge
    var near = s > NEAR_SCALE;
    h.beginProp(g, side * wx, z, side < 0);
    if (z > Z_FAR - 0.15) { g.globalAlpha = h.fade(z, Z_FAR); }
    if (kind === 0) { pine(g, h, near, h.mod(index, 3) === 0); }
    else if (kind === 1) { snowman(g, h, near, index); }
    else if (kind === 2) { igloo(g, h, near); }
    else if (kind === 3) { penguin(g, h, near, index, T); }
    else if (kind === 4) { sled(g, h, near); }
    else { signpost(g, h, near); }
    h.endProp(g);
  }

  /* ---- static scenery -------------------------------------------------------- */
  function mountain(g, h, px, py, w, fill) {
    var by = h.VY + 12, f = 0.4, yf = py + (by - py) * f, wf = w * f;
    h.poly(g, [px, py, px + w, by, px - w, by], fill, 6);
    h.poly(g, [px, py, px + wf, yf, px + wf * 0.52, yf + 20, px + wf * 0.14, yf - 12,
               px - wf * 0.3, yf + 22, px - wf * 0.66, yf - 4, px - wf, yf], '#fff', 5);
  }
  function farPine(g, h, x, s) {
    var y = h.VY + 2;
    h.poly(g, [x, y - 70 * s, x + 24 * s, y - 24 * s, x + 12 * s, y - 24 * s, x + 30 * s, y,
               x - 30 * s, y, x - 12 * s, y - 24 * s, x - 24 * s, y - 24 * s], '#2B9A84', 4);
    h.poly(g, [x, y - 70 * s, x + 13 * s, y - 44 * s, x, y - 50 * s, x - 13 * s, y - 44 * s], '#fff', 0);
  }

  RunPlayRender.registerEnv({
    id: 'snow',

    // Painted once into a cached layer: sky, sun, clouds, mountains, snow field, the path's base colour.
    drawStatic: function (ctx, h) {
      var sky = ctx.createLinearGradient(0, 0, 0, h.VY);
      sky.addColorStop(0, '#79BFF0');
      sky.addColorStop(1, '#E2F3FF');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, h.W, h.VY + 2);

      h.circle(ctx, 1560, 250, 112, 'rgba(255,255,255,0.35)', 0);      // pale winter sun
      h.circle(ctx, 1560, 250, 72, '#FFF1B8', 7);

      var clouds = [[330, 250, 0.8], [1300, 190, 0.5]];
      for (var i = 0; i < clouds.length; i++) {
        var c = clouds[i], k = c[2];
        ctx.beginPath();
        ctx.arc(c[0] - 70 * k, c[1] + 10 * k, 44 * k, 1.5708, 4.7124);
        ctx.arc(c[0] - 20 * k, c[1] - 34 * k, 60 * k, 3.4, 5.9);
        ctx.arc(c[0] + 62 * k, c[1] + 4 * k, 50 * k, 4.7124, 1.5708);
        ctx.closePath();
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.strokeStyle = h.INK;
        ctx.lineWidth = 7 * k + 2;
        ctx.stroke();
      }

      // mountains: a far lilac range, then a nearer blue one
      mountain(ctx, h, 520, 250, 300, '#B5B4EE');
      mountain(ctx, h, 1380, 262, 280, '#B5B4EE');
      mountain(ctx, h, 150, 215, 330, '#8FA9EA');
      mountain(ctx, h, 880, 232, 300, '#8FA9EA');
      mountain(ctx, h, 1780, 205, 340, '#8FA9EA');

      // rounded snow hills and a few far pines on the horizon
      var hills = [[420, 120], [1150, 105], [1560, 130]];
      for (i = 0; i < hills.length; i++) { h.circle(ctx, hills[i][0], h.VY + 62, hills[i][1], '#F6FAFF', 6); }
      var pines = [[90, 1], [250, 0.8], [640, 0.9], [700, 0.7], [1290, 0.85], [1730, 1], [1840, 0.75]];
      for (i = 0; i < pines.length; i++) { farPine(ctx, h, pines[i][0], pines[i][1]); }

      // the snow field and the packed-snow path
      ctx.fillStyle = SNOW;
      ctx.fillRect(0, h.VY, h.W, h.H - h.VY);
      h.seg(ctx, 0, h.VY, h.W, h.VY, h.INK, 5);
      h.poly(ctx, [h.VX, h.VY, h.x(h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR),
                   h.x(-h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR)], TRACK, 0);
    },

    // Painted every frame: ice bands, path edges, lane lines, side props and the snowflakes.
    drawScroll: function (ctx, frame, h) {
      var i, t = frame.timeMs || 0;
      G = ctx; HH = h; T = t;

      h.forEachSlab(frame.scroll, 0.24, bandFn, 2.1);
      h.laneLines(ctx, LANE, 8, 3);
      h.seg(ctx, h.VX, h.VY, h.x(-h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR), h.INK, 6);
      h.seg(ctx, h.VX, h.VY, h.x(h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR), h.INK, 6);

      h.forEachProp(frame.scroll, SPACING, propFn, Z_FAR, Z_MIN);

      // snowflakes: one path, one fill, one thin stroke
      ctx.beginPath();
      for (i = 0; i < FLAKES; i++) {
        dot(ctx, FX[i] + Math.sin(t * 0.0011 + FP[i]) * 26, ((FY[i] + t * FS[i]) % 1120) - 20, FR[i]);
      }
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = '#B4C9F0';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  });
})();
