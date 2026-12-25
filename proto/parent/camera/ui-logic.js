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
    if (!s.cameraOn) { return say('Tap here to allow the camera', 'warn'); }
    if (!s.modelReady) { return say('Getting ready…'); }
    if (!s.peopleSeen) { return say('Can’t see anyone'); }
    var w = warning(s);
    if (w) { return w; }
    var i;
    for (i = 0; i < s.names.length; i++) { if (s.unsure && s.unsure[i]) { return say('Tap ' + s.names[i] + ' to confirm', 'warn'); } }
    i = tapTarget(s.tagged || [], s.selected);
    if (i !== -1 && s.names[i]) { return say('Tap ' + s.names[i]); }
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
      if (r.expected === 'jump') { n.jump++; } else if (r.expected === 'duck') { n.duck++; } else { n.dodge++; }
    });
    var bits = [];
    if (n.jump) { bits.push(n.jump + ' real jump' + (n.jump === 1 ? '' : 's')); }
    if (n.duck) { bits.push(n.duck + ' duck' + (n.duck === 1 ? '' : 's')); }
    if (n.dodge) { bits.push(n.dodge + ' dodge' + (n.dodge === 1 ? '' : 's')); }
    return bits.join(' · ');
  }

  var api = { GUIDE_KEY: GUIDE_KEY, GUIDE_CARDS: GUIDE_CARDS, guideNeeded: guideNeeded, rotateNeeded: rotateNeeded, nextUntagged: nextUntagged,
    tapTarget: tapTarget, setupHint: setupHint, runHint: runHint, clock: clock, coverWindow: coverWindow, outOfView: outOfView, realMoves: realMoves };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.RunPlayCameraUi = api; }
}(typeof window !== 'undefined' ? window : this));
