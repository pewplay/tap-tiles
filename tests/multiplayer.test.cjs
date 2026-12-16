// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// tap-tiles online relay, finto Firebase semantica RTDB vera, diretto off.
// Due gare complete 50 tasti stessa sequenza + rivincita doppio consenso
// (ospite accetta per primo) giocata fino in fondo, vincitore invertito.
// Match 1 vince l'host (ospite: tap corretti + un tap sbagliato validato/
// rifiutato dall'host arbitro in relay, inciampo), match 2 vince l'ospite
// (tap previsti in locale + evento tap in relay + traguardo previsto
// confermato dall'arbitro). Tap da tastiera D/F/J/K leggendo nextLane
// dalla sonda __tap.state() della propria pagina.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }
const KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 760 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => { delete window.RTCPeerConnection; });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');

  const dom = p => p.evaluate(() => ({
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    eyebrow: document.getElementById('ov-title').textContent,
    name: document.getElementById('ov-name').textContent,
    text: document.getElementById('ov-text').textContent,
    primary: document.getElementById('ov-primary').textContent,
    hud: document.getElementById('scoreboard').textContent.replace(/\s+/g,' ').trim(),
    stats: window.__pewplayNetStats ? window.__pewplayNetStats() : null,
    p0: window.__pewplayNetProbes && window.__pewplayNetProbes.p0 ? window.__pewplayNetProbes.p0() : null,
    p1: window.__pewplayNetProbes && window.__pewplayNetProbes.p1 ? window.__pewplayNetProbes.p1() : null,
    tap: window.__tap ? window.__tap.state() : null,
  }));

  let joinH = null, joinG = null;
  for (let i = 0; i < 100; i++) {
    const [h, g] = await Promise.all([dom(host), dom(guest)]);
    if (h.tap && g.tap && h.tap.online && g.tap.online && h.stats && g.stats &&
        h.tap.players.length === 2 && g.tap.players.length === 2 &&
        g.tap.rid === h.tap.rid && g.tap.rid >= 1) { joinH = h; joinG = g; break; }
    await sleep(150);
  }
  const lanesEq = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const joinLanesEq = !!(joinH && joinG && lanesEq(joinH.tap.players[0].lanes, joinG.tap.players[1].lanes)
    && lanesEq(joinH.tap.players[0].lanes, joinH.tap.players[1].lanes));
  console.log('join HOST rid', joinH && joinH.tap.rid, 'phase', joinH && joinH.tap.phase, 'hud', joinH && joinH.hud,
    'GUEST rid', joinG && joinG.tap.rid, 'phase', joinG && joinG.tap.phase, 'hud', joinG && joinG.hud,
    'sameSequence', joinLanesEq, 'errors', errCount);
  logs.slice(0, 5).forEach(l => console.log(l));
  for (const p of [host, guest]) await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });

  async function playMatch(label, winner) {
    const t0 = Date.now();
    const winPage = winner === 'host' ? host : guest;
    const losePage = winner === 'host' ? guest : host;
    const winIdx = winner === 'host' ? 0 : 1;
    const loseIdx = 1 - winIdx;
    let loserTaps = 0, loserWrong = false, loserStumbleSeen = false, sawWaitfin = false, lastLoserAt = 0;
    for (let i = 0; i < 1500; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      const winDom = winner === 'host' ? h : g;
      const loseDom = winner === 'host' ? g : h;
      if (g.overlay && g.name === 'Finished!') sawWaitfin = true;
      if (h.overlay && g.overlay && h.primary === 'Rematch' && g.primary === 'Rematch' &&
          /You win!|Rival wins/.test(h.name) && /You win!|Rival wins/.test(g.name)) {
        console.log(label, 'finished in', ((Date.now() - t0) / 1000).toFixed(1), 's loserTaps', loserTaps,
          'loserWrong', loserWrong, 'loserStumbleSeen', loserStumbleSeen, 'sawWaitfin', sawWaitfin,
          'HOST', h.name, '|', h.text, ' GUEST', g.name, '|', g.text, 'errors', errCount);
        return { h, g, loserTaps, loserWrong, loserStumbleSeen, sawWaitfin };
      }
      if (loseDom.tap && loseDom.tap.players[loseIdx] && loseDom.tap.players[loseIdx].stumble > 0) loserStumbleSeen = true;
      // perdente: qualche tap giusto (e uno sbagliato) a ritmo lento
      if (loseDom.tap && loseDom.tap.phase === 'run' && loserTaps < 8 && Date.now() - lastLoserAt > 650) {
        const me = loseDom.tap.players[loseIdx];
        if (me && me.nextLane >= 0 && me.stumble <= 0) {
          const wrong = loserTaps === 3 && !loserWrong;
          await losePage.keyboard.press(KEYS[wrong ? (me.nextLane + 1) % 4 : me.nextLane]);
          if (wrong) loserWrong = true; else loserTaps++;
          lastLoserAt = Date.now();
        }
      }
      // vincitore: tap giusto a ogni giro
      if (winDom.tap && winDom.tap.phase === 'run') {
        const me = winDom.tap.players[winIdx];
        if (me && me.nextLane >= 0 && me.idx < 50) await winPage.keyboard.press(KEYS[me.nextLane]);
      }
      await sleep(85);
    }
    console.log(label, 'TIMEOUT', JSON.stringify(await dom(host)), JSON.stringify(await dom(guest)));
    return null;
  }

  const end1 = await playMatch('match1', 'host');

  let rematchStarted = false, end2 = null, rematchLanesEq = false;
  if (end1) {
    await guest.click('#ov-primary');
    await sleep(900);
    const gWait = await dom(guest);
    console.log('rematch guest waiting:', gWait.overlay, '|', gWait.primary, 'errors', errCount);
    await host.click('#ov-primary');
    for (const p of [host, guest]) await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    for (let i = 0; i < 100 && !rematchStarted; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (!h.overlay && !g.overlay && h.tap && g.tap && h.tap.rid === g.tap.rid && h.tap.rid > end1.h.tap.rid &&
          h.tap.players[0].idx === 0 && h.tap.players[1].idx === 0 &&
          g.tap.players[0].idx === 0 && g.tap.players[1].idx === 0) {
        rematchStarted = true;
        rematchLanesEq = lanesEq(h.tap.players[0].lanes, g.tap.players[1].lanes);
        console.log('rematch rid', h.tap.rid, 'hud HOST', h.hud, 'GUEST', g.hud, 'sameSequence', rematchLanesEq);
      } else await sleep(150);
    }
    console.log('rematch started:', rematchStarted, 'errors', errCount);
    if (rematchStarted) end2 = await playMatch('match2', 'guest');
  }

  const mirrored = (e, winner) => {
    if (!e || !e.loserWrong || !e.loserStumbleSeen || e.loserTaps < 5) return false;
    const mh = e.h.text.match(/^● (You|Rival) (\d+)\/50 – (\d+)\/50 ■ (You|Rival) on (.+)\. Winning time ([\d.]+)s\.$/);
    const mg = e.g.text.match(/^● (You|Rival) (\d+)\/50 – (\d+)\/50 ■ (You|Rival) on (.+)\. Winning time ([\d.]+)s\.$/);
    if (!mh || !mg) return false;
    const scoreOk = mh[2] === mg[2] && mh[3] === mg[3] && mh[5] === mg[5];
    const winOk = winner === 'host'
      ? (e.h.name === 'You win!' && e.g.name === 'Rival wins' && mh[2] === '50' && +mh[3] < 50)
      : (e.h.name === 'Rival wins' && e.g.name === 'You win!' && +mh[2] < 50 && mh[3] === '50');
    return scoreOk && winOk;
  };
  const statsH = (await dom(host)).stats, statsG = (await dom(guest)).stats;
  console.log('stats HOST', JSON.stringify(statsH), 'GUEST', JSON.stringify(statsG));
  const ok = !!(joinH && joinG && joinLanesEq && end1 && end2 && rematchStarted && rematchLanesEq
    && mirrored(end1, 'host') && mirrored(end2, 'guest')
    && statsH && statsG && statsH.direct === false && statsG.direct === false);
  console.log('complete:', ok, 'mirrored1', mirrored(end1, 'host'), 'mirrored2', mirrored(end2, 'guest'));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
