/* Agent GAME's test stand-in for tv/render.js. NOT loaded by tv/index.html.
 * Used only by tv/dev/stub.html. Draws plain text and records the last call of each kind.
 */
(function () {
  'use strict';
  var ctx = null;
  var canvas = null;
  var log = { init: 0, idle: 0, ready: 0, play: 0, results: 0, last: null, lastKind: '', lastPlay: null };

  function clear(title) {
    if (!ctx) { return; }
    ctx.fillStyle = '#1F2140';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#FFF8EC';
    ctx.font = 'bold 48px Arial, sans-serif';
    ctx.fillText(title, 40, 70);
    ctx.font = '28px Arial, sans-serif';
  }
  function line(text, n) { if (ctx) { ctx.fillText(text, 40, 130 + n * 40); } }
  function note(kind, arg) { log[kind]++; log.last = arg; log.lastKind = kind; }

  var RunPlayRender = {
    _log: log,
    init: function (c) {
      canvas = c; canvas.width = 1920; canvas.height = 1080;
      ctx = canvas.getContext('2d'); log.init++;
    },
    drawIdle: function (o) {
      note('idle', o); clear('IDLE (stub)');
      line(o.parentUrl, 0); line('phone: ' + o.phoneConnected + '   needsTap: ' + o.needsTap, 1);
    },
    drawReady: function (o) {
      note('ready', o); clear('READY (stub) ' + o.title);
      line('count: ' + o.count, 0);
    },
    drawPlay: function (f) {
      note('play', f); log.lastPlay = f; clear('PLAY (stub)' + (f.paused ? ' - PAUSED' : ''));
      line('progress ' + f.hud.progress.toFixed(3) + '  ' + f.hud.label + '  hearts lost ' + f.hud.heartsLost + '  scroll ' + f.scroll.toFixed(1), 0);
      line('banner: ' + (f.banner ? f.banner.top + ' | ' + f.banner.main + ' | ' + f.banner.sub + (f.banner.muted ? ' (muted)' : '') : '-'), 1);
      line('obstacle: ' + (f.obstacle ? f.obstacle.kind + ' z=' + f.obstacle.z.toFixed(2) + ' x=' + f.obstacle.x : '-'), 2);
      line('doors: ' + (f.doors ? f.doors.items.length + ' z=' + f.doors.z.toFixed(2) + ' reveal=' + f.doors.reveal : '-'), 3);
      for (var i = 0; i < f.players.length; i++) {
        var p = f.players[i];
        line(p.name + '  x=' + p.x.toFixed(2) + '  ' + p.pose + ' ' + p.poseT.toFixed(2) + '  stars=' + p.stars +
          (p.highlight ? '  [called]' : '') + (p.mark ? '  mark=' + p.mark : ''), 5 + i);
      }
    },
    drawResults: function (o) {
      note('results', o); clear('RESULTS (stub) ' + o.title);
      for (var i = 0; i < o.players.length; i++) {
        line(o.players[i].name + '  stars=' + o.players[i].stars + '  oops=' + o.players[i].oops, i);
      }
    }
  };

  if (typeof module !== 'undefined') { module.exports = RunPlayRender; }
  else { window.RunPlayRender = RunPlayRender; }
})();
