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
   still for about a second.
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

It starts from the camera in use: the **back camera** means a parent is filming from **behind the players**,
the **selfie camera** means the phone is propped up **in front** of them. A position picked by hand is remembered
per camera (`runplay.camera.view.user` / `.environment`); `?view=front|back|side` in the address sets it.
Front or behind is only the starting guess: which way each player faces is then read from that player's own
shoulders (see "Which way each player faces").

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
  still for about a second (their own bar; nobody else has to).
- **Pick players (tap them)** starts over by hand. The page shows "Pick players: …" until every
  expected player has been tapped. This is what happens when a run's recipe arrives.
- **Auto (left to right)** is the one-tap shortcut: everybody in the picture stands still for about a second and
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
- The name tags are painted into the saved video as well (see "Video of the run"); every assignment,
  loss, return, unsure period and tap is written to the recording's JSON file (`assignments`).
- The model looks for up to 5 people (`DEFAULT_NUM_POSES` in `camera.js`, `?poses=3` to change), of
  whom at most 3 are players.

## From the phone's remote: tag the players, then GO

The ordinary phone page (`/parent/`) has a **Score with camera** switch next to "Record this run".

- With it on, "Send to TV" becomes **"Next: set up the camera"**. The run is **not** started. The page
  keeps `{ recipe, record, createdAt }` in `sessionStorage['runplay.pendingRun']`, tells the TV who is
  about to play (`prepare`, below) and opens `camera/?from=remote`.
- The camera page then fills the whole screen with the picture (built to `mockups/camera.html`, meant
  to be held sideways). Nothing sits in a bar; everything floats in a corner:
  - top-left **‹** back to the remote; top-right flip camera and **⋯** (options);
  - bottom-left one chip per camera player: dim, then highlighted when they are the next to tag,
    then white with a tick; during the run the chip shows the TV's stars;
  - bottom-right a round **GO**, grey until every camera player is tagged;
  - top-centre ONE short hint, and only when there is something to say.
- **Tagging is led by the hint.** It says "Tap Aisha"; tap Aisha in the picture. Then "Tap Zayn".
  Tapping a chip first chooses who the next tap tags (to go in another order); tapping a white chip
  untags that player. People nobody tagged get a dashed outline while tagging and are ignored after.
- GO sends `{ type: 'run', recipe, record }` — the same message "Send to TV" sends — and only then
  does the TV start. Pressing a grey GO sends nothing (the hint wobbles).
- During the run: "time left · MOVE" at the top, **pause** and **stop** where GO was
  (`{ type: 'control', action: 'pause' | 'resume' | 'stop' }`), and a small REC mark only while recording.
- Afterwards a card: the TV's stars beside what the camera really saw ("9 real jumps · 2 ducks"),
  **Back to remote** and **Play again** (same recipe, back to set-up, tags kept for people still in
  the picture).
- **‹** drops the waiting run. If a run this page started is still going, it stops it first.
- A waiting run older than 10 minutes is dropped with a message.
- **Scoring is real by default** here: a miss turns that star into an oops on the TV. "Practice only
  (no score)" in the options turns that off (remembered, separately from the test page's dry run).

### Cheers: the TV celebrates real moves

- GO's `run` message carries `camera: true` beside `record` when scoring is real (left out in "Practice only").
- The moment a tagged player is seen doing the called move inside its scoring window, the page sends
  `{ type: 'cheer', playerId, move }` to the TV — without waiting for the window to close, once per player
  per call-out. Never in Practice only, never for trick call-outs (staying still is right there), never
  for sideways moves in side view, never while the page is unsure who the person is. A duck waits 0.7 s
  first in case it was the wind-up for a jump. (`createScorer().cheers(runMs)` in `detect.js`.)
- The results card shows the TV's own count (`status.scores[].cheers`, "4 real moves") when the TV sends
  one, else what this page saw ("2 real jumps · 1 duck").

### Tagged at the phone, then walking back (and testing alone)

A parent (or one person testing alone) often tags a player who is standing right at the phone, and the
player then walks back to their spot. The tracker copes with that on its own:

- A standing pose is only taken after about a second of standing still (`CALIB_MS`), never while the
  person is flagged too close. The hint says "Aisha, stand still for a second…" while it waits.
- If a calibrated player's apparent body size changes a lot (`MOVED_SCALE_LOW` / `MOVED_SCALE_HIGH`,
  i.e. they walked towards or away from the camera, or the phone was moved), no moves are judged from
  the old pose and a new one is taken as soon as they stand still for `MOVED_STILL_MS`. Small drift is
  followed continuously as before. All move thresholds are in body lengths of the current standing pose.
- If a tagged player is lost and then exactly one NEW person appears while nobody else is untagged,
  that person is the player again, whatever their size (`SOLE_REATTACH_MS`, `SOLE_MIN_AGE_MS`). Someone
  who was already in the picture before the player left is never taken this way.
- A tap on a spot where the camera cannot make out a person (too close, half out of the picture) says
  "Step back so I can see you" instead of doing nothing. A tag shows on the chip at once.
- **⋯ → Start in 10 seconds**: beeps once a second on the phone, then starts as GO would (untagged
  players are taken in order). Tap the pill to stop it. Made for propping the phone and walking back.

### Sideways moves are measured from where the player last stood

Children do not step back to the middle after a side-step, so the sideways resting place follows the
player: wherever their shoulders have stayed for `REST_MS` (within `REST_TOL` body lengths) is where the
next left or right is measured from. Step left and stay: "left". Step right from there: "right". Coming
back the other way within `RETURN_HOME_MS` of settling is "coming back", not a new move. Height is not
re-taken this way (a held duck is not standing; `DUCK_NO_REBASE_MS`).

"Has the player walked nearer or further?" compares shoulder width, head-to-shoulder height and torso
length each on its own and believes the one that changed least; with only one of them visible the size
is taken as unchanged. (In the first real run a side-step with the body turned made the shoulders look
half as wide, which was read as "walked away" and froze everything after it.)

Left and right are the player's OWN left and right. With the camera in front and a raw picture the
player's left is towards the larger x; the selfie and the back camera both give the detector the raw,
un-mirrored picture (only the preview is mirrored). See the next section for how
front / behind is decided per player. `test/detect.test.js` pins the convention for front/behind x raw/mirrored, and side.

### Which way each player faces, sitting out, and copies of a person

- **Facing, per player.** The model labels left and right shoulders. Left shoulder at larger x = facing the
  camera; at smaller x = back to the camera. Each tagged player keeps a running majority of that (-1..1,
  over about `FACE_TC_MS` 2 s, counted only when the shoulders are at least `FACE_MIN_DX` 0.2 torso lengths
  apart). Beyond +-`FACE_DECIDE` 0.3 the player is "front" or "back" and left/right use that sign; the setting
  in ⋯ is only the starting guess. Every decision and switch is written to the details file
  (`assignments`: `tracker: facing` with `facing`, `majority`, `cameraIs`), and each call-out's player
  block carries `facing` / `facingMajority`. With no clear majority for `FACE_MIXED_MS` 3 s, jump and duck
  are still scored and a left/right call-out gets "not scored (cannot tell which way they face)".
  Mirroring cannot be read from the labels; that still comes from the page.
- **Never a whole run "unsure".** "Unsure" (someone came right past a player) now clears by itself after
  `UNSURE_CLEAR_MS` 2.5 s with nobody else close. After two players cross, the tags are put back if each now
  looks like the other did (facing), or if one of them was sitting and the other is now on that seat
  (`tracker: swapped back`).
- **Copies.** The model sometimes reports one person twice. Of two poses within `DUPLICATE_DIST` 0.4 body
  sizes the one that carries on from an already-followed person is kept; a copy younger than `GHOST_AGE_MS`
  0.6 s never makes a player "unsure"; a track born on a player's spot just before theirs ended
  (`TWIN_BORN_MS`) takes the tag over.
- **A child who will not stand still** is calibrated anyway after `CALIB_GIVE_UP_MS` 3.5 s from their usual
  pose over the last `CALIB_ROLL_MS`.
- **Sitting out.** Knees level with the hips (hip-to-knee drop under `SIT_THIGH` 0.22 of the torso, averaged
  over `SIT_TC_MS` 4 s; standing again above `SIT_STAND` 0.30) = sitting. A tagged player who sits gets
  "not scored (sitting out)" for every call-out: no cheer, no `judge`, no lost star, and their chip on the
  phone reads "sitting out". A camera looking from high up at a standing child can fool this (knees look
  near the hips): keep the phone at about chest height.

### Video of the run

The saved video is what the parent saw, with sound: the picture the right way up (mirrored on the selfie
camera, like the preview), each tagged player's avatar and name following them (costumes if on), the
call-out being played top centre ("EVERYBODY JUMP!"), a "Great jump, Aisha!" flash for every cheer sent,
each player's stars bottom left and a small RunPlay mark bottom right. The skeleton is in it only when the
debug overlay is on. It is painted onto one canvas per camera frame (about 0.3 ms on the Mac) and recorded
with `canvas.captureStream`; where a canvas cannot be recorded the plain camera stream is saved.
Sound: the microphone is asked for together with the camera, only when a video is wanted and ⋯ → **Record
sound** is on (default on; `runplay.camera.sound`). Preferred type: mp4 with H.264 + AAC. If the microphone
is refused the video is saved silent, the results card says "The video has no sound: ...", and the details
file has it under `video.audio` (`wanted`, `recorded`, `problem`). The video still never leaves the phone.

"Record this run" on the remote switches the camera's video on for that run. ⋯ → Record video shows it
on and can switch it off (remembered until switched on again). The results card shows **Save the video
of this run** when there is one, or one line saying why there is none. The video never leaves the phone.

### Replaying a real run

    node proto/parent/camera/test/replay.js proto/recordings/<recId>-camera.json [front|back|side] [mirrored]

prints per call-out what the phone decided in the run and what today's detector decides from the same
landmarks; the optional words replay it as if the camera position or mirroring had been different.
It needs the `trace` in the file (below).

### Run details saved on the Mac (no AirDrop)

When the run was sent with **record** on (and not in practice), at the results screen the page posts
one small JSON file of numbers to the Mac, next to the TV's own run log:

    POST /api/recordings?id=<recId>-camera&kind=log&ext=json   ->   proto/recordings/<recId>-camera.json

`recId` is the TV's recording id from `runinfo` / `status`, so `<recId>.json` (TV) and
`<recId>-camera.json` (phone) pair up. About 250 KB for a 1-minute run (mostly the trace), capped at 700 KB. It holds
no picture, no video and no names beyond the recipe's player ids/names:

- `camera`: frame size, front/back, mirrored preview, stage turn, frame turned back, viewport, speed.
- `scoring`: practice or real, `notScoringBecause` (why the page ignored the run, if it did), the
  thresholds in force, cheers and judges sent.
- `standingPose`: each player's calibrated pose.
- `taps`: every tap with screen, picture and frame coordinates, whom it hit and what it did.
- `assignments`: tracker events (assigned, calibrated, lost, reacquired and why, rebased).
- `callouts`: per call-out the scoring window and, per called player, how many frames they were seen,
  their states, the extremes of rise / head rise / shift / tilt / up-speed, a few samples through the
  window, the cheer (when sent) and the verdict with its reason.
- `detections`, `cheers`, `tvClock` (every TV status with the run clock the page derived), `speed`.
- per call-out and player `standingPose`: the resting pose the moves were measured from (centre, shoulder
  height, unit), when and why it was last taken, and since when the sideways resting place holds.
- `facing`: how often the model's left shoulder was at the larger x (near 1 = facing a camera in front;
  near 0 = back to the camera, or a mirrored picture), and how visible the nose was.
- `video`: wanted, recorded, size, and the problem if there is none.
- `recipe.events`: type, times, move, target, trick for every event.
- `trace`: for every camera frame from the moment tagging began (at most 4 minutes back), nine landmarks per person (nose, ears, shoulders,
  hips, knees) as whole numbers, plus every tag/untag/view change. About 110 bytes a frame, so a
  1-minute run is about 250 KB in all; the file is capped at 700 KB and the trace is thinned (every
  2nd, 3rd... frame, `every`) to fit. No picture can be rebuilt from it.

The file also shows up in `GET /api/recordings` as an entry of its own (with `ok: false`, since it has
no video); the server needed no change. ⋯ → Advanced shows a live line of the same state, e.g.
"calibrated ✓ · last move seen: jump 2 s ago · window open (duck) · 14 fps".

### The hint (one at a time, in this order)

an error ("TV is not connected…") → "No run is waiting. Go back to the remote." → "Starting…" →
"Tap here to allow the camera" → "Getting ready…" → "Can't see anyone" → yellow "Aisha, step back a
little" / "Step back a little" / "Aisha, move into view" → yellow "Tap Aisha to confirm" → "Tap Aisha"
→ "Aisha, stand still for a second…". "Starting in 7 · tap to stop" during the countdown, and a yellow
"Step back so I can see you" for a few seconds after a tap that found nobody, come before all of these.
In the run: "Can't see Aisha" when a player has been gone for 1.5 s, and "Aisha, stand still for a
second…" between call-outs while a new standing pose is being taken.
Nothing shows when everybody is tagged and framed. The wording and order live in `ui-logic.js`
(`setupHint`, `runHint`) and are tested in `test/ui.test.js`.

### Avatars

Icons for chips and name tags come from `AVATAR_ICONS` in `ui-logic.js` (kid, robot, hero, fairy,
grandparent, giant, princess, prince, doll, bear, baby; the same icons as `parent/app.js`, checked by
a test). An avatar id this page does not know falls back to
the runner (or the grandparent for a grown-up), tested in `test/ui.test.js`, which also checks that
every id in `shared/content.js` has an icon. Costumes: hero cape, fairy wings and crown, robot antenna
and visor, princess tiara, prince crown and short cape, bear ears and a small bow, doll hair bows;
giant and baby have none.

### Options (the ⋯ button; a sheet on the right, all remembered on this phone)

Camera is In front / Behind / Side · Costumes · Record video · Practice only (no score) ·
Start without tagging (untagged players are taken automatically, left to right, and the run starts) ·
Start in 10 seconds (the same, after a countdown with beeps) ·
Show the guide again · Advanced (debug overlay = skeleton lines, analyse a video file, detector info).
When a recording exists, "Save the last video / details" rows appear too.

### The guide

- First time only, three cards: "Prop your phone up", "Tap each player", "Press GO". The camera
  permission is asked for after "Got it". The flag is `localStorage['runplay.camera.guideSeen']`.
### A phone whose screen will not turn (Portrait Orientation Lock)

A web page cannot turn an iPhone's screen, and with the lock on in Control Centre the browser stays
upright however the phone is held. So there is no "turn your phone" card that could trap anybody:
on a touch device whose viewport is upright the page turns **its own stage** — picture, tags, buttons,
options, guide, results — a quarter turn with CSS (`body.turned`), so a phone held sideways reads
normally. A pill "Turn your phone sideways" shows for the first 3 seconds only. A viewport that really
is landscape, and any desktop browser, are left exactly as they were.

- **Which way:** by default `rotate(90deg)`, right for a phone turned **anticlockwise: its top (camera,
  notch) on the left, its bottom on the right**. If everything is upside down, **⋯ → "Screen upside
  down? Flip it"** turns it the other way (`rotate(-90deg)`), remembered in
  `localStorage['runplay.camera.turn']`. The tilt sensor is used to choose only where the browser
  gives it without a permission box (not iPhone; the page never asks for motion permission).
- **Safe areas** follow the stage: at 90 the notch inset becomes the stage's left inset and the home
  bar its right (`stageInsets` in `ui-logic.js`, mirrored in `camera.css`).
- **The camera frame.** With the screen locked upright the phone is expected to keep delivering an
  upright-for-the-screen, tall frame (for example 720x1280) even when held sideways, so the room lies
  on its side inside the frame. Rule (`frameTurn`): on a turned stage a **tall** frame is turned back
  by the stage's turn — the `<video>` is counter-rotated inside the stage, and each frame is drawn
  turned into an off-screen canvas for the pose detector (it is much worse at people lying sideways).
  That upright canvas is "the picture": landmarks, tags, costumes, the crop and out-of-view hints and
  taps all use it. A **wide** frame on a turned stage is taken to be upright already and simply turns
  with the stage. Which of the two an iPhone really delivers can only be seen on the phone
  (⋯ → Advanced shows "screen turned 90°, frame turned back / frame as it comes").
- **Maths** (all pure, in `ui-logic.js`, tested for landscape viewport / locked 90 / locked 270 /
  desktop): `screenToStage`, `stageToScreen`, `stageRect`, `frameToPicture`, `pictureToFrame`,
  `frameMatrix`, `tapToPicture`. At 90: stage (x, y) = screen (y, vw − x); picture (x, y) = frame (y, 1 − x).
  At 270: stage (x, y) = screen (vh − y, x); picture (x, y) = frame (1 − y, x).
- **Recording:** when the frame had to be turned back, the upright canvas is recorded instead of the
  raw stream, so the saved video plays the right way up (the details file says `frameTurnedBack` and
  `savedUpright`). If the browser cannot record a canvas the raw, sideways stream is saved and the
  details file says so.
- Turning the phone or flipping changes the shape of the picture; the page notices, forgets the
  remembered positions and asks for the players again.

### Tapping

- Taps are taken from pointer (touch) events, so they act at once; the click that follows is ignored.
- A tap counts for a person anywhere in their box plus 18 px; between two people the nearer wins.
- Everybody in view already tagged but players still missing: the hint says "Can't see Zayn yet — step
  into view" instead of "Tap Zayn".
- Tapping somebody who is already tagged while another player is next offers "Aisha → change to Zayn?".
- After 8 seconds with some players tagged and others missing, a small **"Start with 1"** appears under
  GO; it does the same as "Start without tagging".

### Safari's address bar

A page cannot hide it on an iPhone and there is no full-screen call there. The layout uses the
dynamic viewport height, so nothing sits behind the bar. Where the browser does allow full screen for
a page (Android, iPad, desktop touch screens) it is requested on the "Got it" and GO taps.

### The picture is cropped to fill the screen

Opened from the remote the page asks the camera for a 16:9 picture (1280x720) and scales it to cover
the screen, so a strip at the edges can be off screen (a 4:3 camera on a wide phone loses about a
third of its height). The detector still sees the whole picture. Name tags are kept inside the part
you can see, and a tagged player whose head or hips are outside it gets the yellow "step back a
little" / "move into view" hint.

### Home Screen files

`manifest.json` and `icons/` (linked from both pages) let the remote be added to the Home Screen and
open without Safari's bars. Nothing in the pages suggests doing so: with the self-signed certificate
and a Home Screen app's separate storage it may not work, and it is untested on a real iPhone.

## Files

- `index.html`, `camera.css`, `camera.js`: the page (camera, model, drawing, talking to the server).
- `detect.js`: pure logic, no DOM. `RunPlayDetect.createTracker()` follows people, knows which of them
  are players and turns their poses into moves; `RunPlayDetect.createScorer(recipe)` turns moves plus
  the run clock into did it / missed / not seen / not scored.
- `ui-logic.js`: pure logic of the full-screen camera (hint wording and order, who is next to tag, guide,
  rotate card, the visible part of a cropped picture, "real moves" text). Global `RunPlayCameraUi`.
- `test/detect.test.js`, `test/handoff.test.js`, `test/ui.test.js`: `node proto/parent/camera/test/<name>` (no dependencies).
- `manifest.json`, `icons/`: Home Screen files (see above).
- `fetch-vendor.sh`, `vendor/`: the library and model.

## What was checked

- After the first real iPhone test (tap "did nothing", no cheers on 8 call-outs): `detect.test.js` now
  has 120 checks, including a player tagged at the phone who walks back 2 m and then jumps, ducks and
  steps (in view all the way, lost on the way, tagged while too close), and whole runs built by
  `shared/recipe.js` (one player, call-outs for "all" and by id, camera in front / behind / side, 4:3,
  8 and 12 frames a second) in which every called move must be cheered. `ui.test.js` (123 checks) follows
  a person's box to the screen and a touch back to the picture for mirrored and un-mirrored previews in
  every layout. In headless Chrome a synthetic person (`runplayCamera.setFakePoses`) was tagged close by
  a slow press, started with the 10-second countdown, walked back and did every called move against a
  pretend TV: every one was cheered, in a landscape viewport with the selfie and the back camera and on
  the turned stage with a tall selfie frame, and the details file arrived on the Mac each time. Real
  touches with the real detector tagged the right person, mirrored and not, in both viewports, straight
  after the first-time guide. None of this is a real phone or a real person.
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
