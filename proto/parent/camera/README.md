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
3. Stand back until the line under the picture turns green ("Good: I can see head to knees") and stand
   still for 2 seconds.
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
4. Prop the phone up, choose the matching **Camera position** (below), and keep the page open and in
   front; the page asks the phone not to sleep. Use **Switch camera** for the back camera.

Opened on plain `http://<mac-ip>:8080/parent/camera/`, the page says the camera is blocked and shows
the https link.

## Camera position

Pick one under the picture (remembered on the device; `?view=front|back|side` in the address sets it):

| Position | Where the camera is | What is scored | Notes |
|---|---|---|---|
| **In front of players** | beside or under the TV, looking at faces | jump, duck, left, right | The reliable one. Selfie preview is mirrored. |
| **Behind players** | behind them, looking at backs and the TV | jump, duck, left, right | Left/right and player order are flipped to match; never mirrored. **Backs are harder for the model** (it confuses left and right limbs and hides hips under loose clothes), so expect more misses. Only one real clip has been checked. |
| **Side** | at the side, players seen in profile | jump, duck only | Left/right call-outs get the verdict **"not scored (side view)"** and never send anything. Player 1 is the person **nearest the camera** (biggest in the picture), then the next nearest. With more than one player they hide each other: use it for one player, or tap to say who is who. Not checked with real people. |

## How to stand, and what the camera must see

- Best: everyone side by side, **head to knees in the picture**, about 2–3 m from the camera, a step
  of space between players.
- The line under the picture says what the camera sees:
  - "Good: I can see head to knees."
  - "Upper body only — works, but less accurate. Step back if you can: I can't see your legs." Jump and
    duck are then judged from head and shoulders alone and lean from the shoulders' sideways shift.
  - "Step back: too close…" when the shoulders fill the picture or sit near its bottom edge: there is
    no room to see a duck, and the page will not calibrate on that.
- Head and shoulders are the only things that must be visible. Hips, knees and ankles are used when the
  model is sure of them and ignored otherwise.
- Decent light.

## Who is who

Every person the camera finds gets an outline. Players get a tag over the head with their avatar icon,
name and colour (from the recipe: `players[i].avatar` = `kid` 🏃, `robot` 🤖, `hero` 🦸, `fairy` 🧚,
`grandparent` 👴; without it, kids get 🏃 and grown-ups 👴; "Player 1/2/3" before a run is known).
Everyone else is drawn dim and is **ignored** by calibration, detection and scoring.

- **Tap a person** → a small list of the run's camera players plus **Not playing**. A name that is
  already on someone says "taken — move here"; tapping it moves the name. A newly picked player stands
  still for 2 s (their own bar; nobody else has to).
- **Pick players (tap them)** starts over by hand. The page shows "Pick players: …" until every
  expected player has been tapped. This is what happens when a run's recipe arrives.
- **Auto (left to right)** is the one-tap shortcut: everybody in the picture stands still for 2 s and
  names are handed out in order (left to right as the players face the TV; nearest first from the
  side). It is also the fallback when a run starts and nobody was tapped. In automatic mode with no
  run, an extra person standing in the picture for 2.5 s is added as a player; with a run, the number
  of players comes from the recipe and the biggest people are taken.
- **Swap player order** reverses the automatic order.
- The status line under the tally says which recipe players are expected at the camera and which are
  not (funny characters are played by the TV).

Keeping track of people:

- A person is followed frame to frame by position and size. A bystander walking around never gets a
  player's name on their own.
- When a player leaves the picture their place is held. Within `HOLD_GRACE_MS` (4 s) a **new** person
  appearing near where they left with a similar size is taken to be them again. Somebody who was
  already in the room is never taken (in automatic mode they are, but only after 2.5 s).
- When it is doubtful — two players cross, a bystander walks right past a player, a player comes back
  after more than 4 s or somewhere else — the tag turns yellow: **"Name? tap to confirm"**. Until the
  parent taps (confirm, or pick someone else), that player's call-outs get **"not scored (unsure)"**
  and nothing is sent to the TV.
- The tags and outlines are drawn on the page only. They are not in the recording; every assignment,
  loss, return, unsure period and tap is written to the recording's JSON file (`assignments`).
- The model looks for up to 5 people (`DEFAULT_NUM_POSES` in `camera.js`, `?poses=3` to change), of
  whom at most 3 are players.

## From the phone's remote: tag the players, then GO

The ordinary phone page (`/parent/`) has a **Score with camera** switch next to "Record this run".

- With it on, "Send to TV" becomes **"Next: set up the camera"**. The run is **not** started. The page
  keeps `{ recipe, record, createdAt }` in `sessionStorage['runplay.pendingRun']`, tells the TV who is
  about to play (`prepare`, below) and opens `camera/?from=remote`.
- The camera page then shows the picture with a top bar (**‹ Remote**, run title), the players to tag
  (funny characters are listed as "Not on camera"), the framing line and a big **GO**. GO lights up
  when every camera player has been tapped and named. **Start anyway** takes the untagged players
  automatically, left to right. GO sends `{ type: 'run', recipe, record }` — the same message
  "Send to TV" sends — and only then does the TV start.
- During the run the top bar shows the time left with **Pause / Resume** and **Stop**
  (`{ type: 'control', action: 'pause' | 'resume' | 'stop' }`, as on the Now playing screen).
- Afterwards: the TV's stars and oops beside the camera's did / missed per player, **Play again**
  (same recipe, back to set-up, tags kept for people still in the picture) and **Back to remote**.
- **‹ Remote** drops the waiting run. If a run this page started is still going, it stops it first.
- A waiting run older than 10 minutes is dropped with a message.
- Opened from the remote, **misses change the TV score by default** (the yellow line says so; the
  switch beside it turns that off, and the choice is remembered separately from the test page).

### The `prepare` message (the TV does not handle it yet)

```
POST /api/send
{ "to": "tv", "msg": { "type": "prepare", "title": "School Run", "env": "school",
  "players": [ { "id": "p1", "name": "Aisha", "color": "#FF6B6B", "avatar": "hero", "kind": "kid" } ] } }
```

Sent when the parent moves to the camera page and again on "Play again". All recipe players are
listed, funny characters included. Suggested TV behaviour: a waiting screen in that `env` with the
runners in their colours and avatars and "Get in front of the camera — starting when your grown-up
presses GO"; replaced by the run when `run` arrives; dropped after a few minutes if nothing comes.

### The camera needs the secure page

Phones give a page the camera only over https. On the plain `http://<mac>:8080/parent/` page the
switch is replaced by an explanation and **Open the secure page**, and a small bar at the top of the
Run screen offers the same. That button goes to `https://<mac>/parent/#import=…`.

- The two addresses do not share saved data, so the family and last settings ride along in the
  **fragment** (after `#`), which browsers never send to any server. The page removes it from the
  address at once.
- What arrives is treated as untrusted: length limit, strict types and characters (names, `#rrggbb`
  colours, ids), then the same cleaning as stored data. A bad link changes nothing and says so.
- If the secure page already has a family of its own that differs, it asks "Bring your family over
  from the other page?"; otherwise it just takes it.
- `shortcut.js` now sends phones that open `http://<mac>/` to `https://<mac>/parent/` (TVs unchanged;
  restart it to pick that up).

## Badges and costumes

Each tagged player wears a large badge above the head (avatar icon, name, player colour), sized from
their shoulder width (text 15–34 px). With **Costumes** on (default), the hero gets a cape in the
player colour, the fairy wings and a tiara, the robot an antenna and a visor; kid and grandparent get
none. They follow smoothed points (70 ms) and disappear when shoulders or head are not reliably
seen. Drawing them costs about 0.1 ms a frame here. They are never in the recording.

## Scoring a run

The page needs the run's recipe to know who should do what and when. Two ways:

- **"Start a 1-minute test run from this device"** builds a recipe with `RunPlayRecipe.build` (same
  players as the ordinary phone page if it was used in this browser at this address, otherwise the
  default family), with no lessons so every call-out is a move, sends it to the TV and scores it.
- **`runinfo` from the TV**, for runs started from the ordinary phone page or the TV remote. See below.

Then, for every move call-out, for every targeted player (everybody for "Everybody…"):

- watched from **300 ms after the call-out starts** (`t` + `REACTION_FLOOR_MS`: nobody reacts faster,
  so earlier movement is coincidence) until **900 ms after the hit time** (`hitT` + `WINDOW_AFTER_MS`).
  The right move anywhere in that window = **did it**. Moving as soon as you hear the call is fine;
  there is no "too early" any more. Otherwise **missed** ("no jump seen", "did duck instead", …);
- **trick calls** (no "Pip says"): watched from 0.5 s after the call-out starts until 900 ms after
  `hitT`; **any** move = missed, staying still = did it;
- **not seen**: the player was out of the picture for most of the window. Nothing is sent: the camera
  never gives an oops it cannot back up;
- **not scored**: a left/right call-out with the camera at the side, or a player marked "unsure".
  Counted separately; nothing is sent;
- a jump with a deep knee-bend first can show as a duck and then a jump: the jump takes the duck back,
  so it counts as a jump only;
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
`durationMs`, `players[].id/name/color/kind/mode/avatar` and `events[].t/hitT/type/target/move/trick`.
`avatar` is optional (`kid`, `robot`, `hero`, `fairy`, `grandparent`).

Also useful, optional: a `recId` string in every `status` message for the run. The recording is then
named `runplay-<recId>.mp4`, so the phone's video and the TV's own recording can be matched up.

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

## Recording (kept on this device)

- **Record video** switch: records the raw camera picture (no skeleton, no tags, no sound) for each
  run — starts when the TV says `ready`, stops at `results`, `idle` or stop. **Record now / Stop**
  works by hand at any time. A red REC badge with the elapsed time shows on the picture.
- Uses the browser's MediaRecorder with the first supported type of mp4 (H.264), then WebM; about
  2.5 Mbit/s (roughly 19 MB a minute), at the camera's size (720p at most), written in 1 s pieces so a
  crash loses little. Stops by itself after 6 minutes.
- On stop the page offers the file: on a phone through the share sheet ("Save to Files", AirDrop),
  otherwise as download links. **Nothing is uploaded**; the server never sees the video.
- Two files: `runplay-<recId or date-time>.mp4|webm` and `runplay-<same>-camera.json` with: `recId`,
  the wall-clock time the recording started, every `status` (`tMs` plus the time it arrived), every
  detection, every verdict with its timing relative to `hitT`, the `assignments` log (who was picked,
  lost, back, unsure, tapped), camera position, all thresholds and the browser's user agent.
- If the browser has no MediaRecorder the switch is disabled and says so.

## Analyse a video file

For tuning. **Analyse a video file** (or drop a file on the page) runs the same detector over a video
on this device, frame by frame at 30 per second of video time, with the skeleton drawn, and offers a
JSON file: calibration states, every tracker event and detection with its video time, and for every
frame the people found and the visibility the model reported for head, shoulders, hips, knees and
ankles. The file is read by the browser and goes nowhere. Set the Camera position first.

## Left and right, and the mirrored preview

- Detection always works on the **raw camera frame**. Only the preview is mirrored (selfie camera in
  the "in front" position, CSS only), and the drawing is mirrored to match. `detect.js` knows nothing
  about mirroring.
- "Left" and "right" are the **player's own** left and right while facing the TV.
  - Camera **in front**: a person's own left is towards the **larger x** of the raw frame, and player
    1 (left runner on the TV) is the person with the largest raw x. In the mirrored preview that reads
    naturally: a player leaning to their left is seen moving to the left of the screen.
  - Camera **behind**: the camera looks the same way as the players, so left is towards the **smaller
    x**, player 1 is the person with the smallest x, and the preview is not mirrored.
  - Camera at the **side**: left and right are along the camera's line of sight and are not judged.
- The measures do not depend on which shoulder the model calls "left": seen from behind it often
  swaps them.

## Known limits

- **Not tested on a real iPhone, with children, or with more than one real person.** See "What was checked".
- Behind and side positions are less reliable than in front (see Camera position).
- With only the upper body visible, a jump is judged from head and shoulders rising together and a
  duck from both dropping; a big nod plus a shrug can fool it, and a small hop may be missed.
- A player who crouches so low that their head and shoulders leave the picture is "not seen", not "ducked".
- Sitting down for a few seconds and then standing up can read as a jump.
- A player who steps aside and stays there: the first step counts, and after about 2.5 s that becomes
  their new standing place, so walking back then reads as a move the other way.
- A person standing very close to the camera at the start is refused ("too close"); if the camera is
  low and near, players may never get the green line. Raise the camera or step back.
- Timing is only as good as the TV's `status` clock (once a second, over Wi-Fi): expect about ±100 ms.
- At most 3 players and 5 people in the picture. Two people standing one behind the other are one
  person to the camera.
- If the skeleton never appears on the iPhone, try `…/parent/camera/?delegate=cpu` (skips the GPU path).

## Thresholds to tune

All in the `T` block at the top of `detect.js`. Distances are in **units**: that person's torso length
(shoulder line to hip line while standing) when the hips are seen, otherwise an estimate from the
upper body (the larger of 1.5 × shoulder width and 3.5 × head-to-shoulder height). So they do not
depend on height or distance.

| Constant | Now | Meaning |
|---|---|---|
| `JUMP_RISE` / `JUMP_HEAD_RISE` | 0.16 / 0.12 | shoulders, and head, this far above standing height |
| `JUMP_MIN_SPEED` | 0.9 per second | and rising at least this fast (tiptoes and walking closer are slower) |
| `JUMP_CANCELS_DUCK_MS` | 700 | a jump this soon after a duck takes the duck back (it was the wind-up) |
| `DUCK_DROP` / `DUCK_HEAD_DROP` | 0.30 / 0.25 | shoulders, and head, this far below standing height |
| `DUCK_HOLD_MS` | 320 | held this long (the dip before a jump is shorter) |
| `LEAN_SHIFT` / `LEAN_TILT` | 0.35 / 0.22 | shoulders moved this far sideways, or (hips seen) this far sideways of the hips |
| `LEAN_HOLD_MS` | 140 | held this long |
| `CALIB_MS` / `CALIB_STILL_TOL` | 2000 / 0.18 | stand-still time and how still |
| `TOO_CLOSE_SHOULDER_WIDTH` / `TOO_CLOSE_SHOULDER_Y` | 0.45 / 0.72 | shoulders wider than this share of the picture height, or lower than this in the picture: too close |
| `MIN_SHOULDER_VISIBILITY` / `MIN_HIP_VISIBILITY` / `MIN_KNEE_VISIBILITY` | 0.5 each | how sure the model must be before a body part is used |
| `SHOULDER_TO_TORSO` / `HEAD_TO_TORSO` | 1.5 / 3.5 | upper-body size estimate when hips are not seen |
| `BACKGROUND_SIZE_RATIO` / `DUPLICATE_DIST` | 0.35 / 0.25 | figures this much smaller than the biggest are background (the TV picture); two poses this close are one person |
| `MATCH_MAX` / `TRACK_KEEP_MS` | 1.3 / 600 | how far a person may move between frames and still be the same person; how long a vanished person is remembered |
| `HOLD_GRACE_MS` / `REACQUIRE_MAX` / `REACQUIRE_SIZE_RATIO` | 4000 / 1.5 / 1.5 | a player who left is taken back without a tap within this time, this near, this similar in size |
| `LOST_FREE_MS` | 2500 | automatic mode only: after this, a lost player is picked up again anywhere |
| `CROSS_DIST` | 0.5 | someone passing this close to a player makes them "unsure" |
| `REBASE_STILL_MS` | 2500 | standing still somewhere new for this long becomes the new standing pose |
| `REACTION_FLOOR_MS` / `WINDOW_AFTER_MS` | 300 / 900 | scoring window: call-out + 300 ms … `hitT` + 900 ms |
| `TRICK_FROM_CALL_MS` | 500 | trick calls are watched from call-out + this |
| `MIN_SEEN_FRACTION` / `UNSURE_FRACTION` | 0.5 / 0.2 | seen in less than this share of the window = "not seen"; unsure for more than this share = "not scored" |

Page constants are at the top of `camera.js` (`DEFAULT_NUM_POSES` 5, `MAX_PLAYERS` 3, `MIN_TAP_PX` 64,
recording bit rate and types).

Too many false moves: raise that move's first number. Real moves missed: lower it. The page exposes
live numbers for the browser console: `runplayCamera.snapshot()`.

## Files

- `index.html`, `camera.css`, `camera.js`: the page (camera, model, drawing, talking to the server).
- `detect.js`: pure logic, no DOM. `RunPlayDetect.createTracker()` follows people, knows which of them
  are players and turns their poses into moves; `RunPlayDetect.createScorer(recipe)` turns moves plus
  the run clock into did it / missed / not seen / not scored.
- `test/detect.test.js`, `test/handoff.test.js`: `node proto/parent/camera/test/<name>` (no dependencies).
- `fetch-vendor.sh`, `vendor/`: the library and model.

## What was checked

- `node proto/parent/camera/test/detect.test.js`: 94 checks on synthetic stick figures. Besides the
  basics (standing, jump, duck, bow, leans, small far child vs close adult, noise that must not
  trigger, scoring windows, trick calls): camera behind; upper body only (also from behind, also with
  the head hidden, shrug and nod must not trigger, too close must not calibrate); side view; picking by
  hand; a bystander walking past far away and right past the player; a player leaving and returning
  within and after the grace time; a bystander stepping onto the spot a player left; two players
  crossing; the same person reported twice; a wind-up crouch before a jump.
- Headless Chrome on the Mac (M2 Max) with a fake camera fed from a video made of one photo of a
  person shifted around: model loads, only local requests, no page errors. One person: jump, duck,
  left, right each loop. Two people: moves go to the right player in front, behind and side positions.
  Tapping: chooser lists the players and "Not playing", moves a taken name, "Auto" works afterwards.
  A pretend TV on a private port: 5 call-outs gave did / did / missed (trick) / did / missed, with
  exactly one `judge` received (Dry run was switched off before the last one). Recording: mp4 (H.264)
  that plays back, JSON beside it with the assignments log.
- Speed on this Mac, 640x480 fake camera: GPU 30 fps with 1 or 2 people whether the model looks for 3
  or 5 people (about 19 ms and 26 ms a frame); CPU 27 fps with 1 person, 19–20 fps with 2, again the
  same for 3 and 5. Recording on or off made no measurable difference.
- One real clip (66 s, one adult, webcam **behind** him, seen from head to mid-thigh, loose tunic,
  640x480), through "Analyse a video file": calibrated once he stood in place (14.5 s; before that he
  was at the lens, correctly refused as too close) and then followed in 1548 of 1555 frames; found the
  jumps at 15.5 s, 29.9 s and 43.3 s and the ducks at 36.3 s and 56.5 s, plus side-steps at 21.6 s,
  33.0 s and 35.3 s. The model was sure of his shoulders throughout, placed his hips (hidden by the
  tunic) with a wobble of about ±15 %, and was unsure of knees (visibility 0.2–0.5, at the frame edge)
  and ankles (0.05–0.2, below the frame) — which is why those are optional now.
- `node proto/parent/camera/test/handoff.test.js`: 50 checks on the `#import=` link (round trip,
  oversized, malformed, wrong types, hostile values).
- Headless Chrome, private ports, a pretend TV, an insecure `http://` name and an `https://` name for
  the same server: secure-page button moves the family across and clears the address; the question
  appears when the secure page has its own family (both answers); four bad links change nothing;
  "Next: set up the camera" sends only `prepare`; GO is off until both players are tagged, then sends
  the stored recipe byte for byte with `record`; Pause, Resume and Stop reach the TV as `control`
  messages; results panel; Play again keeps the tags; ‹ Remote clears the waiting run (and stops a
  run in progress); an 11-minute-old run is dropped. Costumes were looked at on one photo only
  (hero and robot, from the front); the fairy and the from-behind cape have not been looked at.
- **Not checked:** a real iPhone or Safari at all (camera over the self-signed https address, the GPU
  path, MediaRecorder's mp4, the share sheet, heat and battery); children; more than one real person,
  so tap-to-pick, bystanders, crossing and "unsure" are checked only with synthetic figures and a
  duplicated photo; the side position with real people; the real TV receiving `judge`; `runinfo` and
  `recId` from the real TV (not implemented there yet).
