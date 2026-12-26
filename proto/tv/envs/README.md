# RunPlay environments (plug-ins for `tv/render.js`)

One environment = one file in `tv/envs/` that calls `RunPlayRender.registerEnv(def)`.
`render.js` keeps everything shared: the perspective, runners, obstacles, doors, HUD, banner.
An environment only paints the scenery: a static layer and the pieces that scroll.

Load order: `/tv/render.js` first, then the environment files, then `/tv/game.js`.

## API

```js
RunPlayRender.registerEnv({
  id: 'space',                               // string; recipe.env / frame.env selects it
  drawStatic: function (ctx, h) { ... },     // required
  drawScroll: function (ctx, frame, h) { ... }   // optional
});                                          // returns true if accepted
RunPlayRender.envIds()                       // -> ['school', 'house', 'playground', ...]
RunPlayRender.envError                       // '' or "<id>: <message>" of the last plug-in that threw
```

- `drawStatic(ctx, h)` paints everything that never moves into a cached off-screen layer: sky / walls /
  ceiling / far wall / the floor's base colour. It is called only on resize or when the environment
  changes, so it may be as detailed as you like. It must cover the whole 1920x1080 stage.
- `drawScroll(ctx, frame, h)` is called every frame, on top of the static layer and under the runners.
  Paint only what moves with `frame.scroll`: floor stripes, lane lines, wall panels, side props, lights.
  `frame.timeMs` is available for small idle animation (twinkles, bobbing).
- Both draw in logical 1920x1080 coordinates; the transform is already set. Do not call `setTransform`.
  Balance every `ctx.save()` with a `ctx.restore()`.
- An unknown `frame.env` draws the school. A plug-in that throws is switched off for the session and the
  school is drawn instead (see `RunPlayRender.envError`).
- Registering an id again replaces the earlier one.

## The world

Positions are in "world pixels as seen at the runners": `wx` left/right from the centre line, `wy`
up/down from the horizon (negative = up), and depth `z`: **1 = the far wall, 0 = the runners' feet**,
slightly negative = past the camera. `scale = 1 / (1 + 4.5 * z)`.

| constant | value | meaning |
|---|---|---|
| `h.W`, `h.H` | 1920, 1080 | logical stage size |
| `h.VX`, `h.VY` | 960, 400 | vanishing point (the horizon is y = 400) |
| `h.GROUND` | 530 | world y of the floor (runners' feet are at screen y 930) |
| `h.CEIL` | -340 | world y of the ceiling of an indoor room |
| `h.WALLX` | 850 | world x of the side walls / edge of the running track |
| `h.LANE` | 600 | world x of lane +1 (runners stand at -420..420, doors at -600/0/600) |
| `h.FEET` | 930 | screen y of the runners' feet |
| `h.ZNEAR` | -0.12 | a depth safely behind the camera (use as the near end of walls/floors) |

Keep the track between `-WALLX` and `+WALLX` clear of scenery. Side props belong at `|wx| >= 760` indoors
(against the walls) or `|wx| >= 1150` outdoors. Runners, obstacles and doors are drawn after you.

## Helpers (`h`)

Geometry
- `h.scale(z)` - perspective scale at depth z.
- `h.x(wx, z)`, `h.y(wy, z)` - screen x / y of a world point.
- `h.project(wx, wy, z)` - returns the shared object `h.pt` = `{ x, y, s }` (re-used: read it at once).
- `h.zOf(scroll)` - converts `frame.scroll` to depth travelled.
- `h.lw(base, z)` - ink stroke width that shrinks with distance (never below 1.5).
- `h.fade(z, zFar)` - 0..1 alpha to fade something in near `zFar` instead of popping.
- `h.mod(n, m)` - always-positive modulo (use it on slab indexes to cycle colours).
- `h.clamp(v, a, b)`, `h.shade(hex, amt)` - amt -1..0 darkens, 0..1 lightens a `#RRGGBB` colour.

Scrolling without seams
- `h.forEachSlab(scroll, spacing, fn, zFar)` - cuts the depth from the camera to `zFar` (default 1) into
  slabs `spacing` deep and calls `fn(index, zNear, zFar)` for each visible one, farthest first. `index`
  stays attached to a slab as it moves toward the camera, so `h.mod(index, n)` gives stable colours.
- `h.forEachProp(scroll, spacing, fn, zFar, zMin)` - calls `fn(index, z, side)` for one prop position per
  `spacing` on each side (`side` = -1 left, +1 right, the right side offset by half a spacing), farthest
  first, for `zMin <= z <= zFar` (defaults 0.03 and 1).
- `h.floorBands(ctx, scroll, spacing, fill, x0, x1, zFar)` - fills every other floor slab (the stripes
  that make the floor move). `x0`/`x1` default to the full track.
- `h.laneLines(ctx, color, lw, zFar)` - the two lane lines.

Surfaces and props
- `h.room(ctx, { wall, ceil, floor, back })` - a whole indoor room: walls, ceiling, floor, far wall.
- `h.roomEdges(ctx)` - the ink lines where walls meet floor and ceiling (call last in `drawScroll`).
- `h.wallQuad(ctx, side, z0, z1, wy0, wy1, fill, lw)` - a rectangle on a side wall (side -1 / +1).
- `h.floorQuad(ctx, wx0, wx1, z0, z1, fill, lw)` - a rectangle on the floor.
- `h.ceilQuad(ctx, wx0, wx1, z0, z1, fill, lw)` - a rectangle on the ceiling.
- `h.beginProp(ctx, wx, z, flip)` ... `h.endProp(ctx)` - between these, draw a prop standing on the floor
  at (wx, z) in plain pixels: origin at its base, y negative = up, size as if at the runners. `flip`
  mirrors it (use `side < 0`).

Drawing (fill and ink outline in one call; pass `0`/`null` to skip either)
- `h.box(ctx, x, y, w, h, radius, fill, lw)` - rounded rectangle. `h.rr(ctx, x, y, w, h, radius)` - path only.
- `h.circle(ctx, x, y, r, fill, lw)`, `h.oval(ctx, x, y, rx, ry, fill, lw)`.
- `h.poly(ctx, [x0, y0, x1, y1, ...], fill, lw)`, `h.quad(ctx, ax, ay, bx, by, cx, cy, dx, dy, fill, lw)`.
- `h.seg(ctx, x1, y1, x2, y2, stroke, lw)` - a line. `h.star(ctx, cx, cy, r, fill, lw)`.
- `h.text(ctx, str, x, y, size, fill, align)` - bold text in the game font.

Palette: `h.INK` #1F2140, `h.PUR` #6C4DF6, `h.YEL` #FFC93C, `h.COR` #FF6B6B, `h.MINT` #2ED3A6,
`h.SKY` #4FB7FF, `h.CREAM` #FFF8EC, and `h.FONT`.

## Look
Chunky rounded shapes, thick ink (`h.INK`) outlines, flat bright fills, no realism. Original designs
only: no brand, game or film look-alikes. The floor must contrast with the runners (dark navy trousers,
white shoes) and with the cream HUD; keep it light. Things should clearly rush toward the camera.

## Performance rules (the TV chip is weak)
- `drawScroll` runs every frame: aim for well under 60 fills/strokes. Put anything that does not move
  in `drawStatic`.
- No `shadowBlur`, no `ctx.filter`, no `getImageData`, no gradients or patterns created in `drawScroll`
  (flat colours; a gradient made once in `drawStatic` is fine).
- No images, fonts or other external assets. Avoid building arrays/objects in per-frame loops
  (`h.quad` takes plain numbers; `h.poly` needs an array).
- Skip detail on small things: `if (h.scale(z) > 0.3) { ...handles, dots... }`.

## Syntax rules (old Samsung TV Chromium)
Classic script, globals, no modules, no bundler, no npm, no CDN. ES2015 at most.
**Not allowed:** optional chaining `?.`, nullish `??`, object spread `{...x}`,
`Array.prototype.flat/flatMap`, `Object.fromEntries`, `replaceAll`, `structuredClone`, private class
fields, CSS nesting. Simplest is to write plain ES5 (`var`, `function`) as in `_template.js`.

## Testing
1. Add your file to the `ENV_FILES` array at the top of `tv/render-demo.html`.
2. Open `tv/render-demo.html?env=<id>` (file:// works): every play and ready scene uses your environment.
   `&scene=N&freeze=1` holds one scene for a stable screenshot, e.g. scene 5 (hurdle), 9 (three players
   and a bar), 14 (doors), 2 (ready). `&label=0` hides the caption.
3. Headless screenshot:
   `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --allow-file-access-from-files --screenshot=out.png --window-size=1920,1080 "file:///.../tv/render-demo.html?env=<id>&scene=5&freeze=1"`
4. Check: runners, name tags, doors and obstacles stay readable; nothing pops in or out; the floor
   stripes and your props move at the same speed.

## Complete minimal example (`_template.js`)

```js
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
```

## Obstacles of your own (build g16)

A place may add `drawObstacle(g, ob, players, h)`. Return `true` when you drew the obstacle; return anything else
and the shared hurdle / bar / blocks are drawn instead (so you can theme only some of them).

- `ob.kind`: `'hurdle'` (jump), `'bar'` (duck), `'block-left'` / `'block-right'` (step aside).
- You draw in world pixels at the obstacle: `(0, 0)` is the middle of the track on the ground, y is negative upwards.
  Perspective and fading are already set; do not touch `globalAlpha` without putting it back.
- `ob.cx`, `ob.half`: centre and half width (the whole track, or one lane when `ob.lane`).
- Blocks: `ob.n` blocks at `ob.xs[0..n-1]`, `ob.side` -1 or 1; put `h.arrowSign(g, x, -396, ob.side)` on top.
- Keep the shared shapes so children read them at once: a hurdle is `h.HURDLE_H` (150) high, a bar hangs between
  y -360 and -290 on posts at `cx ± half`, a block is about 172 wide and 310 high.
- `ob.muted` (a trick call): everything grey. Pass colours through `h.mute(colour)` and use `h.line()` for outlines.
- No gradients, shadows, text or new canvases; it runs every frame while the obstacle is on screen.
