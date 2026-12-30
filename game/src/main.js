// THAWLINE — curling on a lake that is melting under you.
// One strange rule: your brush does not just polish the ice, it MELTS a glowing
// channel into it, and a sliding stone is pulled along the channel you sweep.
// Every end the thaw creeps one ring closer: melt pools grow, thin ice cracks,
// and a stone that stops on deep melt sinks before scoring. Curl fast — the
// lake is taking the house back, one end at a time.
//
// Full curling underneath: 8 stones a side per end, hammer, free-guard zone,
// guards / draws / takeouts, sweeping that cuts friction and steers, an AI skip
// with three personalities, 5 weathers, 8 ends, extra end if tied.
// Static files only: canvas-drawn art, WebAudio sound, no network, no assets.

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let viewScale = 1, viewOX = 0, viewOY = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  viewScale = Math.min(canvas.width / W, canvas.height / H);
  viewOX = (canvas.width - W * viewScale) / 2;
  viewOY = (canvas.height - H * viewScale) / 2;
}
addEventListener('resize', resize); resize();

// ---------- seeded rng (screenshot scenes are reproducible) ----------
const params = new URLSearchParams(location.search);
let seed = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const rr = (a, b) => a + rnd() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- sheet geometry (metres; y=0 hack, y=HOUSE_Y button) ----------
const SHEET_W = 4.75, HOUSE_Y = 38, HOUSE_R = 1.83, STONE_R = 0.145;
const HOG_Y = 31.5, BACK_Y = HOUSE_Y + 1.83, TEE_Y = HOUSE_Y;
// perspective projection: sheet (x,y) -> screen
function proj(x, y) {
  const t = clamp((y + 4) / 47, 0, 1);                    // 0 near, 1 far
  const scale = lerp(215, 82, Math.pow(t, 0.66));   // px per metre
  const sy = lerp(792, 306, Math.pow(t, 0.62));
  return { x: W / 2 + x * scale, y: sy, s: scale };
}
const unprojY = (sy) => { // invert sy roughly for aiming
  let lo = 0, hi = 44;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; (proj(0, m).y > sy) ? lo = m : hi = m; }
  return (lo + hi) / 2;
};

// ---------- teams, rivals, weather ----------
const YOU = { name: 'YOU · Skip Mara', short: 'YOU', color: '#e63946', dark: '#8f1d2c', skin: '#f2c49b', hair: '#3a2418', coat: '#c62839' };
const RIVALS = [
  { name: 'Old Fenwick', title: 'the patient guard-builder', color: '#1d6fb8', dark: '#0f3f6e', skin: '#e8b58c', hair: '#d9d9d9', coat: '#17557f', err: 0.34, powerErr: 0.55, style: 'guard' },
  { name: 'Sister Alba', title: 'draws to the button, always', color: '#1d6fb8', dark: '#0f3f6e', skin: '#8a5a3b', hair: '#14100c', coat: '#17557f', err: 0.20, powerErr: 0.34, style: 'draw' },
  { name: 'CAPTAIN RIME', title: 'takeout artist, no mercy', color: '#1d6fb8', dark: '#0f3f6e', skin: '#f6d7b8', hair: '#e8eef4', coat: '#0d2c4a', err: 0.11, powerErr: 0.20, style: 'hit' },
];
const WEATHERS = [
  { name: 'Clear dusk', icon: '☀', fric: 1.0, wind: 0, thaw: 1.0, note: 'honest ice, no excuses' },
  { name: 'Snowfall', icon: '❄', fric: 1.18, wind: 0, thaw: 0.6, note: 'snow grabs the stone: throw harder' },
  { name: 'Lake wind →', icon: '➤', fric: 1.0, wind: 0.055, thaw: 0.9, note: 'crosswind pushes every stone right' },
  { name: '← Lake wind', icon: '◀', fric: 1.0, wind: -0.055, thaw: 0.9, note: 'crosswind pushes every stone left' },
  { name: 'Warm sun', icon: '☼', fric: 0.88, wind: 0, thaw: 1.9, note: 'fast ice, and the thaw races' },
  { name: 'Freezing fog', icon: '≋', fric: 1.06, wind: 0, thaw: 0.5, note: 'slow ice, the lake holds its breath' },
];

// ---------- game state ----------
const G = {
  screen: 'title',           // title | play | endcard | over
  paused: false, help: false, muted: false,
  rival: RIVALS[1], rivalIdx: 1, endsTotal: 8,
  end: 1, hammer: 'you', score: { you: 0, foe: 0 }, endScores: [],
  stones: [],                // {x,y,vx,vy,team,spin,moving,sunk,trail:[]}
  thrown: { you: 0, foe: 0 }, turn: 'you',
  phase: 'aim',              // aim | charge | slide | settle | aiThink
  aimX: 0, aimY: HOUSE_Y, power: 0, spinDir: 1,
  weather: WEATHERS[0], thaw: 0.12, pools: [], cracks: [],
  sweeping: false, brushX: 0, brushTrail: [],
  clock: 0, shotClock: 45, message: '', subMessage: '', msgT: 0,
  lastShot: '', commentary: 'The lake is listening.',
  stats: { takeouts: 0, draws: 0, sunk: 0, best: 99 },
  aiTimer: 0, aiPlan: null, shake: 0, time: 0,
  menuSel: 0,
};
const teamOf = (t) => t === 'you' ? YOU : G.rival;
const stonesLeft = (t) => 8 - G.thrown[t];
function say(msg, sub = '') { G.message = msg; G.subMessage = sub; G.msgT = 3.2; statusEl.textContent = msg + ' ' + sub; }

function newMatch() {
  G.end = 1; G.score = { you: 0, foe: 0 }; G.endScores = [];
  G.hammer = rnd() < 0.5 ? 'you' : 'foe';
  G.stats = { takeouts: 0, draws: 0, sunk: 0, best: 99 };
  startEnd();
  G.screen = 'play';
  say(`End 1 of ${G.endsTotal} — ${G.hammer === 'you' ? 'you hold the hammer' : G.rival.name + ' holds the hammer'}`,
      'Aim with the mouse · hold CLICK or SPACE to charge · release to throw');
}
function startEnd() {
  G.stones = []; G.thrown = { you: 0, foe: 0 };
  G.turn = G.hammer === 'you' ? 'foe' : 'you';   // non-hammer throws first
  G.weather = WEATHERS[Math.floor(rnd() * WEATHERS.length)];
  G.thaw = clamp(0.10 + (G.end - 1) * 0.11, 0, 0.92);
  G.pools = []; G.cracks = [];
  const nPools = 2 + Math.floor(G.thaw * 6);
  for (let i = 0; i < nPools; i++) {
    G.pools.push({ x: rr(-2.1, 2.1), y: rr(14, 41.5), rx: rr(0.35, 0.8) * (0.6 + G.thaw), ry: rr(0.8, 2.2) * (0.6 + G.thaw), deep: rnd() < G.thaw * 0.8 });
  }
  for (let i = 0; i < 26; i++) {
    const x = rr(-3.4, 3.4), y = rr(2, 43);
    G.cracks.push({ x, y, a: rr(0, 6.28), len: rr(0.4, 1.8) * (0.4 + G.thaw) });
  }
  G.phase = G.turn === 'you' ? 'aim' : 'aiThink';
  G.aiTimer = 1.4; G.shotClock = 45; G.brushTrail = [];
  G.commentary = `${G.weather.icon} ${G.weather.name} — ${G.weather.note}. Thaw at ${Math.round(G.thaw * 100)}%.`;
}
function poolAt(x, y) {
  for (const p of G.pools) {
    const dx = (x - p.x) / p.rx, dy = (y - p.y) / p.ry;
    if (dx * dx + dy * dy < 1) return p;
  }
  return null;
}

// ---------- physics ----------
const BASE_FRIC = 0.105; // m/s^2 deceleration on honest ice
function throwStone(team, aimX, power01, spinDir) {
  // power01: 0..1 -> release speed; a draw to the button needs ~2.83 m/s
  const speed = lerp(1.55, 4.6, power01);
  const dx = aimX - 0, dy = HOUSE_Y - 0;
  const len = Math.hypot(dx, dy);
  const st = {
    x: 0, y: 0.6, vx: dx / len * speed, vy: dy / len * speed,
    team, spin: spinDir, moving: true, sunk: false, trail: [], born: G.time,
    hitSomething: false,
  };
  G.stones.push(st);
  G.thrown[team]++;
  G.phase = 'slide'; G.sweeping = false; G.brushTrail = [];
  sfx.release();
  return st;
}
function stepPhysics(dt) {
  let anyMoving = false;
  for (const st of G.stones) {
    if (!st.moving || st.sunk) continue;
    anyMoving = true;
    const sp = Math.hypot(st.vx, st.vy);
    if (sp < 0.012) { st.vx = st.vy = 0; st.moving = false; continue; }
    // friction: weather, melt pools, swept channel
    let fric = BASE_FRIC * G.weather.fric;
    const pool = poolAt(st.x, st.y);
    if (pool) fric *= pool.deep ? 2.6 : 1.7;
    const swept = G.sweeping && st === G.stones[G.stones.length - 1] && st.team === G.turn;
    if (swept) fric *= 0.42;
    // curl: lateral acceleration grows as the stone slows (real curling behaviour)
    const curl = st.spin * 0.028 * clamp(1.6 - sp * 0.45, 0.25, 1.5) * (swept ? 0.35 : 1);
    const px = -st.vy / sp, py = st.vx / sp;
    st.vx += px * curl * dt + G.weather.wind * dt;
    st.vy += py * curl * dt;
    // THAWLINE rule: the melt channel pulls the stone toward the brush line
    if (swept) st.vx += clamp((G.brushX - st.x) * 1.9, -0.55, 0.55) * dt;
    const nsp = Math.max(0, sp - fric * dt);
    st.vx *= nsp / sp; st.vy *= nsp / sp;
    st.x += st.vx * dt; st.y += st.vy * dt;
    if (st.trail.length === 0 || dist(st, st.trail[st.trail.length - 1]) > 0.35)
      st.trail.push({ x: st.x, y: st.y });
    if (Math.abs(st.x) > SHEET_W / 2 + STONE_R || st.y > BACK_Y + 2.5) {
      st.moving = false; st.out = true;
    }
  }
  // stone-stone collisions (equal mass, near-elastic)
  for (let i = 0; i < G.stones.length; i++) for (let j = i + 1; j < G.stones.length; j++) {
    const a = G.stones[i], b = G.stones[j];
    if (a.sunk || b.sunk || a.out || b.out) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = STONE_R * 2;
    if (d > 0.0001 && d < min) {
      const nx = dx / d, ny = dy / d, overlap = (min - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const imp = -vn * 0.96;
        a.vx -= imp * nx; a.vy -= imp * ny;
        b.vx += imp * nx; b.vy += imp * ny;
        a.moving = b.moving = true;
        const mover = Math.hypot(a.vx, a.vy) > Math.hypot(b.vx, b.vy) ? a : b;
        if (Math.abs(vn) > 0.25) { sfx.clack(Math.abs(vn)); G.shake = Math.min(6, Math.abs(vn) * 3); }
        if (a.team !== b.team) (a.born > b.born ? a : b).hitSomething = true;
      }
    }
  }
  return anyMoving;
}
function settleShot() {
  // remove out-of-play stones; hog-line violation; free-guard zone; sinking
  const thrown = G.stones[G.stones.length - 1];
  const totalThrown = G.thrown.you + G.thrown.foe;
  for (const st of G.stones) {
    if (st.out) { st.sunk = true; continue; }
    if (st === thrown && !st.hitSomething && st.y < HOG_Y - STONE_R && Math.abs(st.y - 0.6) > 1) {
      st.sunk = true; G.lastShot = 'Hogged! Short of the hog line — stone removed.';
    }
  }
  // free guard zone: first 4 stones, opponent guard in the zone cannot be removed
  if (totalThrown <= 4 && thrown.hitSomething) {
    for (const st of G.stones) {
      if (st.team !== thrown.team && st.sunk && st.wasGuard) {
        st.sunk = false; st.x = st.guardX; st.y = st.guardY; st.vx = st.vy = 0;
        thrown.sunk = true;
        G.lastShot = 'Free-guard zone! Guard restored, thrown stone removed.';
      }
    }
  }
  for (const st of G.stones) {
    st.wasGuard = !st.sunk && st.y > HOG_Y && st.y < TEE_Y - HOUSE_R && Math.abs(st.x) < HOUSE_R;
    st.guardX = st.x; st.guardY = st.y;
  }
  // describe the shot
  const inHouse = G.stones.filter(s => !s.sunk && Math.hypot(s.x, s.y - HOUSE_Y) < HOUSE_R + STONE_R);
  if (!G.lastShot || G.phase !== 'settle') {
    if (thrown.hitSomething && thrown.team === 'you') G.stats.takeouts++;
    const dBtn = Math.hypot(thrown.x, thrown.y - HOUSE_Y);
    if (!thrown.sunk && dBtn < HOUSE_R) { G.lastShot = `Drawn into the house — ${dBtn.toFixed(2)} m from the button.`; if (thrown.team === 'you') { G.stats.draws++; G.stats.best = Math.min(G.stats.best, dBtn); } }
    else if (thrown.hitSomething) G.lastShot = 'Takeout! Stones scattered.';
    else if (!thrown.sunk && thrown.y > HOG_Y && thrown.y < TEE_Y - HOUSE_R) G.lastShot = 'Guard placed in front of the house.';
    else if (!thrown.sunk) G.lastShot = 'Stone in play.';
  }
  G.commentary = G.lastShot;
  nextTurn();
}
function nextTurn() {
  G.lastShot = '';
  if (G.thrown.you >= 8 && G.thrown.foe >= 8) return scoreEnd();
  G.turn = G.turn === 'you' ? 'foe' : 'you';
  if (stonesLeft(G.turn) <= 0) G.turn = G.turn === 'you' ? 'foe' : 'you';
  G.shotClock = 45; G.power = 0;
  G.phase = G.turn === 'you' ? 'aim' : 'aiThink';
  G.aiTimer = rr(1.1, 1.9); G.aiPlan = null;
}
function scoreEnd() {
  // stones on deep melt sink before scoring — the lake collects its toll
  let sank = 0;
  for (const st of G.stones) {
    if (st.sunk) continue;
    const pool = poolAt(st.x, st.y);
    if (pool && pool.deep && rnd() < 0.75) { st.sunk = true; st.sankInPool = true; sank++; if (st.team === 'you') G.stats.sunk++; }
  }
  const live = G.stones.filter(s => !s.sunk)
    .map(s => ({ s, d: Math.hypot(s.x, s.y - HOUSE_Y) }))
    .filter(o => o.d < HOUSE_R + STONE_R).sort((a, b) => a.d - b.d);
  let pts = 0, winner = null;
  if (live.length) {
    winner = live[0].s.team;
    for (const o of live) { if (o.s.team === winner) pts++; else break; }
  }
  if (winner) G.score[winner] += pts;
  G.endScores.push({ you: winner === 'you' ? pts : 0, foe: winner === 'foe' ? pts : 0 });
  const sinkNote = sank ? ` ${sank} stone${sank > 1 ? 's' : ''} sank through the melt.` : '';
  if (winner) G.hammer = winner === 'you' ? 'foe' : 'you';
  const done = G.end >= G.endsTotal && G.score.you !== G.score.foe;
  G.screen = done ? 'over' : 'endcard';
  say(winner ? `${winner === 'you' ? 'You take' : G.rival.name + ' takes'} ${pts} in end ${G.end}` : `Blank end ${G.end} — nobody scores`,
      `Score ${G.score.you}–${G.score.foe}.${sinkNote} ${done ? '' : 'Click / SPACE for the next end.'}`);
  if (winner === 'you') sfx.cheer(); else if (winner === 'foe') sfx.groan();
}
function nextEnd() {
  G.end++;
  if (G.end > G.endsTotal) { G.endsTotal = G.end; say('Tied! Extra end — winner takes the lake.'); }
  startEnd(); G.screen = 'play';
}

// ---------- AI skip ----------
function aiChoose() {
  const foe = G.stones.filter(s => !s.sunk && s.team === 'you');
  const mine = G.stones.filter(s => !s.sunk && s.team === 'foe');
  const inHouse = (arr) => arr.filter(s => Math.hypot(s.x, s.y - HOUSE_Y) < HOUSE_R + STONE_R)
    .sort((a, b) => Math.hypot(a.x, a.y - HOUSE_Y) - Math.hypot(b.x, b.y - HOUSE_Y));
  const yourBest = inHouse(foe)[0], myBest = inHouse(mine)[0];
  const lastStone = stonesLeft('foe') === 1;
  let kind = 'draw', tx = rr(-0.3, 0.3), ty = HOUSE_Y + rr(-0.4, 0.5), power = 0.42;
  const style = G.rival.style;
  if (yourBest && (!myBest || Math.hypot(yourBest.x, yourBest.y - HOUSE_Y) < Math.hypot(myBest.x, myBest.y - HOUSE_Y))) {
    if (style === 'hit' || lastStone || rnd() < 0.55) { kind = 'takeout'; tx = yourBest.x; ty = yourBest.y; power = rr(0.62, 0.8); }
    else { kind = 'draw'; tx = yourBest.x * 0.5; ty = HOUSE_Y - rr(0.2, 0.9); power = 0.40; }
  } else if (myBest && stonesLeft('you') > 0 && style !== 'hit') {
    kind = 'guard'; tx = myBest.x * 0.8; ty = HOUSE_Y - rr(2.6, 3.6); power = 0.335;
  } else if (style === 'guard' && G.thrown.foe < 3) {
    kind = 'guard'; tx = rr(-0.5, 0.5); ty = HOUSE_Y - rr(2.4, 3.4); power = 0.33;
  }
  // convert target distance to power: v = sqrt(2*fric*d), speed=lerp(1.55,4.6,p)
  const fric = BASE_FRIC * G.weather.fric;
  const needV = Math.sqrt(2 * fric * (ty + 2.2));
  power = clamp((needV - 1.55) / (4.6 - 1.55), 0.05, 1);
  if (kind === 'takeout') power = clamp(power + rr(0.16, 0.3), 0, 1);
  const err = G.rival.err;
  return {
    kind,
    aimX: tx + rr(-err, err) - G.weather.wind * 6,
    power: clamp(power + rr(-1, 1) * G.rival.powerErr * 0.09, 0.05, 1),
    spin: tx > 0.15 ? -1 : tx < -0.15 ? 1 : (rnd() < 0.5 ? 1 : -1),
  };
}

// ---------- WebAudio sound (all generated) ----------
let AC = null, slideGain = null;
function audio() {
  if (AC) return AC;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate * 2, buf = AC.createBuffer(1, len, AC.sampleRate);
    const d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.03 * w) / 1.03; d[i] = last * 3.2; }
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    slideGain = AC.createGain(); slideGain.gain.value = 0;
    src.connect(filt).connect(slideGain).connect(AC.destination); src.start();
    // gentle dusk pad
    const pad = AC.createGain(); pad.gain.value = 0.016; pad.connect(AC.destination);
    [196, 246.9, 293.7].forEach(f => {
      const o = AC.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const lfo = AC.createOscillator(); lfo.frequency.value = 0.07 + Math.random() * 0.05;
      const lg = AC.createGain(); lg.gain.value = 0.008;
      lfo.connect(lg).connect(pad.gain); o.connect(pad); o.start(); lfo.start();
    });
  } catch (e) { /* no audio */ }
  return AC;
}
function tone(f, dur, type = 'sine', vol = 0.12, slideTo = null) {
  if (G.muted || !audio()) return;
  const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  release() { tone(320, 0.25, 'triangle', 0.08, 180); },
  clack(v) { tone(1900 + v * 900, 0.09, 'square', Math.min(0.16, 0.05 + v * 0.09), 700); tone(240, 0.12, 'sine', 0.1, 120); },
  sweep() { tone(900 + Math.random() * 500, 0.07, 'sawtooth', 0.012, 1400); },
  cheer() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.1), i * 110)); },
  groan() { tone(220, 0.5, 'triangle', 0.09, 150); },
  crack() { tone(140, 0.3, 'square', 0.07, 60); },
  click() { tone(660, 0.06, 'triangle', 0.06); },
};

// ---------- input ----------
const mouse = { x: W / 2, y: 300, down: false };
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * (canvas.width / r.width);
  const py = (e.clientY - r.top) * (canvas.height / r.height);
  return { x: (px - viewOX) / viewScale, y: (py - viewOY) / viewScale };
}
canvas.addEventListener('mousemove', (e) => { const p = toGame(e); mouse.x = p.x; mouse.y = p.y; });
canvas.addEventListener('mousedown', (e) => { audio(); const p = toGame(e); mouse.x = p.x; mouse.y = p.y; mouse.down = true; press(); });
addEventListener('mouseup', () => { mouse.down = false; release(); });
canvas.addEventListener('touchstart', (e) => { audio(); const p = toGame(e.touches[0]); mouse.x = p.x; mouse.y = p.y; mouse.down = true; press(); e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchmove', (e) => { const p = toGame(e.touches[0]); mouse.x = p.x; mouse.y = p.y; e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchend', (e) => { mouse.down = false; release(); e.preventDefault(); }, { passive: false });
const keys = {};
addEventListener('keydown', (e) => {
  if (e.repeat) return; keys[e.key.toLowerCase()] = true; audio();
  const k = e.key.toLowerCase();
  if (k === 'p' || k === 'escape') { if (G.screen === 'play') G.paused = !G.paused; }
  if (k === 'm') G.muted = !G.muted;
  if (k === 'h') G.help = !G.help;
  if (k === 'a' || k === 'q' || k === 'arrowleft') G.spinDir = -1;
  if (k === 'd' || k === 'e' || k === 'arrowright') G.spinDir = 1;
  if (k === 'r' && G.screen === 'over') { G.screen = 'title'; }
  if (k === ' ' || k === 'enter') { press(); e.preventDefault(); }
  if (G.screen === 'title') {
    if (k === 'arrowup' || k === 'w') G.menuSel = (G.menuSel + 2) % 3;
    if (k === 'arrowdown' || k === 's') G.menuSel = (G.menuSel + 1) % 3;
    if (k === 'arrowleft' || k === 'arrowright') menuAdjust(k === 'arrowright' ? 1 : -1);
  }
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; if (e.key === ' ') release(); });
function menuAdjust(dir) {
  if (G.menuSel === 0) { G.rivalIdx = (G.rivalIdx + dir + 3) % 3; G.rival = RIVALS[G.rivalIdx]; }
  if (G.menuSel === 1) G.endsTotal = [4, 6, 8][([4, 6, 8].indexOf(G.endsTotal) + dir + 3) % 3];
  sfx.click();
}
function press() {
  if (G.screen === 'title') {
    // menu rows are clickable
    const rows = [430, 478, 526];
    for (let i = 0; i < 3; i++) if (Math.abs(mouse.y - rows[i]) < 22 && mouse.x > 340 && mouse.x < 940) {
      if (i === 2) { newMatch(); return; }
      G.menuSel = i; menuAdjust(mouse.x > W / 2 ? 1 : -1); return;
    }
    return;
  }
  if (G.screen === 'endcard') { nextEnd(); return; }
  if (G.screen === 'over') { G.screen = 'title'; return; }
  if (G.paused) { G.paused = false; return; }
  if (G.phase === 'aim' && G.turn === 'you') { G.phase = 'charge'; G.power = 0; }
  else if (G.phase === 'slide') G.sweeping = true;
}
function release() {
  if (G.screen !== 'play' || G.paused) return;
  if (G.phase === 'charge' && G.turn === 'you') {
    throwStone('you', G.aimX, G.power, G.spinDir);
    say('Stone away — HOLD to sweep-melt the channel!', 'Steer with the mouse: the stone chases your brush line');
  }
  G.sweeping = false;
}

// ---------- update ----------
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (!G.paused && !G.help) update(dt);
  draw();
}
function update(dt) {
  G.time += dt; G.clock += dt;
  if (G.msgT > 0) G.msgT -= dt;
  G.shake = Math.max(0, G.shake - dt * 18);
  if (G.screen !== 'play') { if (slideGain) slideGain.gain.value = 0; return; }
  // aim follows mouse (projected back onto the sheet)
  const ay = clamp(unprojY(mouse.y), 6, 43);
  const pAtAim = proj(0, ay);
  G.aimY = ay;
  G.aimX = clamp((mouse.x - W / 2) / pAtAim.s, -2.6, 2.6);
  G.brushX = clamp((mouse.x - W / 2) / proj(0, 30).s, -2.4, 2.4);
  if (G.phase === 'aim' && G.turn === 'you') {
    G.shotClock -= dt;
    if (G.shotClock <= 0) { throwStone('you', G.aimX, 0.42, G.spinDir); say('Shot clock! The stone goes anyway.'); }
  }
  if (G.phase === 'charge') G.power = clamp(G.power + dt * 0.55, 0, 1);
  if (G.phase === 'aiThink') {
    G.aiTimer -= dt;
    if (!G.aiPlan) G.aiPlan = aiChoose();
    if (G.aiTimer <= 0) {
      throwStone('foe', G.aiPlan.aimX, G.aiPlan.power, G.aiPlan.spin);
      say(`${G.rival.name} throws a ${G.aiPlan.kind}…`, 'Watch the line — you can sweep only your own stones');
    }
  }
  if (G.phase === 'slide') {
    const mover = G.stones[G.stones.length - 1];
    const aiSweep = mover.team === 'foe' && Math.hypot(mover.vx, mover.vy) > 0.4 && rnd() < 0.7;
    if (aiSweep) { G.sweeping = true; G.brushX = mover.x + (G.aiPlan ? clamp(G.aiPlan.aimX - mover.x, -0.4, 0.4) : 0); }
    else if (mover.team === 'foe') G.sweeping = false;
    if (G.sweeping && mover.moving) {
      G.brushTrail.push({ x: mover.x + (G.brushX - mover.x) * 0.4, y: mover.y + 0.55, t: G.time });
      if (G.brushTrail.length > 90) G.brushTrail.shift();
      if (Math.random() < 0.5) sfx.sweep();
    }
    let moving = false;
    const sub = 4;
    for (let i = 0; i < sub; i++) moving = stepPhysics(dt / sub) || moving;
    const sp = mover.moving ? Math.hypot(mover.vx, mover.vy) : 0;
    if (slideGain) slideGain.gain.value = G.muted ? 0 : clamp(sp * 0.05, 0, 0.14);
    if (!moving) { G.phase = 'settle'; G.sweeping = false; if (slideGain) slideGain.gain.value = 0; setTimeout(settleShot, 650); }
  } else if (slideGain) slideGain.gain.value = 0;
}

// ---------- drawing helpers ----------
function rr2(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function panel(x, y, w, h, fill = 'rgba(10,26,48,0.82)', stroke = 'rgba(160,210,255,0.55)') {
  rr2(x, y, w, h, 12); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size = 16, color = '#fff', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(6,18,36,0.55)'; ctx.fillText(str, x + 1.5, y + 1.5);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function ellipseAt(x, y, rx, ry, fill) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.29); ctx.fillStyle = fill; ctx.fill();
}

// scenery is pre-rendered once (mountains, pines, cabins, crowd, sky)
let scenery = null;
function buildScenery() {
  scenery = document.createElement('canvas'); scenery.width = W; scenery.height = H;
  const c = scenery.getContext('2d');
  const sky = c.createLinearGradient(0, 0, 0, 330);
  sky.addColorStop(0, '#1b2f5e'); sky.addColorStop(0.45, '#4a5fa5');
  sky.addColorStop(0.78, '#e8845c'); sky.addColorStop(1, '#f7b267');
  c.fillStyle = sky; c.fillRect(0, 0, W, 340);
  // aurora ribbons
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const y = 46 + i * 26 + Math.sin(x / 190 + i * 2.1) * 22;
      x === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
    }
    c.strokeStyle = `rgba(90,255,190,${0.20 - i * 0.05})`; c.lineWidth = 15 - i * 3; c.stroke();
  }
  // stars + moon
  for (let i = 0; i < 130; i++) { c.fillStyle = `rgba(255,255,255,${rr(0.25, 0.9)})`; c.fillRect(rr(0, W), rr(0, 190), 2, 2); }
  c.fillStyle = '#fdf6d8'; c.beginPath(); c.arc(1130, 74, 30, 0, 6.29); c.fill();
  c.fillStyle = '#2a4070'; c.beginPath(); c.arc(1116, 64, 26, 0, 6.29); c.fill();
  // mountain ranges
  const ridge = (base, amp, col, snow) => {
    c.beginPath(); c.moveTo(0, base);
    let x = 0;
    while (x < W) { const wSeg = rr(90, 210), peak = base - rr(amp * 0.45, amp); c.lineTo(x + wSeg / 2, peak); c.lineTo(x + wSeg, base - rr(0, amp * 0.25)); x += wSeg; }
    c.lineTo(W, base + 60); c.lineTo(0, base + 60); c.closePath(); c.fillStyle = col; c.fill();
    if (snow) { c.fillStyle = 'rgba(255,255,255,0.85)'; for (let i = 0; i < 40; i++) { const sx = rr(0, W), sy = base - rr(amp * 0.55, amp * 0.98); c.beginPath(); c.moveTo(sx - 16, sy + 14); c.lineTo(sx, sy); c.lineTo(sx + 16, sy + 14); c.closePath(); c.fill(); } }
  };
  ridge(300, 190, '#54679c', true);
  ridge(330, 130, '#3c4f7d', true);
  // frozen lake plain
  const lake = c.createLinearGradient(0, 300, 0, H);
  lake.addColorStop(0, '#b9d6ea'); lake.addColorStop(0.4, '#d7ecf7'); lake.addColorStop(1, '#eef8fd');
  c.fillStyle = lake; c.fillRect(0, 300, W, H - 300);
  // distant pressure ridges / ice shards
  for (let i = 0; i < 70; i++) {
    const x = rr(0, W), y = rr(308, 470), s = rr(4, 20) * (y - 290) / 180;
    c.fillStyle = `rgba(255,255,255,${rr(0.35, 0.8)})`;
    c.beginPath(); c.moveTo(x - s, y); c.lineTo(x, y - s * rr(0.7, 1.5)); c.lineTo(x + s, y); c.closePath(); c.fill();
  }
  // pine forest edges
  const pine = (x, y, s) => {
    c.fillStyle = '#5a3d24'; c.fillRect(x - s * 0.05, y - s * 0.22, s * 0.1, s * 0.22);
    for (let i = 0; i < 3; i++) {
      const wTier = s * (0.52 - i * 0.13), yTier = y - s * (0.18 + i * 0.3);
      c.fillStyle = ['#1e4d3a', '#27634a', '#2f7a58'][i];
      c.beginPath(); c.moveTo(x - wTier, yTier); c.lineTo(x, yTier - s * 0.42); c.lineTo(x + wTier, yTier); c.closePath(); c.fill();
    }
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath(); c.moveTo(x - s * 0.1, y - s * 0.94); c.lineTo(x, y - s * 1.08); c.lineTo(x + s * 0.1, y - s * 0.94); c.closePath(); c.fill();
  };
  for (let i = 0; i < 46; i++) { const t = i / 46; pine(lerp(6, 300, t) + rr(-14, 14), lerp(660, 318, Math.pow(t, 0.8)), lerp(150, 34, t)); }
  for (let i = 0; i < 46; i++) { const t = i / 46; pine(lerp(W - 6, W - 300, t) + rr(-14, 14), lerp(660, 318, Math.pow(t, 0.8)), lerp(150, 34, t)); }
  // cabins with lit windows
  const cabin = (x, y, s) => {
    c.fillStyle = '#6b4630'; c.fillRect(x - s, y - s * 0.8, s * 2, s * 0.8);
    c.fillStyle = '#4a2f20'; c.beginPath(); c.moveTo(x - s * 1.2, y - s * 0.8); c.lineTo(x, y - s * 1.5); c.lineTo(x + s * 1.2, y - s * 0.8); c.closePath(); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - s * 1.2, y - s * 0.86); c.lineTo(x, y - s * 1.56); c.lineTo(x + s * 1.2, y - s * 0.86); c.lineTo(x + s * 1.05, y - s * 0.8); c.lineTo(x, y - s * 1.42); c.lineTo(x - s * 1.05, y - s * 0.8); c.closePath(); c.fill();
    c.fillStyle = '#ffd97a'; c.fillRect(x - s * 0.55, y - s * 0.55, s * 0.4, s * 0.4); c.fillRect(x + s * 0.2, y - s * 0.55, s * 0.4, s * 0.4);
    c.fillStyle = 'rgba(255,217,122,0.25)'; c.beginPath(); c.ellipse(x, y + s * 0.12, s * 1.3, s * 0.22, 0, 0, 6.29); c.fill();
  };
  cabin(255, 352, 26); cabin(1030, 348, 30); cabin(150, 420, 40); cabin(1145, 430, 44);
  // crowd silhouettes along the sheet
  for (let i = 0; i < 90; i++) {
    const side = i % 2 ? 1 : -1, t = rnd();
    const p = proj(side * rr(4.3, 6.2), lerp(6, 42, t));
    const s = p.s * 0.026;
    c.fillStyle = `hsl(${Math.floor(rr(0, 360))} 45% ${Math.floor(rr(28, 55))}%)`;
    c.beginPath(); c.ellipse(p.x, p.y - s * 9, s * 3.4, s * 6, 0, 0, 6.29); c.fill();
    c.fillStyle = '#eec39a'; c.beginPath(); c.arc(p.x, p.y - s * 17, s * 3, 0, 6.29); c.fill();
    c.fillStyle = `hsl(${Math.floor(rr(0, 360))} 60% 40%)`;
    c.beginPath(); c.arc(p.x, p.y - s * 18.4, s * 3.1, 3.4, 6.0); c.fill();
  }
  // string lights over the far end
  for (const [x0, x1, yBase] of [[330, 950, 238]]) {
    c.strokeStyle = 'rgba(30,30,40,0.7)'; c.lineWidth = 2; c.beginPath();
    for (let x = x0; x <= x1; x += 10) { const t = (x - x0) / (x1 - x0); const y = yBase + Math.sin(t * Math.PI) * 26; x === x0 ? c.moveTo(x, y) : c.lineTo(x, y); }
    c.stroke();
    for (let i = 0; i <= 22; i++) {
      const t = i / 22, x = lerp(x0, x1, t), y = yBase + Math.sin(t * Math.PI) * 26 + 7;
      c.fillStyle = ['#ffd97a', '#ff9d76', '#9be7ff', '#ffb3d9'][i % 4];
      c.beginPath(); c.arc(x, y, 4.5, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,220,150,0.22)'; c.beginPath(); c.arc(x, y, 11, 0, 6.29); c.fill();
    }
  }
}
function drawSheet() {
  // sheet trapezoid with pebbled ice gradient
  const corners = [proj(-SHEET_W / 2, -2), proj(SHEET_W / 2, -2), proj(SHEET_W / 2, 44), proj(-SHEET_W / 2, 44)];
  const g = ctx.createLinearGradient(0, 190, 0, H);
  g.addColorStop(0, '#cfe9f7'); g.addColorStop(0.55, '#e8f6fd'); g.addColorStop(1, '#ffffff');
  ctx.beginPath();
  corners.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(70,140,190,0.8)'; ctx.lineWidth = 3; ctx.stroke();
  // thaw tint creeping in from the edges
  ctx.save(); ctx.clip();
  const tg = ctx.createRadialGradient(W / 2, 330, 120, W / 2, 430, 760);
  tg.addColorStop(0, 'rgba(64,180,220,0)');
  tg.addColorStop(1, `rgba(38,140,200,${0.12 + G.thaw * 0.4})`);
  ctx.fillStyle = tg; ctx.fillRect(0, 150, W, H - 150);
  // pebble sparkle
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 160; i++) {
    const p = proj(rr(-2.3, 2.3), rr(0, 43));
    ctx.fillRect(p.x, p.y, Math.max(1, p.s * 0.02), Math.max(1, p.s * 0.012));
  }
  ctx.restore();
  // lines: hog, tee, back, centre
  const line = (y, col, wdt = 3) => {
    const a = proj(-SHEET_W / 2, y), b = proj(SHEET_W / 2, y);
    ctx.strokeStyle = col; ctx.lineWidth = wdt;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  line(HOG_Y, 'rgba(230,57,70,0.85)', 4);
  line(TEE_Y, 'rgba(90,90,110,0.5)', 2);
  line(BACK_Y, 'rgba(90,90,110,0.65)', 3);
  const c0 = proj(0, -2), c1 = proj(0, 44);
  ctx.strokeStyle = 'rgba(90,90,110,0.35)'; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
  ctx.beginPath(); ctx.moveTo(c0.x, c0.y); ctx.lineTo(c1.x, c1.y); ctx.stroke(); ctx.setLineDash([]);
  const hog = proj(-SHEET_W / 2, HOG_Y);
  text('HOG LINE', hog.x - 8, hog.y, 13, '#c62839', 'right', 800);
  // house rings (perspective ellipses)
  const hp = proj(0, HOUSE_Y);
  const rings = [[1.83, '#2b6cb0'], [1.22, '#ffffff'], [0.61, '#e63946'], [0.15, '#ffffff']];
  for (const [r, col] of rings) {
    ellipseAt(hp.x, hp.y, r * hp.s, r * hp.s * 0.42, col);
    ctx.strokeStyle = 'rgba(40,70,110,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(hp.x, hp.y, r * hp.s, r * hp.s * 0.42, 0, 0, 6.29); ctx.stroke();
  }
  text('THE HOUSE', hp.x, hp.y - 1.83 * hp.s * 0.42 - 16, 14, '#17456e', 'center', 800);
  // melt pools + cracks
  for (const p of G.pools) {
    const sp = proj(p.x, p.y);
    const pg = ctx.createRadialGradient(sp.x, sp.y, 2, sp.x, sp.y, p.rx * sp.s);
    pg.addColorStop(0, p.deep ? 'rgba(10,80,150,0.88)' : 'rgba(70,170,225,0.55)');
    pg.addColorStop(1, 'rgba(120,210,245,0.10)');
    ctx.beginPath(); ctx.ellipse(sp.x, sp.y, p.rx * sp.s, p.ry * sp.s * 0.20, 0, 0, 6.29);
    ctx.fillStyle = pg; ctx.fill();
    if (p.deep) text('⚠ THIN ICE', sp.x, sp.y, Math.max(10, sp.s * 0.16), '#eaf7ff', 'center', 800);
  }
  ctx.strokeStyle = `rgba(30,90,140,${0.25 + G.thaw * 0.5})`; ctx.lineWidth = 1.4;
  for (const cr of G.cracks) {
    const a = proj(cr.x, cr.y), b = proj(cr.x + Math.cos(cr.a) * cr.len, cr.y + Math.sin(cr.a) * cr.len);
    ctx.beginPath(); ctx.moveTo(a.x, a.y);
    ctx.lineTo((a.x + b.x) / 2 + rr(-4, 4), (a.y + b.y) / 2 + rr(-3, 3)); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // hack
  const hk = proj(0, 0.6);
  rr2(hk.x - 34, hk.y - 6, 68, 13, 5); ctx.fillStyle = '#37474f'; ctx.fill();
  text('HACK', hk.x, hk.y + 20, 12, '#546e7a', 'center', 800);
}

function drawStone(st) {
  const p = proj(st.x, st.y);
  const r = Math.max(7, STONE_R * p.s);
  const team = teamOf(st.team);
  // trail of melt-water behind a moving stone
  if (st.trail.length > 1) {
    ctx.strokeStyle = st.team === 'you' ? 'rgba(230,57,70,0.28)' : 'rgba(29,111,184,0.28)';
    ctx.lineWidth = Math.max(2, r * 0.55); ctx.lineCap = 'round';
    ctx.beginPath();
    st.trail.forEach((tp, i) => { const q = proj(tp.x, tp.y); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    ctx.stroke();
  }
  ellipseAt(p.x + r * 0.25, p.y + r * 0.42, r * 1.05, r * 0.34, 'rgba(30,60,100,0.30)'); // shadow
  const g = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.55, r * 0.15, p.x, p.y, r * 1.15);
  g.addColorStop(0, '#f4f7fa'); g.addColorStop(0.55, '#aeb9c4'); g.addColorStop(1, '#5d6b78');
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.82, 0, 0, 6.29); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(40,55,70,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
  // granite speckle + running band
  ctx.fillStyle = 'rgba(70,85,100,0.5)';
  for (let i = 0; i < 7; i++) { const a = i * 2.4 + st.x * 9; ctx.fillRect(p.x + Math.cos(a) * r * 0.6, p.y + Math.sin(a) * r * 0.42, 2, 2); }
  ctx.beginPath(); ctx.ellipse(p.x, p.y + r * 0.34, r * 0.92, r * 0.4, 0, 0.15, Math.PI - 0.15);
  ctx.strokeStyle = 'rgba(50,65,80,0.55)'; ctx.lineWidth = Math.max(1.5, r * 0.14); ctx.stroke();
  // handle
  ctx.strokeStyle = team.color; ctx.lineWidth = Math.max(3, r * 0.3); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p.x - r * 0.42, p.y - r * 0.28);
  ctx.quadraticCurveTo(p.x, p.y - r * 1.05, p.x + r * 0.42, p.y - r * 0.28);
  ctx.stroke();
  ellipseAt(p.x, p.y - r * 0.3, r * 0.34, r * 0.2, team.color);
  if (st.sankInPool) text('SUNK', p.x, p.y - r - 12, 12, '#0a4d8f', 'center', 800);
}
function drawPerson(x, y, s, team, pose, flip = 1) {
  // s = height in px; pose: stand | throw | sweep | cheer
  const bob = pose === 'sweep' ? Math.sin(G.time * 16) * s * 0.03 : Math.sin(G.time * 2 + x) * s * 0.008;
  y += bob;
  ellipseAt(x, y + s * 0.02, s * 0.3, s * 0.07, 'rgba(30,60,100,0.28)');
  // legs
  ctx.strokeStyle = '#26313d'; ctx.lineWidth = s * 0.085; ctx.lineCap = 'round';
  ctx.beginPath();
  if (pose === 'throw') { ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x - flip * s * 0.34, y); ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x + flip * s * 0.1, y - s * 0.06); }
  else if (pose === 'sweep') { ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x - s * 0.2, y); ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x + s * 0.22, y); }
  else { ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x - s * 0.13, y); ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x + s * 0.13, y); }
  ctx.stroke();
  // coat body
  const lean = pose === 'sweep' ? flip * s * 0.12 : pose === 'throw' ? flip * s * 0.08 : 0;
  ctx.fillStyle = team.coat;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.2, y - s * 0.4);
  ctx.quadraticCurveTo(x - s * 0.24 + lean, y - s * 0.78, x + lean, y - s * 0.82);
  ctx.quadraticCurveTo(x + s * 0.24 + lean, y - s * 0.78, x + s * 0.2, y - s * 0.4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(x - s * 0.2, y - s * 0.46, s * 0.4, s * 0.055); // trim
  // scarf
  ctx.strokeStyle = team.color; ctx.lineWidth = s * 0.07;
  ctx.beginPath(); ctx.moveTo(x + lean, y - s * 0.8);
  ctx.quadraticCurveTo(x - flip * s * 0.3, y - s * 0.72 + Math.sin(G.time * 3 + x) * s * 0.03, x - flip * s * 0.42, y - s * 0.58);
  ctx.stroke();
  // arms
  ctx.strokeStyle = team.coat; ctx.lineWidth = s * 0.095;
  ctx.beginPath();
  if (pose === 'sweep') {
    ctx.moveTo(x + lean, y - s * 0.74); ctx.lineTo(x + flip * s * 0.42, y - s * 0.34);
    ctx.moveTo(x + lean, y - s * 0.74); ctx.lineTo(x + flip * s * 0.3, y - s * 0.5);
  } else if (pose === 'throw') {
    ctx.moveTo(x + lean, y - s * 0.74); ctx.lineTo(x + flip * s * 0.44, y - s * 0.3);
    ctx.moveTo(x + lean, y - s * 0.74); ctx.lineTo(x - flip * s * 0.3, y - s * 0.95);
  } else if (pose === 'cheer') {
    ctx.moveTo(x, y - s * 0.74); ctx.lineTo(x - s * 0.34, y - s * 1.06);
    ctx.moveTo(x, y - s * 0.74); ctx.lineTo(x + s * 0.34, y - s * 1.06);
  } else {
    ctx.moveTo(x, y - s * 0.74); ctx.lineTo(x - s * 0.26, y - s * 0.46);
    ctx.moveTo(x, y - s * 0.74); ctx.lineTo(x + s * 0.26, y - s * 0.46);
  }
  ctx.stroke();
  // head + face + hat
  const hx = x + lean, hy = y - s * 0.94;
  ctx.fillStyle = team.skin; ctx.beginPath(); ctx.arc(hx, hy, s * 0.155, 0, 6.29); ctx.fill();
  ctx.fillStyle = team.hair; ctx.beginPath(); ctx.arc(hx, hy - s * 0.03, s * 0.16, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
  ctx.fillStyle = team.color; ctx.beginPath(); ctx.arc(hx, hy - s * 0.045, s * 0.165, Math.PI, 6.29); ctx.fill();
  ctx.fillRect(hx - s * 0.165, hy - s * 0.07, s * 0.33, s * 0.045);
  ellipseAt(hx, hy - s * 0.22, s * 0.06, s * 0.06, '#ffffff'); // pompom
  ctx.fillStyle = '#22252b';
  ctx.beginPath(); ctx.arc(hx - s * 0.055, hy + s * 0.01, s * 0.018, 0, 6.29); ctx.arc(hx + s * 0.055, hy + s * 0.01, s * 0.018, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#8a4b3a'; ctx.lineWidth = Math.max(1.2, s * 0.016);
  ctx.beginPath(); ctx.arc(hx, hy + s * 0.045, s * 0.055, 0.25, Math.PI - 0.25); ctx.stroke();
  ellipseAt(hx - s * 0.1, hy + s * 0.045, s * 0.035, s * 0.022, 'rgba(240,120,120,0.55)');
  ellipseAt(hx + s * 0.1, hy + s * 0.045, s * 0.035, s * 0.022, 'rgba(240,120,120,0.55)');
  if (pose === 'sweep') { // brush
    ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = s * 0.045;
    ctx.beginPath(); ctx.moveTo(x + flip * s * 0.3, y - s * 0.52); ctx.lineTo(x + flip * s * 0.58, y - s * 0.04); ctx.stroke();
    ctx.fillStyle = '#ffd94d';
    rr2(x + flip * s * 0.58 - s * 0.17, y - s * 0.09, s * 0.34, s * 0.09, s * 0.03); ctx.fill();
  }
}
function drawActors() {
  const mover = G.stones[G.stones.length - 1];
  const sliding = G.phase === 'slide' && mover && mover.moving;
  // skips at the far end, beside the house
  const hp = proj(0, HOUSE_Y);
  drawPerson(hp.x - 205, hp.y + 16, 104, YOU, G.screen === 'over' && G.score.you > G.score.foe ? 'cheer' : 'stand', 1);
  drawPerson(hp.x + 205, hp.y + 16, 104, G.rival, G.screen === 'over' && G.score.foe > G.score.you ? 'cheer' : 'stand', -1);
  text('MARA (you)', hp.x - 205, hp.y + 36, 13, '#ffd9de', 'center', 800);
  text(G.rival.name.toUpperCase(), hp.x + 205, hp.y + 36, 13, '#cfe8ff', 'center', 800);
  if (G.screen !== 'play') return;
  if (sliding) {
    // two sweepers run with the stone; brush trail melts behind them
    const p = proj(mover.x, mover.y);
    const s = clamp(p.s * 1.15, 46, 150);
    const team = teamOf(mover.team);
    drawPerson(p.x - s * 0.62, p.y + s * 0.1, s, team, G.sweeping ? 'sweep' : 'stand', 1);
    drawPerson(p.x + s * 0.62, p.y + s * 0.1, s, team, G.sweeping ? 'sweep' : 'stand', -1);
    if (G.sweeping) {
      // glowing melt channel
      ctx.strokeStyle = 'rgba(64,220,255,0.85)'; ctx.lineWidth = Math.max(3, p.s * 0.09); ctx.lineCap = 'round';
      ctx.beginPath();
      G.brushTrail.forEach((tp, i) => { const q = proj(tp.x, tp.y); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(1.5, p.s * 0.035);
      ctx.stroke();
      for (let i = 0; i < 14; i++) { // spray
        const a = rr(0, 6.29), d = rr(6, p.s * 0.5);
        ctx.fillStyle = 'rgba(190,240,255,0.8)';
        ctx.fillRect(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.4 - 4, 2.5, 2.5);
      }
    }
  } else if (G.phase === 'aim' || G.phase === 'charge' || G.phase === 'aiThink') {
    const team = teamOf(G.turn);
    const hk = proj(0, 0.6);
    drawPerson(hk.x - 120, hk.y + 40, 138, team, 'throw', 1);
    drawPerson(hk.x + 140, hk.y + 46, 124, team, 'stand', -1);
    text(G.turn === 'you' ? 'YOUR THROW' : `${G.rival.name.toUpperCase()} TO THROW`, hk.x - 120, hk.y + 62, 14,
      G.turn === 'you' ? '#ffd9de' : '#cfe8ff', 'center', 800);
  }
}

function predictedStop() {
  // simulate the current aim/power to show where the stone would die
  const power = G.phase === 'charge' ? G.power : 0.42;
  const speed = lerp(1.55, 4.6, power);
  const dx = G.aimX, dy = HOUSE_Y, len = Math.hypot(dx, dy);
  let x = 0, y = 0.6, vx = dx / len * speed, vy = dy / len * speed;
  const dt = 0.05;
  for (let i = 0; i < 600; i++) {
    const sp = Math.hypot(vx, vy); if (sp < 0.02) break;
    let fric = BASE_FRIC * G.weather.fric;
    const pool = poolAt(x, y); if (pool) fric *= pool.deep ? 2.6 : 1.7;
    const curl = G.spinDir * 0.028 * clamp(1.6 - sp * 0.45, 0.25, 1.5);
    vx += (-vy / sp) * curl * dt + G.weather.wind * dt;
    vy += (vx / sp) * curl * dt;
    const nsp = Math.max(0, sp - fric * dt); vx *= nsp / sp; vy *= nsp / sp;
    x += vx * dt; y += vy * dt;
    if (Math.abs(x) > 2.6 || y > 44) break;
  }
  return { x, y };
}
function drawAim() {
  if (G.screen !== 'play' || G.turn !== 'you' || (G.phase !== 'aim' && G.phase !== 'charge')) return;
  const from = proj(0, 0.6), to = proj(G.aimX, G.aimY);
  ctx.strokeStyle = 'rgba(255,217,77,0.9)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
  ctx.beginPath(); ctx.moveTo(from.x, from.y - 14); ctx.lineTo(to.x, to.y); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(to.x, to.y, 16, 0, 6.29); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(to.x - 24, to.y); ctx.lineTo(to.x + 24, to.y);
  ctx.moveTo(to.x, to.y - 24); ctx.lineTo(to.x, to.y + 24); ctx.stroke();
  const dHouse = Math.hypot(G.aimX, G.aimY - HOUSE_Y);
  text(`aim ${dHouse.toFixed(1)} m from button`, to.x, to.y - 34, 14, '#ffe9a3', 'center', 800);
  const stop = predictedStop(), sp = proj(stop.x, stop.y);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(sp.x, sp.y, Math.max(9, STONE_R * sp.s), 0, 6.29); ctx.stroke();
  text(G.phase === 'charge' ? 'predicted stop (no sweep)' : 'draw-weight stop', sp.x, sp.y + 30, 13, '#ffffff', 'center', 800);
  // curl arrow
  text(G.spinDir > 0 ? 'curl ⟳ right (D)' : 'curl ⟲ left (A)', from.x + 150, from.y + 6, 15, '#ffe9a3', 'left', 800);
}
function stonePips(x, y, team, alignRight = false) {
  for (let i = 0; i < 8; i++) {
    const px = alignRight ? x - i * 21 : x + i * 21;
    const used = i < G.thrown[team];
    ctx.beginPath(); ctx.arc(px, y, 8.5, 0, 6.29);
    ctx.fillStyle = used ? 'rgba(120,140,160,0.35)' : teamOf(team).color; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (!used) { ctx.beginPath(); ctx.arc(px, y - 2, 3.4, Math.PI, 6.29); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4; ctx.stroke(); }
  }
}
function drawHUD() {
  // top-left: title + end/hammer
  panel(14, 12, 356, 92);
  text('THAWLINE', 30, 38, 30, '#ffffff', 'left', 900);
  text('sweep-melt a channel · curl before the lake takes the house', 30, 64, 12.5, '#bfe3ff', 'left', 600);
  text(`END ${G.end} / ${G.endsTotal}`, 30, 88, 16, '#ffd94d', 'left', 800);
  text(`hammer: ${G.hammer === 'you' ? 'YOU 🔨' : G.rival.name + ' 🔨'}`, 150, 88, 15, '#ffffff', 'left', 700);
  // top-centre scoreboard
  panel(412, 12, 456, 92);
  text('YOU', 452, 36, 17, '#ffb3bc', 'center', 800);
  text(String(G.score.you), 452, 72, 40, '#ffffff', 'center', 900);
  text('—', 640, 66, 30, '#9fc6e8', 'center', 700);
  text(G.rival.name.toUpperCase(), 828, 36, 17, '#a8d4ff', 'center', 800);
  text(String(G.score.foe), 828, 72, 40, '#ffffff', 'center', 900);
  // per-end strip
  for (let i = 0; i < G.endsTotal; i++) {
    const x = 512 + i * 32, es = G.endScores[i];
    rr2(x, 26, 28, 34, 6);
    ctx.fillStyle = i + 1 === G.end ? 'rgba(255,217,77,0.9)' : 'rgba(255,255,255,0.14)'; ctx.fill();
    text(String(i + 1), x + 14, 36, 11, i + 1 === G.end ? '#5a4300' : '#cfe8ff', 'center', 800);
    if (es) text(es.you ? `+${es.you}` : es.foe ? `−${es.foe}` : '0', x + 14, 51, 12,
      es.you ? '#ff8fa0' : es.foe ? '#8fc4ff' : '#cfe8ff', 'center', 800);
  }
  text('ends →', 640, 88, 12, '#9fc6e8', 'center', 600);
  // top-right: weather + thaw + clock
  panel(910, 12, 356, 92);
  text(`${G.weather.icon} ${G.weather.name}`, 1090, 34, 19, '#ffffff', 'center', 800);
  text(G.weather.note, 1090, 56, 12.5, '#bfe3ff', 'center', 600);
  // thaw bar
  rr2(936, 70, 220, 14, 7); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
  rr2(936, 70, 220 * G.thaw, 14, 7);
  const tg = ctx.createLinearGradient(936, 0, 1156, 0);
  tg.addColorStop(0, '#37c8f0'); tg.addColorStop(1, '#ff7847');
  ctx.fillStyle = tg; ctx.fill();
  text(`THAW ${Math.round(G.thaw * 100)}%`, 1170, 77, 15, '#ffd9b3', 'left', 800);
  // left: stones + turn
  panel(14, 116, 356, 96);
  text(`YOUR STONES  ${stonesLeft('you')} left`, 30, 138, 15, '#ffb3bc', 'left', 800);
  stonePips(40, 162, 'you');
  text(`${G.rival.name.toUpperCase()}  ${stonesLeft('foe')} left`, 30, 188, 15, '#a8d4ff', 'left', 800);
  stonePips(40, 204, 'foe');
  if (G.screen === 'play') {
    const turnTxt = G.phase === 'slide' ? 'STONE SLIDING…' :
      G.turn === 'you' ? `▶ YOUR SHOT ${Math.ceil(G.shotClock)}s` : '▶ RIVAL THINKING…';
    text(turnTxt, 356, 138, 15, '#ffd94d', 'right', 800);
  }
  // right: rival card + stats
  panel(910, 116, 356, 96);
  text(`RIVAL SKIP — ${G.rival.name}`, 926, 138, 15, '#a8d4ff', 'left', 800);
  text(`“${G.rival.title}”`, 926, 160, 14, '#ffffff', 'left', 600);
  text(`your takeouts ${G.stats.takeouts} · draws in house ${G.stats.draws} · sunk ${G.stats.sunk}`, 926, 184, 13.5, '#cfe8ff', 'left', 600);
  text(G.stats.best < 90 ? `closest draw yet: ${G.stats.best.toFixed(2)} m` : 'closest draw yet: —', 926, 202, 13.5, '#cfe8ff', 'left', 600);
  // bottom-left: shot readout / power
  panel(14, 596, 420, 110);
  const mover = G.stones[G.stones.length - 1];
  if (G.phase === 'charge') {
    text('POWER', 32, 622, 16, '#ffd94d', 'left', 800);
    rr2(32, 640, 384, 22, 10); ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
    const pg = ctx.createLinearGradient(32, 0, 416, 0);
    pg.addColorStop(0, '#37c8f0'); pg.addColorStop(0.55, '#ffd94d'); pg.addColorStop(1, '#e63946');
    rr2(32, 640, 384 * G.power, 22, 10); ctx.fillStyle = pg; ctx.fill();
    // draw-weight marker
    const drawP = (Math.sqrt(2 * BASE_FRIC * G.weather.fric * (HOUSE_Y + 2.2)) - 1.55) / 3.05;
    ctx.fillStyle = '#fff'; ctx.fillRect(32 + 384 * clamp(drawP, 0, 1) - 2, 634, 4, 34);
    text('draw weight ▲', 32 + 384 * clamp(drawP, 0, 1), 682, 12.5, '#ffffff', 'center', 700);
    text(`${Math.round(G.power * 100)}%`, 416, 622, 16, '#ffffff', 'right', 800);
  } else if (G.phase === 'slide' && mover) {
    const sp = Math.hypot(mover.vx, mover.vy);
    const dBtn = Math.hypot(mover.x, mover.y - HOUSE_Y);
    text(`STONE ${(sp * 3.6).toFixed(1)} km/h`, 32, 622, 19, '#ffffff', 'left', 800);
    text(`${Math.max(0, HOUSE_Y - mover.y).toFixed(1)} m to the tee · ${dBtn.toFixed(1)} m to button`, 32, 648, 15, '#cfe8ff', 'left', 600);
    text(G.sweeping ? '🧹 SWEEPING — channel melting, stone steering!' : (mover.team === 'you' ? 'HOLD mouse / SPACE to sweep-melt & steer' : 'their sweepers are on it…'),
      32, 676, 15, G.sweeping ? '#7df0ff' : '#ffd94d', 'left', 800);
  } else {
    text(G.turn === 'you' ? 'AIM, then HOLD to charge' : `${G.rival.name} at the hack`, 32, 622, 17, '#ffffff', 'left', 800);
    text('release at draw weight for the button · harder = takeout', 32, 648, 14, '#cfe8ff', 'left', 600);
    text('A/D choose curl · sweep steers, pools slow, thin ice sinks', 32, 674, 14, '#ffd94d', 'left', 700);
  }
  // bottom-right: commentary + controls
  panel(846, 596, 420, 110);
  text('🎙 ' + wrap(G.commentary, 44)[0], 864, 622, 14.5, '#ffffff', 'left', 700);
  const rest = wrap(G.commentary, 44).slice(1).join(' ');
  if (rest) text(rest, 864, 644, 14.5, '#cfe8ff', 'left', 600);
  text('mouse aim · hold/release throw · hold sweep', 864, 672, 13, '#9fc6e8', 'left', 600);
  text('A/D curl · P pause · H help · M mute', 864, 692, 13, '#9fc6e8', 'left', 600);
  // centre message
  if (G.msgT > 0 && G.message) {
    const a = clamp(G.msgT, 0, 1);
    ctx.globalAlpha = a;
    panel(290, 448, 700, G.subMessage ? 78 : 54, 'rgba(8,22,44,0.88)');
    text(G.message, W / 2, 474, 24, '#ffffff', 'center', 900);
    if (G.subMessage) text(G.subMessage, W / 2, 506, 15, '#bfe3ff', 'center', 600);
    ctx.globalAlpha = 1;
  }
}
function wrap(str, n) {
  const words = str.split(' '), lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > n) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w; }
  if (cur.trim()) lines.push(cur.trim());
  return lines.length ? lines : [''];
}

function drawTitle() {
  // big banner
  panel(240, 96, 800, 196, 'rgba(8,22,44,0.78)');
  text('THAWLINE', W / 2, 152, 74, '#ffffff', 'center', 900);
  text('sweep-melt a channel into the ice — the stone chases your brush', W / 2, 204, 21, '#7df0ff', 'center', 800);
  text('8 ends · 16 stones an end · 5 weathers · 3 rival skips · 1 sinking house', W / 2, 238, 18, '#ffd94d', 'center', 800);
  text('Every end the thaw creeps closer. Stones left on thin ice sink before scoring.', W / 2, 266, 15, '#cfe8ff', 'center', 600);
  const rows = [
    [`RIVAL SKIP   ‹  ${G.rival.name} — ${G.rival.title}  ›`, 430],
    [`MATCH LENGTH   ‹  ${G.endsTotal} ends  ›`, 478],
    ['▶  STEP ONTO THE LAKE', 526],
  ];
  rows.forEach(([label, y], i) => {
    const sel = G.menuSel === i;
    panel(340, y - 21, 600, 42, sel ? 'rgba(230,57,70,0.88)' : 'rgba(10,26,48,0.85)',
      sel ? '#ffd94d' : 'rgba(160,210,255,0.55)');
    text(label, W / 2, y, i === 2 ? 22 : 18, '#ffffff', 'center', 800);
  });
  text('↑↓ choose · ←→ change · ENTER / click to play      mouse aim · hold & release to throw · hold to sweep', W / 2, 584, 15, '#eaf7ff', 'center', 700);
}
function drawOver() {
  const won = G.score.you > G.score.foe;
  panel(290, 210, 700, 260, 'rgba(8,22,44,0.9)');
  text(won ? '🏆 YOU KEEP THE LAKE' : `${G.rival.name.toUpperCase()} TAKES THE LAKE`, W / 2, 272, 40, won ? '#ffd94d' : '#a8d4ff', 'center', 900);
  text(`Final score  ${G.score.you} — ${G.score.foe}  over ${G.endScores.length} ends`, W / 2, 322, 22, '#ffffff', 'center', 800);
  text(`takeouts ${G.stats.takeouts} · draws in the house ${G.stats.draws} · stones sunk ${G.stats.sunk}` +
       (G.stats.best < 90 ? ` · closest draw ${G.stats.best.toFixed(2)} m` : ''), W / 2, 358, 16, '#cfe8ff', 'center', 600);
  text(won ? 'The house still stands. The lake will try again tomorrow.' : 'The thaw was patient. So was your rival.', W / 2, 392, 16, '#bfe3ff', 'center', 600);
  text('click / R for a rematch', W / 2, 436, 17, '#ffd94d', 'center', 800);
}
function drawHelp() {
  panel(240, 90, 800, 540, 'rgba(8,22,44,0.94)');
  text('HOW TO CURL ON A MELTING LAKE', W / 2, 132, 30, '#ffffff', 'center', 900);
  const lines = [
    'AIM — move the mouse. The dashed line is your throw; the white ring is',
    'where a draw-weight stone would stop with no sweeping.',
    'THROW — hold CLICK or SPACE to charge power, release to let go.',
    'Draw weight (white tick) reaches the button. Harder = takeout.',
    'CURL — A / D (or ← →) before throwing. Stones bend more as they slow.',
    'SWEEP-MELT — while your stone slides, HOLD to sweep. Your brush melts a',
    'glowing channel: friction drops AND the stone is pulled toward your',
    'mouse line. It is the only steering you get. Use it or lose the line.',
    'THE THAW — melt pools slow stones hard. A stone that stops on deep',
    'thin ice (⚠) may sink before scoring. The thaw grows every end.',
    'RULES — 8 stones each per end, alternating. Closest stone scores, one',
    'point per stone closer than the rival’s best. Scoring team gives up the',
    'hammer. First 4 stones: guards in the free-guard zone are protected.',
    'Short of the hog line without touching anything = stone removed.',
    'WEATHER — snow grabs, wind pushes, warm sun speeds the ice and thaw.',
    'P pause · M mute · H this help',
  ];
  lines.forEach((l, i) => text(l, 300, 176 + i * 26, 16.5, i % 2 ? '#cfe8ff' : '#ffffff', 'left', 600));
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0d1b2e'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(viewScale, 0, 0, viewScale, viewOX, viewOY);
  if (G.shake > 0) ctx.translate(rr(-G.shake, G.shake), rr(-G.shake, G.shake));
  if (!scenery) buildScenery();
  ctx.drawImage(scenery, 0, 0);
  drawSheet();
  // stones far-to-near so nearer ones overlap correctly
  const sorted = [...G.stones].filter(s => !s.sunk || s.sankInPool).sort((a, b) => b.y - a.y);
  for (const st of sorted) drawStone(st);
  drawActors();
  drawAim();
  // falling snow when the weather says so
  if (G.weather.name === 'Snowfall' || G.screen === 'title') {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 90; i++) {
      const x = (i * 173 + G.time * (18 + i % 30)) % W;
      const y = (i * 97 + G.time * (42 + i % 50)) % H;
      ctx.beginPath(); ctx.arc(x, y, 1.6 + (i % 3), 0, 6.29); ctx.fill();
    }
  }
  if (G.screen === 'title') { drawHUD(); drawTitle(); }
  else { drawHUD(); if (G.screen === 'over') drawOver(); }
  if (G.paused) {
    ctx.fillStyle = 'rgba(6,16,34,0.55)'; ctx.fillRect(0, 0, W, H);
    text('⏸ PAUSED — the lake waits (briefly)', W / 2, H / 2 - 16, 34, '#ffffff', 'center', 900);
    text('P or click to resume', W / 2, H / 2 + 26, 17, '#bfe3ff', 'center', 700);
  }
  if (G.help) drawHelp();
}

// ---------- screenshot scenes (?shot=cover|aim|sweep|house) ----------
function presetStones(list) {
  G.stones = list.map(([team, x, y]) => ({
    x, y, vx: 0, vy: 0, team, spin: 1, moving: false, sunk: false,
    trail: [{ x: x * 0.4, y: y - 6 }, { x, y }], born: 0, hitSomething: false,
  }));
}
function shotScene(name) {
  G.rival = RIVALS[2]; G.rivalIdx = 2; G.endsTotal = 8;
  G.end = 6; G.score = { you: 5, foe: 4 };
  G.endScores = [{ you: 2, foe: 0 }, { you: 0, foe: 1 }, { you: 1, foe: 0 }, { you: 0, foe: 3 }, { you: 2, foe: 0 }];
  G.hammer = 'you'; G.weather = WEATHERS[4];
  G.stats = { takeouts: 3, draws: 5, sunk: 1, best: 0.24 };
  startEnd(); G.screen = 'play'; G.end = 6; G.thaw = 0.65; G.weather = WEATHERS[4];
  G.pools = [
    { x: -1.5, y: 30, rx: 0.62, ry: 1.7, deep: true },
    { x: 1.7, y: 35.5, rx: 0.55, ry: 1.4, deep: true },
    { x: 0.9, y: 22, rx: 0.7, ry: 2.0, deep: false },
    { x: -1.9, y: 39.5, rx: 0.5, ry: 1.1, deep: false },
    { x: 2.0, y: 16, rx: 0.6, ry: 1.6, deep: false },
  ];
  if (name === 'cover') {
    G.screen = 'title';
    presetStones([['you', 0.18, 38.25], ['foe', -0.55, 37.6], ['you', 0.75, 38.7], ['foe', 0.05, 35.2], ['you', -0.35, 34.6], ['foe', 1.25, 39.3]]);
    G.thrown = { you: 3, foe: 3 };
  } else if (name === 'aim') {
    presetStones([['foe', 0.12, 38.15], ['you', -0.7, 37.5], ['foe', 0.3, 35.0], ['you', -0.2, 34.4], ['foe', 1.1, 38.9]]);
    G.thrown = { you: 4, foe: 5 }; G.turn = 'you'; G.phase = 'charge'; G.power = 0.47;
    G.aimX = 0.12; G.aimY = 38.1; mouse.x = proj(0.12, 38.1).x; mouse.y = proj(0.12, 38.1).y;
    say('End 6 — you hold the hammer, down one shot', 'Take out the blue stone on the button, or draw inside it?');
    G.commentary = '☼ Warm sun — fast ice, and the thaw races. Thaw at 65%.';
  } else if (name === 'sweep') {
    presetStones([['foe', 0.1, 38.2], ['you', -0.8, 37.4], ['foe', 0.35, 35.1], ['you', 0.62, 30.5]]);
    G.thrown = { you: 5, foe: 5 }; G.turn = 'you'; G.phase = 'slide';
    const mover = G.stones[G.stones.length - 1];
    mover.moving = true; mover.vx = 0.12; mover.vy = 1.35; mover.born = 99;
    G.sweeping = true; G.brushX = 0.1;
    G.brushTrail = [];
    for (let i = 0; i <= 14; i++) G.brushTrail.push({ x: lerp(0.95, 0.68, i / 14), y: lerp(24.5, 31.1, i / 14), t: i });
    say('SWEEP! Melt the channel — pull it to the button!', 'The stone chases your brush line. Pools slow it, thin ice sinks it.');
    G.commentary = 'Your stone is curling wide — the channel can still save it.';
  } else if (name === 'house') {
    presetStones([['you', 0.14, 38.22], ['foe', -0.48, 37.7], ['you', 0.66, 38.62], ['foe', 0.02, 35.3],
      ['you', -0.3, 34.7], ['foe', 1.3, 39.2], ['you', -1.15, 38.9], ['foe', 0.55, 36.9]]);
    G.thrown = { you: 6, foe: 6 }; G.turn = 'foe'; G.phase = 'aiThink'; G.aiTimer = 99;
    say('End 6 — you are counting 2, hammer in hand', 'CAPTAIN RIME has two stones to ruin it. Thin ice waits at the edge.');
    G.commentary = 'Red sits shot and second. The lake is at 65% thaw.';
  }
  G.msgT = 99;
}
const shot = params.get('shot');
if (shot) shotScene(shot);
else { startEnd(); G.screen = 'title'; }
requestAnimationFrame(frame);
