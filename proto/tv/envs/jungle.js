/* RunPlay environment: DINOSAUR JUNGLE.
   An outdoor dirt path through a prehistoric jungle: a smoking volcano and a friendly long-neck on the
   horizon, palms, ferns, big leaves, a nest of eggs and a small dinosaur peeking out by the path.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here.

   Cost per frame (drawScroll): the ground stripes are batched into 2 fills, most props are 2-4
   fills/strokes (several shapes share one path), small detail only on the nearest props. */
(function () {
  'use strict';

  var SKY_TOP = '#7FD3F0', SKY_LOW = '#FFF3C9';
  var GRASS = '#9BE08F', GRASS_BAND = '#86D47F';
  var PATH = '#FBE0A6', PATH_BAND = '#F3CB82';
  var LEAF_A = '#35B36E', LEAF_B = '#4CC87A', LEAF_C = '#A5E05C', LEAF_D = '#1F9A6B';
  var TRUNK = '#C98A4B', TRUNK_B = '#E0A860';
  var ROCK = '#C3BEDD', NEST = '#C98A4B', EGG = '#FFF8EC';
  var DINO = ['#FF9A3D', '#F78FC2', '#FFC93C'];
  var DINO_BACK = ['#FF6B6B', '#9D6BF0', '#FF8A3D'];
  var TWO_PI = 6.2832;

  /* Props along the path, one per slot; 11 entries so both sides see every kind. */
  var PALM = 0, FERN = 1, LEAVES = 2, NESTK = 3, DINOK = 4, CYCAD = 5;
  var SEQ = [PALM, FERN, LEAVES, PALM, NESTK, FERN, CYCAD, DINOK, LEAVES, PALM, FERN];
  var Z_FAR = 1.8, Z_MIN = -0.07;

  /* ---- path pieces (all closed, all wound the same way so several can share one fill) ---- */
  function dot(g, x, y, r) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TWO_PI);
    g.closePath();
  }
  function ell(g, x, y, rx, ry) {
    var kx = rx * 0.5523, ky = ry * 0.5523;
    g.moveTo(x + rx, y);
    g.bezierCurveTo(x + rx, y + ky, x + kx, y + ry, x, y + ry);
    g.bezierCurveTo(x - kx, y + ry, x - rx, y + ky, x - rx, y);
    g.bezierCurveTo(x - rx, y - ky, x - kx, y - ry, x, y - ry);
    g.bezierCurveTo(x + kx, y - ry, x + rx, y - ky, x + rx, y);
    g.closePath();
  }
  /* A leaf from (x0,y0) to its tip (x1,y1), `w` wide, arched upward by `lift`. */
  function leaf(g, x0, y0, x1, y1, w, lift) {
    var mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - lift;
    var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len * w, ny = dx / len * w;
    g.moveTo(x0, y0);
    g.quadraticCurveTo(mx + nx, my + ny, x1, y1);
    g.quadraticCurveTo(mx - nx, my - ny, x0, y0);
    g.closePath();
  }
  function paint(g, fill, lw, ink) {
    g.fillStyle = fill;
    g.fill();
    if (lw) { g.strokeStyle = ink; g.lineWidth = lw; g.stroke(); }
  }
  /* One outline around several overlapping shapes: stroke wide first, fill on top. */
  function blob(g, fill, lw, ink) {
    g.strokeStyle = ink;
    g.lineWidth = lw * 2;
    g.stroke();
    g.fillStyle = fill;
    g.fill();
  }

  /* ---- scrolling props: origin at the ground, drawn at runner scale, facing the track (-x) ---- */
  function palm(g, h, near, alt) {
    g.beginPath();
    g.moveTo(-30, 0);
    g.quadraticCurveTo(-62, -250, -22, -475);
    g.lineTo(26, -475);
    g.quadraticCurveTo(-8, -250, 30, 0);
    g.closePath();
    paint(g, TRUNK, 8, h.INK);
    if (near) {
      g.beginPath();
      g.moveTo(-36, -110); g.lineTo(8, -122);
      g.moveTo(-40, -230); g.lineTo(-2, -242);
      g.moveTo(-34, -350); g.lineTo(6, -362);
      g.strokeStyle = h.INK;
      g.lineWidth = 7;
      g.stroke();
    }
    g.beginPath();
    leaf(g, 0, -470, -270, -385, 46, 120);
    leaf(g, 0, -470, 270, -375, 46, 120);
    leaf(g, 0, -470, -215, -570, 44, 70);
    leaf(g, 0, -470, 220, -565, 44, 70);
    leaf(g, 0, -470, -60, -660, 42, 10);
    leaf(g, 0, -470, 85, -650, 42, 10);
    paint(g, alt ? LEAF_B : LEAF_A, 8, h.INK);
    if (near) {
      g.beginPath();
      dot(g, -22, -452, 24);
      dot(g, 26, -446, 24);
      paint(g, TRUNK_B, 7, h.INK);
    }
  }
  function fern(g, h, near, alt) {
    g.beginPath();
    leaf(g, 0, 0, -285, -120, 44, 80);
    leaf(g, 0, 0, 285, -110, 44, 80);
    leaf(g, 0, 0, -215, -300, 46, 50);
    leaf(g, 0, 0, 215, -290, 46, 50);
    leaf(g, 0, 0, -75, -400, 46, 10);
    leaf(g, 0, 0, 80, -410, 46, 10);
    paint(g, alt ? LEAF_D : LEAF_B, 8, h.INK);
    if (near) {
      g.beginPath();
      g.moveTo(-10, -60); g.lineTo(-52, -280);
      g.moveTo(10, -60); g.lineTo(56, -290);
      g.moveTo(-40, -40); g.quadraticCurveTo(-120, -190, -160, -225);
      g.moveTo(40, -40); g.quadraticCurveTo(120, -185, 160, -218);
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();
    }
  }
  function leaves(g, h, near, alt) {
    g.beginPath();
    leaf(g, 0, 0, -230, -210, 120, 20);
    leaf(g, 0, 0, 240, -190, 120, 20);
    leaf(g, 0, 0, 10, -390, 130, 0);
    paint(g, alt ? LEAF_B : LEAF_C, 8, h.INK);
    if (near) {
      g.beginPath();
      g.moveTo(0, -20); g.lineTo(8, -330);
      g.moveTo(-20, -20); g.lineTo(-190, -175);
      g.moveTo(20, -20); g.lineTo(198, -158);
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();
    }
  }
  function cycad(g, h, near) {
    g.beginPath();
    leaf(g, 0, -190, -280, -250, 34, 60);
    leaf(g, 0, -190, 280, -240, 34, 60);
    leaf(g, 0, -190, -215, -400, 34, 30);
    leaf(g, 0, -190, 220, -395, 34, 30);
    leaf(g, 0, -190, -70, -470, 34, 0);
    leaf(g, 0, -190, 80, -465, 34, 0);
    paint(g, LEAF_D, 8, h.INK);
    h.box(g, -62, -215, 124, 215, 50, TRUNK_B, 8);
    if (near) {
      g.beginPath();
      g.moveTo(-58, -70); g.lineTo(58, -70);
      g.moveTo(-60, -135); g.lineTo(60, -135);
      g.strokeStyle = h.INK;
      g.lineWidth = 7;
      g.stroke();
      g.beginPath();
      ell(g, 0, -250, 34, 46);
      paint(g, h.COR, 7, h.INK);
    }
  }
  function nest(g, h, near) {
    g.beginPath();
    g.moveTo(40, 0);
    g.quadraticCurveTo(20, -170, 150, -180);
    g.quadraticCurveTo(240, -240, 300, -130);
    g.quadraticCurveTo(380, -90, 360, 0);
    g.closePath();
    paint(g, ROCK, 8, h.INK);
    g.beginPath();
    ell(g, -105, -92, 44, 58);
    ell(g, -5, -100, 46, 62);
    ell(g, 90, -88, 42, 56);
    paint(g, EGG, 7, h.INK);
    if (near) {
      g.beginPath();
      dot(g, -118, -112, 10); dot(g, -92, -84, 8);
      dot(g, -18, -128, 10); dot(g, 14, -100, 9);
      dot(g, 80, -110, 9); dot(g, 104, -86, 8);
      g.fillStyle = h.MINT;
      g.fill();
    }
    g.beginPath();
    g.moveTo(-185, -62);
    g.quadraticCurveTo(-5, -20, 175, -62);
    g.quadraticCurveTo(180, 4, 60, 4);
    g.lineTo(-70, 4);
    g.quadraticCurveTo(-190, 4, -185, -62);
    g.closePath();
    paint(g, NEST, 8, h.INK);
    if (near) {
      g.beginPath();
      g.moveTo(-120, -22); g.lineTo(-60, -12);
      g.moveTo(-20, -18); g.lineTo(50, -18);
      g.moveTo(80, -14); g.lineTo(132, -26);
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();
    }
  }
  /* A small round dinosaur looking out from behind a bush. `bob` lifts its head a little. */
  function dino(g, h, near, col, bob) {
    g.beginPath();                                   // back plates
    dot(g, 70, -285 + bob * 0.4, 30);
    dot(g, 135, -278 + bob * 0.3, 32);
    dot(g, 198, -246, 28);
    blob(g, DINO_BACK[col], 7, h.INK);
    g.beginPath();                                   // body, neck, head and snout as one shape
    ell(g, 110, -150, 150, 125);
    dot(g, -20, -250 + bob * 0.5, 72);
    dot(g, -70, -340 + bob, 88);
    ell(g, -150, -312 + bob, 70, 54);
    blob(g, DINO[col], 8, h.INK);
    if (near) {
      h.circle(g, -92, -366 + bob, 27, '#fff', 6);
      g.beginPath();
      dot(g, -100, -364 + bob, 13);
      dot(g, -196, -330 + bob, 6);
      g.fillStyle = h.INK;
      g.fill();
      g.beginPath();
      g.arc(-150, -312 + bob, 44, 0.5, 2.2);
      g.strokeStyle = h.INK;
      g.lineWidth = 7;
      g.stroke();
      g.beginPath();
      dot(g, -52, -306 + bob, 17);
      g.fillStyle = col === 1 ? '#FFD0E6' : '#FFD27A';
      g.fill();
    }
    g.beginPath();                                   // the bush it hides behind
    dot(g, -40, -48, 62);
    dot(g, 70, -84, 96);
    dot(g, 200, -72, 86);
    dot(g, 300, -44, 60);
    blob(g, LEAF_A, 8, h.INK);
  }

  /* ---- static layer pieces ---- */
  function cloud(g, h, x, y, k) {
    g.beginPath();
    dot(g, x - 70 * k, y + 8 * k, 40 * k);
    dot(g, x - 14 * k, y - 22 * k, 54 * k);
    dot(g, x + 60 * k, y + 2 * k, 44 * k);
    ell(g, x - 5 * k, y + 26 * k, 96 * k, 24 * k);
    blob(g, '#fff', 3 * k + 2, h.INK);
  }
  function farPalm(g, h, x, y, k) {
    h.seg(g, x, y, x + 6 * k, y - 96 * k, h.INK, 15 * k);
    h.seg(g, x, y, x + 6 * k, y - 96 * k, TRUNK, 7 * k);
    g.beginPath();
    leaf(g, x + 6 * k, y - 94 * k, x - 62 * k, y - 80 * k, 13 * k, 26 * k);
    leaf(g, x + 6 * k, y - 94 * k, x + 74 * k, y - 78 * k, 13 * k, 26 * k);
    leaf(g, x + 6 * k, y - 94 * k, x - 40 * k, y - 128 * k, 12 * k, 12 * k);
    leaf(g, x + 6 * k, y - 94 * k, x + 54 * k, y - 126 * k, 12 * k, 12 * k);
    leaf(g, x + 6 * k, y - 94 * k, x + 8 * k, y - 146 * k, 12 * k, 0);
    paint(g, LEAF_A, 4, h.INK);
  }
  function longNeck(g, h) {
    var C = '#B69CFF', C2 = '#8E6FE8';
    // body and tail: the back shows above the tree line
    g.beginPath();
    ell(g, 150, 378, 150, 92);
    g.moveTo(30, 318); g.lineTo(-40, 400); g.lineTo(60, 410); g.closePath();
    blob(g, C, 6, h.INK);
    // neck: a thick curved stroke, ink first
    g.beginPath();
    g.moveTo(236, 350);
    g.bezierCurveTo(300, 320, 222, 262, 276, 222);
    g.strokeStyle = h.INK;
    g.lineWidth = 66;
    g.stroke();
    g.strokeStyle = C;
    g.lineWidth = 54;
    g.stroke();
    // head
    g.beginPath();
    ell(g, 304, 212, 62, 40);
    blob(g, C, 6, h.INK);
    g.beginPath();
    g.moveTo(276, 222);
    g.lineTo(272, 226);
    g.strokeStyle = C;
    g.lineWidth = 50;
    g.stroke();
    // spots
    g.beginPath();
    dot(g, 258, 318, 11); dot(g, 262, 282, 9);
    dot(g, 130, 322, 17); dot(g, 186, 330, 12); dot(g, 78, 340, 13); dot(g, 150, 362, 10);
    g.fillStyle = C2;
    g.fill();
    // face
    h.circle(g, 302, 198, 15, '#fff', 5);
    h.circle(g, 306, 199, 7, h.INK, 0);
    h.circle(g, 352, 206, 4, h.INK, 0);
    g.beginPath();
    g.arc(328, 210, 26, 0.55, 2.0);
    g.strokeStyle = h.INK;
    g.lineWidth = 5;
    g.stroke();
    h.circle(g, 278, 224, 9, '#FF9EC4', 0);
    // a leaf snack
    g.beginPath();
    leaf(g, 356, 230, 398, 248, 12, 0);
    paint(g, LEAF_C, 4, h.INK);
  }
  function volcano(g, h, cx) {
    var base = h.VY + 6;
    g.beginPath();
    g.moveTo(cx - 300, base);
    g.quadraticCurveTo(cx - 130, base - 50, cx - 62, 268);
    g.lineTo(cx + 62, 268);
    g.quadraticCurveTo(cx + 130, base - 50, cx + 300, base);
    g.closePath();
    paint(g, '#B98D7A', 6, h.INK);
    // lava spilling over the rim
    g.beginPath();
    g.moveTo(cx - 64, 266);
    g.lineTo(cx + 64, 266);
    g.quadraticCurveTo(cx + 78, 300, cx + 58, 316);
    g.quadraticCurveTo(cx + 44, 322, cx + 38, 300);
    g.quadraticCurveTo(cx + 26, 284, cx + 14, 318);
    g.quadraticCurveTo(cx + 2, 352, cx - 12, 318);
    g.quadraticCurveTo(cx - 22, 286, cx - 36, 306);
    g.quadraticCurveTo(cx - 48, 330, cx - 62, 308);
    g.quadraticCurveTo(cx - 76, 292, cx - 64, 266);
    g.closePath();
    paint(g, '#FF8A3D', 6, h.INK);
    h.seg(g, cx - 38, 276, cx + 30, 276, h.YEL, 8);
    // rock marks
    h.seg(g, cx - 120, base - 48, cx - 150, base - 14, h.INK, 5);
    h.seg(g, cx + 110, base - 62, cx + 146, base - 20, h.INK, 5);
    h.seg(g, cx + 70, base - 36, cx + 86, base - 14, h.INK, 5);
  }

  var grad = null;

  RunPlayRender.registerEnv({
    id: 'jungle',

    drawStatic: function (g, h) {
      var i, x;
      grad = g.createLinearGradient(0, 0, 0, h.VY);
      grad.addColorStop(0, SKY_TOP);
      grad.addColorStop(1, SKY_LOW);
      g.fillStyle = grad;
      g.fillRect(0, 0, h.W, h.H);

      h.circle(g, 1130, 318, 54, h.YEL, 7);
      cloud(g, h, 760, 300, 0.75);

      // far hills
      g.beginPath();
      ell(g, 620, h.VY + 40, 300, 120);
      ell(g, 1080, h.VY + 50, 260, 100);
      ell(g, 1900, h.VY + 40, 260, 130);
      ell(g, -20, h.VY + 40, 240, 110);
      blob(g, '#8FD6C4', 5, h.INK);

      volcano(g, h, 1600);
      longNeck(g, h);

      farPalm(g, h, 560, h.VY - 10, 1);
      farPalm(g, h, 1300, h.VY - 6, 0.9);
      farPalm(g, h, 1880, h.VY - 30, 1);
      
      // the jungle's edge along the horizon (lower in the middle, where the path meets it)
      g.beginPath();
      for (i = 0; i <= 32; i++) {
        x = i * 60;
        var d = Math.abs(x - h.VX) / h.VX;
        var r = 26 + 34 * d + (i % 3) * 9;
        dot(g, x, h.VY - r * 0.35 + 6, r);
      }
      blob(g, LEAF_D, 5, h.INK);

      g.fillStyle = GRASS;
      g.fillRect(0, h.VY, h.W, h.H - h.VY);
      h.seg(g, 0, h.VY, h.W, h.VY, h.INK, 5);
      h.poly(g, [h.VX, h.VY, h.x(h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR),
                 h.x(-h.WALLX, h.ZNEAR), h.y(h.GROUND, h.ZNEAR)], PATH, 0);
    },

    drawScroll: function (g, frame, h) {
      var scroll = frame.scroll, t = frame.timeMs || 0;
      var VX = h.VX, VY = h.VY, GR = h.GROUND, WX = h.WALLX, i;

      // smoke puffs rising from the volcano (they grow, drift and shrink away: no popping)
      g.beginPath();
      for (i = 0; i < 3; i++) {
        var ph = (t / 5200 + i / 3) % 1;
        dot(g, 1604 + ph * 96, 250 - ph * 120, 4 + Math.sin(ph * 3.1416) * 30);
      }
      blob(g, '#FFFDF6', 3, h.INK);

      // ground stripes: all the grass ones in one fill, all the path ones in another
      g.beginPath();
      h.forEachSlab(scroll, 0.22, function (index, zNear, zFar) {
        if (h.mod(index, 2)) {
          var y0 = VY + GR * h.scale(zNear), y1 = VY + GR * h.scale(zFar);
          g.rect(0, y1, h.W, y0 - y1);
        }
      }, 2.6);
      g.fillStyle = GRASS_BAND;
      g.fill();
      g.fillStyle = PATH;                                  // the path's base over the grass stripes
      g.beginPath();
      g.moveTo(VX, VY);
      g.lineTo(h.x(WX, h.ZNEAR), h.y(GR, h.ZNEAR));
      g.lineTo(h.x(-WX, h.ZNEAR), h.y(GR, h.ZNEAR));
      g.closePath();
      g.fill();
      g.beginPath();
      h.forEachSlab(scroll, 0.22, function (index, zNear, zFar) {
        if (h.mod(index, 2)) {
          var s0 = h.scale(zNear), s1 = h.scale(zFar);
          g.moveTo(VX - WX * s0, VY + GR * s0);
          g.lineTo(VX + WX * s0, VY + GR * s0);
          g.lineTo(VX + WX * s1, VY + GR * s1);
          g.lineTo(VX - WX * s1, VY + GR * s1);
          g.closePath();
        }
      }, 2.6);
      g.fillStyle = PATH_BAND;
      g.fill();
      g.beginPath();                                       // both path edges, one stroke
      g.moveTo(h.x(-WX, h.ZNEAR), h.y(GR, h.ZNEAR));
      g.lineTo(VX, VY);
      g.lineTo(h.x(WX, h.ZNEAR), h.y(GR, h.ZNEAR));
      g.strokeStyle = h.INK;
      g.lineWidth = 6;
      g.stroke();

      // plants, rocks, nests and the little dinosaur, far to near
      h.forEachProp(scroll, 0.36, function (index, z, side) {
        var n = index * 2 + (side > 0 ? 1 : 0);
        var kind = SEQ[h.mod(n, 11)];
        var alt = h.mod(index, 2) === 1;
        var near = h.scale(z) > 0.3;
        var wx = 1190;
        if (kind === PALM || kind === CYCAD) { wx = alt ? 1560 : 1270; }
        else if (kind === FERN || kind === LEAVES) { wx = alt ? 1230 : 1420; }
        var a = h.fade(z, Z_FAR);
        h.beginProp(g, side * wx, z, side < 0);
        if (a < 1) { g.globalAlpha = a; }
        if (kind === PALM) { palm(g, h, near, alt); }
        else if (kind === FERN) { fern(g, h, near, alt); }
        else if (kind === LEAVES) { leaves(g, h, near, alt); }
        else if (kind === CYCAD) { cycad(g, h, near); }
        else if (kind === NESTK) { nest(g, h, near); }
        else { dino(g, h, near, h.mod(index, 3), Math.sin(t / 420 + index) * 8); }
        h.endProp(g);
      }, Z_FAR, Z_MIN);
    }
  });
})();
