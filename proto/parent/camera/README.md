# Camera scoring (test page)

A throwaway page that lets a phone (or the Mac's webcam) watch the players and decide for itself
whether each one really did the move Pip called. It replaces the "got it wrong" button with a camera.

- The picture never leaves the device. Pose detection runs in the browser; the only thing sent is the
  same tiny `judge` message the "got it wrong" button sends, and only when **Dry run** is switched off.
- No internet is needed while it runs. The pose library and model are stored locally (see "First time").
- This page uses modern JavaScript. It is for recent iPhones and desktop browsers, never the TV.

## First time: fetch the pose library (once, needs internet)

```
bash proto/parent/camera/fetch-vendor.sh
```

This puts about 24 MB into `proto/parent/camera/vendor/` (ignored by git):

| What | Version | From |
|---|---|---|
| MediaPipe Tasks Vision: `vision_bundle.mjs` (saved as `vision_bundle.js`), `wasm/vision_wasm_internal.*` and the `nosimd` pair | 0.10.21 | `https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz` |
| Pose Landmarker lite model (float16) | 1 | `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task` |

Both downloads are checked against SHA-256 sums written in the script.

**Do not bump to 1.x without thinking.** The 1.x releases of `@mediapipe/tasks-vision` report usage
metrics to Google (`https://odml.pa.googleapis.com/v1/log`, see that package's "Privacy Notice").
0.10.21 contains no network addresses at all, and a headless-browser check of this page saw requests
to the local server only.

## Try it on the Mac's webcam

1. Server running as usual (`node server.js` in `proto/`).
2. Open `http://localhost:8080/parent/camera/` in Chrome or Safari and allow the camera.
3. Stand back until you are in the picture from head to knees and stand still for 2 seconds.
4. Jump, duck, step or lean left and right. The move appears over your head and in the list.
   Nothing is sent anywhere: no run is playing and Dry run is on.

## Try it on the iPhone

Browsers only allow the camera on a secure page, so use the https address, not port 8080:

1. On the iPhone open `https://<mac-ip>/parent/camera/` (for example `https://192.168.18.2/parent/camera/`;
   the Mac's address is printed when the server starts). The https pass-through (`shortcut.js`,
   port 443) must be running.
2. Safari warns that the certificate is not trusted: tap **Show Details → visit this website**.
3. Allow the camera when asked. (If you said no before: the "aA" button in the address bar →
   Website Settings → Camera → Allow.)
4. Prop the phone up **next to or under the TV, facing the players**, screen towards them so they see
   themselves. Use **Switch camera** if you would rather use the back camera.
5. Keep the page open and in front; the page asks the phone not to sleep.

Opened on plain `http://<mac-ip>:8080/parent/camera/`, the page says the camera is blocked and shows
the https link.

## How to stand

- Everyone side by side, facing the TV, **head to knees in the picture**, about 2–3 m from the phone.
  One step of space between players; do not cross over each other.
- In the same order as the runners on the TV: the player whose runner is on the **left of the TV**
  stands on the **left as the players look at the TV**. The page writes each name over each head —
  if they are the wrong way round, tap **Swap player order**.
- When the page says "Stand still", everybody stands normally for 2 seconds. That records each
  person's own standing height and size, which is what makes it work for a small child and an adult
  at different distances. Tap **Stand still: calibrate** again whenever people change places.
- Decent light, and nobody else walking through the picture.

## Scoring a run

The page needs the run's recipe to know who should do what and when. Two ways:

- **"Start a 1-minute test run from this device"** builds a recipe with `RunPlayRecipe.build` (same
  players as the ordinary phone page if it was used in this browser at this address, otherwise the
  default family), with no lessons so every call-out is a move, sends it to the TV and scores it.
- **`runinfo` from the TV**, for runs started from the ordinary phone page or the TV remote. See below.

Then, for every move call-out, for every targeted player (everybody for "Everybody…"):

- watched from **600 ms before** to **900 ms after** the hit time (`hitT`); the right move inside that
  window = **did it**; otherwise **missed** (the note says "too early", "did duck instead", …);
- **trick calls** (no "Pip says"): watched from 0.5 s after the call-out starts until 900 ms after
  `hitT`; **any** move = missed, staying still = did it;
- if the player was out of the picture for most of the window the verdict is **not seen** and nothing
  is sent: the camera never gives an oops it cannot back up;
- question call-outs (doors) and scripted "funny" characters are not scored, and funny characters
  are not expected in front of the camera;
- the verdict is final 900 ms after `hitT`. With **Dry run off**, each *missed* sends
  `POST /api/send {"to":"tv","msg":{"type":"judge","playerId":"p1"}}`, exactly what the
  "got it wrong" button sends. The TV accepts that up to 3 s after `hitT` and turns the star into an oops.

The run clock comes from the TV's `status` messages (`tMs`, about once a second), carried forward
between messages with the page's own clock. Paused, countdown and results are not scored.

### The `runinfo` message (the TV does not send it yet)

Shape, sent TV → phone through the normal relay:

```
POST /api/send
{ "to": "parent", "msg": { "type": "runinfo", "recipe": <Recipe> } }
```

`recipe` is the whole Recipe object from CONTRACT.md, unchanged. The page uses `id`, `title`,
`durationMs`, `players[].id/name/color/mode` and `events[].t/hitT/type/target/move/trick`.

When to send it:

1. **Every time a run starts**, including replays from the remote and the built-in demo run, at the
   moment the TV switches to `ready`. Order relative to that `status` does not matter, but it must be
   within 8 s of it. A new `ready` with no recipe arriving makes this page stop scoring rather than
   judge the new run against the old call-outs.
2. Ideally also when a `presence` message shows the number of phones went up while a run is
   `ready`, `playing` or `paused`, so a camera page opened part-way through can join. Call-outs that
   have already passed get no verdict.

In `tv/game.js` that is one line in the function that starts a run, next to its first `sendStatus()`:

```
xhrJson('POST', '/api/send', { to: 'parent', msg: { type: 'runinfo', recipe: recipe } }, null);
```

and, for (2), the same call in the `presence` branch of `onMessage` when `msg.parent` grew,
`app.recipe` is set and `app.state` is `ready`, `playing` or `paused`.

## Left and right, and the mirrored preview

- Detection always works on the **raw camera frame**. Only the preview is mirrored (front camera,
  CSS only), and the skeleton is drawn mirrored to match. Nothing in `detect.js` knows about mirroring.
- "Left" and "right" are the **player's own** left and right while facing the TV. With the camera
  beside the TV looking back at the players, a person's own left is towards the **larger x** of the
  raw frame. So a move towards larger raw x is "left", and player 1 is the person with the largest
  raw x. In the mirrored preview that reads naturally: a player who leans to their left is seen
  moving to the left of the screen, and player 1 is on the left of the screen, like on the TV.
- The back camera is the same geometry (it also faces the players), so nothing changes; the preview
  is simply not mirrored.
- This all assumes the phone faces the players from the TV side. A phone behind the players would
  reverse both left/right and the player order.

## Known limits

- **Not tested with real people or on a real iPhone.** See "What was checked".
- Two players who cross over each other swap identities until the next calibration.
- A player who crouches so low that their shoulders leave the picture is "not seen", not "ducked".
- Jump and duck are judged from shoulder and hip height. Sitting down for a few seconds and then
  standing up can read as a jump; a very deep knee-bend before a jump can read as a duck then a jump.
- A player who steps aside and stays there: the first step counts, and after about 2.5 s that becomes
  their new standing place, so walking back then reads as a move the other way.
- Kids who move as soon as they hear the call are marked "too early" if that is more than 600 ms
  before the hit time. Widen `WINDOW_BEFORE_MS` if the page is too strict.
- Timing is only as good as the TV's `status` clock (once a second, over Wi-Fi): expect about ±100 ms.
- Three people is the maximum (`numPoses` 3). Extra people in the picture during a run are ignored,
  but someone standing closer to where a player was than the player is can take their slot.
- If the skeleton never appears on the iPhone, try `…/parent/camera/?delegate=cpu` (skips the GPU path).

## Thresholds to tune

All in the `T` block at the top of `detect.js`. Distances are in **torso lengths** (shoulder line to
hip line of that person while standing), so they do not depend on height or distance.

| Constant | Now | Meaning |
|---|---|---|
| `JUMP_RISE` / `JUMP_HIP_RISE` | 0.16 / 0.12 | shoulders and hips this far above standing height |
| `JUMP_MIN_SPEED` | 0.9 per second | and rising at least this fast (tiptoes and walking closer are slower) |
| `DUCK_DROP` | 0.30 | shoulders this far below standing height, and one of the next three |
| `DUCK_HIP_DROP` / `DUCK_TORSO_SQUASH` / `DUCK_THIGH_SQUASH` | 0.12 / 0.82 / 0.75 | hips down, or body folded, or knees bent |
| `DUCK_HOLD_MS` | 200 | held this long (the dip before a jump is shorter) |
| `LEAN_SHIFT` / `LEAN_TILT` | 0.35 / 0.22 | side-step this far, or shoulders this far sideways of hips (about 12°) |
| `LEAN_HOLD_MS` | 140 | held this long |
| `CALIB_MS` / `CALIB_STILL_TOL` | 2000 / 0.18 | stand-still time and how still |
| `MATCH_MAX` / `LOST_FREE_MS` | 1.3 / 2500 | how far a person may move between frames and still be the same player; how long before a lost player is picked up again anywhere |
| `REBASE_STILL_MS` | 2500 | standing still somewhere new for this long becomes the new standing pose |
| `WINDOW_BEFORE_MS` / `WINDOW_AFTER_MS` | 600 / 900 | scoring window around `hitT` |
| `TRICK_FROM_CALL_MS` | 500 | trick calls are watched from call-out + this |
| `MIN_SEEN_FRACTION` | 0.5 | seen in less than this share of the window = "not seen" |

Too many false moves: raise that move's first number. Real moves missed: lower it. The page exposes
live numbers for the browser console: `runplayCamera.snapshot().metrics` (`rise`, `hipRise`, `shift`,
`tilt` per player, in torso lengths).

## Files

- `index.html`, `camera.css`, `camera.js`: the page (camera, model, drawing, talking to the server).
- `detect.js`: pure logic, no DOM. `RunPlayDetect.createTracker()` turns poses into moves per player;
  `RunPlayDetect.createScorer(recipe)` turns moves plus the run clock into did it / missed / not seen.
- `test/detect.test.js`: `node proto/parent/camera/test/detect.test.js` (no dependencies).
- `fetch-vendor.sh`, `vendor/`: the library and model.

## What was checked

- `test/detect.test.js`: 48 checks on synthetic stick figures (standing, jump, duck, bow, leans,
  side-steps, small far child vs close adult, two and three people with shuffled pose order, people
  lost and found, calibration restarts, eight kinds of "must not trigger" noise, scoring windows,
  trick calls, joining part-way).
- Headless Chrome on the Mac (M2 Max) with a fake camera fed from a video made of one photo of a
  person shifted around: the real model found the person, and the page reported jump, duck, left and
  right in the right order and nothing else, loop after loop; with two people it gave each move to the
  right player. A pretend TV on a private port received exactly one `judge` for a miss with Dry run
  off and none for a miss with it on.
- **Not checked:** real people (children especially), real jumps and ducks, a real iPhone or Safari at
  all, the front camera's field of view in a living room, phone heat and battery over a full run,
  the real TV page receiving the `judge` messages, and `runinfo` from the real TV (not implemented
  there yet).
