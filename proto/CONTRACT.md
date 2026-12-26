# RunPlay prototype — shared contract

Throwaway spike to prove the idea on a real Samsung TV and an iPhone over home Wi-Fi.
A small Node server on the developer's Mac serves two web pages and passes messages between them.
The TV opens `/tv/` in the Samsung TV's built-in web browser; the phone opens `/parent/` in Safari.
Nothing leaves the home network.

Five agents build this in parallel. **Each agent owns only its files** (listed below) and must not
edit anyone else's. Code against the interfaces here exactly; if the contract is ambiguous, pick the
simplest reading and say so in your report.

## Hard rules for all browser code
- The Samsung TV browser can be an old Chromium. Use **classic scripts and globals** (no ES modules,
  no bundler, no npm packages, no CDN). Allowed syntax: ES2015 plus async/await. **Not allowed:**
  optional chaining `?.`, nullish `??`, object spread `{...x}`, `Array.prototype.flat/flatMap`,
  `Object.fromEntries`, `replaceAll`, `structuredClone`, private class fields, CSS nesting.
- No external assets. Draw with Canvas 2D / CSS. Fonts: `"Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif`.
- Files in `shared/` must also load in Node for tests: end them with
  `if (typeof module !== 'undefined') { module.exports = X; }` and attach to `window` otherwise.
- Palette: purple `#6C4DF6`, yellow `#FFC93C`, coral `#FF6B6B`, mint `#2ED3A6`, sky `#4FB7FF`,
  ink `#1F2140`, cream `#FFF8EC`.
- Characters are original simple rounded figures. No Roblox/Minecraft or other brand look-alikes.

## Layout and owners
```
proto/
  CONTRACT.md                      (lead — read only)
  server.js, package.json          Agent SERVER
  shared/content.js                Agent RECIPE
  shared/recipe.js                 Agent RECIPE
  test/recipe.test.js              Agent RECIPE
  tv/render.js                     Agent RENDER
  tv/render-demo.html              Agent RENDER
  tv/index.html, tv/game.js        Agent GAME
  tv/render-stub.js (optional)     Agent GAME (for its own testing only)
  parent/index.html, parent/app.js, parent/app.css   Agent PARENT
```
Script load order in `tv/index.html`: `/shared/content.js`, `/shared/recipe.js`, `/tv/render.js`, `/tv/game.js`.
Script load order in `parent/index.html`: `/shared/content.js`, `/shared/recipe.js`, `/parent/app.js`.

## Server (Agent SERVER) — Node 24, zero dependencies, `node server.js`, port 8080 (env `PORT`)
- Listens on `0.0.0.0`. Static: `/tv/*` → `proto/tv`, `/parent/*` → `proto/parent`, `/shared/*` → `proto/shared`.
  `/` → a tiny page with big links to `/tv/` and `/parent/`. Send `Cache-Control: no-store` for everything except audio.
- `GET /api/info` → `{ "ip": "192.168.x.x", "port": 8080, "tvUrl": "http://ip:port/tv/", "parentUrl": "http://ip:port/parent/" }`
  (first non-internal IPv4).
- `GET /api/events?role=tv|parent` → Server-Sent Events stream. Each message is `data: <json>\n\n`.
  Send a comment ping every 15 s. On any connect/disconnect broadcast to everyone
  `{ "type": "presence", "tv": <count>, "parent": <count> }`.
- `POST /api/send` body `{ "to": "tv"|"parent"|"all", "msg": { ... } }` → relays `msg` verbatim to that role's streams. Returns `{ "ok": true, "delivered": n }`.
  The server remembers the last `msg` of type `run` and of type `status`; a newly connected `tv` gets nothing replayed,
  a newly connected `parent` gets the last `status` replayed.
- `GET /api/say?lang=en|es&text=<urlencoded>` → `audio/mpeg`. Generated with macOS
  `say -v Samantha` (en) / `say -v Paulina` (es) to AIFF, converted with `ffmpeg` to mono mp3 64k,
  cached under `proto/.cache/<sha1>.mp3` (create dir; add `proto/.gitignore` with `.cache/`). Use `execFile` with argument
  arrays (never a shell string); cap text at 200 chars; serve with `Cache-Control: public, max-age=86400`.
  Speaking rate: `-r 165`.
- On start print the tvUrl and parentUrl clearly.

## Messages (JSON, via /api/send and /api/events)
- phone → tv: `{ "type": "run", "recipe": <Recipe> }`
- phone → tv: `{ "type": "control", "action": "pause"|"resume"|"stop" }`
- phone → tv: `{ "type": "judge", "playerId": "p1" }` — "this player got the current call-out wrong"
- tv → phone: `{ "type": "status", "state": "idle"|"ready"|"playing"|"paused"|"results", "title": "", "tMs": 0, "durationMs": 0,
  "eventIndex": -1, "banner": "", "scores": [ { "id": "p1", "name": "Aisha", "stars": 0, "oops": 0 } ] }`
  sent on every state change and about once a second while playing.
  `status` also carries `quality` (the renderer's current scale number, or null) and
  `audio.latency` / `audio.armedInTime` / `audio.fallbacks` (build g7 pre-armed voice clips).
- phone → tv: `{ "type": "prepare", "title": "", "env": "jungle", "players": [ { "id", "name", "color", "avatar", "kind" } ] }`
  — camera scoring: the TV shows a waiting screen (that env, the runners, "Get ready! Starting when your grown-up
  presses GO", no voice) until the real `run` arrives. Accepted only when the TV is idle, on results or already
  preparing; ignored during a run. Every field is untrusted: unknown `env` → school, unknown `avatar` dropped, names
  clamped to 12, colours must be `#rrggbb` (else a default), at most 6 players, title 40 chars; no valid player → ignored.
  `run` replaces it at once; `control stop`, the remote's Back, or 3 minutes without a run → home screen.
  While waiting, `status.state` is `"prepare"` (with `title`, no scores).
- phone → tv: `run` may carry `"camera": true` beside `record` (missing = false): the run uses camera scoring. Only then
  does the TV also load one praise clip per player ("Great job, Aisha!" / "¡Muy bien, Aisha!" in the run language) and add
  `cheers` (real moves seen) to every entry of `status.scores`.
- phone → tv: `{ "type": "cheer", "playerId": "p1", "move": "jump"|"duck"|"left"|"right" }` — the phone camera SAW that
  child really do the called move. Only while playing; `playerId` must be a player of the recipe and `move` one of the
  four; at most one cheer per player per call-out (the latest call-out that has started) and at most 3 cheers in any
  second; anything else is ignored. Effect: ~900 ms burst of stars around that runner and a pop ("Great jump!") above
  their name (`frame.players[i].cheer = { t: 0..1, text }` → `RunPlayRender`), `cheers` +1. Voice praise is played
  (Web Audio only) only when the run has `camera: true`, nothing is talking or scheduled, no call-out starts within
  1.5 s (or the clip's length), and the last praise was more than 6 s ago; it never delays or cuts a call-out.
  Run log: `cheer {playerId, move, runT, applied}`; a spoken praise shows as `clipSched`/`clipStart`/`clipEnd` with `k:'praise'`.
  `/tv/?demo=1`: keys 1–3 send a cheer for runner 1–3; `/tv/render-demo.html` has a "cheer" scene.
- Avatars (`C.AVATARS`, `player.avatar`): `kid`, `robot`, `hero`, `fairy`, `grandparent`, `giant`, `princess`, `prince`,
  `doll`, `bear`, `baby`. A giant is drawn about 1.2× a runner of the same kind.
  `baby` is a pram and makes the player a RIDER: `RunPlayRecipe.build` puts `mode: 'funny'` (so the camera page lists her
  as not on camera) and `rider: true` on that recipe player (settings are not changed), never targets her by name or with
  a question, and never lists her in `funnyOops`. On the TV a rider (rider flag or avatar `baby`) moves with
  `target: 'all'` call-outs, is never scored, judged, cheered or shown an oops, loses no hearts, is left out of
  `status.scores` and the results cards, and her score chip reads "rides along".
- Background music (build g11, Web Audio only): an original 16-bar loop (C major, 130 bpm) generated in `tv/game.js`,
  rendered once into a mono 22.05 kHz buffer in small time slices behind the loading bar / countdown, then played as one
  looping source through its own gain node. Starts after GO, fades out at results / stop / replace, freezes with pause.
  Gain 0.125 at the default volume 0.5 (about 18 dB under the voice), a third of that while a voice clip is scheduled
  or talking. None on the home or prepare screens, none in the `<audio>` fallback.
  `run` may carry `"music": false` (missing = on) for that run.
  Mac/phone → tv: `{ "type": "music", "on": true|false, "volume": 0..1 }` (either field optional) — applies at once,
  mid-run too, and is remembered on the TV (localStorage `runplay.music`).
  `status.audio.music = { on, volume, ready, playing, renderMs, error }`; run log: `music {action:'rendered', ms, steps, seconds}`,
  `music {action:'start'|'stop'|'error'}`.
- Mac → tv: `{ "type": "quality", "scale": 0.75, "desync": false }` — picture quality for a slow TV. The TV calls
  `RunPlayRender.setQuality({ scale, desync, save: true })`; if that returns true (the saved setting changed) the page
  reloads to apply it. A renderer without `setQuality`, or one that throws, leaves the page untouched.
  Send with `POST /api/send {"to":"tv","msg":{"type":"quality","scale":0.75}}`.

## Settings → Recipe (Agent RECIPE)
`shared/content.js` defines global `RunPlayContent`; `shared/recipe.js` defines global `RunPlayRecipe`.

```
Settings = {
  env: 'school' | 'playground' | 'house',
  minutes: 1 | 2 | 3,
  lang: 'en' | 'es' | 'both',              // ONE language for the whole run (English / Español / Both), picked on the phone's Run screen
  moves: ['jump','duck','dodge'],          // enabled move types, at least one
  seed: 12345,                             // integer; same seed + settings => same recipe
  players: [                               // 1 to 3
    { id: 'p1', name: 'Aisha', color: '#FF6B6B',
      kind: 'kid' | 'grownup',
      mode: 'play' | 'funny',              // funny = scripted comic character who gets things wrong
      level: 1 | 2 | 3,                    // Easy / Medium / Hard
      avatar: 'kid' | 'robot' | 'hero' | 'fairy' | 'grandparent',   // optional look on the TV; missing -> default look (kid, or grandparent for a grown-up)
      lessons: ['numbers','letters','animals','shapes','colors','fruits','vehicles','places'] }   // may be empty
  ]                                        // players have no language of their own; a stored player `lang` is ignored when settings.lang is set
}

RunPlayRecipe.build(settings) -> Recipe
RunPlayRecipe.defaultSettings() -> Settings   // Aisha (kid, level 2, letters+animals), Zayn (kid, level 1, numbers), Grandpa (grownup, funny, level 3, animals); school; 2 min; lang 'both'; all moves
RunPlayContent.LESSONS  -> [ { id, title:{en,es}, icon:'🔢' } ... ]  // the eight above
RunPlayContent.ENVS     -> [ { id, title:{en,es} } ... ]
RunPlayContent.AVATARS  -> [ { id, title:{en,es} } ... ]  // kid (Runner), robot, hero, fairy, grandparent

Recipe = {
  v: 1, id: 'r-<seed>', title: 'School Run', env, durationMs,
  lang: 'en' | 'es' | 'both',              // the run language; every event below is written in it
  players: [ ...copies of settings.players, each with `lang` set to the run language (so code reading player.lang still works) ],
  events: [ Event ... ]                    // sorted by t, non-overlapping
}

Event = {
  t: 4000,          // ms from run start: banner appears and audio starts
  hitT: 8000,       // ms: obstacle or doors reach the runners
  type: 'move' | 'question',
  target: 'all' | 'p1',                    // who the call-out is for
  banner: { top: 'PIP SAYS' | 'PIP DICE' | 'PIP SAYS · PIP DICE' | '', main: 'AISHA, JUMP!', sub: '¡SALTA!' | '' },
  say: [ { lang: 'en', text: 'Pip says, Aisha, jump!' }, { lang: 'es', text: '¡Salta!' } ],   // spoken in order
  funnyOops: ['p3'],                       // funny-mode players who visibly get THIS event wrong (may be empty)

  // type 'move'
  move: 'jump' | 'duck' | 'left' | 'right',   // 'dodge' setting yields left/right
  trick: false,                               // true: no "Pip says" — nobody should move; banner.top is ''

  // type 'question'
  lesson: 'numbers',
  doors: [ Door, Door, Door ],                // 2 doors at level 1, 3 doors at levels 2-3
  answer: 1                                   // index into doors
}

Door = { kind: 'count', n: 3, item: 'apple' }                       // draw n simple fruit circles
     | { kind: 'text',  text: 'B' }                                 // big letter or numeral
     | { kind: 'emoji', emoji: '🐱', label: 'cat' }                  // label already in the run language (both => 'cat · gato')
     | { kind: 'shape', shape: 'circle'|'square'|'triangle'|'star'|'heart'|'diamond', color: '#FF6B6B' }
     | { kind: 'color', color: '#2ED3A6' }
```
Rules for `build`:
- First event at t ≥ 4000. Gap between an event's `hitT` and the next event's `t` ≥ 1500 ms. Last `hitT` ≤ durationMs − 3000.
- Lead time `hitT − t`: 5500 ms level 1, 4500 level 2, 3800 level 3 (use the target's level; for `all` use the lowest level among `play` players, or 2 if none).
- Mix roughly 60% moves / 40% questions; a player with no lessons only gets moves. About half the events target `all` (moves only), the rest rotate fairly through individual players (including funny ones — Pip calls them by name).
- Trick calls (moves only): none for a level-1 target; ~15% for level 2; ~25% for level 3. For `all`, use the lowest level among play players.
- `funnyOops`: on every trick call, every funny-mode player is listed (they move anyway). On a non-trick event targeted at a funny player, list them about half the time.
- Language: one per run. Every event's `say` and `banner` (targeted or `all`) follow `settings.lang`; it is also written to `recipe.lang` and to every `recipe.players[i].lang`.
  If `settings.lang` is missing or not one of the three values (old saved settings), `build` never throws: it uses the old `all` rule on any per-player `lang` values present
  ('es' if every play player is 'es', 'both' if any is 'both', else 'en'), and 'en' (the default) when no player carries a language.
  'both' → English main + Spanish sub, two say entries; 'es' → Spanish main, no sub, top 'PIP DICE'.
  Spanish must be correct, with accents and inverted punctuation (¡Salta! ¡Agáchate! ¡A la izquierda! ¡A la derecha!).
- Avatar: a player's `avatar` is copied to `recipe.players[i].avatar` when it is one of `RunPlayContent.AVATARS`; missing or unknown → left undefined (never throws). It does not change the events.
- Lesson content by level: numbers 1–5 / 1–10 / 1–20 (mix `count` doors with n ≤ 6 and `text` numerals); letters A–F / A–M / A–Z; animals, shapes, colors, fruits: at least 8 items each with en+es names.
- Word lessons (`animals`, `fruits` — shown as "Fruits & veggies" —, `vehicles`, `places`) all make `emoji` doors from a list of rows
  `{ id, emoji, en, es, art }` in `shared/content.js` (`ANIMALS`, `FRUITS`, `VEHICLES`, `PLACE_WORDS[envId]`): adding a word is one row.
  `places` asks from `RunPlayContent.PLACE_WORDS[recipe.env]` (one set of 6–8 words per `ENVS` id; a new environment needs its own set).
  Each emoji is ONE code point that is an emoji by default (no variation selector, no joined sequence, no flag), Unicode 12 or older,
  and no two words of a list share an emoji. `art` is the Spanish definite article (`el` also before "ancla": "al ancla").
  Wrong doors must be distinct from the answer and from each other.
- Question prompts name the target: "Zayn, run to the door with 3 apples!" / "Zayn, ¡corre a la puerta con 3 manzanas!" — banner.main holds the short form (≤ 34 chars, e.g. "ZAYN: 3 APPLES!"), `say` holds the full sentence.
- `test/recipe.test.js` (plain Node, `node test/recipe.test.js`, exits non-zero on failure) checks the rules above for several seeds and player mixes.

## Renderer (Agent RENDER) — global `RunPlayRender`
All drawing on one canvas, logical size 1920×1080, scaled to fit the window (letterboxed, ink background).
Must hold a steady frame rate on a weak TV chip: no shadows/blur filters, no per-frame gradients creation in loops, no `getImageData`.

```
RunPlayRender.init(canvas)                  // sizes canvas, listens for resize
RunPlayRender.drawIdle({ parentUrl: 'http://192.168.1.5:8080/parent/', phoneConnected: false, needsTap: true })
     // home screen: logo, "On your phone, open:" + the URL in very large type, "Press OK on the remote to turn sound on" when needsTap
RunPlayRender.drawReady({ title, env, players: [Player], count: 3 | 2 | 1 | 'GO' })
RunPlayRender.drawPlay(frame)
RunPlayRender.drawResults({ title, players: [ { name, color, kind, stars, oops } ] })

frame = {
  env: 'school' | 'playground' | 'house',
  timeMs: 12345,                 // wall-clock ms for limb animation
  scroll: 87.5,                  // ever-increasing distance; drives floor stripes and side props moving toward the camera
  paused: false,
  players: [ {                   // 1..3, drawn from behind, in the lower third
    id, name, color, kind: 'kid' | 'grownup',
    x: -1..1,                    // horizontal position: -1 left lane, 0 centre, 1 right lane (floats while moving)
    pose: 'run' | 'jump' | 'duck' | 'left' | 'right' | 'oops' | 'cheer',
    poseT: 0..1,                 // progress through the pose (jump arc etc.)
    stars: 7, level: 2,
    highlight: false,            // dashed ring under the player being called
    mark: null | 'ok' | 'oops'   // small tick / "Oops!" bubble by the name tag
  } ],
  obstacle: null | { kind: 'hurdle' | 'bar' | 'block-left' | 'block-right', z: 0..1, x: null | -1..1, muted: false },
     // z: 1 = at the horizon, 0 = at the runners' feet. hurdle = low (jump), bar = high (duck),
     // block-left = something filling the left half (so runners lean right), block-right the opposite.
     // x null = spans the corridor; a number = only in that lane. muted = greyed (trick call).
  doors: null | { z: 0..1, items: [Door, Door(, Door)], reveal: null | 1 },   // reveal: index to glow as the right answer
  banner: null | { top: '', main: '', sub: '', muted: false, color: '#6C4DF6' },
  hud: { progress: 0..1, label: 'LEVEL 2', hearts: 3, heartsLost: 0 }
}
```
Per-player score pills along the bottom (name, star count, three level dots). Grown-ups look clearly older and a bit comic.
`tv/render-demo.html` cycles through every screen, env, pose, obstacle and door kind with fake frames (no server needed) so it can be checked alone.

## Game (Agent GAME) — `tv/index.html`, `tv/game.js`
- Full-window canvas, no scrollbars, cursor hidden. On load: `RunPlayRender.init`, fetch `/api/info`, open `EventSource('/api/events?role=tv')`, show idle.
- Browsers block sound until a key/click: on the first keydown/click (TV remote OK = Enter, keyCode 13) unlock audio by playing a short silent/quiet clip, then idle shows `needsTap:false`.
- On `run`: store recipe, preload audio for every `say` entry (`new Audio('/api/say?lang=..&text=..')`, `preload='auto'`), show Ready with a 3-2-1-GO countdown (about 1 s each), then play.
- Play loop with `requestAnimationFrame`, clock = accumulated un-paused time. Build a `frame` each tick:
  - `scroll` advances at a speed set by the average level; runners sit at x = −0.5/+0.5 for two players, −0.7/0/+0.7 for three, 0 for one.
  - For the active event (from `t` to `hitT + 1200`): show banner; obstacle or doors travel z 1 → 0 between `t` and `hitT`.
    Move → obstacle: jump = `hurdle`, duck = `bar`, left = `block-right` (runners lean left), right = `block-left`; x null for `all`, else the target's lane. `muted` for trick calls.
    Targeted `play` players perform the pose around `hitT` (start 350 ms before, last ~700 ms) — unless it is a trick call, when they keep running and get `mark:'ok'`.
    Players in `funnyOops` do the wrong thing: on a trick call they perform the move anyway; otherwise they do a different move or go to a wrong door, then `pose:'oops'`, `mark:'oops'`.
    Question → doors: from 1200 ms before `hitT` set `reveal` to the answer and slide targeted players' x to that door (doors sit at x −1/0/1, or −0.5/+0.5 for two doors), then back afterwards.
  - Audio: at `t` play the event's `say` clips one after another.
- Scoring: at `hitT`, each targeted player (all players for `all`) gets +1 star, except players in `funnyOops`, who get +1 oops.
  A `judge` message for a player during the active event (or within 3 s after its `hitT`) turns that player's star for the event into an oops (once per event). Each oops costs the team one heart (min 0); hearts only affect the HUD.
- `control`: pause/resume freeze the clock and audio; stop → results. End of run → results for 20 s → idle.
- Send `status` as specified. Reconnect the EventSource if it drops (the browser does this by itself; just do not break).
- Remote keys: Enter = unlock audio / replay last recipe from idle; if no recipe has ever arrived, Enter on idle after audio is unlocked starts `RunPlayRecipe.build(RunPlayRecipe.defaultSettings())` as a demo run. Key `P` or Space pauses (for laptop testing).

## Phone page (Agent PARENT) — `parent/index.html`, `parent/app.js`, `parent/app.css`
Mobile-first single page for iPhone Safari (also fine on a laptop), big tap targets, cream background, bottom tab bar: **Run · Family · Now playing**.
- State in `localStorage` (`runplay.family`, `runplay.lastSettings`); first load uses `RunPlayRecipe.defaultSettings()`.
- Top status chip: "TV connected" / "Waiting for TV…" from `presence` messages (`EventSource('/api/events?role=parent')`).
- **Family**: list of players (max 3 selectable per run, up to 6 stored). Add / edit / remove a member: name, kid or grown-up, colour swatches,
  avatar (Runner / Robot / Superhero / Fairy / Grandparent — optional; saved with the family and shown on the player's card),
  level (Easy / Medium / Hard), for grown-ups mode (Funny runner / Playing along), and lessons as add/remove chips from `RunPlayContent.LESSONS`.
- **Run**: who's playing (toggle chips, 1–3), environment cards from `RunPlayContent.ENVS`, length 1 / 2 / 3 min, language (English / Español / Both — one choice for the whole run, remembered in `runplay.lastSettings`; default Both), moves (Jump, Duck, Dodge toggles),
  a one-line-per-player summary of lessons + level, and a big **Send to TV** button → build recipe with a fresh seed → `POST /api/send {to:'tv', msg:{type:'run', recipe}}` → switch to Now playing.
  Show a clear error if the POST fails or `delivered` is 0 ("TV is not connected — open the TV page first").
- **Now playing**: title, progress bar and time from `status`, current banner text, Pause/Resume and Stop buttons,
  and one big button per player "<name> got it wrong" that sends `judge`. Show live stars/oops per player; show final results when state is `results`.

## Run recordings — "Record this run" (Agent GAME)
A run log for diagnosing a run played on the real TV. **The TV picture and sound are not captured** — the log holds
numbers and events only. A phone-camera video of the room is recorded separately (camera page) and lined up with the
log in the viewer by hand.

Messages:
- phone → tv: `run` gains a top-level `record: true|false` (not inside the recipe). The phone's Run screen has the switch
  "Record this run" (remembered in `runplay.lastSettings.record`, default off); it also applies to the 1-minute test and
  Play again. A replay started with the remote's OK reuses the last run's flag; the demo run is never recorded.
- tv → phone: `status` carries `recId` from the start of a recorded run until the next run starts, then `recSaved: true|false`
  (and `recError`) once the upload has finished. Unknown fields are ignored by the phone.
- tv → phone: `{ "type": "runinfo", "recipe": <Recipe>, "recId": "<id>" | null }` at every run start (phone-sent runs,
  replays, the demo run), and again whenever the parent count in `presence` grows while a run is ready/playing/paused,
  so a camera page opened mid-run can join.

TV side (`tv/game.js`): while recording, each frame writes five numbers into preallocated `Float32Array`s (no per-frame
allocation, no network). After the run ends (results, stop, or replaced by a new run) the log is uploaded in **one**
`POST`, about 0.6 s after the next screen is up. If the arrays fill up, later frames are counted in `frames.dropped`.

```
Log = {
  v: 1, id: 'run-20261225-231502-k3f9',        // /^[A-Za-z0-9_-]{6,64}$/, made by the TV: local time + 4 random chars
  build: 'g6', userAgent, canvas: { width, height, cssWidth, cssHeight }, window: {width,height}, screen: {width,height},
  dpr, fullscreen, fullscreenAtEnd, video: false,
  recipe: <Recipe>,                             // the full recipe, so the run can be redrawn
  recStartedAt: 1798224019090,                  // Date.now() when recording began (the `run` message arrived)
  runStartMs: 5361.6,                           // log time at run t = 0 (-1 if play was never reached)
  startedAt: 1798224024452,                     // Date.now() at run t = 0 — use this to line a phone video up
  endedBy: 'finished' | 'stopped' | 'replaced', endTMs, errorCount,
  audio: { ...same object as status.audio, at the end... },
  frames: { n, cap, dropped,
    at:   [..],   // ms since recording began ("log time"), 0.1 ms steps
    dt:   [..],   // ms since the previous frame
    draw: [..],   // ms inside the RunPlayRender.drawReady / drawPlay call
    work: [..],   // ms for the whole frame callback (game logic + drawing + overlays)
    runT: [..] }, // run clock in ms; -1 before play
  events: [ { at: <log time>, type, ... } ]     // in time order
}
```
Event types: `state {state,tMs}` · `warmStart {total}` · `warmEnd {total,ok,failed,ms,cut}` · `count {step,label}` ·
`callout {i,t,tMs,clips}` (event index, its scheduled run time, the run clock when it fired) ·
`clipArm {k:'count'|'callout',i,j,slot,src}` (src set + load() on pooled element `slot`) · `clipReady {k,i,j,slot,ms}` (canplaythrough, ms after arm) ·
`clipPlayCall {k,i,j,slot,lead,ready,armedMs}` (play() called `lead` ms before the scheduled moment; `ready:false` = had to load at play time) ·
`clipStart {k,i,j,slot,lat,late,src}` (`lat` = ms from play() to 'playing'; `late` = ms after the scheduled moment, first clip only) /
`clipEnd {k,i,j}` / `clipFail {k,i,j,error}` / `clipTimeout {k,i,j}` ·
`control {action}` (acted on) · `msg {msg:'control',action}` (received from the phone) · `judge {playerId,tMs,applied}` ·
`error {where:'frame'|'window'|'promise',message,source,line}` · `end {endedBy,tMs}`.
A call-out's voice lateness = its first `clipStart.at` − (`callout.at` − (`tMs` − `t`)), i.e. against the scheduled moment.
Since build g7 clips are pre-armed about 1.5 s ahead and play() is called early by the running latency
(`status.audio.latency`, median of the last 7 `lat` values, starts at 250, clamped 0–800), so clip events can come
BEFORE their `callout` / `count` event and lateness can be slightly negative. The log header also carries
`quality` (`RunPlayRender.quality()` or null).

Build g8 — Web Audio is the primary voice path; the `<audio>` element (ONE, one clip at a time) is only the fallback
(no AudioContext, context not running, or a clip whose decode failed — per clip). Log header: `audioPath:
'webaudio'|'element'`, `audioCtx { path, state, sampleRate, baseLatency, outputLatency (ms), buffers, decodeFails }`.
Events: `decode {src, ms, ok, dur|error}` per clip during warm-up · `warmEnd` gains `decoded`, `decodeFails` ·
`audioCtx {...}` when the countdown starts · `clipSched {k,i,j,path:'webaudio',lead,ctxNow,when,outLat,dur,src}` (start(when)
on the context clock, `lead` ms before the moment it is to be heard; `when` = `ctxNow` + lead − output latency) ·
`clipStart {k,i,j,path,heardAt,late,src}` — for Web Audio `heardAt` (log time the sound was due out of the speakers,
from the context clock) is the time to use, `at` is just the frame that noticed it; `late` = heardAt − scheduled moment ·
`clipEnd` from the source's `onended`. Voice lateness = (`heardAt` if present, else `clipStart.at`) − scheduled moment.
`status.audio` gains `path` and `ctxState`; `audio.latency` only describes the element fallback.

Server (`server.js`):
- `POST /api/recordings?id=<id>&kind=log&ext=json` — raw body streamed to `proto/recordings/<id>.json` (written to a
  temp file, then renamed). `id` must match `/^[A-Za-z0-9_-]{6,64}$/`; only `kind=log`, `ext=json`; 20 MB cap (413);
  empty body 400. Returns `{ ok, id, bytes, file }`.
- `GET /api/recordings` → `{ ok, recordings: [ { id, file, bytes, time, title, env, durationMs, frames, build, endedBy, ok } ] }`,
  newest first (`time` = `startedAt`, else `recStartedAt`, else the file time; `ok:false` = unreadable JSON).
- `GET /recordings/<id>.json` → the saved log. Nothing else is served from that folder. `recordings/` is git-ignored.

Viewer: `/parent/replay/` (desktop browser, modern JS; `?id=<id>` opens one recording). Summary tiles, a zoomable
frame-time timeline with call-out / countdown / judge / error markers, a call-out table with voice lateness, an event
list, "Replay on this computer", and "Add a video file" (a local phone video played next to the timeline with an
adjustable offset; the file never leaves the browser).
- `parent/replay/stage.html` (in an iframe) loads the scripts listed in `/tv/index.html` and then `/tv/game.js` with
  `window.RUNPLAY_NO_BOOT = true`, which makes `game.js` define `RunPlayGame` (pure functions) and stop: no EventSource,
  no key handlers, no status messages. **Anything that loads `tv/game.js` outside the TV page must set that flag first.**
- `parent/replay/stats.js` = pure helpers (`summarize`, `callouts`, time mapping), tested by `parent/replay/test/stats.test.js`;
  `parent/replay/test/make-sample.js` prints a synthetic log for trying the viewer without a TV.


## Auto mode — kids start runs with the TV remote (Agent GAME, build g12)

No phone needed. The TV's first screen is a big **Press OK to play** button with the phone QR in the corner. The first
OK still unlocks sound and asks for full screen, and then opens the picker. Mockup: `mockups/auto-mode.html`.

Screens (drawn by `RunPlayRender.drawAuto(view)`, `view.screen` = `home | who | long | next | end | nofamily`):
1. **home** — OK opens "Who's playing?".
2. **who** — `GET /api/family`; everyone with avatar and name. Left/right move (up/down too when there are two rows,
   i.e. more than 6 people), OK picks or un-picks, Down goes to "Start with N", Back goes home. At most 3 picked. A
   member with avatar `baby` shows "rides along" and **counts as one of the three** (the recipe has three lanes);
   a baby alone cannot start. `settings.playerIds` from the phone are pre-picked. No family, an empty one, a failed
   request or no answer in 5 s → **nofamily** ("Ask a grown-up to set up the family on the phone" + QR; OK tries
   again, Back goes home).
3. **long** — Quick 3 runs (1+1+1 min), Normal 5 runs (1+2+2+2+1 min, focused), Big 8 runs (1+2+2+2+2+2+1+1 min):
   about 5 / 10 / 15 minutes with loading, countdowns and breaks. OK starts; Back (or Up) returns to the picker.
4. **runs** — each recipe is built on the TV with `RunPlayRecipe.build` from the picked people (their own level,
   lessons, avatar, kind, mode), `settings.lang` (default `en`), `settings.moves`, a fresh random seed and a different
   place each run (all places the renderer and the content both know, shuffled, none twice). Started through the same
   `startRun` as a phone run: same loading bar, audio and music; no camera, no judges; recorded when
   `settings.record` is true. A "Run 2 of 5 · Candy Run" chip is passed to the renderer as `runLabel` (+ `hints`)
   on the Ready screen and in the play frame. OK pauses / resumes (auto runs only), Back stops the session.
5. **next** — after each run but the last: that run's stars, "Next: <place>" with a 10 s countdown ring and progress
   dots. The next run's clips are fetched meanwhile (plain GETs, so the Mac has them cached). OK starts at once.
   Back ends the session.
6. **end** — "Great running! Time for a drink.", total stars per player, "N runs · M minutes of moving". OK → home;
   it also goes home by itself after 3 minutes. Never restarts by itself.

Back (key 10009; Escape / Backspace on a desktop) during a run or the break goes to **end** when at least one run was
played, else home. A menu nobody touches for 3 minutes goes home.

Phone and Mac:
- A `run` or `prepare` message ends the session and takes over as before. `control stop` ends the session (home).
- `{ type: 'auto', action: 'stop' }` ends the session (home). `{ type: 'auto', action: 'key', key }` with `key` =
  `left | right | up | down | ok | back` presses a remote key in the menus / break / end screen (testing from the Mac;
  it cannot unlock sound).
- Every `status` carries `auto: { on, index, total, state }`: `index` = number of the current run from 1 (0 before the
  first), `state` = `wait | who | long | run | next | end | nofamily`. `status.state` stays one of the known values:
  `idle` in the menus, the usual run states during a run, `results` on the break and end screens.
- `?auto=0` on the TV URL (or a renderer without `drawAuto`) gives the old first screen and the old Enter behaviour.

Not built: the parent limit (longest session, rest time before auto mode may start again) — see the HOOK comment in
`autoOpen()` in `tv/game.js`. The on-screen texts are English only. Pure logic (`autoPeople`, `autoCreate`, `autoKey`,
`autoPlan`, `autoSettings`, `autoAddRun`, `autoStatus`, `autoView`) is exported; tests: `node tv/dev/auto.test.js`.
`tv/dev/auto-shots.html` walks the real page through a session and saves a PNG per screen (dev only).

### Auto mode with a pointer (build g13)

The Samsung browser keeps the remote in pointer mode: the arrows move an on-screen cursor and OK is a mouse press,
with no key codes. So every auto screen also works with presses alone:
- `RunPlayRender.autoZones(view)` → hit boxes `[{ id, i, x, y, w, h }]` in the 1920x1080 stage (`face`, `start`,
  `size`, `panel`, `all`, `back`, `pause`, `stop`; a later box wins; for a run pass `{ screen: 'run', ready }`).
  The game maps a page point to the stage with the canvas's `getBoundingClientRect()` (letterboxing included; the
  quality scale does not matter) — `RunPlayGame.toLogical`, `zoneAt`, `autoPoint`.
- A press on a face toggles it, on "Start with N" goes on, on a size card starts, on the break panel = go now,
  anywhere on the final or no-family screen = OK. `view.back` (`Home` / `Back` / `Stop`) is a top-left button on the
  picker, "How long?", the break and the no-family screen. Moving the pointer over an item gives it the focus ring
  (menus only, once a frame); `view.pointerAt` draws our own marker under the pointer.
- During an auto run only the on-screen **Pause / Play** and **Stop** buttons (`frame.runButtons`, also on the Ready
  screen as `runButtons`) react to a press. A press anywhere else does nothing.
- Listened on the document (capture): `pointerdown, mousedown, touchstart, pointerup, mouseup, touchend, click`. The
  first event of a press acts; the others of that press (within 0.3 s, or the release of a held press) and an OK key
  that arrives with it are only noted. Two presses less than 0.3 s apart count as one.
- Hints say "Point and press OK" once a pointer was seen and no arrow key was.
- `status.input = { pointer, arrows, moves, pmoves, last: [...] }`: the last 12 key / press events
  (`{ kind: 'key', code }` or `{ kind: 'click', via, also: [other event types of that press], x, y }` in stage
  coordinates, each with `screen` and `t` ms since page load) and the number of `mousemove` / `pointermove` events.
  A status follows every key or press in a menu, and pointer movement within about 2 s.

## Build g14 — door signs as sprites, clean run screen, smaller banner (Agent GAME)

- **Door signs are sprites.** `RunPlayRender.prepareDoors(questions)` takes every question's `doors` array of the run (`null` frees everything) and returns how many signs wait; `RunPlayRender.prepStep()` builds at most one per call and returns how many are left. The game calls `prepareDoors` when a run loads, `prepStep` once a frame during the loading bar and the countdown (and in quiet moments if any are left), and `prepareDoors(null)` when the run ends or stops. A sign that was not prepared is built when first drawn. Sprites are made for the current quality scale (dropped and rebuilt on resize / quality change) and freed when their question has passed. `RunPlayRender.signSprites = false` draws the old way (for comparing). Both functions are optional for a renderer.
- **Run screen (auto mode).** Only the label "Run 2 of 3 · Place". `frame.runStop` / `drawReady({runStop})` (boolean) replaces `runButtons`: a small "Stop" pill right of the label, shown only for 3 s (`POINTER_SHOW_MS`) after the pointer moved or a press, and while paused. `autoZones({screen:'run', ready, label})` returns just that `stop` zone; the game acts on it only if the pill was on screen before the press. No Pause button; the OK key still pauses.
- **Pointer.** During `ready` and `playing` (phone runs and auto runs) the canvas and body get `cursor: none` unless the pointer moved in the last 3 s; menus, the break, results and `paused` show it. A `mousemove` with unchanged coordinates does not count as a move.
- **Banner.** `BANNER_SCALE` in `tv/render.js` (0.78; 1 = size up to g13) scales the whole call-out banner. `RunPlayRender.bannerScale` > 0 overrides it at run time.

## Build g15 — everything a run draws is built before it starts (Agent GAME)

- **Rule.** No canvas is created and no sprite or background is painted once a run plays. The renderer reports every build through `RunPlayRender.onBuild(what, ms)` (`what`: `sign:<kind>:<size>`, `bg:<key>`, `canvas:warm`, `resize:<w>x<h>`); the game logs each as `{type:'build', what, ms, runT, late}` and counts those made while `playing`/`paused` in `lateBuilds` (in `status.lateBuilds` and in the run log header, with `spriteBytes`). It should always be 0.
- **Renderer.** `prepareRun(recipe, frames)` queues the door signs of every question (three sizes each, one job per size) and the given play frames (drawn once into a spare canvas: paints the environment background, warms text measuring / glyphs / shapes); `null` frees the signs. Sprites still wanted are kept between calls. `prepStep(budgetMs)` works through the queue for at most that long (at least one job) and returns how many are left. `spriteBytes()` = bytes held in sprites, cached backgrounds (up to three kept, so the next run's is painted during the break) and the spare canvas. `prepareDoors(questions)` (g14) still works. A `resize` event that changes nothing is ignored; a real one drops the sprites and queues them again. `timeParts = true` makes `drawPlay` fill `parts` `{env, doors, ob, run, hud, banner, end}` (ms).
- **Game.** `RunPlayGame.prepFrames(recipe)` gives two frames per event (answer shown; the move up close). `startRun` calls `prepareRun`; each frame of the loading bar and countdown calls `prepStep(8)`; anything left at GO is finished before the clock starts. In auto mode the next run is prepared during the break in the same way and is not prepared again at its countdown. Sprites are freed when the TV goes back to idle outside a session.
- **Log, for diagnosing hitches on a real TV.** A play frame whose draw takes more than 40 ms adds `{type:'slow', runT, draw, dt, parts, heapMB, hidden, lateBuilds}` (at most 40 a run). `{type:'resize', w, h, runT}` and `{type:'visibility', hidden, runT}` are logged when the browser sends them.
- **Dev.** `node tv/dev/prep.test.js` (zero builds after GO, real renderer on a stand-in canvas); `node tv/dev/hitch-bench.js <run-log.json> [slowdown] [quality]` replays a log's recipe in headless Chrome with the CPU slowed down through DevTools (own DevTools port) and prints the slowest frames and every build.

## Actions, body parts, opposites (Agent RECIPE)

- **Action moves.** A move event may have `move`: `clap | spin | stomp | star | freeze | tiptoe | touch`. Every such event
  carries `action: true` (the four old moves never have the field). `freeze` and `tiptoe` carry `holdMs` (2000 / 2500 /
  3000 for level 1 / 2 / 3, the level the lead time uses); `touch` carries `part`: `head | shoulders | knees | toes |
  ears | tummy`. No obstacle, never a heart; `trick`, `target`, `funnyOops`, `banner`, `say` exactly as for the old moves
  (same trick rates). The next event starts at least `holdMs + 1500` ms after a hold's `hitT`, a hold ends by
  `durationMs − 3000`, and two holds never follow each other as move events.
- **Settings.** `RunPlayContent.MOVE_SETTINGS` has a fourth group `actions` (Actions / Acciones). In `settings.moves`
  the group is **on unless the list holds `'no-actions'`** (`RunPlayContent.ACTIONS_OFF`): saved families list only the
  groups they had, so they get actions without a change. `'actions'` in the list is accepted and means nothing more.
  Jump / Duck / Dodge still need at least one (none → all three). With `'no-actions'` and neither new lesson a recipe
  is identical to one built before this section existed.
- **Mix** (`RunPlayContent.ACTIONS`, `ACTION_SHARE`): of the plain move call-outs about 17% are actions at level 1
  (clap, stomp, star, freeze only), 28% at level 2 (those + spin), 33% at level 3 (all six).
- **Lesson `body`** (Body parts / Partes del cuerpo): a lesson ticked per player whose events are `touch` MOVES for that
  player, not questions. When anybody who is called by name has it, about a quarter of the `all` call-outs are a touch
  too. Never the same part as the touch before.
- **Lesson `opposites`** (Opposites / Opuestos): a question whose doors are `{ kind: 'art', art, label }`, `art` one of
  big, small, up, down, open, closed, full, empty, happy, sad, day, night, hot, cold, fast, slow, long, short
  (`RunPlayContent.OPPOSITES`, nine pairs); `label` as for an emoji door (`big`, `grande`, `big · grande`). Doors: the
  word asked, its opposite and, at level 3 only, one word of another pair — so 2 doors at levels 1–2, 3 at level 3.
- **Baby / funny.** Unchanged rules: a rider is never called by name, so her lessons do nothing; she moves with `all`
  call-outs. A funny player is called like anybody else and is listed in `funnyOops` by the old rules.
- **Wording** (`RunPlayContent.MOVES[id]`): `one / all / solo` as before, plus optional `ban` (shorter banner forms:
  Pip SAYS "everybody stomp like a giant!", the banner reads `EVERYBODY STOMP!`) and `min` (last banner form for a long
  name). `{part}` in the `touch` forms is filled from `RunPlayContent.BODY_PARTS`.
- **Camera.** The phone camera judges only jump, duck, left, right. Any other `move` gets the verdict `notscored`
  (trick calls too): no cheer, no judge, no heart.

## Build g16 — action moves, opposites doors, themed obstacles on the TV (Agent GAME)

- **Action moves** (`clap, spin, stomp, star, freeze, tiptoe, touch`; `RunPlayGame.ACTION_TIMING`, `moveClass(ev)` →
  `'obstacle' | 'action' | 'cue'`). No obstacle: `frame.obstacle` is `null` and `frame.cue = { kind, part, z, x, muted,
  color }` is the sign over the track (z 1 → 0 from `t` to `hitT`, `x` = the target's lane or `null` for everybody;
  the renderer lets it sweep on overhead for a moment after `hitT`). The pose starts 100–250 ms before `hitT`:
  `player.pose` = the move id, `poseT` 0..1 over the action (clap 1650 ms, spin 1300, stomp 1700, star 1600, touch
  1800, freeze / tiptoe `holdMs`, default 2500), `player.part` for touch. The event stays the active one (banner up)
  until the pose ends, but never past the next event's `t`.
- **Scoring.** At `hitT` every called player gets the star; `funnyOops` and the camera's `judge` are ignored for these
  events (never an oops, never a heart). `trick: true`: grey sign, nobody moves, the star for waiting as with any
  trick call. The pram (a rider) joins every action with a bounce and a wiggle and is never scored.
- **Freeze** stops the world: `frame.scroll` does not advance while an everybody-freeze is held
  (`RunPlayGame.frozenMs`); a freeze for one player leaves the world moving. **Tiptoe** ducks the music for its hold
  (`isTiptoeNow`). **Stomp** shakes the stage by at most 6 px vertically (world only: HUD, banner and labels stay).
- **Opposites.** Doors `{ kind: 'art', art, label }` are drawn by `RunPlayRender.ARTS[art](g, x, y, r)` over the label
  (laid out like an emoji door, both-language labels on two lines) and cached as sign sprites.
- **Unknown things never throw.** A move id that is neither old nor an action gets the plain star sign
  (`cue.kind: 'plain'`), a cheer at `hitT` and the star; an unknown `part` counts as head; an unknown `art` or door
  kind shows its label alone. `RunPlayGame.unknownThings(recipe)` names each once (`move:x`, `part:x`, `art:x`,
  `door:x`) and the run log gets one `{type:'unknown', what}` per name at the start of the run.
- **Themed obstacles.** A place may have `drawObstacle(g, ob, players, h)` → `true` when it drew (anything else: the
  shared hurdle / bar / blocks are drawn). `ob = { kind, z, muted, lane, cx, half, side, xs, n }`; see
  `tv/envs/README.md`. `h` gained `HURDLE_H`, `mute(colour)`, `arrowSign(g, x, y, side)`, `line()`. The eight plug-in
  places (spooky, sea, jungle, space, snow, castle, pirate, candy) get theirs from `OB_THEMES` in `tv/render.js` when
  they register without one; school, playground and house keep the shared obstacles. A `drawObstacle` that throws is
  switched off (`envError`). `RunPlayRender.themedObstacles = false` turns them all off.
- **Prebuild.** `prepFrames` gives a third frame for an action (the pose); `prepareRun` also makes sprites for the
  action signs the frames show. Art signs, action signs and themed obstacles (drawn as vectors, nothing cached) keep
  `lateBuilds` at 0.
- **Dev.** `tv/dev/actions.html` draws every action, art pair and themed obstacle as sheets of nine frames.
