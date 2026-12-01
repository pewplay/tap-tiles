// ================================================================
//  TAP TILES — PewPlay
//  @bg #1a1410
//  @accent #e9c46a
//  @files art.js
//  Tasti neri laccati che scorrono su una tastiera d'avorio: toccali
//  in ordine senza sbagliare. Ogni tasto suona la nota successiva di
//  una melodia classica di pubblico dominio.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'tap-tiles';
  const LANES = 4;

  // melodie di pubblico dominio (nomi delle note)
  const SONGS = [
    { name: 'Ode to Joy', by: 'Beethoven', notes: 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4 D4 D4 E4 C4 D4 E4 F4 E4 C4 D4 E4 F4 E4 D4 C4 D4 G3 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4' },
    { name: 'Für Elise', by: 'Beethoven', notes: 'E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 G#4 B4 C5 E4 E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 C5 B4 A4 B4 C5 D5 E5 G4 F5 E5 D5 F4 E5 D5 C5 E4 D5 C5 B4' },
    { name: 'Twinkle Twinkle', by: 'Traditional', notes: 'C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 G4 G4 F4 F4 E4 E4 D4 G4 G4 F4 F4 E4 E4 D4 C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4' },
    { name: 'Canon in D', by: 'Pachelbel', notes: 'F#5 E5 D5 C#5 B4 A4 B4 C#5 D5 C#5 B4 A4 G4 F#4 G4 E4 D4 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4 F#4 D4 E4 C#5 D5 F#5 A5 A4 B4 G4 A4 F#4 D4 D5 C#5' },
  ];
  const MODES = [{ label: 'Classic', desc: '50 tiles against the clock' }, { label: 'Arcade', desc: 'Endless, getting faster and faster' }];

  let mode = 0, song = 0, auto = false, frozen = false;
  let G = null, geo = {};

  function freq(n) {
    const m = n.match(/^([A-G])(#?)(\d)$/), base = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] ? 1 : 0);
    return 440 * Math.pow(2, (base + (+m[3] - 4) * 12) / 12);
  }
  function makeRows(n) {
    const notes = SONGS[song].notes.split(' '), rows = [];
    let lane = Math.floor(Math.random() * LANES), prevF = 0;
    for (let i = 0; i < n; i++) {
      const f = freq(notes[i % notes.length]);
      // la corsia segue l'andamento della melodia (su = destra), senza ripetere subito la stessa
      let next = prevF ? lane + (f > prevF * 1.01 ? 1 : f < prevF * 0.99 ? -1 : (Math.random() < 0.5 ? 1 : -1)) : lane;
      if (next < 0) next = 1 + Math.floor(Math.random() * 2); if (next >= LANES) next = LANES - 2 - Math.floor(Math.random() * 2);
      if (Math.random() < 0.25) next = Math.floor(Math.random() * LANES);
      rows.push({ lane: next, f, hit: false, hitT: 0 });
      lane = next; prevF = f;
    }
    return rows;
  }
  function newGame() {
    G = { rows: makeRows(mode === 0 ? 50 : 400), idx: 0, scroll: 0, speed: 0, time: 0, started: false, over: false, fail: null, failT: 0, score: 0, ripples: [] };
  }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }

  function play(f) {
    sfx.tone(f, 0.5, 'triangle', 0.16); sfx.tone(f * 2, 0.25, 'sine', 0.05); sfx.tone(f * 3, 0.12, 'sine', 0.02);
  }
  function tapLane(lane, y) {
    if (G.over || G.fail) return;
    const r = G.rows[G.idx];
    if (!r) return;
    if (lane === r.lane) {
      r.hit = true; r.hitT = 0; play(r.f); G.idx++; G.score = G.idx;
      if (!G.started) { G.started = true; G.speed = mode === 0 ? 3.6 : 2.6; }
      G.ripples.push({ lane, y, t: 0 });
      if (mode === 0 && G.idx >= G.rows.length) win();
    } else {
      G.fail = { lane, row: G.idx, y }; G.failT = 0; sfx.tone(110, 0.6, 'sawtooth', 0.14); sfx.tone(116, 0.6, 'square', 0.06);
    }
  }
  function win() {
    G.over = true;
    const t = +G.time.toFixed(2), k = `time${song}`, best = store.get(k, 0), rec = !best || t < best;
    if (rec) store.set(k, t);
    sfx.win(); PP.game.overDelay = 700;
    PP.result({ title: rec ? 'New best time!' : 'Song complete!', score: `${t.toFixed(2)}s`, label: SONGS[song].name, record: rec && best > 0, best: best ? `${Math.min(best, t).toFixed(2)}s` : undefined, stats: [{ label: 'Tiles', value: 50 }, { label: 'Tiles / sec', value: (50 / t).toFixed(1) }] });
  }
  function lose() {
    G.over = true;
    let rec = false;
    if (mode === 1) { const best = store.get('arcade', 0); rec = G.score > best; if (rec) store.set('arcade', G.score); }
    sfx.lose(); PP.game.overDelay = 300;
    PP.result({ title: mode === 1 ? (rec ? 'New record!' : 'Missed a tile') : 'Wrong note!', score: G.score, label: 'tiles', record: rec, stats: mode === 0 ? [{ label: 'Left', value: G.rows.length - G.idx }] : [{ label: 'Top speed', value: `${G.speed.toFixed(1)} rows/s` }] });
  }

  function update(dt) {
    if (!G) return;
    for (const r of G.ripples) r.t += dt; G.ripples = G.ripples.filter(r => r.t < 0.5);
    for (const r of G.rows) if (r.hit) r.hitT += dt;
    if (frozen || G.over) return;
    if (G.fail) {
      G.failT += dt;
      // riporta in vista il tasto mancato
      if (G.fail.missed) G.scroll = lerp(G.scroll, G.fail.row - 0.6, Math.min(1, dt * 8));
      if (G.failT > 1.1) lose();
      return;
    }
    if (!G.started) { if (auto) tapLane(G.rows[0].lane, 0); return; }
    G.time += dt;
    if (mode === 1) G.speed = Math.min(9, 2.6 + G.idx * 0.025);
    G.scroll += G.speed * dt;
    // il primo tasto non suonato è uscito dal fondo
    if (G.scroll > G.idx + 0.85) { if (auto) tapLane(G.rows[G.idx].lane, 0); else { G.fail = { lane: G.rows[G.idx].lane, row: G.idx, missed: true }; G.failT = 0; sfx.tone(110, 0.6, 'sawtooth', 0.14); } }
    if (auto && G.rows[G.idx] && G.scroll > G.idx - 0.6) tapLane(G.rows[G.idx].lane, 0);
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, bw = Math.min(W - 24, H * (W > H ? 0.95 : 0.62)), x0 = (W - bw) / 2, top = 64, bot = H - 14;
    geo = { W, H, bw, x0, top, bot, lw: bw / LANES, rh: (bot - top) / 4.2 };
  }
  // riga i -> y del bordo inferiore del tasto
  const rowY = i => geo.bot - (i - G.scroll) * geo.rh;
  function frame(ctx) {
    const { W, H, x0, bw, top, bot } = geo;
    // stanza scura e cornice in legno di pianoforte
    const bg = ctx.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H / 2, Math.max(W, H) * 0.8); bg.addColorStop(0, '#3a2a1c'); bg.addColorStop(1, '#0c0806');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const fx = x0 - 12, fw = bw + 24;
    ctx.fillStyle = '#1a0e08'; ctx.fillRect(fx, top - 12, fw, bot - top + 24);
    ctx.fillStyle = A.pat(ctx, 'wood', { color: '#3a1a0c', scale: 0.5, rings: 0.3, contrast: 0.8 }); ctx.fillRect(fx, top - 12, fw, bot - top + 24);
    const lg = ctx.createLinearGradient(fx, 0, fx + fw, 0); lg.addColorStop(0, 'rgba(255,200,150,.18)'); lg.addColorStop(0.05, 'rgba(0,0,0,0)'); lg.addColorStop(0.95, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,.4)');
    ctx.fillStyle = lg; ctx.fillRect(fx, top - 12, fw, bot - top + 24);
    // avorio
    const iv = ctx.createLinearGradient(0, top, 0, bot); iv.addColorStop(0, '#f6efe0'); iv.addColorStop(1, '#e8dcc4');
    ctx.fillStyle = iv; ctx.fillRect(x0, top, bw, bot - top);
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#f2e8d4', scale: 0.6 }); ctx.globalAlpha = 0.5; ctx.fillRect(x0, top, bw, bot - top); ctx.globalAlpha = 1;
    for (let k = 1; k < LANES; k++) { ctx.fillStyle = 'rgba(120,100,70,.35)'; ctx.fillRect(x0 + k * geo.lw - 0.5, top, 1, bot - top); }
    // feltro rosso in alto
    ctx.fillStyle = '#7a1a1e'; ctx.fillRect(x0, top - 4, bw, 6); ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(x0, top + 2, bw, 6);
  }
  function tile(ctx, r, i) {
    const y1 = rowY(i), y0 = y1 - geo.rh, x = geo.x0 + r.lane * geo.lw + 1.5, w = geo.lw - 3;
    if (y0 > geo.bot || y1 < geo.top) return;
    ctx.save(); ctx.beginPath(); ctx.rect(geo.x0, geo.top, geo.bw, geo.bot - geo.top); ctx.clip();
    if (r.hit) {
      // tasto premuto: sbiadisce in grigio e si abbassa
      const a = clamp(1 - r.hitT * 1.5, 0.15, 1);
      ctx.globalAlpha = a * 0.55; ctx.fillStyle = '#5a5248'; ctx.beginPath(); ctx.roundRect(x + 3, y0 + 3, w - 6, geo.rh - 6, 6); ctx.fill(); ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.roundRect(x + 2, y0 + 4, w, geo.rh - 2, 7); ctx.fill();
      const g = ctx.createLinearGradient(x, y0, x + w, y1); g.addColorStop(0, '#3a3a40'); g.addColorStop(0.25, '#141418'); g.addColorStop(1, '#050507');
      ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, y0, w, geo.rh - 2, 7); ctx.fill();
      // riflesso della lacca
      const hl = ctx.createLinearGradient(0, y0, 0, y0 + geo.rh * 0.45); hl.addColorStop(0, 'rgba(255,255,255,.22)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl; ctx.beginPath(); ctx.roundRect(x + 4, y0 + 3, w - 8, geo.rh * 0.42, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(x + 4, y1 - 10, w - 8, 3);
      if (i === 0 && !G.started) { PP.text('START', x + w / 2, (y0 + y1) / 2, Math.min(20, w * 0.2), '#e9c46a', 'center', 900); }
    }
    ctx.restore();
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout(); frame(ctx);
    const first = Math.max(0, Math.floor(G.scroll) - 1), last = Math.min(G.rows.length - 1, Math.ceil(G.scroll + 5));
    for (let i = first; i <= last; i++) tile(ctx, G.rows[i], i);
    if (mode === 0) { const fy = rowY(G.rows.length) ; if (fy > geo.top) { ctx.fillStyle = 'rgba(233,196,106,.25)'; ctx.fillRect(geo.x0, geo.top, geo.bw, fy - geo.top); PP.text('🎵 Finish', W / 2, Math.max(geo.top + 30, fy - 30), 20, '#7a5a1a', 'center', 900); } }
    for (const rp of G.ripples) { const x = geo.x0 + (rp.lane + 0.5) * geo.lw, y = rp.y || geo.bot - geo.rh * 0.8; ctx.strokeStyle = `rgba(233,196,106,${1 - rp.t * 2})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, geo.lw * 0.2 + rp.t * geo.lw, 0, 7); ctx.stroke(); }
    if (G.fail) {
      const i = G.fail.row, y1 = rowY(i), y0 = y1 - geo.rh, x = geo.x0 + G.fail.lane * geo.lw;
      ctx.globalAlpha = Math.floor(G.failT * 8) % 2 ? 0.9 : 0.5; ctx.fillStyle = '#d8352f'; ctx.fillRect(x + 1.5, y0, geo.lw - 3, geo.rh - 2); ctx.globalAlpha = 1;
    }
    // indicatori in alto
    const label = mode === 0 ? `${G.time.toFixed(2)}″` : `${G.score}`;
    A.panel(ctx, W / 2 - 70, 8, 140, 44, 12, '#1a100a', { depth: 3 });
    PP.text(label, W / 2, 30, 22, mode === 0 ? '#ffd9a0' : '#fff', 'center', 900);
    PP.text(SONGS[song].name, 16, 22, 13, 'rgba(255,230,200,.85)', 'left', 800);
    PP.text(SONGS[song].by, 16, 40, 11, 'rgba(255,230,200,.5)', 'left', 700);
    if (mode === 0) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(geo.x0, 56, geo.bw, 3); ctx.fillStyle = '#e9c46a'; ctx.fillRect(geo.x0, 56, geo.bw * G.idx / G.rows.length, 3); }
  }

  // ── INPUT ───────────────────────────────────────
  function pointerDown(p) {
    if (!G || auto || frozen) return;
    if (p.x < geo.x0 || p.x > geo.x0 + geo.bw || p.y < geo.top) return;
    tapLane(Math.floor((p.x - geo.x0) / geo.lw), p.y);
  }
  function keyDown(code) {
    if (!G || auto) return;
    const k = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 }[code];
    if (k !== undefined) tapLane(k, 0);
  }

  function demo(n) {
    mode = n === 3 ? 1 : 0; song = n === 2 ? 1 : 0; start(); frozen = true;
    if (n === 1) { G.started = true; G.idx = 18; G.scroll = 17.35; G.time = 6.42; for (let i = 0; i < 18; i++) { G.rows[i].hit = true; G.rows[i].hitT = i > 15 ? 0.1 : 2; } G.ripples = [{ lane: G.rows[17].lane, y: rowY(17) - geo.rh / 2, t: 0.15 }]; }
    else if (n === 2) { G.started = false; G.idx = 0; G.scroll = -0.15; }
    else { G.started = true; G.idx = 143; G.score = 143; G.scroll = 142.7; G.speed = 6.2; for (let i = 0; i < 143; i++) { G.rows[i].hit = true; G.rows[i].hitT = 2; } }
  }
  function icon(c, S) {
    c.fillStyle = '#f2e8d4'; c.fillRect(0, 0, S, S);
    for (let k = 1; k < 4; k++) { c.fillStyle = 'rgba(120,100,70,.4)'; c.fillRect(k * S / 4, 0, 1, S); }
    const lanes = [1, 3, 0, 2], h = S / 3;
    lanes.forEach((l, i) => { const y = S - (i + 1) * h + h * 0.4; const g = c.createLinearGradient(l * S / 4, y, l * S / 4 + S / 4, y + h); g.addColorStop(0, '#3a3a40'); g.addColorStop(0.3, '#141418'); g.addColorStop(1, '#050507'); c.fillStyle = g; c.beginPath(); c.roundRect(l * S / 4 + 2, y, S / 4 - 4, h - 3, 6); c.fill(); c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(l * S / 4 + 6, y + 4, S / 4 - 12, h * 0.3); });
  }

  PP.run({
    id: GAME_ID,
    title: 'Tap Tiles',
    intro: 'Tap the black keys as they scroll down the ivory board, and never touch the white.\nEach key plays the next note of a classical melody.',
    stats: () => [{ label: 'Best arcade', value: store.get('arcade', 0), hi: true }, { label: 'Best time', value: store.get(`time${song}`, 0) ? `${store.get(`time${song}`)}s` : '—' }, { label: 'Games', value: store.get('played', 0) }],
    choices: () => [
      { label: 'Mode', style: 'cards', value: mode, onChange: i => { mode = i; PP.showMain(); }, options: MODES },
      { label: 'Song', options: SONGS.map(s => s.name), value: song, onChange: i => { song = i; PP.showMain(); }, descs: SONGS.map(s => s.by) },
    ],
    playLabel: 'Play',
    pauseText: () => (mode === 0 ? `${G.idx}/50 tiles` : `${G.score} tiles`),
    init() { mode = store.get('mode', 0); song = store.get('song', 0); },
    start() { auto = false; frozen = false; store.set('mode', mode); store.set('song', song); start(); },
    update, draw, pointerDown, keyDown, demo, icon,
  });
})();
