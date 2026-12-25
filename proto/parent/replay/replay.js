/* RunPlay replay viewer (desktop browser). Reads run logs saved by the TV; see CONTRACT.md "Run recordings". */
(function () {
  'use strict';
  const S = window.RunPlayReplayStats;
  const $ = (id) => document.getElementById(id);
  const C = { purple: '#6C4DF6', yellow: '#FFC93C', coral: '#FF6B6B', mint: '#2ED3A6', sky: '#4FB7FF', ink: '#1F2140', line: '#E7DFCF', muted: '#6B6D86', barOk: '#8E90B5', barWarn: '#E0A800' };
  const STATE_FILL = { ready: '#E7DFCF', playing: '#BFEFE2', paused: '#FFE49A', results: '#C9E8FF', idle: '#EEE' };
  const LATE_FILL = { good: C.mint, warn: C.yellow, bad: C.coral, failed: C.coral, silent: C.line };

  const st = {
    list: [], id: '', log: null, sum: null, rows: [], total: 1,
    cur: 0, v0: 0, v1: 1, playing: false, speed: 1, lastTick: 0,
    stageReady: false, stageError: '', needDraw: true, needStage: true,
    video: { has: false, offsetMs: 0, url: '', name: '' },
    hoverT: null, drag: null
  };

  // ------------------------------------------------------------------ small helpers
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const ms1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  function el(tag, attrs, kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'text') { e.textContent = attrs[k]; } else if (k === 'class') { e.className = attrs[k]; } else { e.setAttribute(k, attrs[k]); }
    }
    for (const c of [].concat(kids || [])) { if (c) { e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); } }
    return e;
  }
  function when(ms) {
    if (!ms) { return 'unknown time'; }
    const d = new Date(ms);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function showMsg(text) { const m = $('msg'); m.textContent = text || ''; m.hidden = !text; }

  // ------------------------------------------------------------------ list
  async function loadList(keep) {
    let data;
    try {
      const res = await fetch('/api/recordings', { cache: 'no-store' });
      if (!res.ok) { throw new Error('server answered ' + res.status); }
      data = await res.json();
    } catch (e) {
      showMsg('Could not load the list of recordings (' + e.message + '). Is this page opened from the RunPlay server, and has the server been restarted since recording was added?');
      return;
    }
    st.list = data.recordings || [];
    renderList();
    const wanted = new URLSearchParams(location.search).get('id');
    if (!keep) {
      if (wanted && S.isValidRecId(wanted)) { openRec(wanted); }
      else if (st.list.length) { openRec(st.list[0].id); }
    }
  }

  function renderList() {
    const ul = $('list');
    ul.textContent = '';
    $('list-empty').hidden = st.list.length > 0;
    for (const r of st.list) {
      const b = el('button', { type: 'button', 'aria-current': r.id === st.id ? 'true' : 'false' }, [
        el('b', { text: r.ok ? (r.title || 'Run') + (r.env ? ' · ' + r.env : '') : 'Unreadable log' }),
        el('span', { text: when(r.time) }),
        el('span', { text: (r.durationMs ? Math.round(r.durationMs / 1000) + ' s run' : '') + (r.endedBy && r.endedBy !== 'finished' ? ' · ' + r.endedBy : '') + (r.build ? ' · ' + r.build : '') + ' · ' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB' })
      ]);
      b.addEventListener('click', () => openRec(r.id));
      ul.appendChild(el('li', null, b));
    }
  }

  // ------------------------------------------------------------------ open one recording
  async function openRec(id) {
    showMsg('');
    let log;
    try {
      const res = await fetch('/recordings/' + encodeURIComponent(id) + '.json', { cache: 'no-store' });
      if (!res.ok) { throw new Error(res.status === 404 ? 'not found' : 'server answered ' + res.status); }
      log = await res.json();
    } catch (e) {
      showMsg('Could not open recording ' + id + ' (' + e.message + ').');
      return;
    }
    st.id = id; st.log = log; st.sum = S.summarize(log); st.rows = S.callouts(log);
    st.total = Math.max(1, st.sum.recordedMs);
    st.v0 = 0; st.v1 = st.total;
    st.cur = st.sum.runStartMs >= 0 ? st.sum.runStartMs : 0;
    st.playing = false;
    history.replaceState(null, '', '?id=' + encodeURIComponent(id));
    $('rec').hidden = false;
    renderList();
    renderHead(); renderSummary(); renderCallouts(); renderEvents(); renderMeta();
    restoreOffset();
    updatePlayButton();
    st.needDraw = true; st.needStage = true;
  }

  function renderHead() {
    const s = st.sum;
    $('rec-title').textContent = (s.title || 'Run') + (s.env ? ' · ' + s.env : '');
    $('rec-sub').textContent = when(s.startedAt || s.recStartedAt) + ' · ' + st.id + (s.endedBy ? ' · ended: ' + s.endedBy : '');
  }

  function tile(label, value, note, cls) {
    return el('div', { class: 'tile' + (cls ? ' ' + cls : '') }, [el('small', { text: label }), el('b', { text: value }), note ? el('i', { text: note }) : null]);
  }

  function renderSummary() {
    const s = st.sum;
    const box = $('summary');
    box.textContent = '';
    const fpsCls = s.avgFps && s.avgFps < 45 ? 'bad' : (s.avgFps && s.avgFps < 55 ? 'warn' : '');
    const late = st.rows.filter((r) => r.status === 'bad' || r.status === 'failed' || r.status === 'silent').length;
    box.append(
      tile('Run length', Math.round(s.durationMs / 1000) + ' s', 'recorded ' + S.fmtClock(s.recordedMs)),
      tile('Average', s.avgFps ? s.avgFps + ' fps' : '–', s.avgMs + ' ms per frame', fpsCls),
      tile('Worst frame', ms1(s.worstMs) + ' ms', s.worstAt >= 0 ? 'at ' + S.fmtClock(s.worstAt) : '', s.worstMs > 100 ? 'bad' : (s.worstMs > 50 ? 'warn' : '')),
      tile('Frames over 25 ms', String(s.over25), 'of ' + s.playFrames + ' play frames', s.over25 > s.playFrames * 0.05 ? 'warn' : ''),
      tile('Frames over 50 ms', String(s.over50), '', s.over50 > 0 ? 'warn' : ''),
      tile('Frames over 100 ms', String(s.over100), '', s.over100 > 0 ? 'bad' : ''),
      tile('Drawing', s.avgDrawMs + ' ms', 'worst ' + ms1(s.maxDrawMs) + ' ms'),
      tile('Voice warm-up', s.warm ? (s.warmMs / 1000).toFixed(1) + ' s' : '–', s.warm ? s.warm.ok + ' of ' + s.warm.total + ' clips' + (s.warm.failed ? ', ' + s.warm.failed + ' failed' : '') + (s.warm.cut ? ', cut short' : '') : '', s.warm && (s.warm.failed || s.warm.cut) ? 'warn' : ''),
      tile('Call-outs', String(st.rows.length), late ? late + ' late, failed or silent' : 'all voices on time', late ? 'bad' : ''),
      tile('Errors', String(s.errors), '', s.errors ? 'bad' : ''),
      tile('TV build', s.build || '–', s.fullscreen ? 'full screen' : 'not full screen'),
      tile('TV picture video', s.video ? 'on' : 'off', 'not captured by the TV')
    );
    if (s.dropped) { box.append(tile('Frames not logged', String(s.dropped), 'log space ran out', 'warn')); }
  }

  function renderCallouts() {
    const tb = $('callouts').querySelector('tbody');
    tb.textContent = '';
    const names = {};
    for (const p of (st.log.recipe && st.log.recipe.players) || []) { names[p.id] = p.name; }
    const label = { good: 'on time', warn: 'a bit late', bad: 'late', failed: 'failed', silent: 'no voice' };
    for (const r of st.rows) {
      const tr = el('tr', { 'data-at': String(r.schedAt), tabindex: '0' }, [
        el('td', { text: String(r.i + 1) }),
        el('td', { text: S.fmtClock(r.t) }),
        el('td', { class: 'wrap', text: (r.main || '(no text)') + (r.trick ? '  (trick)' : '') }),
        el('td', { text: r.target === 'all' ? 'everyone' : (names[r.target] || r.target) }),
        el('td', {
          class: 'num', text: r.lateMs === null ? '–' : (r.lateMs > 0 ? '+' : '') + Math.round(r.lateMs) + ' ms',
          title: r.leadMs === null ? '' : (r.path === 'webaudio'
            ? 'Web Audio: scheduled ' + Math.round(r.leadMs) + ' ms ahead on the audio clock'
            : '<audio> fallback: loaded ' + Math.round(r.armedMs || 0) + ' ms ahead' + (r.ready ? '' : ' (not ready in time)') +
              ', play() ' + Math.round(r.leadMs) + ' ms early, start-up took ' + (r.latMs === null ? '?' : r.latMs) + ' ms')
        }),
        el('td', { class: 'num', text: r.started + ' / ' + r.expected }),
        el('td', null, [el('span', { class: 'pill ' + r.status, text: label[r.status] }), r.error ? ' ' + r.error : ''])
      ]);
      tr.addEventListener('click', () => seek(r.schedAt, true));
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { seek(r.schedAt, true); } });
      tb.appendChild(tr);
    }
    if (!st.rows.length) { tb.appendChild(el('tr', null, el('td', { colspan: '7', class: 'muted', text: 'No call-outs were reached in this recording.' }))); }
  }

  function describeEvent(e) {
    switch (e.type) {
      case 'state': return ['State: ' + e.state, e.tMs ? 'run ' + S.fmtClock(e.tMs) : ''];
      case 'warmStart': return ['Voice warm-up started', e.total + ' clips'];
      case 'warmEnd': return ['Voice warm-up ended', e.ok + ' ok, ' + e.failed + ' failed of ' + e.total + ' in ' + e.ms + ' ms' + (e.cut ? ' (cut short)' : '')];
      case 'count': return ['Countdown: ' + e.label, ''];
      case 'callout': return ['Call-out #' + (e.i + 1), 'due at run ' + S.fmtClock(e.t) + ', ' + e.clips + ' clip(s)'];
      case 'clipStart': return ['Clip started', (e.k === 'count' ? 'countdown ' : 'call-out #' + (e.i + 1) + ' ') + 'clip ' + (e.j + 1)];
      case 'clipEnd': return ['Clip ended', (e.k === 'count' ? 'countdown ' : 'call-out #' + (e.i + 1) + ' ') + 'clip ' + (e.j + 1)];
      case 'clipArm': return ['Clip loading', (e.k === 'count' ? 'countdown ' : 'call-out #' + (e.i + 1) + ' ') + 'clip ' + (e.j + 1) + ' on element ' + e.slot];
      case 'clipReady': return ['Clip loaded', (e.k === 'count' ? 'countdown ' : 'call-out #' + (e.i + 1) + ' ') + 'clip ' + (e.j + 1) + ' after ' + e.ms + ' ms'];
      case 'clipPlayCall': return ['Clip play()', (e.k === 'count' ? 'countdown ' : 'call-out #' + (e.i + 1) + ' ') + 'clip ' + (e.j + 1) + ', ' + e.lead + ' ms early' + (e.ready ? '' : ', not loaded yet')];
      case 'clipSched': return ['Clip scheduled', (e.k === 'count' ? 'countdown ' : 'call-out #' + (e.i + 1) + ' ') + 'clip ' + (e.j + 1) + ', ' + e.lead + ' ms ahead (output latency ' + e.outLat + ' ms)'];
      case 'decode': return [e.ok ? 'Clip decoded' : 'Clip decode FAILED', e.ms + ' ms' + (e.ok ? '' : ' — ' + (e.error || '') + ' (plays through <audio>)')];
      case 'audioCtx': return ['Audio path: ' + e.path, 'context ' + e.state + (e.sampleRate ? ', ' + e.sampleRate + ' Hz, base ' + e.baseLatency + ' ms, output ' + e.outputLatency + ' ms' : '')];
      case 'clipFail': return ['Clip failed', e.error || ''];
      case 'clipTimeout': return ['Clip timed out', ''];
      case 'control': return ['Control: ' + e.action, ''];
      case 'msg': return ['Phone sent: ' + e.action, ''];
      case 'judge': return ['Judge: ' + e.playerId, e.applied ? 'star turned into an oops' : 'ignored'];
      case 'error': return ['Error (' + (e.where || '?') + ')', (e.message || '') + (e.source ? ' — ' + e.source + ':' + e.line : '')];
      case 'end': return ['Recording ended', e.endedBy || ''];
      default: return [e.type, ''];
    }
  }

  function renderEvents() {
    const tb = $('events').querySelector('tbody');
    tb.textContent = '';
    const all = $('ev-all').checked;
    for (const e of st.log.events || []) {
      if (!all && (e.type === 'clipStart' || e.type === 'clipEnd' || e.type === 'clipArm' || e.type === 'clipReady' || e.type === 'clipPlayCall' || e.type === 'clipSched' || (e.type === 'decode' && e.ok) || e.type === 'callout' || e.type === 'count')) { continue; }
      const d = describeEvent(e);
      const bad = e.type === 'error' || e.type === 'clipFail' || e.type === 'clipTimeout';
      const tr = el('tr', { class: bad ? 'err' : '' }, [el('td', { text: S.fmtClock(e.at) }), el('td', { text: d[0] }), el('td', { class: 'wrap', text: d[1] })]);
      tr.addEventListener('click', () => seek(e.at, true));
      tb.appendChild(tr);
    }
  }

  function renderMeta() {
    const l = st.log;
    const a = l.audio || {};
    $('meta').textContent = [
      'Recording id: ' + l.id,
      'Run started (wall clock): ' + (l.startedAt ? new Date(l.startedAt).toISOString() + '  (' + l.startedAt + ')' : 'never reached play'),
      'Recording began: ' + (l.recStartedAt ? new Date(l.recStartedAt).toISOString() : '?') + ', run t=0 at log time ' + l.runStartMs + ' ms',
      'Browser: ' + (l.userAgent || '?'),
      'Canvas: ' + (l.canvas ? l.canvas.width + '×' + l.canvas.height + ' backing, ' + l.canvas.cssWidth + '×' + l.canvas.cssHeight + ' on screen' : '?') + ', devicePixelRatio ' + l.dpr,
      'Window: ' + (l.window ? l.window.width + '×' + l.window.height : '?') + ', screen ' + (l.screen ? l.screen.width + '×' + l.screen.height : '?'),
      'Full screen: ' + (l.fullscreen ? 'yes' : 'no') + ' at start, ' + (l.fullscreenAtEnd ? 'yes' : 'no') + ' at end',
      'Audio at end: unlocked ' + a.unlocked + ', started ' + a.started + ', ended ' + a.ended + ', failed ' + a.failed + ', mode ' + a.mode + (a.lastError ? ', last error: ' + a.lastError : ''),
      'Frames logged: ' + (l.frames ? l.frames.n + ' (space for ' + l.frames.cap + ', ' + l.frames.dropped + ' not logged)' : '0'),
      'Seed / recipe id: ' + ((l.recipe && l.recipe.id) || '?') + ', language ' + ((l.recipe && l.recipe.lang) || '?')
    ].join('\n');
  }

  // ------------------------------------------------------------------ cursor, playback
  function seek(t, moveVideo) {
    st.cur = clamp(t, 0, st.total);
    if (st.cur < st.v0 || st.cur > st.v1) {         // keep the cursor in view
      const span = st.v1 - st.v0;
      st.v0 = clamp(st.cur - span / 2, 0, Math.max(0, st.total - span));
      st.v1 = st.v0 + span;
    }
    if (moveVideo && st.video.has) {
      const v = $('video');
      const vt = (st.cur - st.video.offsetMs) / 1000;
      if (isFinite(v.duration)) { try { v.currentTime = clamp(vt, 0, Math.max(0, v.duration - 0.01)); } catch (e) { /* ignore */ } }
    }
    st.needDraw = true; st.needStage = true;
  }

  function stepFrame(dir) {
    if (!st.log) { return; }
    pause();
    const f = S.framesOf(st.log);
    let i = S.frameIndexAt(st.log, st.cur);
    if (dir > 0) { i = Math.min(f.n - 1, f.at[i] <= st.cur ? i + 1 : i); } else { i = Math.max(0, f.at[i] < st.cur ? i : i - 1); }
    if (i >= 0) { seek(f.at[i], true); }
  }

  function videoDriving() { const v = $('video'); return st.video.has && !v.paused && !v.ended; }
  function updatePlayButton() { $('t-play').textContent = st.playing || videoDriving() ? 'Pause' : 'Play'; }
  function pause() { st.playing = false; if (st.video.has) { $('video').pause(); } updatePlayButton(); }
  function togglePlay() {
    if (!st.log) { return; }
    if (st.playing || videoDriving()) { pause(); return; }
    const v = $('video');
    const vt = (st.cur - st.video.offsetMs) / 1000;
    if (st.video.has && isFinite(v.duration) && vt >= 0 && vt < v.duration) {
      v.playbackRate = st.speed;
      v.play().catch(() => {});
    } else {
      if (st.cur >= st.total - 1) { st.cur = 0; }
      st.playing = true; st.lastTick = performance.now();
    }
    updatePlayButton();
  }

  // ------------------------------------------------------------------ timeline drawing
  const tl = $('timeline');
  const G = { padL: 48, padR: 10, bandY: 8, bandH: 16, markY: 44, chartTop: 70, axisH: 22, w: 0, h: 0 };
  function sizeTimeline() {
    const r = tl.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(200, Math.round(r.width)), h = Math.max(160, Math.round(r.height));
    if (tl.width !== Math.round(w * dpr) || tl.height !== Math.round(h * dpr)) { tl.width = Math.round(w * dpr); tl.height = Math.round(h * dpr); }
    G.w = w; G.h = h; G.dpr = dpr;
  }
  const plotW = () => G.w - G.padL - G.padR;
  const xOf = (t) => G.padL + ((t - st.v0) / (st.v1 - st.v0)) * plotW();
  const tOf = (x) => st.v0 + ((x - G.padL) / plotW()) * (st.v1 - st.v0);

  function niceStep(span, target) {
    const raw = span / target;
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000];
    for (const s of steps) { if (s >= raw) { return s; } }
    return 120000;
  }

  function drawTimeline() {
    sizeTimeline();
    const g = tl.getContext('2d');
    g.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    g.clearRect(0, 0, G.w, G.h);
    if (!st.log) { return; }
    const log = st.log, f = S.framesOf(log), evs = log.events || [];
    const x0 = G.padL, x1 = G.w - G.padR, pw = plotW();
    const chartBottom = G.h - G.axisH, chartH = chartBottom - G.chartTop;
    g.font = '11px "Trebuchet MS", Arial, sans-serif';
    g.textBaseline = 'middle';

    // state bands
    let prev = { at: 0, state: 'ready' };
    const bands = [];
    for (const e of evs) { if (e.type === 'state') { bands.push({ a: prev.at, b: e.at, state: prev.state }); prev = { at: e.at, state: e.state }; } }
    bands.push({ a: prev.at, b: st.total, state: prev.state });
    g.save(); g.beginPath(); g.rect(x0, 0, pw, G.h); g.clip();
    for (const b of bands) {
      if (b.b <= st.v0 || b.a >= st.v1 || b.b <= b.a) { continue; }
      const bx = Math.max(x0, xOf(b.a)), bw = Math.min(x1, xOf(b.b)) - bx;
      g.fillStyle = STATE_FILL[b.state] || '#EEE';
      g.fillRect(bx, G.bandY, bw, G.bandH);
      if (bw > 46) { g.fillStyle = C.ink; g.textAlign = 'left'; g.fillText(b.state, bx + 5, G.bandY + G.bandH / 2 + 0.5); }
    }
    // video coverage strip
    if (st.video.has && isFinite($('video').duration)) {
      const va = st.video.offsetMs, vb = va + $('video').duration * 1000;
      g.fillStyle = C.sky;
      g.fillRect(xOf(va), G.bandY + G.bandH + 2, xOf(vb) - xOf(va), 3);
    }

    // chart: y scale from the worst frame in view
    const firstI = Math.max(0, S.frameIndexAt(log, st.v0)), lastI = Math.max(0, S.frameIndexAt(log, st.v1));
    const visible = lastI - firstI + 1;
    const cols = Math.max(1, Math.floor(pw));
    const maxes = S.columnMax(log, st.v0, st.v1, cols);
    let peak = 0;
    for (const m of maxes) { if (m > peak) { peak = m; } }
    const yMax = clamp(peak * 1.15, 50, 400);
    const yOf = (ms) => chartBottom - (Math.min(ms, yMax) / yMax) * chartH;
    g.restore();

    g.strokeStyle = C.line; g.lineWidth = 1; g.fillStyle = C.muted; g.textAlign = 'right';
    for (const ref of [16.7, 33.3, 50, 100, 200]) {
      if (ref > yMax) { continue; }
      const y = Math.round(yOf(ref)) + 0.5;
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      g.fillText(ref === 16.7 ? '16.7' : String(ref), x0 - 6, y);
    }
    g.fillText('ms', x0 - 6, G.markY);

    g.save(); g.beginPath(); g.rect(x0, 0, pw, G.h); g.clip();
    const colour = (ms) => (ms > 50 ? C.coral : ms > 25 ? C.barWarn : C.barOk);
    if (visible < pw / 3) {                          // zoomed in: one bar per frame, as wide as the frame lasted
      for (let i = firstI; i <= Math.min(f.n - 1, lastI + 1); i++) {
        const a = xOf(f.at[i] - f.dt[i]), b = xOf(f.at[i]);
        g.fillStyle = colour(f.dt[i]);
        g.fillRect(a + 0.5, yOf(f.dt[i]), Math.max(1, b - a - 1), chartBottom - yOf(f.dt[i]));
        if (b - a > 34) {
          g.fillStyle = C.ink; g.textAlign = 'center';
          g.fillText(ms1(f.dt[i]), (a + b) / 2, Math.max(G.chartTop + 8, yOf(f.dt[i]) - 8));
        }
      }
    } else {
      for (let k = 0; k < cols; k++) {
        if (maxes[k] <= 0) { continue; }
        g.fillStyle = colour(maxes[k]);
        const y = yOf(maxes[k]);
        g.fillRect(x0 + k, y, 1, chartBottom - y);
      }
    }

    // markers: countdown, call-outs (due vs voice start), judges, errors
    g.lineWidth = 2;
    for (const e of evs) {
      if (e.at < st.v0 - 2000 || e.at > st.v1 + 2000) { continue; }
      const x = xOf(e.at);
      if (e.type === 'count') {
        g.strokeStyle = C.purple; g.beginPath(); g.moveTo(x, G.markY - 9); g.lineTo(x, G.markY + 9); g.stroke();
        g.fillStyle = C.purple; g.textAlign = 'center'; g.fillText(String(e.label), x, G.markY + 17);
      } else if (e.type === 'judge') {
        g.fillStyle = C.yellow; g.strokeStyle = C.ink;
        g.beginPath(); g.moveTo(x, G.markY - 7); g.lineTo(x + 6, G.markY); g.lineTo(x, G.markY + 7); g.lineTo(x - 6, G.markY); g.closePath(); g.fill(); g.stroke();
      } else if (e.type === 'error' || e.type === 'clipTimeout') {
        g.fillStyle = C.coral; g.strokeStyle = C.ink;
        g.beginPath(); g.moveTo(x, chartBottom - 13); g.lineTo(x + 7, chartBottom - 1); g.lineTo(x - 7, chartBottom - 1); g.closePath(); g.fill(); g.stroke();
      }
    }
    for (const r of st.rows) {
      const xs = xOf(r.schedAt);
      if (xs > x1 + 200 || xs < x0 - 400) { continue; }
      g.strokeStyle = C.ink; g.lineWidth = 2;
      g.beginPath(); g.moveTo(xs, G.markY - 10); g.lineTo(xs, G.markY + 10); g.stroke();
      g.setLineDash([3, 3]); g.strokeStyle = 'rgba(31,33,64,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(xs, G.markY + 10); g.lineTo(xs, chartBottom); g.stroke();
      g.setLineDash([]);
      g.lineWidth = 2; g.strokeStyle = C.ink;
      if (r.startAt !== null) {
        const xa = xOf(r.startAt);
        g.beginPath(); g.moveTo(xs, G.markY); g.lineTo(xa, G.markY); g.stroke();
        g.fillStyle = LATE_FILL[r.status];
        g.beginPath(); g.arc(xa, G.markY, 6, 0, Math.PI * 2); g.fill(); g.stroke();
      } else {
        g.strokeStyle = r.status === 'failed' ? C.coral : C.muted; g.lineWidth = 3;
        g.beginPath(); g.moveTo(xs + 5, G.markY - 6); g.lineTo(xs + 17, G.markY + 6); g.moveTo(xs + 17, G.markY - 6); g.lineTo(xs + 5, G.markY + 6); g.stroke();
      }
      g.fillStyle = C.ink; g.textAlign = 'center';
      g.fillText(String(r.i + 1), xs, G.markY - 17);
    }

    // hover + cursor
    if (st.hoverT !== null) {
      const hx = Math.round(xOf(st.hoverT)) + 0.5;
      g.strokeStyle = 'rgba(31,33,64,0.3)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(hx, G.bandY); g.lineTo(hx, chartBottom); g.stroke();
    }
    const cx = Math.round(xOf(st.cur)) + 0.5;
    g.strokeStyle = C.purple; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, 2); g.lineTo(cx, chartBottom); g.stroke();
    g.fillStyle = C.purple;
    g.beginPath(); g.moveTo(cx - 6, 0); g.lineTo(cx + 6, 0); g.lineTo(cx, 8); g.closePath(); g.fill();
    g.restore();

    // time axis
    g.strokeStyle = C.ink; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0, chartBottom + 0.5); g.lineTo(x1, chartBottom + 0.5); g.stroke();
    const step = niceStep(st.v1 - st.v0, Math.max(4, Math.floor(pw / 90)));
    g.fillStyle = C.muted; g.textAlign = 'center';
    for (let t = Math.ceil(st.v0 / step) * step; t <= st.v1; t += step) {
      const x = xOf(t);
      g.beginPath(); g.moveTo(x, chartBottom); g.lineTo(x, chartBottom + 4); g.stroke();
      g.fillText(step < 1000 ? (t / 1000).toFixed(2) + ' s' : S.fmtClock(t), x, chartBottom + 13);
    }
    drawReadout();
  }

  function drawReadout() {
    const log = st.log, f = S.framesOf(log);
    const t = st.hoverT !== null ? st.hoverT : st.cur;
    const i = S.frameIndexAt(log, t);
    const ro = $('readout');
    ro.textContent = '';
    if (i < 0) { ro.textContent = 'No frames in this recording.'; return; }
    const runT = f.runT[i];
    const parts = [
      [st.hoverT !== null ? 'Pointer' : 'Cursor', S.fmtClock(t)],
      ['run time', runT >= 0 ? S.fmtClock(runT) : 'before the run'],
      ['frame', '#' + i],
      ['took', ms1(f.dt[i]) + ' ms'],
      ['drawing', ms1(f.draw[i] || 0) + ' ms'],
      ['whole frame work', ms1(f.work[i] || 0) + ' ms'],
      ['TV state', S.stateAt(log, t)]
    ];
    parts.forEach((p, k) => { ro.append(k ? ' · ' : '', p[0] + ' ', el('b', { text: p[1] })); });
    for (const tr of $('callouts').querySelectorAll('tbody tr')) {
      const at = Number(tr.getAttribute('data-at'));
      tr.classList.toggle('now', isFinite(at) && st.cur >= at && st.cur < at + 4000);
    }
  }

  function zoom(factor, aroundT) {
    const span = clamp((st.v1 - st.v0) * factor, 150, st.total);
    const c = aroundT === undefined ? st.cur : aroundT;
    const frac = clamp((c - st.v0) / (st.v1 - st.v0), 0, 1);
    st.v0 = clamp(c - span * frac, 0, Math.max(0, st.total - span));
    st.v1 = st.v0 + span;
    st.needDraw = true;
  }

  function bindTimeline() {
    const pos = (e) => { const r = tl.getBoundingClientRect(); return e.clientX - r.left; };
    tl.addEventListener('wheel', (e) => {
      if (!st.log) { return; }
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const span = st.v1 - st.v0, d = (e.deltaX / plotW()) * span;
        st.v0 = clamp(st.v0 + d, 0, Math.max(0, st.total - span)); st.v1 = st.v0 + span; st.needDraw = true;
      } else {
        zoom(Math.exp(e.deltaY * 0.0022), tOf(pos(e)));
      }
    }, { passive: false });
    tl.addEventListener('pointerdown', (e) => {
      if (!st.log) { return; }
      tl.setPointerCapture(e.pointerId);
      st.drag = { x: pos(e), v0: st.v0, v1: st.v1, moved: false };
    });
    tl.addEventListener('pointermove', (e) => {
      if (!st.log) { return; }
      const x = pos(e);
      if (st.drag) {
        const dx = x - st.drag.x;
        if (Math.abs(dx) > 4) { st.drag.moved = true; }
        if (st.drag.moved) {
          const span = st.drag.v1 - st.drag.v0;
          st.v0 = clamp(st.drag.v0 - (dx / plotW()) * span, 0, Math.max(0, st.total - span));
          st.v1 = st.v0 + span;
        }
      }
      st.hoverT = clamp(tOf(x), 0, st.total);
      st.needDraw = true;
    });
    tl.addEventListener('pointerup', (e) => {
      if (st.drag && !st.drag.moved) { pause(); seek(tOf(pos(e)), true); }
      st.drag = null;
    });
    tl.addEventListener('pointerleave', () => { st.hoverT = null; st.needDraw = true; });
    tl.addEventListener('dblclick', () => { st.v0 = 0; st.v1 = st.total; st.needDraw = true; });
    window.addEventListener('resize', () => { st.needDraw = true; });
  }

  // ------------------------------------------------------------------ replay stage
  function drawStage() {
    const frame = $('stage');
    const stage = frame.contentWindow && frame.contentWindow.RunPlayStage;
    if (!st.log || !stage || !stage.ready) {
      $('stage-note').textContent = stage && stage.error ? stage.error : 'loading the TV drawing code…';
      return false;
    }
    const log = st.log, recipe = log.recipe;
    if (!recipe) { $('stage-note').textContent = 'This log has no recipe.'; return true; }
    const state = S.stateAt(log, st.cur);
    const runT = S.runTimeAt(log, st.cur);
    const judges = (log.events || []).filter((e) => e.type === 'judge' && e.applied).map((e) => ({ playerId: e.playerId, tMs: e.tMs }));
    let o;
    if (state === 'results' || state === 'idle') {
      o = { mode: 'results', recipe, tMs: typeof log.endTMs === 'number' ? log.endTMs : recipe.durationMs, judges };
    } else if (runT >= 0) {
      o = { mode: 'play', recipe, tMs: runT, wallMs: (log.recStartedAt || 0) + st.cur, paused: state === 'paused', judges };
    } else {
      o = { mode: 'ready', recipe, count: S.countAt(log, st.cur) };
    }
    try {
      stage.draw(o);
      $('stage-note').textContent = o.mode === 'play' ? 'run time ' + S.fmtClock(runT) : (o.mode === 'ready' ? 'before the run (countdown)' : 'results');
    } catch (e) {
      $('stage-note').textContent = 'Could not draw this frame: ' + e.message;
    }
    return true;
  }

  // ------------------------------------------------------------------ phone video (local file only)
  function offsetKey() { return 'runplay.replay.offset.' + st.id; }
  function setOffset(ms, save) {
    st.video.offsetMs = Math.round(ms);
    $('offset').value = (st.video.offsetMs / 1000).toFixed(2);
    if (save) { try { localStorage.setItem(offsetKey(), String(st.video.offsetMs)); } catch (e) { /* private mode */ } }
    st.needDraw = true;
  }
  function restoreOffset() {
    if (!st.video.has) { return; }
    let saved = null;
    try { saved = localStorage.getItem(offsetKey()); } catch (e) { saved = null; }
    if (saved !== null && isFinite(Number(saved))) { setOffset(Number(saved), false); }
  }

  function addVideo(file) {
    if (!file) { return; }
    if (!/^video\//.test(file.type) && !/\.(mov|mp4|m4v|webm)$/i.test(file.name)) {
      $('video-note').textContent = 'That does not look like a video file.';
      return;
    }
    clearVideo();
    const v = $('video');
    st.video.url = URL.createObjectURL(file);
    st.video.name = file.name;
    st.video.fileTime = file.lastModified || 0;
    v.src = st.video.url;
    v.hidden = false;
    $('drop-empty').hidden = true;
    $('drop').classList.add('has');
    $('sync').hidden = false;
    st.video.has = true;
    $('video-note').textContent = file.name;
  }

  function clearVideo() {
    const v = $('video');
    if (st.video.url) { v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(st.video.url); }
    st.video = { has: false, offsetMs: 0, url: '', name: '' };
    v.hidden = true;
    $('drop-empty').hidden = false;
    $('drop').classList.remove('has');
    $('sync').hidden = true;
    $('video-note').textContent = '';
    $('file').value = '';
    st.needDraw = true;
  }

  function bindVideo() {
    const v = $('video'), drop = $('drop');
    $('file').addEventListener('change', (e) => addVideo(e.target.files && e.target.files[0]));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addVideo(e.dataTransfer.files && e.dataTransfer.files[0]); });
    v.addEventListener('loadedmetadata', () => {
      let saved = null;
      try { saved = localStorage.getItem(offsetKey()); } catch (e) { saved = null; }
      if (saved !== null && isFinite(Number(saved))) {
        setOffset(Number(saved), false);
        $('video-note').textContent = st.video.name + ' · using the offset saved for this recording';
      } else {
        // First guess from the file's own timestamp (phones usually stamp the end of the recording). Only a starting point.
        let guess = 0, guessed = false;
        if (st.video.fileTime && st.log && st.log.recStartedAt && isFinite(v.duration)) {
          const g = st.video.fileTime - v.duration * 1000 - st.log.recStartedAt;
          if (Math.abs(g) < 30 * 60 * 1000) { guess = g; guessed = true; }
        }
        setOffset(guess, false);
        $('video-note').textContent = st.video.name + (guessed ? ' · offset guessed from the file time — check it and adjust' : ' · set the offset: pause on the run start, then “Set run start here”');
      }
    });
    v.addEventListener('error', () => { $('video-note').textContent = 'This browser cannot play that video file.'; });
    const follow = () => { if (st.video.has) { st.playing = false; seek(v.currentTime * 1000 + st.video.offsetMs, false); } };
    v.addEventListener('seeked', follow);
    v.addEventListener('timeupdate', follow);
    v.addEventListener('play', updatePlayButton);
    v.addEventListener('pause', updatePlayButton);
    $('offset').addEventListener('change', (e) => { const n = Number(e.target.value); if (isFinite(n)) { setOffset(n * 1000, true); follow(); } });
    for (const b of document.querySelectorAll('[data-nudge]')) {
      b.addEventListener('click', () => { setOffset(st.video.offsetMs + Number(b.getAttribute('data-nudge')) * 1000, true); follow(); });
    }
    $('sync-start').addEventListener('click', () => {
      if (!st.log || st.sum.runStartMs < 0) { $('video-note').textContent = 'This recording never reached the start of the run.'; return; }
      setOffset(st.sum.runStartMs - v.currentTime * 1000, true);
      follow();
      $('video-note').textContent = st.video.name + ' · run start set at video ' + S.fmtClock(v.currentTime * 1000);
    });
    $('video-clear').addEventListener('click', clearVideo);
  }

  // ------------------------------------------------------------------ main loop + wiring
  function frame(now) {
    requestAnimationFrame(frame);
    if (st.log) {
      if (videoDriving()) {
        seek($('video').currentTime * 1000 + st.video.offsetMs, false);
      } else if (st.playing) {
        const dt = Math.min(100, now - st.lastTick);
        st.lastTick = now;
        const next = st.cur + dt * st.speed;
        if (next >= st.total) { seek(st.total, false); st.playing = false; updatePlayButton(); } else { seek(next, false); }
      }
    }
    if (st.needDraw) { st.needDraw = false; drawTimeline(); }
    if (st.needStage) { st.needStage = !drawStage(); }
  }

  function bind() {
    $('refresh').addEventListener('click', () => loadList(true));
    $('t-play').addEventListener('click', togglePlay);
    $('t-prev').addEventListener('click', () => stepFrame(-1));
    $('t-next').addEventListener('click', () => stepFrame(1));
    $('t-speed').addEventListener('change', (e) => { st.speed = Number(e.target.value) || 1; if (st.video.has) { $('video').playbackRate = st.speed; } });
    $('t-in').addEventListener('click', () => zoom(0.5));
    $('t-out').addEventListener('click', () => zoom(2));
    $('t-fit').addEventListener('click', () => { st.v0 = 0; st.v1 = st.total; st.needDraw = true; });
    $('t-worst').addEventListener('click', () => {
      if (!st.sum || st.sum.worstAt < 0) { return; }
      pause();
      const span = 1500;
      st.v0 = clamp(st.sum.worstAt - span / 2, 0, Math.max(0, st.total - span)); st.v1 = Math.min(st.total, st.v0 + span);
      seek(st.sum.worstAt, true);
    });
    $('ev-all').addEventListener('change', renderEvents);
    window.addEventListener('message', (e) => {
      if (e.origin === location.origin && e.data && e.data.type === 'runplay-stage') { st.needStage = true; }
    });
    document.addEventListener('keydown', (e) => {
      if (!st.log || /^(INPUT|SELECT|TEXTAREA|BUTTON|VIDEO)$/.test(e.target.tagName)) { return; }
      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
    });
    bindTimeline();
    bindVideo();
  }

  window.RunPlayReplay = { state: st, seek: seek };   // for poking at from the console
  bind();
  loadList(false);
  requestAnimationFrame(frame);
})();
