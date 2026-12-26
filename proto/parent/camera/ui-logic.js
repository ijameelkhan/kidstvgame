/* RunPlay camera page: small decisions for the "opened from the remote" screen, kept free of the DOM so
   node can test them (test/ui.test.js). Browser global: RunPlayCameraUi. */
(function (root) {
  'use strict';
  var GUIDE_KEY = 'runplay.camera.guideSeen';
  var GUIDE_CARDS = [
    { pic: '\uD83D\uDCF1', title: 'Prop your phone up', text: 'Put it where it can see everyone, from head to knees.' },
    { pic: '\uD83D\uDC46', title: 'Tap each player', text: 'So Pip knows who is who.' },
    { pic: '\uD83D\uDFE2', title: 'Press GO', text: 'The run starts on the TV.' }
  ];

  // The one-time guide: shown until it has been finished once, or when asked for again from the options.
  function guideNeeded(storedValue, askedAgain) { return !!askedAgain || storedValue !== '1'; }

  // "Turn your phone sideways": only on a handheld held upright. A narrow desktop window never gets it.
  function rotateNeeded(width, height, handheld) { return !!handheld && height > width; }

  // Index of the first camera player nobody has tagged yet, or -1.
  function nextUntagged(tagged) {
    for (var i = 0; i < tagged.length; i++) { if (!tagged[i]) { return i; } }
    return -1;
  }
  // Who the next tap on a person will tag: the chip the parent chose, else the first untagged player. -1 = nobody.
  function tapTarget(tagged, selected) {
    if (selected !== null && selected !== undefined && selected >= 0 && selected < tagged.length && !tagged[selected]) { return selected; }
    return nextUntagged(tagged);
  }

  function say(text, kind) { return { text: text, kind: kind || 'info' }; }
  // Warnings shared by set-up and the run. closeName / outName: a tagged player too close, or partly outside the visible picture.
  function warning(s) {
    if (s.closeName) { return say(s.closeName + ', step back a little', 'warn'); }
    if (s.tooClose) { return say('Step back a little', 'warn'); }
    if (s.outName) { return say(s.outName + ', move into view', 'warn'); }
    return null;
  }

  // The single line of text allowed on the set-up screen. text '' = show nothing.
  //   s: { error, noRun, sending, cameraOn, modelReady, peopleSeen, tooClose, closeName, outName, names[], tagged[], unsure[], selected }
  function setupHint(s) {
    if (s.error) { return say(String(s.error), 'bad'); }
    if (s.noRun) { return say('No run is waiting. Go back to the remote.'); }
    if (s.sending) { return say('Starting…'); }
    if (s.countdown > 0) { return say('Starting in ' + s.countdown + ' · tap to stop'); }
    if (!s.cameraOn) { return say('Tap here to allow the camera', 'warn'); }
    if (!s.modelReady) { return say('Getting ready…'); }
    if (s.note) { return say(String(s.note), 'warn'); }             // e.g. a tap that landed on nobody the camera can follow
    if (!s.peopleSeen) { return say('Can’t see anyone'); }
    var w = warning(s);
    if (w) { return w; }
    var i;
    for (i = 0; i < s.names.length; i++) { if (s.unsure && s.unsure[i]) { return say('Tap ' + s.names[i] + ' to confirm', 'warn'); } }
    i = tapTarget(s.tagged || [], s.selected);
    // everybody the camera can see already has a name: there is nobody left to tap
    var nobodyToTap = i !== -1 && s.names[i] && s.freePeople === 0;
    if (i !== -1 && s.names[i] && !nobodyToTap) { return say('Tap ' + s.names[i]); }
    // tagged, but their standing pose is not known yet (or they have moved): it takes about a second of standing still
    if (s.stillName) { return say(s.stillName + ', stand still for a second…'); }
    // the shoulders are the wrong way round for a camera in front: it is probably looking at their back,
    // and then left and right would be scored the wrong way round
    if (s.behindName) { return say('Is the camera behind ' + s.behindName + '? Set it in ⋯', 'warn'); }
    if (nobodyToTap) { return say('Can’t see ' + s.names[i] + ' yet — step into view'); }
    return say('');
  }

  function clock(ms) {
    var sec = Math.max(0, Math.ceil((ms || 0) / 1000));
    return Math.floor(sec / 60) + ':' + (sec % 60 < 10 ? '0' : '') + (sec % 60);
  }
  // The line while a run is on. s: { error, state, leftMs, move ('JUMP' ...) , unsureName, tooClose, closeName, outName }
  function runHint(s) {
    if (s.error) { return say(String(s.error), 'bad'); }
    if (s.unsureName) { return say('Tap ' + s.unsureName + ' to confirm', 'warn'); }
    if (s.state === 'starting') { return say('Starting…'); }
    if (s.state === 'ready') { return say('Get ready…'); }
    var w = warning(s);
    if (w) { return w; }
    if (s.state === 'paused') { return say('Paused · ' + clock(s.leftMs) + ' left'); }
    if (s.lostName) { return say('Can’t see ' + s.lostName, 'warn'); }
    if (s.stillName && !s.move) { return say(s.stillName + ', stand still for a second…'); }
    return say(clock(s.leftMs) + ' left' + (s.move ? ' · ' + s.move + '!' : ''));
  }

  // Which part of a video shows when it is scaled to cover a box (object-fit: cover), as fractions of the video.
  function coverWindow(videoW, videoH, boxW, boxH) {
    if (!(videoW > 0 && videoH > 0 && boxW > 0 && boxH > 0)) { return { x0: 0, y0: 0, x1: 1, y1: 1 }; }
    var scale = Math.max(boxW / videoW, boxH / videoH);
    var seenW = boxW / (videoW * scale), seenH = boxH / (videoH * scale);
    return { x0: (1 - seenW) / 2, y0: (1 - seenH) / 2, x1: (1 + seenW) / 2, y1: (1 + seenH) / 2 };
  }
  // Is a player's head or hips outside the part of the picture the parent can see?
  //   p: { headX, headY, hipY (null when hips are not seen) } in fractions of the raw video; win from coverWindow.
  //   -> 'close' (cut off above or below: step back), 'side' (off to one side: move into view) or ''.
  function outOfView(p, win) {
    if (p.headY !== null && p.headY !== undefined && p.headY < win.y0) { return 'close'; }
    if (p.hipY !== null && p.hipY !== undefined && p.hipY > win.y1) { return 'close'; }
    if (p.headX !== null && p.headX !== undefined && (p.headX < win.x0 || p.headX > win.x1)) { return 'side'; }
    return '';
  }

  // "5 jumps · 3 ducks" from the camera's verdicts for one player (trick calls are not counted).
  function realMoves(results, playerId) {
    var n = { jump: 0, duck: 0, dodge: 0 };
    (results || []).forEach(function (r) {
      if (r.playerId !== playerId || r.outcome !== 'done' || r.trick) { return; }
      if (r.expected === 'jump') { n.jump++; } else if (r.expected === 'duck') { n.duck++; }
      else if (r.expected === 'left' || r.expected === 'right') { n.dodge++; }     // clap, freeze, touch and so on: never counted
    });
    var bits = [];
    if (n.jump) { bits.push(n.jump + ' real jump' + (n.jump === 1 ? '' : 's')); }
    if (n.duck) { bits.push(n.duck + ' duck' + (n.duck === 1 ? '' : 's')); }
    if (n.dodge) { bits.push(n.dodge + ' dodge' + (n.dodge === 1 ? '' : 's')); }
    return bits.join(' · ');
  }


  // ---------- a phone whose screen will not turn (Portrait Orientation Lock) ----------
  // The browser's viewport stays upright, so the page turns its own "stage" (everything: picture, tags, buttons)
  // by 90 degrees with CSS. Three spaces, all in CSS pixels or fractions:
  //   screen  - the viewport as the browser sees it (vw x vh, origin top-left)
  //   stage   - the landscape layout the parent reads (vh x vw when turned)
  //   picture - the camera picture with people upright, in 0..1 (what the detector, tags and costumes use)
  //   frame   - the camera frame as delivered, in 0..1
  // turn 0: no turning (landscape viewport, or a desktop). turn 90: CSS rotate(90deg), for a phone turned
  // anticlockwise (its top on the LEFT, its bottom / Home end on the right). turn 270: the other way.
  function stageTurn(vw, vh, handheld, flipped) { return (handheld && vh > vw) ? (flipped ? 270 : 90) : 0; }
  function stageSize(vw, vh, turn) { return turn ? { w: vh, h: vw } : { w: vw, h: vh }; }
  function screenToStage(px, py, vw, vh, turn) {
    if (turn === 90) { return { x: py, y: vw - px }; }
    if (turn === 270) { return { x: vh - py, y: px }; }
    return { x: px, y: py };
  }
  function stageToScreen(sx, sy, vw, vh, turn) {
    if (turn === 90) { return { x: vw - sy, y: sx }; }
    if (turn === 270) { return { x: sy, y: vh - sx }; }
    return { x: sx, y: sy };
  }
  // A box measured on the screen (getBoundingClientRect) -> the same box in stage pixels.
  function stageRect(r, vw, vh, turn) {
    var a = screenToStage(r.left, r.top, vw, vh, turn), b = screenToStage(r.right, r.bottom, vw, vh, turn);
    var left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
    return { left: left, top: top, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  }
  // The safe-area inset on each side of the STAGE, from the screen's insets { top, right, bottom, left }.
  function stageInsets(i, turn) {
    if (turn === 90) { return { top: i.right, right: i.bottom, bottom: i.left, left: i.top }; }
    if (turn === 270) { return { top: i.left, right: i.top, bottom: i.right, left: i.bottom }; }
    return { top: i.top, right: i.right, bottom: i.bottom, left: i.left };
  }
  // With the screen locked upright the phone keeps delivering an upright-for-the-screen (tall) frame even when it is
  // held sideways, so the world lies on its side in the frame: the frame must be turned back by the stage's turn.
  // A wide frame on a turned stage is taken to be upright already (see README: only a real iPhone can confirm).
  function frameTurn(turn, frameW, frameH) { return (turn && frameH > frameW) ? turn : 0; }
  function pictureSize(frameW, frameH, ft) { return ft ? { w: frameH, h: frameW } : { w: frameW, h: frameH }; }
  function frameToPicture(fx, fy, ft) {
    if (ft === 90) { return { x: fy, y: 1 - fx }; }
    if (ft === 270) { return { x: 1 - fy, y: fx }; }
    return { x: fx, y: fy };
  }
  function pictureToFrame(ux, uy, ft) {
    if (ft === 90) { return { x: 1 - uy, y: ux }; }
    if (ft === 270) { return { x: uy, y: 1 - ux }; }
    return { x: ux, y: uy };
  }
  // Canvas transform [a, b, c, d, e, f] that draws a frameW x frameH frame into the upright picture canvas.
  function frameMatrix(frameW, frameH, ft) {
    if (ft === 90) { return [0, -1, 1, 0, 0, frameW]; }
    if (ft === 270) { return [0, 1, -1, 0, frameH, 0]; }
    return [1, 0, 0, 1, 0, 0];
  }
  // CSS rotation of the <video> inside the stage so the same picture shows (the mirror, if any, is applied after it).
  function videoRotation(ft) { return ft === 90 ? -90 : (ft === 270 ? 90 : 0); }
  // A tap on the screen -> { x, y } in overlay CSS pixels (stage space, relative to the overlay's box) and
  // { px, py } in picture fractions (un-mirrored), { fx, fy } in frame fractions.
  //   box: the overlay's getBoundingClientRect(); mirrored: the preview is shown mirrored.
  function tapToPicture(clientX, clientY, vw, vh, turn, box, mirrored, ft) {
    var r = stageRect(box, vw, vh, turn), s = screenToStage(clientX, clientY, vw, vh, turn);
    var x = s.x - r.left, y = s.y - r.top;
    var px = r.width > 0 ? x / r.width : 0, py = r.height > 0 ? y / r.height : 0;
    if (mirrored) { px = 1 - px; }
    var f = pictureToFrame(px, py, ft || 0);
    return { x: x, y: y, px: px, py: py, fx: f.x, fy: f.y };
  }
  // Which person a tap means: boxes are { left, top, right, bottom }; every box is grown by pad; of the boxes
  // that then hold the point the one whose centre is nearest wins. -1 when the tap is on nobody.
  function pickPerson(x, y, boxes, pad) {
    var best = -1, bestD = Infinity, i, b, cx, cy, d;
    pad = pad || 0;
    for (i = 0; i < boxes.length; i++) {
      b = boxes[i];
      if (x < b.left - pad || x > b.right + pad || y < b.top - pad || y > b.bottom + pad) { continue; }
      cx = (b.left + b.right) / 2; cy = (b.top + b.bottom) / 2;
      d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  // Which way round a sideways phone is, from the tilt sensor where the browser gives it without asking
  // (gamma is negative with the right edge up = turned anticlockwise). 0 = cannot tell.
  function turnFromGamma(gamma) {
    if (typeof gamma !== 'number' || isNaN(gamma)) { return 0; }
    if (gamma <= -50) { return 90; }
    if (gamma >= 50) { return 270; }
    return 0;
  }
  // The small button under GO once some players have been waited for long enough: "Start with 1".
  var START_WITH_AFTER_MS = 8000;
  function startWithLabel(tagged, total, waitedMs) {
    return (tagged > 0 && tagged < total && waitedMs >= START_WITH_AFTER_MS) ? 'Start with ' + tagged : '';
  }

  // A person's box in the picture (fractions, un-mirrored) -> the same box on the overlay in CSS pixels, mirrored like the
  // preview and never smaller than a fingertip. The inverse of tapToPicture's x/y.
  function boxOnOverlay(box, W, H, mirrored, minPx) {
    var left = (mirrored ? 1 - box.x1 : box.x0) * W, right = (mirrored ? 1 - box.x0 : box.x1) * W;
    var top = box.y0 * H, bottom = box.y1 * H, c;
    minPx = minPx || 0;
    if (right - left < minPx) { c = (left + right) / 2; left = c - minPx / 2; right = c + minPx / 2; }
    if (bottom - top < minPx) { c = (top + bottom) / 2; top = c - minPx / 2; bottom = c + minPx / 2; }
    return { left: left, top: top, right: right, bottom: bottom };
  }
  // One line for ⋯ → Advanced, so a parent can read out what the camera thinks is going on.
  //   s: { players: [{ name, state, moved }], lastMove, lastMoveAgoMs, scoring ('' or why not), windowOpen, windowMove, fps }
  function debugLine(s) {
    var bits = [];
    (s.players || []).forEach(function (p) {
      var word = p.state === 'ok' ? (p.moved ? 'moved, finding them again' : 'calibrated ✓') : (p.state === 'calibrating' ? 'stand still…' :
        (p.state === 'lost' ? 'not in view' : (p.state === 'unsure' ? 'unsure, tap to confirm' : 'not tagged')));
      bits.push(((s.players.length > 1 && p.name) ? p.name + ' ' : '') + word);
    });
    bits.push(s.lastMove ? 'last move seen: ' + s.lastMove + ' ' + Math.max(0, Math.round((s.lastMoveAgoMs || 0) / 1000)) + ' s ago' : 'no move seen yet');
    bits.push(s.scoring ? 'not scoring: ' + s.scoring : (s.windowOpen ? 'window open' + (s.windowMove ? ' (' + s.windowMove + ')' : '') : 'window closed'));
    if (s.fps !== undefined) { bits.push(Math.round(s.fps) + ' fps'); }
    return bits.join(' · ');
  }

  // Where the camera is, to start with: a parent holding the phone films the children from behind (back camera);
  // a phone propped up with its screen towards the players (selfie camera) is in front of them. A choice made by
  // hand for that camera wins. (This is only the starting guess: each player's shoulders decide left and right.)
  function defaultView(cameraFacing, chosen) {
    if (chosen === 'front' || chosen === 'back' || chosen === 'side') { return chosen; }
    return cameraFacing === 'environment' ? 'back' : 'front';
  }
  // The small word on a player's chip during the run.
  function chipNote(p) {
    if (!p) { return ''; }
    if (p.sitting) { return 'sitting out'; }
    return '';
  }

  // Avatar ids from shared/content.js -> the icon on chips and name tags (the same icons the remote shows).
  var AVATAR_ICONS = { kid: '\uD83C\uDFC3', robot: '\uD83E\uDD16', hero: '\uD83E\uDDB8', fairy: '\uD83E\uDDDA', grandparent: '\uD83D\uDC74',
    giant: '\uD83E\uDDD4', princess: '\uD83D\uDC78', prince: '\uD83E\uDD34', doll: '\uD83C\uDF8E', bear: '\uD83D\uDC3B', baby: '\uD83D\uDC76' };
  // The avatar a player shows: the picked one when this page knows it, else the default for a kid or a grown-up.
  // An id this page has never heard of (a newer remote) never breaks anything: it gets the default look.
  function avatarId(player) {
    var id = player && typeof player.avatar === 'string' ? player.avatar : '';
    if (Object.prototype.hasOwnProperty.call(AVATAR_ICONS, id)) { return id; }
    return player && player.kind === 'grownup' ? 'grandparent' : 'kid';
  }
  function avatarIcon(player) { return AVATAR_ICONS[avatarId(player)]; }

  // The TV's count of moves the camera really saw, for the results card.
  function cheersText(n) { n = Math.max(0, Math.round(Number(n) || 0)); return n === 0 ? 'no moves seen' : n + (n === 1 ? ' real move' : ' real moves'); }

  var api = { cheersText: cheersText, defaultView: defaultView, chipNote: chipNote, AVATAR_ICONS: AVATAR_ICONS, avatarId: avatarId, avatarIcon: avatarIcon, boxOnOverlay: boxOnOverlay, debugLine: debugLine, stageTurn: stageTurn, stageSize: stageSize, screenToStage: screenToStage, stageToScreen: stageToScreen, stageRect: stageRect,
    stageInsets: stageInsets, frameTurn: frameTurn, pictureSize: pictureSize, frameToPicture: frameToPicture, pictureToFrame: pictureToFrame,
    frameMatrix: frameMatrix, videoRotation: videoRotation, tapToPicture: tapToPicture, pickPerson: pickPerson, turnFromGamma: turnFromGamma,
    startWithLabel: startWithLabel, START_WITH_AFTER_MS: START_WITH_AFTER_MS,
    GUIDE_KEY: GUIDE_KEY, GUIDE_CARDS: GUIDE_CARDS, guideNeeded: guideNeeded, rotateNeeded: rotateNeeded, nextUntagged: nextUntagged,
    tapTarget: tapTarget, setupHint: setupHint, runHint: runHint, clock: clock, coverWindow: coverWindow, outOfView: outOfView, realMoves: realMoves };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.RunPlayCameraUi = api; }
}(typeof window !== 'undefined' ? window : this));
