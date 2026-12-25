// Writes phone-qr.html: big QR codes for the phone addresses, to scan from the Mac's screen.
// Usage: node make-qr.js      (re-run if the Mac's Wi-Fi address changes)
const fs = require('fs'), os = require('os'), path = require('path');
const QR = require('./shared/qr.js');
const qr = QR.matrix ? QR : QR.RunPlayQR;
function ip() {
  const n = os.networkInterfaces();
  for (const k of Object.keys(n)) for (const a of n[k]) if (a.family === 'IPv4' && !a.internal) return a.address;
  return '127.0.0.1';
}
function svg(text) {
  const m = qr.matrix(text), n = m.length, q = 4, s = n + q * 2;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) d += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges"><rect width="' + s + '" height="' + s + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}
const host = ip();
const name = os.hostname().replace(/\.local$/, '') + '.local';   // covered by the home certificate; survives an address change
const cards = [
  ['1', 'Set up this phone', 'Once per phone, about two minutes. Do this first.', 'http://' + host + ':8080/parent/setup/'],
  ['2', 'Open RunPlay', 'After setup. Then Share → Add to Home Screen.', 'https://' + name + '/parent/']
];
const html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>RunPlay — scan with your phone</title><style>' +
  'body{margin:0;padding:28px;background:#F4F1EA;color:#1E1B2E;font:18px/1.4 -apple-system,"Helvetica Neue",Arial,sans-serif;text-align:center}' +
  'h1{margin:0 0 4px;font-size:30px}p.s{margin:0 0 22px;color:#4A4660}.row{display:flex;gap:28px;justify-content:center;flex-wrap:wrap}' +
  '.c{background:#fff;border-radius:22px;padding:22px;width:420px}.c svg{width:360px;height:360px;display:block;margin:10px auto}' +
  '.n{display:inline-block;width:34px;height:34px;line-height:34px;border-radius:50%;background:#6C4DF6;color:#fff;font-weight:700;margin-right:8px}' +
  'h2{display:inline;font-size:22px}.u{font:15px ui-monospace,Menlo,monospace;color:#4A4660;word-break:break-all}.d{color:#4A4660;font-size:15px;margin:6px 0 0}' +
  '</style></head><body><h1>Scan with the iPhone camera</h1><p class="s">The phone must be on the same Wi-Fi as this Mac.</p><div class="row">' +
  cards.map(c => '<div class="c"><span class="n">' + c[0] + '</span><h2>' + c[1] + '</h2><p class="d">' + c[2] + '</p>' + svg(c[3]) + '<div class="u">' + c[3] + '</div></div>').join('') +
  '</div><p class="s" style="margin-top:22px">TV address, to type once in the TV\'s Internet app: <b>http://' + host + ':8080/tv/</b></p></body></html>';
fs.writeFileSync(path.join(__dirname, 'phone-qr.html'), html);
console.log('wrote phone-qr.html for ' + host);
