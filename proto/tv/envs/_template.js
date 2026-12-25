/* Example environment for RunPlay: copy this file, rename the id, change the drawing.
   Classic script, ES5 syntax only. Load it after /tv/render.js. See README.md here. */
(function () {
  'use strict';
  var PANELS = ['#FF9EC4', '#9D8AFB', '#7DE3C3'];

  RunPlayRender.registerEnv({
    id: '_template',

    // Painted once into a cached layer (again only on resize / environment change).
    drawStatic: function (ctx, h) {
      h.room(ctx, { wall: '#FFE3F1', ceil: '#FFFDF6', floor: '#FFF1C9', back: '#FFC7DE' });
      for (var side = -1; side <= 1; side += 2) {
        h.wallQuad(ctx, side, h.ZNEAR, 1, 470, h.GROUND, '#FFFDF6', 0);      // skirting board
      }
      var p = h.project(0, -120, 1);                                         // a sun on the far wall
      h.circle(ctx, p.x, p.y, 34, h.YEL, 4);
    },

    // Painted every frame: only the things that move with frame.scroll.
    drawScroll: function (ctx, frame, h) {
      h.floorBands(ctx, frame.scroll, 0.14, '#FFE39A');                      // floor stripes
      h.laneLines(ctx, '#fff', 8);
      h.forEachSlab(frame.scroll, 0.2, function (index, zNear, zFar) {       // wall panels
        var gap = (zFar - zNear) * 0.12;
        for (var side = -1; side <= 1; side += 2) {
          h.wallQuad(ctx, side, zNear + gap, zFar - gap, -230, 380, PANELS[h.mod(index, 3)], h.lw(5, zNear));
        }
      });
      h.forEachProp(frame.scroll, 0.3, function (index, z, side) {           // lollipops by the walls
        h.beginProp(ctx, side * 780, z, side < 0);
        h.box(ctx, -8, -220, 16, 220, 8, '#fff', 6);
        h.circle(ctx, 0, -260, 70, PANELS[h.mod(index + 1, 3)], 8);
        h.endProp(ctx);
      });
      h.roomEdges(ctx);
    }
  });
})();
