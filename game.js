/* Tap Tiles by PewPlay — original PewPlay game, revised.
 * Kept from the original: four public-domain melodies (Ode to Joy,
 * Für Elise, Twinkle Twinkle, Canon in D) whose notes set the tile
 * lanes (rising melody = tile moves right), Solo Classic (50 tiles
 * against the clock, board scrolling at 3.6 rows/s, clock starts on
 * the first tap) and Arcade (endless, 2.6 rows/s speeding up by
 * 0.025 per tile to a 9 rows/s cap), wrong white tap or a tile
 * scrolling off ends the solo run, piano tone from code, and the old
 * save keys (mode/song/played/time0-3/arcade/muted under
 * "tap-tiles:").
 * Added (owner request): races over 50 tiles on the SAME seeded
 * sequence — vs Computer (Steady/Brisk/Virtuoso), 2 players on half
 * a screen each, and Online with the common lobby. In a race the
 * board advances one row per correct tap; a wrong tap stumbles you
 * for 1 second. First to 50 wins.
 *
 * Online is real time and follows the latency rule
 * (multiplayer/README.md): your own board answers in the same frame
 * as your tap (the guest predicts its own board locally and sends
 * every tap as a reliable event with payload k: 'tap'; the host
 * validates the guest's taps against the shared sequence and is the
 * referee for the finish order). State streams through
 * pewplay-net.js (60/s direct, 30/s relay) with the true message
 * age; the rival board is drawn extrapolated by its tap velocity x
 * message age (cap 100 ms), never past its next tile. No
 * fixed-constant chases: board scroll is a short time-based tween.
 * Probes p0/p1 report each board's drawn progress (tiles) on both
 * screens for lag-test.cjs, ball the leader's progress; there is no
 * pointer-follow piece (a tap is instant), so no meScreen probe.
 *
 * Rifacimento profondo (16/12/2026): zero-bar HUD in the piano's own
 * colours — mode panel top-left, big scoreboard top-centre (gold /
 * teal sides in a race, time + tiles solo), red fullscreen top-right
 * also in the menu (hidden where unsupported/refused, Esc leaves
 * fullscreen without pausing), mini ping bottom-left online only.
 * Direct tap on the keys, no touch buttons; desktop has none either.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LANES = 4, RACE_TILES = 50, STEP = 1 / 120;
  var LEVELS = ['Steady', 'Brisk', 'Virtuoso'];
  var CPU_RATE = [2.0, 2.8, 3.6];        /* tiles per second */
  var CPU_ERR = [0.06, 0.03, 0.015];     /* chance a tap stumbles */
  var STUMBLE = 1.0;
  var ACCENT = ['#e9c46a', '#2a9d8f'];
  var GLYPH = ['●', '■']; /* round badge / square badge, never colour alone */
  var SONGS = [
    { name: 'Ode to Joy', by: 'Beethoven', notes: 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4 D4 D4 E4 C4 D4 E4 F4 E4 C4 D4 E4 F4 E4 D4 C4 D4 G3 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4' },
    { name: 'Für Elise', by: 'Beethoven', notes: 'E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 G#4 B4 C5 E4 E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 C5 B4 A4 B4 C5 D5 E5 G4 F5 E5 D5 F4 E5 D5 C5 E4 D5 C5 B4' },
    { name: 'Twinkle Twinkle', by: 'Traditional', notes: 'C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 G4 G4 F4 F4 E4 E4 D4 G4 G4 F4 F4 E4 E4 D4 C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4' },
    { name: 'Canon in D', by: 'Pachelbel', notes: 'F#5 E5 D5 C#5 B4 A4 B4 C#5 D5 C#5 B4 A4 G4 F#4 G4 E4 D4 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4 F#4 D4 E4 C#5 D5 F#5 A5 A4 B4 G4 A4 F#4 D4 D5 C#5' }
  ];

  /* storage: old keys, same formats */
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('tap-tiles:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('tap-tiles:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  var song = Math.min(3, Math.max(0, store.get('song', 0) | 0));
  var soloMode = Math.min(1, Math.max(0, store.get('mode', 0) | 0)); /* 0 Classic, 1 Arcade */
  var level = Math.min(2, Math.max(0, store.get('level', 1) | 0));
  var muted = !!store.get('muted', false);
  var reduced = false;
  try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  /* audio: piano-ish tone from code, as the original */
  var AC = null;
  function audio() {
    if (muted) return null;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      return AC;
    } catch (e) { return null; }
  }
  function tone(freq, dur, type, vol) {
    var ac = audio(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  }
  function playNote(f, vol) {
    tone(f, 0.5, 'triangle', vol); tone(f * 2, 0.25, 'sine', vol * 0.31); tone(f * 3, 0.12, 'sine', vol * 0.125);
  }
  function sndWrong() { tone(110, 0.6, 'sawtooth', 0.12); tone(116, 0.6, 'square', 0.05); }
  function sndWin() { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, 0.25, 'triangle', 0.12); }, i * 120); }); }
  function sndLose() { [392, 330, 262].forEach(function (f, i) { setTimeout(function () { tone(f, 0.3, 'triangle', 0.1); }, i * 150); }); }

  function seeded(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function freq(n) {
    var m = n.match(/^([A-G])(#?)(\d)$/);
    var base = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] ? 1 : 0);
    return 440 * Math.pow(2, (base + (+m[3] - 4) * 12) / 12);
  }
  /* original lane walk: the lane follows the melody, seeded for races */
  function makeRows(songIdx, n, rng) {
    var notes = SONGS[songIdx].notes.split(' '), rows = [];
    var lane = Math.floor(rng() * LANES), prevF = 0;
    for (var i = 0; i < n; i++) {
      var f = freq(notes[i % notes.length]);
      var next = prevF ? lane + (f > prevF * 1.01 ? 1 : f < prevF * 0.99 ? -1 : (rng() < 0.5 ? 1 : -1)) : lane;
      if (next < 0) next = 1 + Math.floor(rng() * 2);
      if (next >= LANES) next = LANES - 2 - Math.floor(rng() * 2);
      if (rng() < 0.25) next = Math.floor(rng() * LANES);
      rows.push({ lane: next, f: f, hit: false, hitT: 0 });
      lane = next; prevF = f;
    }
    return rows;
  }

  /* ---------- state ---------- */
  var mode = null;      /* 'solo' | 'cpu' | 'duo' | 'online' */
  var phase = 'menu';   /* 'count' | 'run' | 'waitfin' | 'over' */
  var players = [];     /* 1 solo, 2 race (0 = host/left, 1 = guest/right) */
  var raceTime = 0, countT = 0, endT = 0, winner = -1, paused = false;
  var rid = 0, raceSeed = 1, raceSong = 0, acc = 0;
  var finishTimes = [0, 0];

  function makePlayer(i, rows) {
    return {
      i: i, rows: rows, idx: 0, scroll: 0, scrollFrom: 0, scrollT: 1,
      speed: 0, time: 0, started: false, fail: null, failT: 0,
      stumble: 0, ripples: [], cpuNext: 0, vel: 0,
      auth: null /* online rival: {idx, scroll, st, at} */
    };
  }
  function cloneRows(rows) {
    return rows.map(function (r) { return { lane: r.lane, f: r.f, hit: false, hitT: 0 }; });
  }
  function myIdx() { return mode === 'online' && room && !room.isHost ? 1 : 0; }
  function names() {
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    if (mode === 'cpu') return ['You', 'CPU'];
    if (mode === 'online') return room && room.isHost ? ['You', 'Rival'] : ['Rival', 'You'];
    return ['You'];
  }
  function scoreLine() {
    var nm = names();
    if (mode === 'solo') {
      var p = players[0];
      return soloMode === 0 ? p.time.toFixed(2) + 's · ' + p.idx + '/50' : p.idx + ' tiles';
    }
    return GLYPH[0] + ' ' + nm[0] + ' ' + players[0].idx + '/' + RACE_TILES +
      ' – ' + players[1].idx + '/' + RACE_TILES + ' ' + GLYPH[1] + ' ' + nm[1] +
      ' · ' + raceTime.toFixed(1) + 's';
  }

  function startSolo() {
    mode = 'solo'; winner = -1; paused = false;
    store.set('mode', soloMode); store.set('song', song);
    store.set('played', store.get('played', 0) + 1);
    var rows = makeRows(song, soloMode === 0 ? RACE_TILES : 400, Math.random);
    players = [makePlayer(0, rows)];
    raceTime = 0; phase = 'run';
    showStage(); updateHud();
  }
  function startRace(m, seed, songIdx, countMs) {
    mode = m; winner = -1; paused = false;
    raceSeed = seed; raceSong = songIdx;
    finishTimes = [0, 0];
    var base = makeRows(songIdx, RACE_TILES, seeded(seed));
    players = [makePlayer(0, cloneRows(base)), makePlayer(1, cloneRows(base))];
    players[1].cpuNext = cpuInterval();
    raceTime = 0; countT = countMs == null ? 900 : countMs;
    phase = 'count';
    showStage(); updateHud();
  }
  function cpuInterval() {
    return (1 / CPU_RATE[level]) * (0.75 + Math.random() * 0.5);
  }
  function startCpu() {
    store.set('song', song); store.set('level', level);
    store.set('played', store.get('played', 0) + 1);
    startRace('cpu', (Math.random() * 1e9) | 0, song);
  }
  function startDuo() {
    store.set('song', song);
    store.set('played', store.get('played', 0) + 1);
    startRace('duo', (Math.random() * 1e9) | 0, song);
  }

  /* ---------- tapping ---------- */
  function tapSolo(lane, y) {
    var p = players[0];
    if (phase !== 'run' || p.fail) return;
    var r = p.rows[p.idx];
    if (!r) return;
    if (lane === r.lane) {
      r.hit = true; r.hitT = 0; playNote(r.f, 0.16); p.idx++;
      if (!p.started) { p.started = true; p.speed = soloMode === 0 ? 3.6 : 2.6; }
      if (!reduced) p.ripples.push({ lane: lane, y: y, t: 0 });
      if (soloMode === 0 && p.idx >= p.rows.length) soloWin();
    } else {
      p.fail = { lane: lane, row: p.idx }; p.failT = 0; sndWrong();
    }
    updateHud();
  }
  function soloWin() {
    phase = 'over'; endT = 0.7;
    var p = players[0], t = +p.time.toFixed(2), k = 'time' + song;
    var best = store.get(k, 0), rec = !best || t < best;
    if (rec) store.set(k, t);
    sndWin();
    pendingEnd = function () {
      showOverlay('Solo · Classic · ' + SONGS[song].name,
        rec && best ? 'New best time!' : 'Song complete!',
        'You played all 50 tiles in ' + t.toFixed(2) + 's (' + (50 / t).toFixed(1) +
        ' tiles/s).' + (best ? ' Best: ' + Math.min(best, t).toFixed(2) + 's.' : ''),
        'Play again', function () { hideOverlay(); startSolo(); });
    };
  }
  function soloLose() {
    phase = 'over'; endT = 0.3;
    var p = players[0], rec = false;
    if (soloMode === 1) {
      var best = store.get('arcade', 0);
      rec = p.idx > best;
      if (rec) store.set('arcade', p.idx);
    }
    sndLose();
    pendingEnd = function () {
      showOverlay('Solo · ' + (soloMode === 0 ? 'Classic' : 'Arcade') + ' · ' + SONGS[song].name,
        soloMode === 1 ? (rec ? 'New record!' : 'Missed a tile') : 'Wrong note!',
        soloMode === 0
          ? 'You reached tile ' + p.idx + ' of 50 in ' + p.time.toFixed(2) + 's.'
          : 'You played ' + p.idx + ' tiles. Top speed ' + p.speed.toFixed(1) + ' rows/s. Best: ' + store.get('arcade', 0) + '.',
        'Play again', function () { hideOverlay(); startSolo(); });
    };
  }
  var pendingEnd = null;

  /* race tap: applied the same frame it is pressed, on every screen */
  function tapRace(i, lane, y, fromNet) {
    var p = players[i];
    if (!p || phase !== 'run' || winner >= 0 || p.stumble > 0 || p.idx >= RACE_TILES) return false;
    var r = p.rows[p.idx];
    if (!r) return false;
    if (lane === r.lane) {
      r.hit = true; r.hitT = 0; p.idx++;
      p.scrollFrom = p.scroll; p.scrollT = reduced ? 1 : 0;
      if (reduced) p.scroll = p.idx;
      playNote(r.f, i === myIdx() || mode === 'duo' ? 0.16 : 0.05);
      if (!reduced) p.ripples.push({ lane: lane, y: y, t: 0 });
      if (p.idx >= RACE_TILES) raceFinished(i);
    } else {
      p.stumble = STUMBLE; p.fail = { lane: lane, row: p.idx }; p.failT = 0;
      if (i === myIdx() || mode === 'duo') sndWrong();
    }
    updateHud();
    return true;
  }
  function raceFinished(i) {
    finishTimes[i] = raceTime;
    if (mode === 'online' && room && !room.isHost && i === 1) {
      /* predicted finish: the host referee confirms the order */
      phase = 'waitfin';
      showOverlay('Online race', 'Finished!',
        'You played all 50 tiles in ' + raceTime.toFixed(2) + 's. Waiting for the referee…',
        'Waiting…', function () {});
      return;
    }
    endRace(i);
    if (mode === 'online' && room && room.isHost && net) {
      net.event('finish', { k: 'finish', w: i, ft: finishTimes.slice(), rid: rid });
    }
  }
  function endRace(w) {
    if (phase === 'over') return;
    winner = w; phase = 'over'; endT = 0.9;
    var nm = names();
    if (nm[w] === 'You' || mode === 'duo') sndWin(); else sndLose();
    pendingEnd = function () {
      var title = mode === 'duo' ? nm[w] + ' wins!' : nm[w] === 'You' ? 'You win!' : 'Rival wins';
      if (mode === 'cpu' && w === 1) title = 'Computer wins';
      var text = GLYPH[0] + ' ' + nm[0] + ' ' + players[0].idx + '/' + RACE_TILES +
        ' – ' + players[1].idx + '/' + RACE_TILES + ' ' + GLYPH[1] + ' ' + nm[1] +
        ' on ' + SONGS[raceSong].name + '. Winning time ' +
        (finishTimes[w] ? finishTimes[w].toFixed(2) + 's' : raceTime.toFixed(2) + 's') + '.';
      if (mode === 'online') {
        againMe = againPeer = false;
        showOverlay('Online race', title, text, 'Rematch', function () {
          againMe = true;
          ovPrimary.textContent = againPeer ? 'Starting…' : 'Waiting for rival…';
          if (net) net.event('again', { k: 'again' });
          if (room && room.isHost && againPeer) hostRematch();
        });
      } else {
        showOverlay(mode === 'duo' ? '2 players' : 'vs Computer · ' + LEVELS[level],
          title, text, 'Race again', function () {
            hideOverlay();
            if (mode === 'duo') startDuo(); else startCpu();
          });
      }
    };
    updateHud();
  }

  /* ---------- simulation step (fixed 120/s) ---------- */
  function step(dt) {
    if (!mode || phase === 'menu') return;
    var i, p;
    for (i = 0; i < players.length; i++) {
      p = players[i];
      p.ripples = p.ripples.filter(function (r) { r.t += dt; return r.t < 0.5; });
      p.rows.forEach(function (r) { if (r.hit) r.hitT += dt; });
      if (p.stumble > 0) { p.stumble = Math.max(0, p.stumble - dt); p.failT += dt; if (p.stumble === 0) p.fail = null; }
      if (p.scrollT < 1) {
        p.scrollT = Math.min(1, p.scrollT + dt / 0.12);
        var e = 1 - Math.pow(1 - p.scrollT, 2);
        p.scroll = p.scrollFrom + (p.idx - p.scrollFrom) * e;
      }
    }
    if (phase === 'count') {
      countT -= dt * 1000;
      if (countT <= 0) { phase = 'run'; tone(1047, 0.12, 'triangle', 0.05); }
      return;
    }
    if (phase === 'over') {
      if (endT > 0) { endT -= dt; if (endT <= 0 && pendingEnd) { var f = pendingEnd; pendingEnd = null; f(); } }
      return;
    }
    if (mode === 'solo') {
      p = players[0];
      if (p.fail) {
        p.failT += dt;
        if (p.fail.missed) p.scroll += (p.fail.row - 0.6 - p.scroll) * Math.min(1, dt * 8);
        if (p.failT > 1.1) soloLose();
        return;
      }
      if (!p.started) return;
      p.time += dt;
      if (soloMode === 1) p.speed = Math.min(9, 2.6 + p.idx * 0.025);
      p.scroll += p.speed * dt;
      if (p.scroll > p.idx + 0.85) {
        p.fail = { lane: p.rows[p.idx].lane, row: p.idx, missed: true };
        p.failT = 0; sndWrong();
      }
      return;
    }
    /* race */
    raceTime += dt;
    if (mode === 'cpu' && phase === 'run' && winner < 0) {
      p = players[1];
      if (p.stumble <= 0 && p.idx < RACE_TILES) {
        p.cpuNext -= dt;
        if (p.cpuNext <= 0) {
          var lane = p.rows[p.idx].lane;
          if (Math.random() < CPU_ERR[level]) lane = (lane + 1 + ((Math.random() * 3) | 0)) % LANES;
          tapRace(1, lane, 0);
          p.cpuNext = cpuInterval() + (p.stumble > 0 ? STUMBLE : 0);
        }
      }
    }
  }

  /* computer calibration with the same rates/errors (seeded) */
  function simCpu(lvl, seed) {
    var rng = seeded(seed), t = 0, idx = 0;
    while (idx < RACE_TILES) {
      t += (1 / CPU_RATE[lvl]) * (0.75 + rng() * 0.5);
      if (rng() < CPU_ERR[lvl]) t += STUMBLE; else idx++;
    }
    return t;
  }

  /* ---------- online ---------- */
  var room = null, net = null;
  var againMe = false, againPeer = false, waitShown = false;
  var guestCopy = { idx: 0, stumbleUntil: 0 }; /* host: validated guest progress */
  var lastOwnTapAt = 0;

  function setupPayload() {
    return { k: 'setup', rid: rid, seed: raceSeed, song: raceSong, cd: Math.round(countT) };
  }
  function hostState() {
    var p = players[0];
    return {
      rid: rid, seed: raceSeed, song: raceSong, ph: phase,
      idx: p.idx, scroll: Math.round(p.scroll * 1000) / 1000,
      st: p.stumble > 0 ? 1 : 0, win: winner, ft: finishTimes.slice(),
      gidx: guestCopy.idx, t: Math.round(raceTime * 100) / 100
    };
  }
  function guestState() {
    var p = players[1];
    return {
      rid: rid, idx: p.idx, scroll: Math.round(p.scroll * 1000) / 1000,
      st: p.stumble > 0 ? 1 : 0, t: Math.round(raceTime * 100) / 100
    };
  }
  function applyAuth(i, d, age) {
    var p = players[i];
    if (!p || d.idx == null) return;
    var now = performance.now();
    if (p.auth && d.idx > p.auth.idx) {
      var dtS = Math.max(0.03, (now - p.auth.at) / 1000);
      var v = clamp((d.idx - p.auth.idx) / dtS, 0, 6);
      p.vel = p.vel ? p.vel * 0.6 + v * 0.4 : v;
    }
    p.auth = { idx: d.idx, scroll: d.scroll || 0, st: !!d.st, at: now - age };
    p.idx = Math.max(p.idx, d.idx);
    for (var r = 0; r < Math.min(d.idx, RACE_TILES); r++) {
      if (!p.rows[r].hit) { p.rows[r].hit = true; p.rows[r].hitT = 1; }
    }
    if (d.st && p.stumble <= 0) { p.stumble = 0.4; p.fail = { lane: p.rows[Math.min(p.idx, RACE_TILES - 1)].lane, row: p.idx }; }
    updateHud();
  }
  function drawScroll(i) {
    var p = players[i];
    if (!p) return 0;
    if (mode === 'online' && i !== myIdx() && p.auth) {
      var ext = Math.min(100, Math.max(0, performance.now() - p.auth.at)) / 1000;
      return Math.min(p.auth.idx, p.auth.scroll + p.vel * ext);
    }
    return p.scroll;
  }
  function guestApplyState(d, age) {
    if (!d || mode !== 'online' || !room || room.isHost) return;
    if (waitShown) { waitShown = false; hideOverlay(); }
    if (d.rid !== rid) {
      rid = d.rid;
      againMe = againPeer = false;
      startRace('online', d.seed, d.song, 900);
      hideOverlay(); showStage();
      return;
    }
    applyAuth(0, d, age);
    /* reconcile my predicted board with the host-validated progress */
    var me = players[1];
    if (d.gidx != null && d.gidx < me.idx && performance.now() - lastOwnTapAt > 400) {
      for (var r = d.gidx; r < me.idx; r++) me.rows[r].hit = false;
      me.idx = d.gidx; me.scroll = d.gidx; me.scrollFrom = d.gidx; me.scrollT = 1;
      if (phase === 'waitfin') { phase = 'run'; hideOverlay(); }
    }
    if (d.win != null && d.win >= 0 && phase !== 'over') {
      finishTimes = (d.ft || finishTimes).slice();
      hideOverlay();
      endRace(d.win);
    }
  }
  function onNetEvent(type, d, age) {
    if (mode !== 'online' || !room) return;
    if (type === 'tap' && room.isHost) {
      /* referee: validate the guest's tap against the shared sequence */
      if (!d || d.rid !== rid || phase !== 'run' || winner >= 0) return;
      if (d.n !== guestCopy.idx) return;
      var row = players[1].rows[guestCopy.idx];
      if (!row) return;
      if (d.lane === row.lane) {
        guestCopy.idx++;
        if (guestCopy.idx >= RACE_TILES) {
          players[1].idx = RACE_TILES;
          finishTimes[1] = raceTime;
          endRace(1);
          if (net) net.event('finish', { k: 'finish', w: 1, ft: finishTimes.slice(), rid: rid });
        }
      } else {
        guestCopy.stumbleUntil = raceTime + STUMBLE;
      }
    } else if (type === 'setup' && !room.isHost) {
      if (d.rid === rid && phase !== 'over') return;
      rid = d.rid;
      againMe = againPeer = false;
      startRace('online', d.seed, d.song, Math.max(200, (d.cd || 900) - age));
      hideOverlay(); showStage();
    } else if (type === 'finish' && !room.isHost) {
      if (d.rid !== rid || phase === 'over') return;
      finishTimes = (d.ft || finishTimes).slice();
      players[d.w].idx = RACE_TILES;
      hideOverlay();
      endRace(d.w);
    } else if (type === 'again') {
      againPeer = true;
      if (room.isHost && againMe) hostRematch();
      else if (phase === 'over') ovPrimary.textContent = 'Rematch — rival is ready!';
    }
  }
  function hostRematch() {
    againMe = againPeer = false;
    rid++;
    guestCopy = { idx: 0, stumbleUntil: 0 };
    hideOverlay();
    startRace('online', (Math.random() * 1e9) | 0, song, 900);
    if (net) net.event('setup', setupPayload());
  }
  function leaveOnline() {
    if (net) { try { net.destroy(); } catch (e) {} net = null; }
    if (room) { try { room.leave(); } catch (e) {} room = null; }
    $('ping').classList.add('hidden');
  }
  function startOnline(r) {
    room = r;
    againMe = againPeer = false; waitShown = false;
    store.set('song', song);
    store.set('played', store.get('played', 0) + 1);
    if (room.isHost) {
      rid = 1;
      guestCopy = { idx: 0, stumbleUntil: 0 };
      startRace('online', (Math.random() * 1e9) | 0, song, 1200);
    } else {
      rid = 0;
      startRace('online', 1, song, 60000); /* placeholder until host setup */
      phase = 'count';
    }
    $('ping').classList.remove('hidden');
    net = window.PewPlayNet.create(room, {
      pingEl: $('ping'),
      getState: function () { return room.isHost ? hostState() : guestState(); },
      onState: function (d, age) {
        if (room.isHost) { if (d && d.rid === rid) applyAuth(1, d, age); }
        else guestApplyState(d, age);
      },
      onEvent: onNetEvent
    });
    net.probe('p0', function () { return [drawScroll(0), 0]; });
    net.probe('p1', function () { return [drawScroll(1), 0]; });
    net.probe('ball', function () {
      return [Math.max(drawScroll(0), drawScroll(1)), 0];
    });
    room.on('player-left', function () {
      if (mode === 'online' && phase !== 'over') {
        phase = 'over'; pendingEnd = null;
        showOverlay('Online race', 'Your rival left',
          'The race ended early. Head back and find a new rival!', 'Main menu', openMenu);
      }
    });
    room.on('closed', function () {
      if (mode === 'online' && phase !== 'over') {
        phase = 'over'; pendingEnd = null;
        showOverlay('Online race', 'Race closed', 'The host closed the race.', 'Main menu', openMenu);
      }
    });
    if (room.isHost) net.event('setup', setupPayload());
  }

  /* ---------- drawing ---------- */
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var geo = { w: 0, h: 0, dpr: 1 };
  var boards = []; /* rect per player, for pointer input */
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function resize() {
    var r = canvas.parentElement.getBoundingClientRect();
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(50, Math.round(r.width * dpr));
    canvas.height = Math.max(50, Math.round(r.height * dpr));
    geo = { w: r.width, h: r.height, dpr: dpr };
  }
  window.addEventListener('resize', resize);

  function layoutBoards() {
    var W = geo.w, H = geo.h, gap = 14;
    /* zero bars: the HUD floats, so boards start below it and stay
       inset from every edge (portrait scoreboard sits on row two) */
    var top = W < 640 ? 168 : (H < 520 ? 102 : 122);
    var mx = W < 640 ? 14 : 22, availH = H - top - 18, availW = W - mx * 2;
    boards = [];
    if (mode === 'solo') {
      var bw = Math.min(availW, Math.max(availH * 0.72, W * 0.34));
      if (W < 640) bw = availW;
      boards[0] = { x: (W - bw) / 2, y: top, w: bw, h: availH };
    } else if (mode === 'duo') {
      var dw = (availW - gap) / 2;
      boards[0] = { x: mx, y: top, w: dw, h: availH };
      boards[1] = { x: mx + dw + gap, y: top, w: dw, h: availH };
    } else {
      var me = myIdx(), rv = 1 - me;
      if (W >= 620) {
        var mw = (availW - gap) * 0.58, rw = (availW - gap) * 0.42;
        boards[me] = { x: mx, y: top, w: mw, h: availH };
        boards[rv] = { x: mx + mw + gap, y: top, w: rw, h: availH };
      } else {
        var rh = (availH - gap) * 0.32, mh = (availH - gap) * 0.68;
        boards[rv] = { x: W * 0.24, y: top, w: W * 0.52, h: rh };
        boards[me] = { x: mx, y: top + rh + gap, w: availW, h: mh };
      }
    }
  }
  function boardGeom(rect) {
    var labelH = 30, frame = 9;
    return {
      x: rect.x + frame, y: rect.y + labelH + frame,
      w: rect.w - frame * 2, h: rect.h - labelH - frame * 2 - 8,
      labelH: labelH, frame: frame
    };
  }
  function drawBoard(i) {
    var p = players[i], rect = boards[i];
    if (!p || !rect) return;
    var dark = isDark(), nm = names();
    var g = boardGeom(rect);
    var lw = g.w / LANES, rh = g.h / 4.2;
    var scroll = drawScroll(i);
    var bot = g.y + g.h;
    /* wooden frame + label */
    var wood = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
    if (dark) { wood.addColorStop(0, '#33200f'); wood.addColorStop(1, '#1d1108'); }
    else { wood.addColorStop(0, '#4a2e18'); wood.addColorStop(1, '#2e1a0d'); }
    ctx.fillStyle = wood;
    roundRect(rect.x, rect.y, rect.w, rect.h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(233,196,106,.35)'; ctx.lineWidth = 1;
    roundRect(rect.x + 2.5, rect.y + 2.5, rect.w - 5, rect.h - 5, 10); ctx.stroke();
    ctx.fillStyle = ACCENT[i];
    ctx.fillRect(rect.x + 10, rect.y + rect.h - 6, rect.w - 20, 3);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillStyle = '#f6efe0';
    var label = GLYPH[i] + ' ' + nm[i] + '  ' + p.idx + '/' + (mode === 'solo' && soloMode === 1 ? '∞' : RACE_TILES);
    if (mode === 'solo') label = SONGS[song].name + ' · ' + SONGS[song].by;
    ctx.fillText(label, rect.x + 12, rect.y + 16);
    if (mode !== 'solo' && p.stumble > 0) {
      ctx.textAlign = 'right'; ctx.fillStyle = '#ff8a7a';
      ctx.fillText('Stumble!', rect.x + rect.w - 12, rect.y + 16);
    }
    /* ivory */
    var iv = ctx.createLinearGradient(0, g.y, 0, bot);
    iv.addColorStop(0, dark ? '#e9dfc9' : '#f8f1e1');
    iv.addColorStop(1, dark ? '#d8c9a8' : '#eadfc6');
    ctx.fillStyle = iv; ctx.fillRect(g.x, g.y, g.w, g.h);
    for (var k = 1; k < LANES; k++) {
      ctx.fillStyle = 'rgba(120,100,70,.35)';
      ctx.fillRect(g.x + k * lw - 0.5, g.y, 1, g.h);
    }
    ctx.fillStyle = '#7a1a1e'; ctx.fillRect(g.x, g.y - 3, g.w, 5);
    /* tiles */
    ctx.save();
    ctx.beginPath(); ctx.rect(g.x, g.y, g.w, g.h); ctx.clip();
    var total = p.rows.length;
    var first = Math.max(0, Math.floor(scroll) - 1);
    var last = Math.min(total - 1, Math.ceil(scroll + 5));
    /* finish area */
    if (mode !== 'solo' || soloMode === 0) {
      var fy = bot - (total - scroll) * rh;
      if (fy > g.y) {
        ctx.fillStyle = 'rgba(233,196,106,.35)';
        ctx.fillRect(g.x, g.y, g.w, fy - g.y);
        ctx.fillStyle = '#7a5a1a'; ctx.textAlign = 'center';
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.fillText('Finish', g.x + g.w / 2, Math.max(g.y + 16, fy - 22));
      }
    }
    for (var r = first; r <= last; r++) drawTile(p, r, g, lw, rh, bot, scroll);
    /* fail flash */
    if (p.fail) {
      var fy1 = bot - (p.fail.row - scroll) * rh;
      ctx.globalAlpha = Math.floor(p.failT * 8) % 2 ? 0.85 : 0.45;
      ctx.fillStyle = '#d8352f';
      ctx.fillRect(g.x + p.fail.lane * lw + 1.5, fy1 - rh, lw - 3, rh - 2);
      ctx.globalAlpha = 1;
    }
    /* ripples */
    p.ripples.forEach(function (rp) {
      var x = g.x + (rp.lane + 0.5) * lw;
      var y = rp.y && rp.y > g.y && rp.y < bot ? rp.y : bot - rh * 0.8;
      ctx.strokeStyle = 'rgba(180,130,30,' + (1 - rp.t * 2) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, lw * 0.2 + rp.t * lw, 0, 7); ctx.stroke();
    });
    ctx.restore();
    /* progress */
    if (mode !== 'solo' || soloMode === 0) {
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      ctx.fillRect(g.x, rect.y + rect.h - 14, g.w, 3);
      ctx.fillStyle = ACCENT[i];
      ctx.fillRect(g.x, rect.y + rect.h - 14, g.w * Math.min(1, p.idx / RACE_TILES), 3);
    }
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  function drawTile(p, r, g, lw, rh, bot, scroll) {
    var row = p.rows[r];
    var y1 = bot - (r - scroll) * rh, y0 = y1 - rh;
    if (y0 > bot || y1 < g.y) return;
    var x = g.x + row.lane * lw + 1.5, w = lw - 3;
    if (row.hit) {
      var a = clamp(1 - row.hitT * 1.5, 0.15, 1);
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = '#5a5248';
      roundRect(x + 3, y0 + 3, w - 6, rh - 6, 6); ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    roundRect(x + 2, y0 + 4, w, rh - 2, 7); ctx.fill();
    var gr = ctx.createLinearGradient(x, y0, x + w, y1);
    gr.addColorStop(0, '#3a3a40'); gr.addColorStop(0.25, '#141418'); gr.addColorStop(1, '#050507');
    ctx.fillStyle = gr;
    roundRect(x, y0, w, rh - 2, 7); ctx.fill();
    var hl = ctx.createLinearGradient(0, y0, 0, y0 + rh * 0.45);
    hl.addColorStop(0, 'rgba(255,255,255,.22)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    roundRect(x + 4, y0 + 3, w - 8, rh * 0.42, 5); ctx.fill();
    if (r === p.idx && phase === 'run') {
      ctx.strokeStyle = ACCENT[p.i]; ctx.lineWidth = 2.5;
      roundRect(x + 1, y0 + 1, w - 2, rh - 4, 6); ctx.stroke();
    }
    if (r === 0 && p.idx === 0 && mode === 'solo' && !p.started) {
      ctx.fillStyle = '#e9c46a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.min(20, w * 0.22) + 'px system-ui, sans-serif';
      ctx.fillText('START', x + w / 2, (y0 + y1) / 2);
    }
  }
  function draw() {
    if (!mode) return;
    var dark = isDark();
    ctx.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
    var bg = ctx.createRadialGradient(geo.w / 2, geo.h * 0.3, 0, geo.w / 2, geo.h / 2, Math.max(geo.w, geo.h) * 0.85);
    if (dark) { bg.addColorStop(0, '#2c1e13'); bg.addColorStop(1, '#120b06'); }
    else { bg.addColorStop(0, '#f3e7d3'); bg.addColorStop(1, '#d9c08e'); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, geo.w, geo.h);
    /* stage floor: warm planks under the keyboard, soft spotlight */
    ctx.fillStyle = dark ? 'rgba(0,0,0,.28)' : 'rgba(122,84,40,.16)';
    ctx.fillRect(0, geo.h * 0.86, geo.w, geo.h * 0.14);
    ctx.strokeStyle = dark ? 'rgba(233,196,106,.10)' : 'rgba(90,58,28,.22)';
    ctx.lineWidth = 1;
    for (var px = 0; px < geo.w; px += 92) {
      ctx.beginPath(); ctx.moveTo(px, geo.h * 0.86); ctx.lineTo(px - 26, geo.h); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, geo.h * 0.86); ctx.lineTo(geo.w, geo.h * 0.86); ctx.stroke();
    var spot = ctx.createRadialGradient(geo.w / 2, geo.h * 0.42, 0, geo.w / 2, geo.h * 0.42, Math.max(geo.w, geo.h) * 0.55);
    spot.addColorStop(0, dark ? 'rgba(255,226,160,.10)' : 'rgba(255,248,225,.35)');
    spot.addColorStop(1, 'rgba(255,248,225,0)');
    ctx.fillStyle = spot; ctx.fillRect(0, 0, geo.w, geo.h);
    /* red stage curtains framing the keyboard on wide screens */
    if (geo.w > 700) {
      var cw = Math.min(64, geo.w * 0.055);
      [0, geo.w - cw].forEach(function (cx0) {
        var cg = ctx.createLinearGradient(cx0, 0, cx0 + cw, 0);
        cg.addColorStop(0, dark ? '#4d1013' : '#7a1a1e');
        cg.addColorStop(0.5, dark ? '#6d161b' : '#9c2229');
        cg.addColorStop(1, dark ? '#3d0c0f' : '#5d1216');
        ctx.fillStyle = cg; ctx.fillRect(cx0, 0, cw, geo.h);
        ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 2;
        for (var fx = cx0 + 9; fx < cx0 + cw; fx += 13) {
          ctx.beginPath(); ctx.moveTo(fx, 0); ctx.lineTo(fx, geo.h); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(233,196,106,.85)';
        ctx.fillRect(cx0, geo.h * 0.62, cw, 5); /* gold tieback */
      });
    }
    layoutBoards();
    if (mode !== 'solo') drawBoard(1 - myIdx() === 0 && mode === 'duo' ? 1 : (mode === 'duo' ? 1 : 1 - myIdx()));
    drawBoard(mode === 'duo' ? 0 : myIdx());
    if (phase === 'count' && mode !== 'solo') {
      banner(mode === 'online' && rid === 0 ? 'Waiting for host…' : 'Ready…',
        SONGS[raceSong].name + ' · first to ' + RACE_TILES + ' tiles' +
        (mode === 'duo' ? ' · P1 A S D F · P2 J K L ;' : ' · tap the black keys, D F J K'));
    } else if (phase === 'over' && winner >= 0 && endT > 0) {
      var nm = names();
      banner(mode === 'duo' ? nm[winner] + ' wins!' : nm[winner] === 'You' ? 'You win!' : nm[winner] + ' wins',
        scoreLine());
    }
  }
  function banner(big, small) {
    var dark = isDark();
    ctx.fillStyle = dark ? 'rgba(26,16,9,.78)' : 'rgba(255,250,238,.88)';
    ctx.fillRect(0, geo.h / 2 - 52, geo.w, 104);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = dark ? '#f6efe0' : '#2a1d12';
    ctx.font = '900 ' + Math.round(clamp(geo.w * 0.055, 24, 42)) + 'px system-ui, sans-serif';
    ctx.fillText(big, geo.w / 2, geo.h / 2 - 16);
    ctx.font = '700 ' + Math.round(clamp(geo.w * 0.028, 12, 16)) + 'px system-ui, sans-serif';
    ctx.fillStyle = dark ? 'rgba(246,239,224,.85)' : 'rgba(42,29,18,.8)';
    ctx.fillText(small, geo.w / 2, geo.h / 2 + 24);
  }

  /* ---------- main loop: fixed-step simulation ---------- */
  var lastFrame = performance.now(), hudTick = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (net && mode === 'online') net.frame(dt);
    if (!mode) return;
    if (!paused) {
      acc += dt;
      var guard = 0;
      while (acc >= STEP && guard++ < 24) { acc -= STEP; step(STEP); }
      if (acc > STEP * 8) acc = 0;
    }
    if (mode === 'online' && net && (phase === 'run' || phase === 'count')) {
      var silence = net.silence();
      if (silence > 15000 && rid > 0) {
        phase = 'over'; pendingEnd = null;
        showOverlay('Online race', 'Connection lost',
          'No word from your rival for 15 seconds, so the race ended.', 'Main menu', openMenu);
      } else if (silence > 4000 && !waitShown && phase === 'run') {
        waitShown = true;
        showOverlay('Online race', 'Waiting for your rival…',
          'The connection went quiet. The race keeps running.', 'Keep waiting', function () {
            waitShown = false; hideOverlay();
          });
      }
    }
    hudTick += dt;
    if (hudTick > 0.1) { hudTick = 0; updateHud(); }
    draw();
  }
  requestAnimationFrame(frame);

  /* ---------- shell / HUD / overlay ---------- */
  var startEl = $('start'), hudModeEl = $('hud-mode'), scoreEl = $('scoreboard'), stageEl = $('stage');
  var overlay = $('overlay'), ovTitle = $('ov-title'), ovName = $('ov-name'), ovText = $('ov-text');
  var ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary');
  var primaryFn = null;
  function showOverlay(eyebrow, title, text, primaryLabel, fn) {
    ovTitle.textContent = eyebrow;
    ovName.textContent = title;
    ovText.textContent = text;
    ovPrimary.textContent = primaryLabel;
    primaryFn = fn;
    overlay.classList.remove('hidden');
    ovPrimary.focus();
  }
  function hideOverlay() { overlay.classList.add('hidden'); }
  ovPrimary.addEventListener('click', function () { ovPrimary.blur(); if (primaryFn) primaryFn(); });
  ovSecondary.addEventListener('click', function () { ovSecondary.blur(); openMenu(); });
  var lastHud = '';
  function updateHud() {
    if (!mode || !players.length) return;
    var s = scoreLine();
    if (s === lastHud) return;
    lastHud = s;
    var nm = names();
    if (mode === 'solo') {
      var p = players[0];
      scoreEl.classList.add('solo');
      $('sb-right').classList.add('hidden');
      if (soloMode === 0) {
        $('sb-name-l').textContent = '● Time';
        $('sb-score-l').textContent = p.time.toFixed(2) + 's';
        $('sb-sub-l').textContent = p.started ? 'clock running' : 'tap a key to start';
        $('sb-mid-top').textContent = 'TILES';
        $('sb-mid-main').textContent = p.idx + '/50';
        $('sb-mid-sub').textContent = 'finish the song';
      } else {
        $('sb-name-l').textContent = '● Tiles';
        $('sb-score-l').textContent = p.idx;
        $('sb-sub-l').textContent = 'endless';
        $('sb-mid-top').textContent = 'SPEED';
        $('sb-mid-main').textContent = p.speed.toFixed(1);
        $('sb-mid-sub').textContent = 'rows per second';
      }
    } else {
      scoreEl.classList.remove('solo');
      $('sb-right').classList.remove('hidden');
      $('sb-name-l').textContent = GLYPH[0] + ' ' + nm[0];
      $('sb-name-r').textContent = GLYPH[1] + ' ' + nm[1];
      $('sb-score-l').textContent = players[0].idx;
      $('sb-score-r').textContent = players[1].idx;
      $('sb-sub-l').textContent = players[0].stumble > 0 ? 'stumble!' : 'of 50 tiles';
      $('sb-sub-r').textContent = players[1].stumble > 0 ? 'stumble!' : 'of 50 tiles';
      $('sb-mid-top').textContent = 'FIRST TO 50';
      $('sb-mid-main').textContent = raceTime.toFixed(1) + 's';
      var d = players[0].idx - players[1].idx;
      $('sb-mid-sub').textContent = d === 0 ? 'level' :
        nm[d > 0 ? 0 : 1] + ' +' + Math.abs(d);
    }
  }
  function showStage() {
    startEl.classList.add('hidden');
    hudModeEl.classList.remove('hidden');
    scoreEl.classList.remove('hidden');
    stageEl.classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    $('hud-mode-name').textContent =
      mode === 'solo' ? 'Solo · ' + (soloMode === 0 ? 'Classic' : 'Arcade')
      : mode === 'cpu' ? 'vs Computer · ' + LEVELS[level]
      : mode === 'duo' ? '2 players' : 'Online race';
    $('hud-mode-sub').textContent =
      (mode === 'solo' ? SONGS[song].name + ' · ' + SONGS[song].by
        : SONGS[raceSong].name + ' · ' + SONGS[raceSong].by) +
      (mode === 'solo' ? (soloMode === 0 ? ' · 50 tiles' : ' · endless') : ' · first to 50');
    lastHud = '';
    resize();
  }
  function openMenu() {
    leaveOnline();
    mode = null; phase = 'menu'; paused = false; pendingEnd = null;
    hideOverlay();
    hudModeEl.classList.add('hidden');
    scoreEl.classList.add('hidden');
    stageEl.classList.add('hidden');
    startEl.classList.remove('hidden');
    $('btn-pause').classList.add('hidden');
    syncSegs();
    updateRecord();
  }
  function updateRecord() {
    var best = store.get('time' + song, 0), arc = store.get('arcade', 0);
    var bits = [];
    if (best) bits.push('Best Classic ' + SONGS[song].name + ': ' + best + 's');
    if (arc) bits.push('Best Arcade: ' + arc + ' tiles');
    bits.push('Games played: ' + store.get('played', 0));
    $('record').textContent = bits.join(' · ');
  }
  function togglePause() {
    if (!mode || phase === 'over' || phase === 'menu') return;
    if (mode === 'online') {
      showOverlay('Online race', 'Paused view',
        'The race keeps running online — your rival is still tapping!', 'Back to the race', hideOverlay);
      return;
    }
    if (paused) { paused = false; hideOverlay(); return; }
    paused = true;
    showOverlay('Paused', 'Take a breath',
      'Score — ' + scoreLine() + '. Resume when you are ready.', 'Resume', function () {
        paused = false; hideOverlay();
      });
  }
  $('btn-pause').addEventListener('click', function () { this.blur(); togglePause(); });
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && mode && mode !== 'online' && phase === 'run' && !paused) togglePause();
    if (document.hidden) hiddenAt = performance.now();
    else if (hiddenAt && performance.now() - hiddenAt > 15000 && room) openMenu();
    if (!document.hidden) hiddenAt = 0;
  });
  window.addEventListener('pagehide', function () { if (room) { try { room.leave(); } catch (e) {} } });

  /* ---------- input ---------- */
  function pressLane(i, lane, y) {
    if (!mode || paused || phase !== 'run') return;
    if (mode === 'solo') { tapSolo(lane, y); return; }
    var before = players[i] ? players[i].idx : 0;
    var ok = tapRace(i, lane, y);
    if (ok && mode === 'online' && room && !room.isHost && i === 1 && net) {
      lastOwnTapAt = performance.now();
      net.event('tap', { k: 'tap', lane: lane, n: before, rid: rid });
    }
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (!mode || paused) return;
    e.preventDefault();
    var r = canvas.getBoundingClientRect();
    var x = e.clientX - r.left, y = e.clientY - r.top;
    layoutBoards();
    for (var i = 0; i < boards.length; i++) {
      var rect = boards[i];
      if (!rect || x < rect.x || x > rect.x + rect.w || y < rect.y || y > rect.y + rect.h) continue;
      if (mode !== 'duo' && i !== myIdx()) return;
      var g = boardGeom(rect);
      if (y < g.y) return;
      var lane = clamp(Math.floor((x - g.x) / (g.w / LANES)), 0, LANES - 1);
      pressLane(i, lane, y);
      return;
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.code === 'Escape' && fsElement()) return; /* Esc esce dal fullscreen, niente pausa */
      if (mode && phase !== 'menu') { e.preventDefault(); togglePause(); }
      return;
    }
    if (e.code === 'KeyM') { toggleSound(); return; }
    if (!mode || paused || e.repeat) return;
    var soloKeys = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };
    if (mode === 'duo') {
      var p1 = { KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };
      var p2 = { KeyJ: 0, KeyK: 1, KeyL: 2, Semicolon: 3, Digit7: 0, Digit8: 1, Digit9: 2, Digit0: 3 };
      if (p1[e.code] !== undefined) pressLane(0, p1[e.code], 0);
      else if (p2[e.code] !== undefined) pressLane(1, p2[e.code], 0);
    } else if (soloKeys[e.code] !== undefined) {
      if (/^Arrow/.test(e.code)) e.preventDefault();
      pressLane(myIdx(), soloKeys[e.code], 0);
    }
  });

  /* ---------- start screen wiring ---------- */
  function syncSegs() {
    document.querySelectorAll('.seg-btn.song').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.song === song));
    });
    document.querySelectorAll('.seg-btn.solo').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.solo === soloMode));
    });
    document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.level === level));
    });
  }
  document.querySelectorAll('.seg-btn.song').forEach(function (b) {
    b.addEventListener('click', function () {
      song = +b.dataset.song; store.set('song', song); syncSegs(); updateRecord(); b.blur();
    });
  });
  document.querySelectorAll('.seg-btn.solo').forEach(function (b) {
    b.addEventListener('click', function () {
      soloMode = +b.dataset.solo; store.set('mode', soloMode); syncSegs(); b.blur();
    });
  });
  document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
    b.addEventListener('click', function () {
      level = +b.dataset.level; store.set('level', level); syncSegs(); b.blur();
    });
  });
  $('btn-solo').addEventListener('click', function () { this.blur(); startSolo(); });
  $('btn-cpu').addEventListener('click', function () { this.blur(); startCpu(); });
  $('btn-duo').addEventListener('click', function () { this.blur(); startDuo(); });
  $('btn-online').addEventListener('click', function () {
    this.blur();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({
      game: 'tap-tiles', max: 2, title: 'Play online', gameTitle: 'Tap Tiles',
      onReady: startOnline, onCancel: openMenu
    });
  });
  var soundBtn = $('btn-sound');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  function toggleSound() {
    muted = !muted; store.set('muted', muted); syncSound();
    if (!muted) tone(660, 0.06, 'triangle', 0.04);
  }
  soundBtn.addEventListener('click', function () { toggleSound(); this.blur(); });

  /* fullscreen: pulsante rosso dentro il gioco, anche in menu.
     Safari iPhone non ha il fullscreen degli elementi: nascosto.
     Se la richiesta viene rifiutata (iframe) si nasconde. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    this.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  /* scene arrangement for screenshots + state for headless tests */
  function arrange(n) {
    if (n === 0) {
      soloMode = 0; song = 0; startSolo();
      var p = players[0];
      p.started = true; p.idx = 18; p.scroll = 17.35; p.time = 6.42; p.speed = 0; /* frozen for the shot */
      for (var i = 0; i < 18; i++) { p.rows[i].hit = true; p.rows[i].hitT = i > 15 ? 0.1 : 2; }
      phase = 'run';
    } else if (n === 1) {
      song = 0; startRace('duo', 424242, 0, 0);
      phase = 'run'; raceTime = 7.3;
      preset(0, 21); preset(1, 19);
    } else {
      song = 1; level = 2; startRace('cpu', 777, 1, 0);
      phase = 'run'; raceTime = 9.1;
      preset(0, 32); preset(1, 30); players[1].cpuNext = 999;
    }
    showStage(); updateHud();
  }
  function preset(i, idx) {
    var p = players[i];
    p.idx = idx; p.scroll = idx; p.scrollFrom = idx; p.scrollT = 1; p.started = true;
    for (var r = 0; r < idx; r++) { p.rows[r].hit = true; p.rows[r].hitT = r > idx - 3 ? 0.1 : 2; }
  }
  window.__tap = {
    state: function () {
      return {
        mode: mode, phase: phase, song: song, soloMode: soloMode, level: level,
        raceSong: raceSong, winner: winner, paused: paused, raceTime: raceTime,
        countT: Math.round(countT), rid: rid,
        players: players.map(function (p) {
          return {
            idx: p.idx, scroll: p.scroll, drawScroll: drawScroll(p.i),
            stumble: p.stumble, started: p.started, time: p.time,
            nextLane: p.rows[p.idx] ? p.rows[p.idx].lane : -1,
            lanes: p.rows.slice(0, RACE_TILES).map(function (r) { return r.lane; })
          };
        }),
        online: mode === 'online' ? { host: !!(room && room.isHost), myIdx: myIdx() } : null
      };
    },
    nextLane: function () {
      var p = players[myIdx()];
      return p && p.rows[p.idx] ? p.rows[p.idx].lane : -1;
    },
    arrange: arrange,
    simCpu: simCpu
  };

  $('btn-pause').classList.add('hidden');
  syncSegs();
  syncSound();
  updateRecord();
  resize();
})();
