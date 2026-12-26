/* Dev only: node tv/dev/hitch-bench.js <run-log.json> [cpu-slowdown=8] [quality=0.667] [extra query]
   Starts the helper server (tools/run-video-server.js) on 8095 and a headless Chrome, slows its CPU down
   through DevTools (Emulation.setCPUThrottlingRate) to imitate a TV, plays the log's recipe in
   tv/dev/hitch-bench.html and prints the result. Stops both when done. */
'use strict';
var cp = require('child_process'), path = require('path'), fs = require('fs'), os = require('os');
var logFile = process.argv[2], rate = Number(process.argv[3] || 8), q = process.argv[4] || '0.667', extra = process.argv[5] || '';
var PORT = 8095, DBG = 0;      // DevTools port: Chrome picks a free one (never a fixed port: another Chrome may own it)
var outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runplay-hitch-'));
var proto = path.join(__dirname, '..', '..');
var server = cp.spawn(process.execPath, [path.join(proto, 'tools', 'run-video-server.js'), logFile, outDir, String(PORT)], { stdio: 'ignore' });
var chrome = cp.spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--no-first-run',
  '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding', '--user-data-dir=' + path.join(outDir, 'profile'), '--window-size=1920,1080',
  '--force-device-scale-factor=1', '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
function stop(code) { try { chrome.kill(); } catch (e) { /* gone */ } try { server.kill(); } catch (e2) { /* gone */ } process.exit(code); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
(async function () {
  var target = null;
  for (var i = 0; i < 40 && !target; i++) {
    await sleep(500);
    try {
      DBG = Number(fs.readFileSync(path.join(outDir, 'profile', 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!DBG) { continue; }
      var list = await (await fetch('http://127.0.0.1:' + DBG + '/json')).json();
      target = list.filter(function (t) { return t.type === 'page'; })[0];
    } catch (e) { /* not up yet */ }
  }
  if (!target) { console.error('no Chrome'); stop(1); }
  var ws = new WebSocket(target.webSocketDebuggerUrl), id = 0, waiting = {};
  ws.onmessage = function (m) { var d = JSON.parse(m.data); if (d.id && waiting[d.id]) { waiting[d.id](d); delete waiting[d.id]; } };
  await new Promise(function (r) { ws.onopen = r; });
  function send(method, params) { return new Promise(function (r) { var n = ++id; waiting[n] = r; ws.send(JSON.stringify({ id: n, method: method, params: params || {} })); }); }
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/tv/dev/hitch-bench.html?q=' + q + extra });
  await sleep(1500);                              // scripts load at full speed
  await send('Emulation.setCPUThrottlingRate', { rate: rate });
  await send('Runtime.evaluate', { expression: 'window.BENCH_GO = true' });
  var doneFile = path.join(outDir, 'done.json');
  for (var k = 0; k < 900 && !fs.existsSync(doneFile); k++) { await sleep(500); }
  if (!fs.existsSync(doneFile)) { console.error('timed out'); stop(1); }
  await sleep(300);
  var d = JSON.parse(fs.readFileSync(doneFile, 'utf8'));
  d.cpuSlowdown = rate;
  console.log(JSON.stringify(d, null, 1));
  stop(d.ok ? 0 : 1);
})();
