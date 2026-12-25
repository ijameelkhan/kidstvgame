/* Play a camera details file (proto/recordings/<recId>-camera.json) through the detector and the scorer again.

     node proto/parent/camera/test/replay.js <file> [front|back|side] [mirrored]

   Prints, per call-out, what the phone decided in the real run and what today's detector decides from the same
   landmarks. Needs a file with a "trace" (written since 26 Dec; older files only have summaries and cannot be replayed).
   The optional view and "mirrored" replay the same run as if the camera position or mirroring had been set differently. */
'use strict';
var fs = require('fs');
var D = require('../detect.js');

function table(details, options) {
  var out = D.replay(details, options);
  if (!out) { return null; }
  var rows = [];
  (details.callouts || []).forEach(function (c) {
    Object.keys(c.players || {}).forEach(function (id) {
      var was = c.players[id].verdict, now = out.verdicts.filter(function (v) { return v.eventIndex === c.index && v.playerId === id; })[0];
      rows.push({ index: c.index, call: (c.trick ? 'trick ' : '') + c.move, playerId: id, then: was ? was.result + ' (' + was.reason + ')' : '-', now: now ? now.outcome + ' (' + now.note + ')' : '-' });
    });
  });
  return { rows: rows, replay: out };
}
module.exports = { table: table };

if (require.main === module) {
  var file = process.argv[2];
  if (!file) { console.log('usage: node replay.js <recId-camera.json> [front|back|side] [mirrored]'); process.exit(2); }
  var details = JSON.parse(fs.readFileSync(file, 'utf8'));
  var res = table(details, { view: /^(front|back|side)$/.test(process.argv[3] || '') ? process.argv[3] : undefined, mirroredInput: process.argv.indexOf('mirrored') !== -1 });
  if (!res) { console.log('This file has no trace (it was written before traces were added), so it cannot be replayed.'); process.exit(1); }
  console.log(res.replay.frames + ' frames replayed; calibrated at ' + res.replay.calibratedAt + ' ms');
  res.rows.forEach(function (r) { console.log('#' + r.index + ' ' + r.call + ' [' + r.playerId + ']  in the run: ' + r.then + '   now: ' + r.now); });
  console.log('moves seen: ' + res.replay.detections.map(function (d) { return d.move + '@' + (d.runMs === null ? 'before' : d.runMs); }).join(' '));
  console.log('tracker: ' + res.replay.events.map(function (e) { return e.type + (e.reason ? ' (' + e.reason + ')' : '') + '@' + (e.runMs === null ? 'before' : e.runMs); }).join(', '));
}
