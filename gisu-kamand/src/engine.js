/* ============================================================
   GISU KAMAND · گیسو کمند
   A two-player, one-phone platformer. A girl and a boy are tied
   by a magic thread. Each player controls one half of the screen.
   ============================================================ */
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

const URLQ = new URLSearchParams(location.search);
const TEST = URLQ.has('test');           // short countdown, dev hooks

/* ============================================================
   ONLINE (two phones)
   ------------------------------------------------------------
   1) Set WS_URL below to your relay server → real online play.
      Server: gisu-kamand/server/server.js  (see README)
   2) If WS_URL is empty the game tries a free public relay
      (PieSocket demo) so two phones can still be linked.
   ============================================================ */
/* Optional: your Mini App link, e.g. 'https://t.me/MyBot/play'.
   If set, the “share room” button sends a Telegram deep link (?startapp=CODE). */
const TG_APP_LINK = '';
const WS_URL = URLQ.get('ws') || '';     // e.g. 'wss://your-app.up.railway.app' (or ?ws=ws://127.0.0.1:8099 for local testing)
const PUBLIC_RELAY = (code) => `wss://free.blr2.piesocket.com/v3/1?api_key=demo&notify_self=0&channel=${encodeURIComponent('toln-' + code)}`;

const Net = {
  mode: 'one',            // 'one' | 'host' | 'guest'
  code: '',
  ws: null,
  peer: false,            // partner connected
  open: false,            // socket open
  queue: [],
  joined: false,          // room handshake done
  sid: '',                // this client's unique id
  lastSent: 0,
  lastSync: 0,
  onPeer: null,

  randomCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let c = '';
    for (let i = 0; i < 4; i++) c += A[(Math.random() * A.length) | 0];
    return c;
  },
  url(code) {
    if (!WS_URL) return PUBLIC_RELAY(code);
    const u = WS_URL.replace(/\/$/, '');
    return u + (u.includes('?') ? '&' : '?') + 'room=' + code;
  },

  connect(code, onReady) {
    this.code = code;
    this.sid = 'p' + Math.random().toString(36).slice(2, 10);
    this.close(true);
    let done = false;
    const timeout = setTimeout(() => { if (!done) { done = true; try { this.ws && this.ws.close(); } catch (e) {} onReady && onReady(false); } }, 12000);
    try {
      const ws = new WebSocket(this.url(code));
      this.ws = ws;
      ws.onopen = () => {
        this.open = true; done = true; clearTimeout(timeout);
        onReady && onReady(true);
        // re-announce after reconnects
        this.send({ t: 'hello', role: this.mode, code: this.code });
        const q = this.queue.splice(0);
        q.forEach((m) => this.raw(m));
      };
      ws.onmessage = (ev) => {
        let m = null;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (!m || typeof m !== 'object') return;
        if (m.from && m.from === this.sid) return;       // ignore our own echo
        handler(m);
      };
      ws.onclose = () => { this.open = false; this.peer = false; this.onPeer && this.onPeer(false); };
      ws.onerror = () => { done = false; };
    } catch (e) { done = false; clearTimeout(timeout); onReady && onReady(false); }
  },
  raw(obj) {
    try { this.ws && this.ws.readyState === 1 && this.ws.send(JSON.stringify(obj)); } catch (e) {}
  },
  send(obj) {
    obj.from = this.sid || this.code;
    obj.role = this.mode;
    if (!this.ws || this.ws.readyState !== 1) { if (this.queue.length < 20) this.queue.push(obj); return; }
    this.raw(obj);
  },
  close(silent) {
    this.queue.length = 0; this.peer = false;
    if (this.ws) { try { this.ws.close(); } catch (e) {} }
    this.ws = null; this.open = false;
    if (!silent) this.onPeer && this.onPeer(false);
  },
};

/* ---------------- Telegram ---------------- */
const tg = (window.Telegram && window.Telegram.WebApp) || null;
if (tg) {
  try {
    tg.ready(); tg.expand();
    tg.setHeaderColor && tg.setHeaderColor('#04070f');
    tg.setBackgroundColor && tg.setBackgroundColor('#04070f');
    tg.enableClosingConfirmation && tg.enableClosingConfirmation();
    tg.disableVerticalSwipes && tg.disableVerticalSwipes();
  } catch (e) {}
}
const haptic = (kind) => {
  if (!S.opts.haptics || !tg || !tg.HapticFeedback) return;
  try {
    if (kind === 'light') tg.HapticFeedback.impactOccurred('light');
    else if (kind === 'medium') tg.HapticFeedback.impactOccurred('medium');
    else if (kind === 'success') tg.HapticFeedback.notificationOccurred('success');
    else if (kind === 'error') tg.HapticFeedback.notificationOccurred('error');
    else if (kind === 'select') tg.HapticFeedback.selectionChanged();
  } catch (e) {}
};

/* ---------------- persistence ---------------- */
const KEY = 'toln.v1';
const S = {
  lang: 'fa',
  names: ['', ''],
  opts: { sound: true, haptics: true },
  unlocked: 0,            // highest unlocked level index
  stars: new Array(12).fill(0),
  best: new Array(12).fill(0),
  current: 0,
};
function loadS() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (raw.lang) S.lang = raw.lang;
    if (Array.isArray(raw.names)) S.names = raw.names;
    if (raw.opts) S.opts = Object.assign(S.opts, raw.opts);
    if (typeof raw.unlocked === 'number') S.unlocked = clamp(raw.unlocked, 0, 11);
    if (Array.isArray(raw.stars)) S.stars = raw.stars.concat(new Array(12).fill(0)).slice(0, 12);
    if (Array.isArray(raw.best)) S.best = raw.best.concat(new Array(12).fill(0)).slice(0, 12);
    if (typeof raw.current === 'number') S.current = clamp(raw.current, 0, 11);
  } catch (e) {}
}
function saveS() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      lang: S.lang, names: S.names, opts: S.opts,
      unlocked: S.unlocked, stars: S.stars, best: S.best, current: S.current,
    }));
  } catch (e) {}
}
const T = () => I18N[S.lang];
const lvlName = (i) => {
  const L = LEVELS[i];
  return (L && L[S.lang] && L[S.lang].name) || (L && L.fa.name) || '';
};
const lvlHint = (i) => {
  const L = LEVELS[i];
  return (L && L[S.lang] && L[S.lang].hint) || (L && L.fa.hint) || '';
};

/* ---------------- audio ---------------- */
const Snd = (() => {
  let ctx = null;
  const ok = () => ctx && S.opts.sound;
  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  function tone(f, t0, dur, type = 'sine', gain = 0.07, slideTo = null) {
    if (!ok()) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.04);
  }
  function noise(t0, dur = 0.07, gain = 0.05, hp = 1400) {
    if (!ok()) return;
    const n = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.4;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t0);
  }
  function play(name, opt) {
    if (!S.opts.sound) return;
    init(); if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime + 0.005;
    switch (name) {
      case 'jump':  tone(360, t, 0.16, 'triangle', 0.05, 660); break;
      case 'land':  noise(t, 0.05, 0.03, 900); break;
      case 'gem': {
        const n = clamp(opt || 0, 0, 4);
        tone(880 * Math.pow(1.18, n), t, 0.2, 'sine', 0.07);
        tone(1320 * Math.pow(1.18, n), t + 0.03, 0.22, 'sine', 0.035);
        break;
      }
      case 'hurt':   tone(200, t, 0.3, 'sawtooth', 0.045, 90); noise(t, 0.16, 0.05, 500); break;
      case 'reel':   tone(520, t, 0.26, 'sine', 0.05, 240); tone(780, t + 0.02, 0.2, 'triangle', 0.03, 400); break;
      case 'gate':   [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.07, 0.5, 'triangle', 0.05)); break;
      case 'win':    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, t + i * 0.09, 0.6, 'sine', 0.06)); break;
      case 'fail':   [392, 330, 262].forEach((f, i) => tone(f, t + i * 0.11, 0.4, 'sine', 0.05)); break;
      case 'tap':    tone(560, t, 0.06, 'triangle', 0.035); break;
      case 'count':  tone(660, t, 0.09, 'sine', 0.05); break;
      case 'go':     tone(880, t, 0.2, 'sine', 0.06); tone(1320, t + 0.06, 0.24, 'sine', 0.04); break;
      case 'twang':  tone(240, t, 0.12, 'triangle', 0.022, 190); break;
      case 'burn':   noise(t, 0.32, 0.07, 700); tone(150, t, 0.4, 'sawtooth', 0.04, 60); break;
      case 'bite':   tone(420, t, 0.1, 'square', 0.035, 200); noise(t, 0.1, 0.04, 900); break;
      case 'over':   [330, 262, 196, 147].forEach((f, i) => tone(f, t + i * 0.16, 0.6, 'triangle', 0.05)); break;
    }
  }
  return { play, init };
})();

/* ============================================================
   CANVAS + VIEW
   ============================================================ */
const cv = $('#game'), ctx = cv.getContext('2d');
const fx = $('#fx'), fxc = fx.getContext('2d');
const W = { w: 1000, h: 620 };        // world size
const view = { s: 1, ox: 0, oy: 0, W: 1, H: 1, dpr: 1 };

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  view.dpr = dpr;
  const w = window.innerWidth, h = window.innerHeight;
  view.W = w; view.H = h;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  fx.width = Math.round(w * dpr); fx.height = Math.round(h * dpr);
  fx.style.width = w + 'px'; fx.style.height = h + 'px';
  const pad = 8;
  const fit = Math.min((w - pad * 2) / W.w, (h - pad * 2) / W.h);
  const portrait = h > w * 1.12;
  view.portrait = portrait;
  view.zoom = portrait ? 1.2 : 1;
  view.s = fit * view.zoom;
  if (!view.camX) { view.camX = W.w / 2; view.camY = W.h / 2; }
  applyCamera();
  buildStars();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));

const toWorld = (sx, sy) => ({ x: (sx - view.ox) / view.s, y: (sy - view.oy) / view.s });

function applyCamera() {
  const visW = view.W / view.s, visH = view.H / view.s;
  if (visW >= W.w) {
    view.ox = (view.W - W.w * view.s) / 2;
  } else {
    const cx = clamp(view.camX, visW / 2, W.w - visW / 2);
    view.ox = view.W / 2 - cx * view.s;
  }
  if (visH >= W.h) {
    // portrait: park the level in the lower-middle so the sky can breathe above
    view.oy = view.H * 0.80 - W.h * view.s;
  } else {
    const cy = clamp(view.camY, visH / 2, W.h - visH / 2);
    view.oy = view.H / 2 - cy * view.s;
  }
  view.visW = visW; view.visH = visH;
}
function updateCamera(dt) {
  const A = game.players.girl, B = game.players.boy;
  if (!A || !B) { applyCamera(); return; }
  const tx = (A.x + B.x) / 2 + (A.vx + B.vx) * 0.12;
  const ty = (A.y + B.y) / 2 - 30;
  const k = Math.min(1, dt * 5.5);
  view.camX = lerp(view.camX, tx, k);
  view.camY = lerp(view.camY, ty, k);
  applyCamera();
}

/* ============================================================
   INPUT —  left half = girl, right half = boy
   ============================================================ */
const IP = {
  girl: { active: false, id: null, x: 0, activeRaw: false },
  boy:  { active: false, id: null, x: 0, activeRaw: false },
};
function whoFromScreen(sx) {
  if (Net.mode === 'host') return 'girl';
  if (Net.mode === 'guest') return 'boy';
  return sx < view.W / 2 ? 'girl' : 'boy';
}
const REMOTE = { active: false, x: 0, prevJump: false };
const isAuthority = () => Net.mode !== 'guest';
const myKind = () => (Net.mode === 'guest' ? 'boy' : 'girl');
const otherKind = () => (Net.mode === 'guest' ? 'girl' : 'boy');

function pointerDown(e) {
  if (game.state !== 'play' || game.paused) return;
  const who = whoFromScreen(e.clientX);
  const ip = IP[who];
  if (ip.id !== null && ip.id !== e.pointerId) return;
  ip.id = e.pointerId; ip.active = true;
  const w = toWorld(e.clientX, e.clientY);
  ip.x = w.x;
  const p = game.players[who];
  if (p) requestJump(p);
  e.preventDefault();
}
function pointerMove(e) {
  const key = IP.girl.id === e.pointerId ? 'girl' : IP.boy.id === e.pointerId ? 'boy' : null;
  if (!key) return;
  const w = toWorld(e.clientX, e.clientY);
  IP[key].x = w.x;
  e.preventDefault();
}
function pointerUp(e) {
  ['girl', 'boy'].forEach(k => {
    if (IP[k].id === e.pointerId) { IP[k].id = null; IP[k].active = false; }
  });
}
cv.addEventListener('pointerdown', pointerDown, { passive: false });
cv.addEventListener('pointermove', pointerMove, { passive: false });
cv.addEventListener('pointerup', pointerUp);
cv.addEventListener('pointercancel', pointerUp);
cv.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('blur', () => { IP.girl.active = false; IP.boy.active = false; });

/* keyboard fallback for desktop testing: A/D + W for girl, ←/→ + ↑ for boy */
const KEYS = {};
addEventListener('keydown', e => {
  KEYS[e.key.toLowerCase()] = true;
  if (game.state === 'play' && !game.paused) {
    if (['w', 'a', 'd'].includes(e.key.toLowerCase())) e.preventDefault();
    if (e.key.toLowerCase() === 'w' || e.key === 'ArrowUp') {
      const p = game.players[e.key.toLowerCase() === 'w' ? 'girl' : 'boy'];
      if (p) requestJump(p);
    }
  }
});
addEventListener('keyup', e => { KEYS[e.key.toLowerCase()] = false; });

/* ============================================================
   PHYSICS CONSTANTS
   ============================================================ */
const PH = {
  gravity: 2450,
  moveSpeed: 420,
  accel: 4200,
  airAccel: 2400,
  friction: 3600,
  airDrag: 700,
  jumpV: 830,
  coyote: 0.09,
  buffer: 0.12,
  maxFall: 1500,
  threadRest: 190,
  threadMax: 300,
  threadK: 18,
  threadDampX: 1.4,
};
const R = 17;      // player half-width
const HH = 19;     // player half-height

/* ============================================================
   ENTITIES
   ============================================================ */
function makePlayer(kind, x, y) {
  return {
    kind, x, y, vx: 0, vy: 0, grounded: false, coyote: 0, buffer: 0,
    face: 1, anim: 0, squash: 0, inv: 0, popping: 0, blink: rnd(0, 4),
    onMover: null,
  };
}

const game = {
  state: 'idle',        // idle | countdown | play | win | fail
  paused: false,
  level: null, li: 0,
  players: { girl: null, boy: null },
  solids: [],
  movers: [],
  lava: [],
  enemies: [],
  gems: [],
  orbs: [],
  exit: { x: 0, y: 0, open: false, t: 0 },
  lives: 3,
  livesLost: 0,
  time: 0,
  particles: [],
  sparks: [],
  shake: 0,
  flash: 0,
  threadStrain: 0,
  threadFlash: 0,
  gateNotified: false,
  hintT: 0,
};

function loadLevel(i) {
  const L = LEVELS[i];
  game.li = i; game.level = L;
  game.solids = L.walls.map(w => ({ x: w[0], y: w[1], w: w[2], h: w[3], k: w[4] }));
  // invisible boundary walls (kind 'edge' is never drawn)
  game.solids.push({ x: 0, y: -2000, w: 8, h: 6000, k: 'edge' });
  game.solids.push({ x: W.w - 8, y: -2000, w: 8, h: 6000, k: 'edge' });
  game.movers = (L.movers || []).map(m => ({
    x: m.x, y: m.y, w: m.w, h: m.h, k: m.k || 'ice',
    x0: m.x, y0: m.y, x1: m.to[0], y1: m.to[1],
    period: m.period || 4, ph: m.ph || 0, px: m.x, py: m.y, dx: 0, dy: 0,
  }));
  game.lava = (L.lava || []).map((w) => ({ x: w[0], y: w[1], w: w[2], h: w[3] }));
  game.enemies = (L.enemies || []).map((e, idx) => ({
    t: e.t, x0: e.x, y0: e.y, x1: (e.to && e.to[0]) ?? e.x, y1: (e.to && e.to[1]) ?? e.y,
    period: e.period || 3.4, ph: (e.ph || 0) + idx * 0.11, r: e.r || 15,
    x: e.x, y: e.y, face: 1, munch: 0, glow: 0,
  }));
  game.gems = L.gems.map((g, idx) => ({ x: g[0], y: g[1], got: false, ph: idx * 1.7, pop: 0 }));
  game.orbs = (L.orbs || []).map((o, idx) => ({
    x0: o.x, y0: o.y, x1: o.to[0], y1: o.to[1],
    period: o.period || 3, ph: o.ph || 0, r: o.r || 22, x: o.x, y: o.y, idx,
  }));
  game.exit = { x: L.exit[0], y: L.exit[1], open: false, t: 0 };
  game.players.girl = makePlayer('girl', L.spawn.g[0], L.spawn.g[1] - HH);
  game.players.boy = makePlayer('boy', L.spawn.b[0], L.spawn.b[1] - HH);
  game.lives = 3; game.livesLost = 0; game.time = 0;
  game.particles.length = 0; game.sparks.length = 0;
  game.shake = 0; game.flash = 0; game.threadStrain = 0;
  game.gateNotified = false; game.hintT = 0;
  game.state = 'idle'; game.paused = false;
  S.current = i; saveS();
}

/* ---------------- collision ---------------- */
function rectsOverlap(px, py, r, h, s) {
  return px + r > s.x && px - r < s.x + s.w && py + h > s.y && py - h < s.y + s.h;
}
function solidsFor(includeMovers = true) {
  const list = game.solids.filter(s => s.k !== 'bramble');
  return includeMovers ? list.concat(game.movers) : list;
}

function moveAxis(p, dx, dy, solids) {
  // horizontal
  p.x += dx;
  for (const s of solids) {
    if (!rectsOverlap(p.x, p.y, R, HH, s)) continue;
    if (dx > 0) p.x = s.x - R;
    else if (dx < 0) p.x = s.x + s.w + R;
    p.vx = 0;
  }
  // vertical
  p.y += dy;
  p.grounded = false;
  for (const s of solids) {
    if (!rectsOverlap(p.x, p.y, R, HH, s)) continue;
    if (dy > 0) { p.y = s.y - HH; p.grounded = true; p.vy = 0; }
    else if (dy < 0) { p.y = s.y + s.h + HH; p.vy = 0; }
  }
}

function requestJump(p) {
  p.buffer = PH.buffer;
  if (Net.mode !== 'one' && Net.peer && p.kind === myKind()) Net.send({ t: 'jump' });
}
function doJump(p, air = false) {
  p.vy = -PH.jumpV * (air ? 0.86 : 1);
  p.buffer = 0; p.coyote = 0; p.squash = 1;
  if (air) {
    p.airJumped = true;
    game.threadFlash = 1;
    const other = game.players[p.kind === 'girl' ? 'boy' : 'girl'];
    if (other) {
      for (let i = 0; i < 10; i++) {
        const u = Math.random();
        game.particles.push({
          x: lerp(p.x, other.x, u), y: lerp(p.y, other.y, u),
          vx: rnd(-60, 60), vy: rnd(-90, 20), life: rnd(0.3, 0.6), t: 0, g: 40,
          c: '#ffd79a', s: rnd(1.4, 3.2),
        });
      }
    }
    Snd.play('twang');
  }
  Snd.play('jump'); haptic('light');
  for (let i = 0; i < 7; i++) {
    game.sparks.push({
      x: p.x + rnd(-R, R), y: p.y + HH, vx: rnd(-70, 70), vy: rnd(-30, 60),
      life: rnd(0.25, 0.5), t: 0, c: p.kind === 'girl' ? '#8ef4ff' : '#ff9ad2', s: rnd(1.2, 2.6),
    });
  }
}

/* ============================================================
   UPDATE
   ============================================================ */
function update(dt) {
  const L = game.level; if (!L) return;
  game.time += dt;
  game.hintT += dt;

  // ---- movers
  for (const m of game.movers) {
    const t = game.time / m.period + m.ph;
    const k = (1 - Math.cos(t * TAU)) / 2;           // 0..1 ease
    const nx = lerp(m.x0, m.x1, k), ny = lerp(m.y0, m.y1, k);
    m.dx = nx - m.x; m.dy = ny - m.y;
    m.x = nx; m.y = ny;
  }
  // ---- orbs
  for (const o of game.orbs) {
    const t = game.time / o.period + o.ph;
    const k = (1 - Math.cos(t * TAU)) / 2;
    o.x = lerp(o.x0, o.x1, k); o.y = lerp(o.y0, o.y1, k);
  }

  const solids = solidsFor();
  const A = game.players.girl, B = game.players.boy;

  // ---- carry riders on movers
  for (const p of [A, B]) {
    if (!p) continue;
    if (p.onMover) {
      const m = p.onMover;
      p.x += m.dx; p.y += m.dy;
      if (Math.abs(p.y + HH - m.y) > 3 || p.x + R < m.x || p.x - R > m.x + m.w) p.onMover = null;
    }
  }

  // ---- enemies
  for (const e of game.enemies) {
    const t = game.time / e.period + e.ph;
    const k = (1 - Math.cos(t * TAU)) / 2;
    const nx = lerp(e.x0, e.x1, k), ny = lerp(e.y0, e.y1, k);
    if (Math.abs(nx - e.x) > 0.01) e.face = nx > e.x ? 1 : -1;
    e.x = nx; e.y = ny;
    e.munch = Math.max(0, e.munch - dt * 3);
    if (e.t === 'float') {
      e.glow += dt;
      if (Math.random() < 0.05) game.sparks.push({
        x: e.x + rnd(-6, 6), y: e.y + rnd(-4, 8), vx: rnd(-8, 8), vy: rnd(6, 26),
        life: rnd(0.3, 0.7), t: 0, c: '#c9a6ff', s: rnd(1, 2.4),
      });
    }
  }

  // ---- remote partner input (two-phone mode)
  if (Net.mode !== 'one' && game.players[myKind()]) {
    IP[myKind()].active = IP[myKind()].active;
    if (REMOTE.active) {
      const op = game.players[otherKind()];
      if (op) {
        IP[otherKind()].active = true;
        IP[otherKind()].id = 'remote';
        IP[otherKind()].x = REMOTE.x;
        if (REMOTE.prevJump) { REMOTE.prevJump = false; requestJump(op); }
      }
    } else {
      if (IP[otherKind()].id === 'remote') { IP[otherKind()].active = false; IP[otherKind()].id = null; }
    }
    // send our state to the partner
    const me = game.players[myKind()];
    if (me && Net.peer && performance.now() - Net.lastSent > 45) {
      Net.lastSent = performance.now();
      Net.send({ t: 'in', x: Math.round(me.x), a: IP[myKind()].active ? 1 : 0, tx: Math.round(IP[myKind()].x) });
    }
    // the host also broadcasts the authoritative world state
    if (Net.mode === 'host' && Net.peer && performance.now() - Net.lastSync > 110) {
      Net.lastSync = performance.now();
      const A2 = game.players.girl, B3 = game.players.boy;
      if (A2 && B3) Net.send({
        t: 'sync', tm: +game.time.toFixed(2),
        ga: [Math.round(A2.x), Math.round(A2.y), Math.round(B3.x), Math.round(B3.y)],
        lv: game.lives, gs: game.gems.map(g => g.got ? 1 : 0), op: game.exit.open ? 1 : 0,
      });
    }
  }

  // ---- input → intent
  for (const p of [A, B]) {
    if (!p) continue;
    const ip = IP[p.kind];
    const kk = p.kind === 'girl' ? { l: 'a', r: 'd' } : { l: 'arrowleft', r: 'arrowright' };
    let dir = 0;
    if (ip.active) {
      const d = ip.x - p.x;
      if (d > 12) dir = 1; else if (d < -12) dir = -1;
    }
    if (KEYS[kk.l]) dir = -1;
    if (KEYS[kk.r]) dir = 1;
    p.dir = dir;
  }

  // ---- thread forces
  if (A && B) {
    const dx = B.x - A.x, dy = B.y - A.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const ux = dx / dist, uy = dy / dist;
    const strain = clamp((dist - PH.threadRest) / (PH.threadMax - PH.threadRest), 0, 1);
    game.threadStrain = lerp(game.threadStrain, strain, 0.2);
    if (dist > PH.threadRest) {
      const over = dist - PH.threadRest;
      const a = Math.min(PH.threadK * over, 2600);   // px/s² of pull (capped)
      A.vx += ux * a * dt; A.vy += uy * a * 0.9 * dt;
      B.vx -= ux * a * dt; B.vy -= uy * a * 0.9 * dt;
      // damp the separating velocity so the thread tugs instead of slingshots
      const relV = (B.vx - A.vx) * ux + (B.vy - A.vy) * uy;
      if (relV > 0) {
        const dmp = Math.min(relV, relV * 5 * dt) * 0.5;
        A.vx += ux * dmp; A.vy += uy * dmp;
        B.vx -= ux * dmp; B.vy -= uy * dmp;
      }
    }
    // hard limit resolves smoothly over ~0.25s
    if (dist > PH.threadMax) {
      const push = (dist - PH.threadMax) * Math.min(1, 7 * dt) * 0.5;
      A.x += ux * push; A.y += uy * push;
      B.x -= ux * push; B.y -= uy * push;
    }
    // periodic twang when very tense
    if (strain > 0.82 && Math.random() < 0.06) Snd.play('twang');
  }

  // ---- integrate players
  for (const p of [A, B]) {
    if (!p) continue;
    const dir = p.dir || 0;
    const accel = p.grounded ? PH.accel : PH.airAccel;
    if (dir !== 0) {
      p.vx += dir * accel * dt;
      p.face = dir;
      p.vx = clamp(p.vx, -PH.moveSpeed, PH.moveSpeed);
    } else {
      const fr = (p.grounded ? PH.friction : PH.airDrag) * dt;
      if (Math.abs(p.vx) <= fr) p.vx = 0; else p.vx -= Math.sign(p.vx) * fr;
    }
    p.vy = Math.min(p.vy + PH.gravity * dt, PH.maxFall);

    p.coyote = p.grounded ? PH.coyote : Math.max(0, p.coyote - dt);
    p.buffer = Math.max(0, p.buffer - dt);
    if (p.grounded) p.airJumped = false;
    if (p.buffer > 0 && p.coyote > 0) doJump(p);
    else if (p.buffer > 0 && !p.grounded && !p.airJumped && game.threadStrain > 0.25) doJump(p, true);

    const wasGrounded = p.grounded;
    const fallV = p.vy;
    moveAxis(p, p.vx * dt, p.vy * dt, solids);
    if (p.grounded) {
      if (!wasGrounded && fallV > 260) {
        Snd.play('land'); p.squash = Math.min(1, fallV / 900);
        for (let i = 0; i < 5; i++) game.sparks.push({
          x: p.x + rnd(-R, R), y: p.y + HH, vx: rnd(-90, 90), vy: rnd(-50, 10),
          life: rnd(0.2, 0.4), t: 0, c: 'rgba(200,235,255,.9)', s: rnd(1, 2),
        });
      }
      // riding a mover?
      p.onMover = null;
      for (const m of game.movers) {
        if (Math.abs(p.y + HH - m.y) < 3.5 && p.x + R > m.x + 1 && p.x - R < m.x + m.w - 1) { p.onMover = m; break; }
      }
    }
    p.squash = Math.max(0, p.squash - dt * 4);
    p.inv = Math.max(0, p.inv - dt);
    p.popping = Math.max(0, p.popping - dt);
    p.anim += Math.abs(p.vx) * dt * 0.02 + dt * 1.6;
    p.blink -= dt; if (p.blink < -0.14) p.blink = rnd(2, 5.5);

    // safety net: nobody may leave the level bounds
    p.x = clamp(p.x, R + 9, W.w - R - 9);
    if (p.y < -150) { p.y = -150; if (p.vy < 0) p.vy = 0; }

    // fell out of the world
    if (p.y > W.h + 40) damage(p, 'fall');
  }

  // ---- hazards (host / one-phone only)
  if (isAuthority()) for (const p of [A, B]) {
    if (!p || p.inv > 0) continue;
    for (const s of game.solids) {
      if (s.k !== 'bramble') continue;
      const feet = p.y + HH;
      if (p.x + R - 4 > s.x && p.x - R + 4 < s.x + s.w &&
          feet > s.y - 2 && p.y - HH < s.y + s.h) { damage(p); break; }
    }
    for (const o of game.orbs) {
      const dx = p.x - o.x, dy = p.y - o.y;
      if (dx * dx + dy * dy < (o.r + R - 6) ** 2) { damage(p, 'orb'); break; }
    }
    for (const e of game.enemies) {
      const eb = enemyBody(e);
      if (p.x + R - 3 > eb.x && p.x - R + 3 < eb.x + eb.w &&
          p.y + HH - 3 > eb.y && p.y - HH + 3 < eb.y + eb.h) {
        e.munch = 1;
        damage(p, 'enemy');
        break;
      }
    }
    // ---- lava / chasm
    for (const L2 of game.lava) {
      if (p.y + HH > L2.y + 10 && p.x + R - 4 > L2.x && p.x - R + 4 < L2.x + L2.w) {
        damage(p, 'lava'); break;
      }
    }
  }

  // ---- gems (host / one-phone only)
  if (isAuthority()) for (const g of game.gems) {
    if (g.got) { g.pop = Math.min(1, g.pop + dt * 4); continue; }
    for (const p of [A, B]) {
      if (!p) continue;
      if (Math.hypot(p.x - g.x, p.y - g.y) < R + 20) {
        g.got = true; g.pop = 0;
        const got = game.gems.filter(x => x.got).length;
        Snd.play('gem', got - 1); haptic('light');
        for (let i = 0; i < 14; i++) game.sparks.push({
          x: g.x, y: g.y, vx: rnd(-160, 160), vy: rnd(-200, 60),
          life: rnd(0.4, 0.8), t: 0, c: '#bff7ff', s: rnd(1.4, 3.4),
        });
        break;
      }
    }
  }

  // ---- gate
  if (isAuthority() && !game.exit.open && game.gems.every(g => g.got)) openGate();
  if (game.exit.open) {
    game.exit.t += dt;
    for (const p of [A, B]) {
      if (!p) continue;
      if (Math.hypot(p.x - game.exit.x, p.y - game.exit.y + 8) < 40) { win(); break; }
    }
  }

  // ---- particles
  for (let i = game.sparks.length - 1; i >= 0; i--) {
    const s = game.sparks[i];
    s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 260 * dt; s.vx *= 0.985;
    if (s.t > s.life) game.sparks.splice(i, 1);
  }
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const s = game.particles[i];
    s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += s.g * dt;
    if (s.t > s.life) game.particles.splice(i, 1);
  }

  game.threadFlash = Math.max(0, game.threadFlash - dt * 3);
  game.shake = Math.max(0, game.shake - dt * 3.4);
  game.flash = Math.max(0, game.flash - dt * 2.6);

  // ---- camera + HUD
  updateCamera(dt);
  paintHud();
}

function enemyBody(e) {
  if (e.t === 'crawl') {
    const h = e.r * 1.5, w = e.r * 2.5;
    return { x: e.x - w / 2, y: e.y - h, w, h };
  }
  return { x: e.x - e.r, y: e.y - e.r * 0.9, w: e.r * 2, h: e.r * 1.9 };
}

function openGate() {
  if (game.exit.open) return;
  game.exit.open = true; game.exit.t = 0;
  Snd.play('gate'); haptic('success');
  toast(T().toastGoal);
  for (let i = 0; i < 26; i++) game.sparks.push({
    x: game.exit.x, y: game.exit.y - 10, vx: rnd(-140, 140), vy: rnd(-260, -40),
    life: rnd(0.5, 1.1), t: 0, c: '#bff7ff', s: rnd(1.5, 3.6),
  });
}

function damage(p, kind = 'thorn') {
  if (p.inv > 0 || game.state !== 'play') return;
  game.lives--; game.livesLost++;
  game.shake = 1; game.flash = 1;
  Snd.play('hurt'); haptic('error');
  p.inv = 1.9; p.popping = 0.5;
  if (kind === 'lava' || kind === 'fall') {
    // burn burst
    for (let i = 0; i < 26; i++) game.particles.push({
      x: (game.lava[0] && kind === 'lava') ? p.x : p.x, y: p.y,
      vx: rnd(-150, 150), vy: rnd(-320, -40),
      life: rnd(0.45, 1.1), t: 0, g: 420,
      c: ['#ffb36a', '#ff7a3d', '#ffd79a', '#ff5c8a'][(Math.random() * 4) | 0], s: rnd(2, 4.6),
    });
    Snd.play('burn');
    toast(T().toastBurn);
  } else if (kind === 'enemy') {
    Snd.play('bite');
    toast(T().toastBite);
  } else if (kind === 'orb' || kind === 'thorn') {
    toast(T().toastLives);
  } else {
    toast(T().toastLives);
  }
  if (kind !== 'lava') for (let i = 0; i < 16; i++) game.particles.push({
    x: p.x, y: p.y, vx: rnd(-190, 190), vy: rnd(-230, 40),
    life: rnd(0.4, 0.9), t: 0, g: 320,
    c: Math.random() < 0.5 ? '#ff7ed1' : '#ffd0e8', s: rnd(2, 4),
  });
  // the thread reels you back to your partner (or to a safe spawn)
  const other = game.players[p.kind === 'girl' ? 'boy' : 'girl'];
  const safeSpot = (x, y) => {
    if (x < 30 || x > W.w - 30) return false;
    for (const L2 of game.lava) {
      if (y + HH > L2.y + 8 && x + R > L2.x && x - R < L2.x + L2.w) return false;
    }
    for (const s2 of game.solids) {
      if (s2.k !== 'bramble') continue;
      if (Math.abs(s2.y - y) < 60 && x + R > s2.x - 12 && x - R < s2.x + s2.w + 12) return false;
    }
    for (const e of game.enemies) {
      const eb = enemyBody(e);
      if (x + R > eb.x - 14 && x - R < eb.x + eb.w + 14 && Math.abs(y - (eb.y + eb.h)) < 70) return false;
    }
    return true;
  };
  if (other) {
    const side = p.kind === 'girl' ? -1 : 1;
    let rx = other.x + side * 42, ry = other.y - 6;
    if (!safeSpot(rx, ry)) {
      const sp = game.level.spawn[p.kind === 'girl' ? 'g' : 'b'];
      rx = sp[0]; ry = sp[1] - HH;
    }
    p.x = clamp(rx, R + 12, W.w - R - 12); p.y = ry;
    p.vx = 0; p.vy = -60; p.inv = 1.9;
    other.vx *= 0.2; other.vy = Math.min(other.vy, 0);
    other.inv = Math.max(other.inv, 1.2);
    Snd.play('reel');
    for (let i = 0; i < 12; i++) game.particles.push({
      x: lerp(p.x, other.x, Math.random()), y: lerp(p.y, other.y, Math.random()),
      vx: rnd(-40, 40), vy: rnd(-60, 20), life: rnd(0.3, 0.6), t: 0, g: 60, c: '#8ef4ff', s: rnd(1.5, 3),
    });
  }
  if (game.lives <= 0) gameOver();
}

function win() {
  if (game.state !== 'play') return;
  game.state = 'win';
  Snd.play('win'); haptic('success');
  const stars = game.livesLost === 0 ? 3 : game.livesLost === 1 ? 2 : 1;
  const prev = S.stars[game.li] || 0;
  S.stars[game.li] = Math.max(prev, stars);
  S.unlocked = Math.max(S.unlocked, Math.min(11, game.li + 1));
  if (!S.best[game.li] || game.time < S.best[game.li]) S.best[game.li] = game.time;
  saveS();
  for (let i = 0; i < 46; i++) game.particles.push({
    x: game.exit.x, y: game.exit.y - 10,
    vx: rnd(-320, 320), vy: rnd(-420, -80),
    life: rnd(0.7, 1.5), t: 0, g: 520,
    c: ['#8ef4ff', '#a78bfa', '#ff9ad2', '#ffd79a'][(Math.random() * 4) | 0], s: rnd(2, 5),
  });
  showWin(stars);
  if (Net.mode === 'host' && Net.peer) Net.send({ t: 'win' });
}

function gameOver() {
  if (game.state === 'over' || game.state === 'win') return;
  game.state = 'over';
  Snd.play('fail'); haptic('error');
  game.shake = 1;
  const t = T();
  $('#ovOverT').textContent = t.goT;
  $('#ovOverB').textContent = `${t.goB} · ${lvlName(game.li)}`;
  $('#lblOverRetry').textContent = t.goRetry;
  $('#lblOverMap').textContent = t.goMap;
  $('#overlayOver').classList.add('show');
  if (Net.peer) Net.send({ t: 'over', lvl: game.li });
}

/* ============================================================
   RENDER
   ============================================================ */
const bgStars = [];
let auroraT = 0;

function buildStars() {
  bgStars.length = 0;
  const n = Math.round((view.W * view.H) / 12000);
  for (let i = 0; i < n; i++) bgStars.push({
    x: Math.random() * view.W, y: Math.random() * view.H * 0.85,
    r: rnd(0.4, 1.6), p: rnd(0, TAU), sp: rnd(0.4, 1.6),
  });
}

/* ---------- shared aurora painter (used by menu FX and the game) ---------- */
function paintAurora(g, w, h, t, alpha = 1) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  const bands = [
    { y: h * 0.30, amp: h * 0.10, col: 'rgba(90,240,255,', sp: 0.55, wd: 1.0 },
    { y: h * 0.42, amp: h * 0.13, col: 'rgba(150,120,255,', sp: 0.38, wd: 1.3 },
    { y: h * 0.22, amp: h * 0.08, col: 'rgba(255,120,200,', sp: 0.29, wd: .8 },
    { y: h * 0.52, amp: h * 0.09, col: 'rgba(120,255,210,', sp: 0.46, wd: 1.1 },
  ];
  bands.forEach((b, bi) => {
    g.beginPath();
    g.moveTo(-20, h);
    const segs = 26;
    for (let i = 0; i <= segs; i++) {
      const x = (i / segs) * (w + 40) - 20;
      const y = b.y
        + Math.sin(i * 0.42 + t * b.sp + bi) * b.amp
        + Math.sin(i * 0.17 - t * b.sp * 0.6 + bi * 2) * b.amp * 0.6;
      g.lineTo(x, y);
    }
    g.lineTo(w + 20, h);
    g.closePath();
    const grd = g.createLinearGradient(0, b.y - b.amp * 2, 0, h * 0.78);
    grd.addColorStop(0, b.col + (0.16 * alpha) + ')');
    grd.addColorStop(0.45, b.col + (0.07 * alpha) + ')');
    grd.addColorStop(1, b.col + '0)');
    g.fillStyle = grd;
    g.fill();
  });
  g.restore();
}

function paintSky(g, w, h, t) {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#0a1730');
  grd.addColorStop(0.45, '#070f1f');
  grd.addColorStop(1, '#03060d');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  paintAurora(g, w, h, t, 1);
  // stars
  g.save();
  for (const s of bgStars) {
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * s.sp + s.p));
    g.globalAlpha = tw * 0.85;
    g.fillStyle = '#dff6ff';
    g.beginPath(); g.arc(s.x, s.y, s.r, 0, TAU); g.fill();
  }
  g.restore();
  // horizon glow
  const hg = g.createRadialGradient(w / 2, h * 0.72, 0, w / 2, h * 0.72, w * 0.7);
  hg.addColorStop(0, 'rgba(80,190,255,.10)');
  hg.addColorStop(1, 'rgba(80,190,255,0)');
  g.fillStyle = hg; g.fillRect(0, 0, w, h);
}

/* ---------- world drawing ---------- */
function drawWorld(g) {
  const L = game.level;
  const t = game.time;

  // terrain
  for (const s of game.solids) { if (s.k !== 'edge') drawSlab(g, s.x, s.y, s.w, s.h, s.k, t); }
  for (const m of game.movers) {
    drawSlab(g, m.x, m.y, m.w, m.h, 'ice', t, true);
  }

  // lava / chasms
  for (const L2 of game.lava) drawLava(g, L2, t);
  // gems
  for (const gm of game.gems) drawGem(g, gm, t);
  // gate
  drawGate(g, game.exit, t);
  // orbs
  for (const o of game.orbs) drawOrb(g, o, t);
  // embers
  if (game.state === 'play' && game.lava.length && Math.random() < 0.5) {
    const L3 = game.lava[(Math.random() * game.lava.length) | 0];
    if (game.particles.length < 320) game.particles.push({
      x: L3.x + rnd(4, L3.w - 4), y: L3.y + rnd(0, 6),
      vx: rnd(-14, 14), vy: rnd(-70, -26),
      life: rnd(0.5, 1.2), t: 0, g: -20,
      c: ['#ffd79a', '#ff9a4d', '#ff6a5a'][(Math.random() * 3) | 0], s: rnd(1, 2.6),
    });
  }
  // creatures
  for (const e of game.enemies) {
    if (e.t === 'crawl') drawCrawler(g, e, t); else drawFloater(g, e, t);
  }
}

/* ---------- lava ---------- */
function drawLava(g, L, t) {
  g.save();
  // dark pit interior (clipped to the pit)
  g.save();
  roundRect(g, L.x, L.y, L.w, L.h + 140, 8); g.clip();
  const pit = g.createLinearGradient(0, L.y, 0, L.y + L.h + 120);
  pit.addColorStop(0, 'rgba(58,16,28,.96)');
  pit.addColorStop(0.5, 'rgba(30,8,18,.98)');
  pit.addColorStop(1, 'rgba(12,3,10,1)');
  g.fillStyle = pit;
  g.fillRect(L.x - 4, L.y - 4, L.w + 8, L.h + 150);

  // glowing lava body with a lapping surface
  const top = L.y + 6;
  const lg = g.createLinearGradient(0, top, 0, top + 70);
  lg.addColorStop(0, 'rgba(255,196,110,.98)');
  lg.addColorStop(0.25, 'rgba(255,120,60,.92)');
  lg.addColorStop(0.7, 'rgba(196,40,60,.85)');
  lg.addColorStop(1, 'rgba(90,12,32,.75)');
  g.fillStyle = lg;
  g.beginPath();
  g.moveTo(L.x - 6, L.y + L.h + 60);
  for (let x = L.x - 6; x <= L.x + L.w + 6; x += 6) {
    const y = top + Math.sin(x * 0.055 + t * 2.2) * 3 + Math.sin(x * 0.021 - t * 1.4) * 2.4;
    g.lineTo(x, y);
  }
  g.lineTo(L.x + L.w + 6, L.y + L.h + 60);
  g.closePath();
  g.fill();
  // heat shimmer streaks
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const yy = top + 16 + i * 26 + Math.sin(t * 1.4 + i) * 4;
    const hg = g.createLinearGradient(L.x, yy, L.x + L.w, yy);
    hg.addColorStop(0, 'rgba(255,140,60,0)');
    hg.addColorStop(0.5, `rgba(255,${150 + i * 20},90,${0.16 - i * 0.04})`);
    hg.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = hg;
    g.fillRect(L.x, yy, L.w, 10);
  }
  g.globalCompositeOperation = 'source-over';
  g.restore();
  // surface bubbles
  g.globalCompositeOperation = 'lighter';
  const n = Math.max(3, Math.round(L.w / 26));
  for (let i = 0; i < n; i++) {
    const bx = L.x + (i + 0.5) * (L.w / n) + Math.sin(t * 1.6 + i) * 5;
    const by = L.y + 5 + Math.sin(t * 2.4 + i * 1.7) * 3;
    const rr = 4 + Math.abs(Math.sin(t * 2 + i)) * 4;
    const bg = g.createRadialGradient(bx, by, 0, bx, by, rr * 2);
    bg.addColorStop(0, 'rgba(255,240,200,.9)');
    bg.addColorStop(0.4, 'rgba(255,160,60,.65)');
    bg.addColorStop(1, 'rgba(255,80,40,0)');
    g.fillStyle = bg;
    g.beginPath(); g.arc(bx, by, rr * 2, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  // glow line
  g.strokeStyle = 'rgba(255,200,140,.85)'; g.lineWidth = 2;
  g.beginPath();
  for (let x = L.x; x <= L.x + L.w; x += 8) {
    const y = L.y - 2 + Math.sin(x * 0.05 + t * 3) * 2;
    x === L.x ? g.moveTo(x, y) : g.lineTo(x, y);
  }
  g.stroke();
  g.restore();
}

/* ---------- creatures ---------- */
function drawCrawler(g, e, t) {
  const cx = e.x, cy = e.y;
  const wob = Math.sin(t * 9 + e.ph) * 2;
  const munch = e.munch;
  g.save();
  g.translate(cx, cy);
  g.scale(e.face < 0 ? -1 : 1, 1);

  // glow
  g.save();
  g.globalCompositeOperation = 'lighter';
  const gl = g.createRadialGradient(0, -12, 2, 0, -12, 34);
  gl.addColorStop(0, 'rgba(255,110,190,.42)');
  gl.addColorStop(1, 'rgba(255,110,190,0)');
  g.fillStyle = gl;
  g.beginPath(); g.arc(0, -12, 34, 0, TAU); g.fill();
  g.restore();

  // legs
  g.strokeStyle = '#7a2b62'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const lx = -10 + i * 10;
    const sw = Math.sin(t * 11 + i * 2 + e.ph) * 4;
    g.beginPath(); g.moveTo(lx, -10); g.lineTo(lx + sw, 0); g.stroke();
  }
  // body — dark plum with a hot rim light
  const bgr = g.createLinearGradient(0, -30, 0, 2);
  bgr.addColorStop(0, '#c7457f');
  bgr.addColorStop(0.45, '#8e1f52');
  bgr.addColorStop(1, '#3d0a24');
  g.fillStyle = bgr;
  g.beginPath();
  g.ellipse(0, -15 + wob * 0.3, 18 + munch * 3, 14 + munch * 2, 0, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(255,150,200,.7)'; g.lineWidth = 1.4;
  g.beginPath(); g.ellipse(0, -15 + wob * 0.3, 18 + munch * 3, 14 + munch * 2, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  // spikes
  g.fillStyle = '#ffd6ef';
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    g.moveTo(i * 8 - 4, -26); g.lineTo(i * 8, -35); g.lineTo(i * 8 + 4, -26);
    g.closePath(); g.fill();
  }
  // eyes (angry)
  g.fillStyle = '#fff9f5';
  g.beginPath(); g.ellipse(5, -19, 5, 4.6, -0.2, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(14.5, -17, 4, 3.8, -0.2, 0, TAU); g.fill();
  g.fillStyle = '#1b0410';
  g.beginPath(); g.arc(6.6 + e.face * 0.6, -19, 2.5, 0, TAU); g.fill();
  g.beginPath(); g.arc(15.4, -17, 2, 0, TAU); g.fill();
  // brows
  g.strokeStyle = '#3d0a24'; g.lineWidth = 2.4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(1, -25); g.lineTo(9, -22.5); g.stroke();
  g.beginPath(); g.moveTo(12, -23); g.lineTo(18, -25); g.stroke();
  // mouth + fangs
  const open = 3 + munch * 6;
  g.fillStyle = '#2a0418';
  g.beginPath();
  g.ellipse(11, -8.5, 7.5, open * 0.5, -0.12, 0, TAU);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(16, -10); g.lineTo(18.4, -3.4); g.lineTo(20, -10); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(7.5, -10); g.lineTo(9.6, -3.6); g.lineTo(11.4, -10); g.closePath(); g.fill();
  g.restore();
}

function drawFloater(g, e, t) {
  const bobY = Math.sin(t * 2.6 + e.ph) * 3;
  g.save();
  g.translate(e.x, e.y + bobY);
  // glow
  g.save();
  g.globalCompositeOperation = 'lighter';
  const gl = g.createRadialGradient(0, 0, 2, 0, 0, 40);
  gl.addColorStop(0, 'rgba(190,150,255,.45)');
  gl.addColorStop(1, 'rgba(190,150,255,0)');
  g.fillStyle = gl;
  g.beginPath(); g.arc(0, 0, 40, 0, TAU); g.fill();
  g.restore();
  // tentacles
  g.strokeStyle = '#a678f0'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = -2; i <= 2; i++) {
    g.beginPath();
    g.moveTo(i * 5, 8);
    g.quadraticCurveTo(i * 7 + Math.sin(t * 6 + i) * 4, 16, i * 5 + Math.sin(t * 5 + i) * 6, 23);
    g.stroke();
  }
  // bell
  const bg = g.createLinearGradient(0, -18, 0, 10);
  bg.addColorStop(0, '#efe4ff');
  bg.addColorStop(0.5, '#c9a6ff');
  bg.addColorStop(1, '#8b5cf6');
  g.fillStyle = bg;
  g.beginPath();
  g.moveTo(-15, 8);
  g.quadraticCurveTo(-16, -16, 0, -18);
  g.quadraticCurveTo(16, -16, 15, 8);
  g.quadraticCurveTo(0, 3, -15, 8);
  g.closePath(); g.fill();
  // eyes
  g.fillStyle = '#2a1040';
  g.beginPath(); g.arc(-5, -5, 2.4, 0, TAU); g.fill();
  g.beginPath(); g.arc(5, -5, 2.4, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,.85)';
  g.beginPath(); g.arc(-5.8, -6, 0.9, 0, TAU); g.fill();
  g.beginPath(); g.arc(4.2, -6, 0.9, 0, TAU); g.fill();
  g.restore();
}

function drawSlab(g, x, y, w, h, kind, t, moving = false) {
  const radius = 8;
  g.save();
  if (kind === 'rock') {
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, '#243a52');
    grd.addColorStop(0.16, '#16273a');
    grd.addColorStop(1, '#0a1523');
    g.fillStyle = grd;
    roundRect(g, x, y, w, h, radius); g.fill();
    g.fillStyle = 'rgba(150,215,255,.5)';
    roundRect(g, x + 2, y + 1.5, w - 4, 2.4, 1.4); g.fill();
  } else if (kind === 'ice') {
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, 'rgba(120,232,255,.34)');
    grd.addColorStop(0.4, 'rgba(80,170,230,.20)');
    grd.addColorStop(1, 'rgba(30,70,120,.20)');
    g.fillStyle = grd;
    roundRect(g, x, y, w, h, radius); g.fill();
    g.strokeStyle = moving ? 'rgba(150,244,255,.85)' : 'rgba(150,235,255,.45)';
    g.lineWidth = moving ? 1.6 : 1;
    roundRect(g, x, y, w, h, radius); g.stroke();
    g.fillStyle = 'rgba(215,250,255,.85)';
    roundRect(g, x + 3, y + 1.2, w - 6, 2, 1); g.fill();
    if (moving) {
      g.shadowColor = 'rgba(140,244,255,.9)'; g.shadowBlur = 16;
      g.strokeStyle = 'rgba(150,244,255,.5)';
      roundRect(g, x, y, w, h, radius); g.stroke();
    }
  } else if (kind === 'bramble') {
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, '#3a1230');
    grd.addColorStop(1, '#1b0718');
    g.fillStyle = grd;
    roundRect(g, x, y, w, h, 6); g.fill();
    // spikes
    const n = Math.max(3, Math.round(w / 16));
    g.fillStyle = 'rgba(255,110,190,.9)';
    g.shadowColor = 'rgba(255,90,180,.8)'; g.shadowBlur = 12;
    for (let i = 0; i < n; i++) {
      const sx = x + (i + 0.5) * (w / n);
      const pulse = 1 + Math.sin(t * 4 + i) * 0.08;
      g.beginPath();
      g.moveTo(sx - 6, y);
      g.lineTo(sx, y - 13 * pulse);
      g.lineTo(sx + 6, y);
      g.closePath(); g.fill();
    }
  }
  g.restore();
}

function drawGem(g, gm, t) {
  if (gm.got && gm.pop >= 1) return;
  const p = gm.got ? gm.pop : 0;
  const scale = gm.got ? Math.max(0, 1 - p) * 1.4 : 1 + Math.sin(t * 3 + gm.ph) * 0.07;
  const yy = gm.got ? gm.y - p * 30 : gm.y + Math.sin(t * 2.2 + gm.ph) * 4;
  g.save();
  g.translate(gm.x, yy);
  g.scale(scale, scale);
  g.rotate(Math.sin(t * 1.4 + gm.ph) * 0.25);
  g.shadowColor = 'rgba(150,244,255,.95)'; g.shadowBlur = 18;
  const grd = g.createLinearGradient(-10, -12, 10, 12);
  grd.addColorStop(0, '#eaffff');
  grd.addColorStop(0.45, '#8ef4ff');
  grd.addColorStop(1, '#6f8cff');
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(0, -13); g.lineTo(10, -2); g.lineTo(0, 14); g.lineTo(-10, -2);
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1; g.stroke();
  g.restore();
}

function drawGate(g, e, t) {
  const open = e.open;
  g.save();
  g.translate(e.x, e.y);
  const col = open ? 'rgba(150,255,225,' : 'rgba(140,180,220,';
  // beam
  if (open) {
    const grd = g.createLinearGradient(0, -110, 0, 6);
    grd.addColorStop(0, 'rgba(140,255,225,0)');
    grd.addColorStop(0.65, 'rgba(140,255,225,.20)');
    grd.addColorStop(1, 'rgba(190,255,240,.45)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-34, 4); g.lineTo(-16, -108); g.lineTo(16, -108); g.lineTo(34, 4);
    g.closePath(); g.fill();
    g.shadowColor = 'rgba(140,255,225,.9)'; g.shadowBlur = 26;
  }
  // arch
  g.strokeStyle = col + (open ? '.95)' : '.55)');
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-26, 4); g.lineTo(-26, -48);
  g.quadraticCurveTo(0, -92, 26, -48);
  g.lineTo(26, 4);
  g.stroke();
  // gem sockets
  const total = game.gems.length;
  game.gems.forEach((gm, i) => {
    const a = -0.5 + (i / Math.max(1, total - 1)) * 1.0;
    const px = Math.sin(a) * 20, py = -56 - Math.cos(a) * 12;
    g.beginPath();
    g.arc(px, py, 3.6, 0, TAU);
    g.fillStyle = gm.got ? '#bff7ff' : 'rgba(160,190,220,.3)';
    g.shadowColor = gm.got ? 'rgba(150,244,255,.9)' : 'transparent';
    g.shadowBlur = gm.got ? 12 : 0;
    g.fill();
  });
  g.restore();
  // sparkles when open
  if (open && game.state === 'play' && Math.random() < 0.18) {
    if (game.sparks.length > 200) { g.restore(); return; }
    for (let i = 0; i < 2; i++) {
      const a = t * 1.6 + i * Math.PI;
      game.sparks.push({
        x: e.x + Math.cos(a) * 26, y: e.y - 30 + Math.sin(a * 1.3) * 26,
        vx: rnd(-8, 8), vy: rnd(-30, -8), life: 0.8, t: 0, c: '#bff7ff', s: rnd(1, 2.2),
      });
    }
  }
}

function drawOrb(g, o, t) {
  g.save();
  g.translate(o.x, o.y);
  const pulse = 1 + Math.sin(t * 5 + o.idx) * 0.06;
  g.scale(pulse, pulse);
  const grd = g.createRadialGradient(0, 0, 2, 0, 0, o.r);
  grd.addColorStop(0, 'rgba(255,255,255,.95)');
  grd.addColorStop(0.3, 'rgba(255,150,215,.9)');
  grd.addColorStop(0.7, 'rgba(160,90,255,.55)');
  grd.addColorStop(1, 'rgba(120,60,220,0)');
  g.fillStyle = grd;
  g.beginPath(); g.arc(0, 0, o.r * 1.25, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255,180,235,.7)'; g.lineWidth = 1.2;
  g.beginPath(); g.arc(0, 0, o.r, 0, TAU); g.stroke();
  // rotating ring
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.setLineDash([4, 6]);
  g.beginPath(); g.arc(0, 0, o.r * 0.7, t * 2, t * 2 + 4.2); g.stroke();
  g.setLineDash([]);
  g.restore();
}

/* ---------- characters ---------- */
function drawChar(g, p, t) {
  const isGirl = p.kind === 'girl';
  const speed = Math.abs(p.vx);
  const run = clamp(speed / PH.moveSpeed, 0, 1);
  const bob = Math.sin(p.anim * 2.4) * (p.grounded ? 1.6 + run * 2.4 : 0.6);
  const squash = p.squash;
  const sy = 1 - squash * 0.22 + (p.grounded ? 0 : 0.06);
  const sx = 1 + squash * 0.20;

  g.save();
  g.translate(p.x, p.y + HH + bob * 0.4);
  g.scale(1.1, 1.1);

  // shadow
  g.save();
  g.globalAlpha = clamp(0.42 - (p.y % 400) / 4000, 0.12, 0.42);
  g.fillStyle = '#000';
  g.beginPath(); g.ellipse(0, 2, R * 0.95, 4.5, 0, 0, TAU); g.fill();
  g.restore();

  // invulnerability blink
  if (p.inv > 0 && Math.floor(p.inv * 14) % 2 === 0) g.globalAlpha = 0.45;

  g.scale(sx * (p.face < 0 ? -1 : 1), sy);

  const HAIR = isGirl ? '#ffcf8a' : '#57e0c4';
  const HAIR_D = isGirl ? '#e0a45c' : '#2fb39b';
  const SKIN = '#ffd9c2';
  const SKIN_D = '#f0b99c';
  const CLOTH = isGirl ? '#67e8ff' : '#ff8fc4';
  const CLOTH_D = isGirl ? '#2fa8cf' : '#e2649c';
  const PANTS = isGirl ? '#2a3350' : '#1d2b45';

  g.shadowColor = isGirl ? 'rgba(120,235,255,.75)' : 'rgba(255,140,205,.75)';
  g.shadowBlur = 16;

  // legs
  const legSwing = p.grounded ? Math.sin(p.anim * 2.6) * run * 5 : 3;
  g.fillStyle = PANTS;
  roundRect(g, -8, -14 + legSwing * 0.2, 6.5, 14, 3); g.fill();
  roundRect(g, 1.5, -14 - legSwing * 0.2, 6.5, 14, 3); g.fill();
  // shoes
  g.fillStyle = isGirl ? '#ff9ad2' : '#8ef4ff';
  roundRect(g, -9, -3 + legSwing * 0.2, 8, 4.5, 2); g.fill();
  roundRect(g, 1, -3 - legSwing * 0.2, 8, 4.5, 2); g.fill();

  // body / dress
  if (isGirl) {
    g.fillStyle = CLOTH;
    g.beginPath();
    g.moveTo(-9, -27); g.lineTo(9, -27);
    g.lineTo(12, -12); g.quadraticCurveTo(0, -8, -12, -12);
    g.closePath(); g.fill();
    g.fillStyle = CLOTH_D;
    g.beginPath();
    g.moveTo(-12, -12); g.quadraticCurveTo(0, -8, 12, -12);
    g.lineTo(11, -10); g.quadraticCurveTo(0, -6, -11, -10);
    g.closePath(); g.fill();
  } else {
    g.fillStyle = CLOTH;
    roundRect(g, -9, -28, 18, 17, 5); g.fill();
    g.fillStyle = CLOTH_D;
    roundRect(g, -9, -15, 18, 4, 2); g.fill();
    // hood
    g.fillStyle = CLOTH_D;
    roundRect(g, -8, -29, 16, 5, 3); g.fill();
  }
  // arms
  g.fillStyle = SKIN;
  const armSwing = p.grounded ? Math.sin(p.anim * 2.6 + Math.PI) * run * 4 : -4;
  roundRect(g, -12.5, -26 + armSwing * 0.3, 4.6, 11, 2.3); g.fill();
  roundRect(g, 7.9, -26 - armSwing * 0.3, 4.6, 11, 2.3); g.fill();

  // head
  g.fillStyle = SKIN;
  g.beginPath(); g.arc(0, -35, 10.6, 0, TAU); g.fill();
  // hair base
  g.fillStyle = HAIR;
  if (isGirl) {
    // long hair behind + bangs
    g.beginPath();
    g.arc(0, -36, 11.6, Math.PI * 0.92, Math.PI * 2.12);
    g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(-11, -36); g.quadraticCurveTo(-14, -22, -9.5, -16);
    g.quadraticCurveTo(-6, -22, -7, -34); g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(11, -36); g.quadraticCurveTo(14, -22, 9.5, -16);
    g.quadraticCurveTo(6, -22, 7, -34); g.closePath(); g.fill();
    // ponytail
    g.fillStyle = HAIR_D;
    g.beginPath();
    g.moveTo(-11, -40); g.quadraticCurveTo(-22, -34, -17, -24);
    g.quadraticCurveTo(-13, -30, -9, -36); g.closePath(); g.fill();
    // bow
    g.fillStyle = '#ff8fc4';
    g.beginPath(); g.ellipse(-13.5, -39, 3.4, 2.6, -0.5, 0, TAU); g.fill();
  } else {
    // short spiky hair
    g.beginPath();
    g.arc(0, -36, 11.2, Math.PI * 0.88, Math.PI * 2.16);
    g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(-11, -42); g.lineTo(-7, -49); g.lineTo(-3, -42);
    g.lineTo(1, -50); g.lineTo(5, -42); g.lineTo(9, -47); g.lineTo(11, -40);
    g.closePath(); g.fill();
  }
  // face
  g.fillStyle = '#22303f';
  const blink = p.blink < 0;
  if (blink) {
    g.fillRect(-5.6, -36, 3.4, 1.1);
    g.fillRect(2.2, -36, 3.4, 1.1);
  } else {
    g.beginPath(); g.arc(-3.9, -36, 1.7, 0, TAU); g.fill();
    g.beginPath(); g.arc(3.9, -36, 1.7, 0, TAU); g.fill();
  }
  // cheeks
  g.fillStyle = isGirl ? 'rgba(255,150,190,.65)' : 'rgba(255,150,190,.4)';
  g.beginPath(); g.arc(-6.6, -32.4, 2.1, 0, TAU); g.fill();
  g.beginPath(); g.arc(6.6, -32.4, 2.1, 0, TAU); g.fill();
  // mouth
  g.strokeStyle = '#22303f'; g.lineWidth = 1.1; g.lineCap = 'round';
  g.beginPath(); g.arc(0, -32.2, 2.6, 0.25, Math.PI - 0.25); g.stroke();

  g.restore();

  // name tag
  if (S.names[isGirl ? 0 : 1]) {
    g.save();
    g.globalAlpha = 0.5;
    g.font = '600 11px Vazirmatn, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = isGirl ? '#bff7ff' : '#ffcbe6';
    g.fillText(S.names[isGirl ? 0 : 1], p.x, p.y - 6);
    g.restore();
  }
}

function drawThread(g, A, B, t) {
  if (!A || !B) return;
  const ax = A.x, ay = A.y - 2, bx = B.x, by = B.y - 2;
  const dx = bx - ax, dy = by - ay;
  const dist = Math.hypot(dx, dy);
  const strain = clamp((dist - PH.threadRest) / (PH.threadMax - PH.threadRest), 0, 1);
  const sag = (1 - strain) * 26;
  const segs = 18;

  g.save();
  g.globalCompositeOperation = 'lighter';
  // outer glow
  for (let pass = 0; pass < 2; pass++) {
    g.beginPath();
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const x = lerp(ax, bx, u);
      const y = lerp(ay, by, u) + Math.sin(u * Math.PI) * sag;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    const grd = g.createLinearGradient(ax, ay, bx, by);
    grd.addColorStop(0, '#8ef4ff');
    grd.addColorStop(0.5, strain > 0.6 ? '#ffd79a' : '#a78bfa');
    grd.addColorStop(1, '#ff9ad2');
    g.strokeStyle = grd;
    g.globalAlpha = pass === 0 ? 0.22 + strain * 0.3 : 1;
    g.lineWidth = pass === 0 ? 9 + strain * 6 : 2 + strain * 1.6;
    g.shadowColor = (strain > 0.7 || game.threadFlash > 0.1) ? 'rgba(255,215,154,.98)' : 'rgba(142,244,255,.9)';
    g.shadowBlur = 12 + strain * 16 + game.threadFlash * 18;
    g.stroke();
  }
  g.restore();

  // travelling sparkles
  const n = 3;
  for (let i = 0; i < n; i++) {
    const u = ((t * (0.25 + strain * 0.5) + i / n) % 1);
    const x = lerp(ax, bx, u);
    const y = lerp(ay, by, u) + Math.sin(u * Math.PI) * sag;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = '#ffffff';
    g.globalAlpha = 0.5 + Math.sin(u * Math.PI) * 0.5;
    g.beginPath(); g.arc(x, y, 1.9, 0, TAU); g.fill();
    g.restore();
  }
}

function render() {
  const g = ctx;
  const dpr = view.dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  // sky (screen space)
  const t = game.time;
  paintSky(g, view.W, view.H, t * 0.35);

  // world transform
  g.save();
  const sh = game.shake;
  const shakeX = sh ? (Math.random() - 0.5) * 12 * sh : 0;
  const shakeY = sh ? (Math.random() - 0.5) * 10 * sh : 0;
  g.translate(view.ox + shakeX, view.oy + shakeY);
  g.scale(view.s, view.s);

  // world backdrop (soft misty band behind the platforms)
  const lg = g.createLinearGradient(0, -200, 0, W.h + 200);
  lg.addColorStop(0, 'rgba(10,23,48,0)');
  lg.addColorStop(0.62, 'rgba(12,26,52,.26)');
  lg.addColorStop(1, 'rgba(6,12,24,.5)');
  g.fillStyle = lg;
  g.fillRect(-400, -400, W.w + 800, W.h + 900);

  drawWorld(g);

  // thread behind players
  drawThread(g, game.players.girl, game.players.boy, t);

  // players
  if (game.players.girl) drawChar(g, game.players.girl, t);
  if (game.players.boy) drawChar(g, game.players.boy, t);

  // sparks / particles
  for (const s of game.sparks) {
    const a = 1 - s.t / s.life;
    g.globalAlpha = a;
    g.fillStyle = s.c;
    g.beginPath(); g.arc(s.x, s.y, s.s * a + 0.4, 0, TAU); g.fill();
  }
  for (const s of game.particles) {
    const a = 1 - s.t / s.life;
    g.globalAlpha = a;
    g.fillStyle = s.c;
    g.beginPath(); g.arc(s.x, s.y, s.s * a + 0.5, 0, TAU); g.fill();
  }
  g.globalAlpha = 1;
  g.restore();

  // vignette + damage flash
  const vg = g.createRadialGradient(view.W / 2, view.H / 2, Math.min(view.W, view.H) * 0.3,
    view.W / 2, view.H / 2, Math.max(view.W, view.H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(2,4,10,.72)');
  g.fillStyle = vg; g.fillRect(0, 0, view.W, view.H);

  if (game.flash > 0) {
    g.fillStyle = `rgba(255,90,170,${game.flash * 0.22})`;
    g.fillRect(0, 0, view.W, view.H);
  }
  // touch halos
  ['girl', 'boy'].forEach(k => {
    const ip = IP[k];
    if (!ip.active) return;
    const sx = view.ox + ip.x * view.s;
    const c = k === 'girl' ? '142,244,255' : '255,154,210';
    g.save();
    g.globalCompositeOperation = 'lighter';
    const rg = g.createRadialGradient(sx, view.H * 0.5, 0, sx, view.H * 0.5, 54);
    rg.addColorStop(0, `rgba(${c},.16)`);
    rg.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = rg;
    g.fillRect(sx - 60, view.H * 0.5 - 60, 120, 120);
    g.restore();
  });
}

function handler(m) {
  switch (m.t) {
    case 'hello':
      if (m.from === Net.sid) return;
      {
        const was = Net.peer;
        Net.peer = true;
        if (!was) { Net.send({ t: 'helloAck' }); if (Net.onPeer) Net.onPeer(true); }
        else if (Net.onPeer) Net.onPeer(true);
      }
      break;
    case 'helloAck': {
      const was = Net.peer;
      Net.peer = true;
      if (Net.onPeer) Net.onPeer(true);
      break;
    }
    case 'sync': {
      if (Net.mode !== 'guest') return;
      const ga = m.ga, B2 = game.players;
      if (!B2.girl || !B2.boy) return;
      // host clock is the master clock (keeps movers / orbs / enemies in phase)
      if (typeof m.tm === 'number' && Math.abs(m.tm - game.time) > 0.12) game.time = m.tm;
      const put = (p, x, y) => {
        if (!p) return;
        if (Math.hypot(p.x - x, p.y - y) > 120) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; }
        else { p.x = lerp(p.x, x, 0.5); p.y = lerp(p.y, y, 0.5); }
      };
      const mine = myKind(), other = otherKind();
      put(B2[other], ga[0], ga[1]);
      put(B2[mine], ga[2], ga[3]);
      if (typeof m.lv === 'number') game.lives = m.lv;
      if (Array.isArray(m.gs)) game.gems.forEach((gm, i) => { if (m.gs[i] && !gm.got) { gm.got = true; gm.pop = 0; } });
      if (m.op) game.exit.open = true;
      break;
    }
    case 'win':
      if (Net.mode === 'guest' && game.state === 'play') win();
      break;
    case 'in':
      if (Net.mode === 'one') return;
      REMOTE.active = !!m.a;
      REMOTE.x = m.tx;
      if (m.x !== undefined) {
        const op = game.players[otherKind()];
        if (op && Math.abs(op.x - m.x) > 140 && game.state === 'play') { op.x = m.x; op.vx = 0; }
      }
      break;
    case 'jump':
      REMOTE.prevJump = true;
      break;
    case 'lvl':
      if (Net.mode === 'guest' && m.i !== game.li) { startLevel(m.i); }
      break;
    case 'start':
      if (Net.mode === 'guest') startLevel(m.i || 0);
      break;
    case 'over':
      if (Net.mode === 'guest') gameOver();
      break;
    case 'win':
      break;
    case 'bye':
      Net.peer = false;
      if (Net.onPeer) Net.onPeer(false);
      toast(T().mpPeerLeft);
      break;
  }
}

function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

/* ============================================================
   LOOP
   ============================================================ */
let rafId = 0, lastT = 0, acc = 0;
const STEP = 1 / 120;

function loop(now) {
  rafId = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0);
  lastT = now;
  if (game.state === 'play' && !game.paused) {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 6) { update(STEP); acc -= STEP; n++; }
    if (n === 6) acc = 0;
  } else if (game.state === 'win') {
    game.time += 0;
    for (let i = game.sparks.length - 1; i >= 0; i--) {
      const s = game.sparks[i]; s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 260 * dt;
      if (s.t > s.life) game.sparks.splice(i, 1);
    }
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const s = game.particles[i]; s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += s.g * dt;
      if (s.t > s.life) game.particles.splice(i, 1);
    }
    game.exit.t += dt;
  }
  if (game.level) render();
}
function startLoop() {
  if (!rafId) { lastT = performance.now(); rafId = requestAnimationFrame(loop); }
}
function stopLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

/* ============================================================
   UI: screens
   ============================================================ */
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('is-active', s.id === id));
  if (id !== 'play') stopLoop();
  if (id === 'title' || id === 'map') startMenuFX();
  else stopMenuFX();
}

/* ---------- menu FX canvas (aurora + drifting motes) ---------- */
let fxRAF = 0, fxT = 0, motes = [];
function buildMotes() {
  motes = [];
  const n = Math.round((view.W * view.H) / 26000);
  for (let i = 0; i < n; i++) {
    motes.push({
      x: Math.random() * view.W, y: Math.random() * view.H,
      r: rnd(0.6, 2.2), vy: rnd(-14, -4), vx: rnd(-6, 6),
      p: rnd(0, TAU), c: Math.random() < 0.5 ? '#8ef4ff' : '#ff9ad2', a: rnd(0.15, 0.5),
    });
  }
}
function menuFX() {
  fxRAF = requestAnimationFrame(menuFX);
  fxT += 1 / 60;
  const g = fxc;
  g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  g.clearRect(0, 0, view.W, view.H);
  paintAurora(g, view.W, view.H, fxT * 0.5, 0.9);
  if (!motes.length) buildMotes();
  for (const m of motes) {
    m.y += m.vy / 60; m.x += m.vx / 60 + Math.sin(fxT + m.p) * 0.2;
    if (m.y < -10) { m.y = view.H + 10; m.x = Math.random() * view.W; }
    g.globalAlpha = m.a * (0.6 + 0.4 * Math.sin(fxT * 2 + m.p));
    g.fillStyle = m.c;
    g.beginPath(); g.arc(m.x, m.y, m.r, 0, TAU); g.fill();
  }
  g.globalAlpha = 1;
}
function startMenuFX() {
  if (!fxRAF) { buildMotes(); fxRAF = requestAnimationFrame(menuFX); }
  fx.style.opacity = '1';
}
function stopMenuFX() {
  if (fxRAF) cancelAnimationFrame(fxRAF);
  fxRAF = 0;
  fxc.clearRect(0, 0, view.W, view.H);
  fx.style.opacity = '0';
}

/* ---------- title ---------- */
/* ============================================================
   TWO-PHONE UI
   ============================================================ */
let modeChoice = 'one';
function paintModeUI() {
  const t = T();
  $('#lblModeOne').textContent = t.one;
  $('#lblModeTwo').textContent = t.two;
  document.querySelectorAll('.mode').forEach(b => b.classList.toggle('on', b.dataset.mode === modeChoice));
  $('#lblNote').textContent = modeChoice === 'two' ? t.mpOffline.replace('سروری برای دو گوشی تنظیم نشده — فعلاً یک گوشی بازی کنید.', 'بعد از ساخت اتاق، این گوشی را به نیمهٔ خودش محدود می‌کند.') : t.note;
  // online chip
  const chip = $('#onlineChip');
  if (chip) {
    const on = Net.mode !== 'one' && Net.code;
    chip.classList.toggle('hidden', !on);
    if (on) {
      $('#onlineChipT').textContent = `${Net.peer ? t.mpStatus : t.mpConnecting} · ${Net.mode === 'host' ? t.mpModeHost : t.mpModeGuest}`;
      $('#onlineChipCode').textContent = Net.code;
    }
  }
}

function openMP() {
  const t = T();
  $('#mpTitle').textContent = t.mpTitle;
  $('#lblHost').textContent = t.mpOpen;
  $('#lblJoin').textContent = t.mpJoinBtn;
  $('#lblOr').textContent = S.lang === 'fa' ? 'یا' : 'or';
  $('#lblCopyCode').textContent = t.mpCopy;
  $('#lblShareLink').textContent = t.mpShare;
  $('#lblHostStart').textContent = t.mpStart;
  $('#lblMPCancel').textContent = t.mpCancel;
  $('#mpWaitBody').textContent = t.mpWaitBody;
  $('#mpMsg').textContent = '';
  $('#mpMsg').classList.remove('err');
  $('#mpWaitMsg').textContent = '';
  $('#mpCode').textContent = '····';
  $('#btnHostStart').classList.add('hidden');
  $('#mpStage0').classList.remove('hidden');
  $('#mpStage1').classList.add('hidden');
  $('#roomCode').value = '';
  $('#modalMP').classList.add('show');
}

function mpStageWait(code) {
  const t = T();
  $('#mpStage0').classList.add('hidden');
  $('#mpStage1').classList.remove('hidden');
  $('#mpCode').textContent = code;
  $('#mpWaitMsg').textContent = t.mpWaitTitle;
}

function shareLinkFor(code) {
  if (TG_APP_LINK) return `${TG_APP_LINK}${TG_APP_LINK.includes('?') ? '&' : '?'}startapp=${code}`;
  const base = location.origin + location.pathname;
  return `${base}?room=${code}`;
}

async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; document.body.append(ta); ta.select();
      document.execCommand('copy'); ta.remove(); return true;
    } catch (e2) { return false; }
  }
}

function hostRoom() {
  const t = T();
  Net.mode = 'host';
  const code = Net.randomCode();
  modeChoice = 'two';
  paintModeUI();
  mpStageWait(code);
  $('#mpWaitMsg').textContent = t.mpConnecting;
  Net.onPeer = (yes) => {
    Net.peer = yes;
    paintModeUI();
    if (yes) {
      $('#mpWaitMsg').textContent = t.mpJoined.replace('وصل شدی! منتظر شروع از سوی میزبان…', 'همبازی وصل شد ✓');
      $('#btnHostStart').classList.remove('hidden');
    } else {
      $('#mpWaitMsg').textContent = t.mpWaitTitle;
      $('#btnHostStart').classList.add('hidden');
    }
  };
  Net.connect(code, (ok) => {
    if (ok) { $('#mpWaitMsg').textContent = t.mpWaitTitle; }
    else {
      $('#mpMsg').textContent = t.mpErrorNet;
      $('#mpMsg').classList.add('err');
      $('#mpWaitMsg').textContent = t.mpErrorNet;
    }
  });
}

function joinRoom(codeRaw) {
  const t = T();
  const code = String(codeRaw || '').trim().toUpperCase().slice(0, 4);
  if (code.length < 4) {
    $('#mpMsg').textContent = t.mpNeedCode;
    $('#mpMsg').classList.add('err');
    return;
  }
  Net.mode = 'guest';
  modeChoice = 'two';
  paintModeUI();
  mpStageWait(code);
  $('#mpWaitMsg').textContent = t.mpConnecting;
  $('#btnHostStart').classList.add('hidden');
  Net.onPeer = (yes) => {
    Net.peer = yes;
    paintModeUI();
    if (yes) {
      $('#mpWaitMsg').textContent = t.mpJoined;
    } else {
      $('#mpWaitMsg').textContent = t.mpConnecting;
    }
  };
  Net.connect(code, (ok) => {
    if (!ok) {
      $('#mpWaitMsg').textContent = t.mpJoinFailed;
      $('#mpMsg').textContent = t.mpErrorNet;
      $('#mpMsg').classList.add('err');
    }
  });
  // announce again a moment later in case the host was still opening its socket
  setTimeout(() => { if (Net.open && !Net.peer) Net.send({ t: 'hello' }); }, 900);
  setTimeout(() => { if (Net.open && !Net.peer) { Net.send({ t: 'hello' }); $('#mpWaitMsg').textContent = t.mpWaitTitle; } }, 2600);
}

function leaveOnline() {
  if (Net.code) Net.send({ t: 'bye' });
  Net.close();
  Net.mode = 'one';
  Net.code = '';
  Net.peer = false;
  modeChoice = 'one';
  REMOTE.active = false;
  paintModeUI();
  $('#modalMP').classList.remove('show');
}

function hostStartGame() {
  const t = T();
  if (!Net.peer) { toast(t.mpWaitTitle); return; }
  $('#modalMP').classList.remove('show');
  Net.send({ t: 'start', i: S.current || 0 });
  goMap();
}

function paintTitle() {
  const t = T();
  paintModeUI();
  document.documentElement.lang = S.lang;
  document.documentElement.dir = t.dir;
  $('#title h1').textContent = t.title;
  const bl = $('#brandLatin'); if (bl) bl.textContent = t.brandLatin;
  $('#title .sub').textContent = t.sub;
  $('.pcard.girl .pl').textContent = t.girl;
  $('.pcard.boy .pl').textContent = t.boy;
  $('#nameG').placeholder = t.namePh;
  $('#nameB').placeholder = t.namePh;
  $('#tgSound').textContent = t.sound;
  $('#tgHap').textContent = t.haptics;
  $('#btnLang b').textContent = S.lang === 'fa' ? 'EN' : 'فا';
  $('#lblPlay').textContent = S.unlocked > 0 || S.stars.some(v => v > 0) ? t.cont : t.play;
  $('#lblHow').textContent = t.howLabel;
  $('#lblReset').textContent = t.reset;
  $('#lblNote').textContent = t.note;
  $('#lblSteps').textContent = t.steps;
  const pt = $('#ptText'); if (pt) pt.textContent = t.portraitTip;
  $('#btnReset').dataset.armed = '0';
  $('#btnReset').style.color = '';

  // journey dots
  const j = $('#journeyTitle');
  j.innerHTML = '';
  for (let i = 0; i < LEVELS.length; i++) {
    const d = document.createElement('div');
    d.className = 'jdot' + (S.stars[i] > 0 ? ' done' : '');
    j.append(d);
  }
  $('#nameG').value = S.names[0] || '';
  $('#nameB').value = S.names[1] || '';
  document.querySelectorAll('.tg[data-t]').forEach(b => b.classList.toggle('on', !!S.opts[b.dataset.t]));
  paintHow();
  paintModeUI();
}
function paintHow() {
  const t = T();
  if (!Array.isArray(t.how)) return;
  $('#howT').textContent = t.howT;
  $('#lblGotIt').textContent = t.gotIt;
  const box = $('#howList'); box.innerHTML = '';
  t.how.forEach((h, i) => {
    const d = document.createElement('div');
    d.className = 'how-row';
    d.innerHTML = `<span class="how-n">${S.lang === 'fa' ? '۱۲۳۴'[i] : i + 1}</span>
      <div class="how-t">${esc(h.t)}<span>${esc(h.s)}</span></div>`;
    box.append(d);
  });
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- level map ---------- */
function paintMap() {
  const t = T();
  const n = S.current;
  $('#lvlTitle').textContent = `${t.level} ${S.lang === 'fa' ? faNum(n + 1) : n + 1}`;
  $('#lvlName').textContent = lvlName(n);
  const total = S.stars.reduce((a, b) => a + b, 0);
  $('#starTotal').textContent = S.lang === 'fa' ? faNum(total) : total;
  $('#lblStart').textContent = `${t.start} · ${lvlName(n)}`;
  const grid = $('#mapGrid');
  grid.innerHTML = '';
  LEVELS.forEach((L, i) => {
    const unlocked = i <= S.unlocked;
    const b = document.createElement('button');
    b.className = 'node' + (i === n ? ' current' : '') + (unlocked ? '' : ' locked');
    b.style.setProperty('--c', L.accent);
    b.innerHTML = unlocked
      ? `<span class="n">${S.lang === 'fa' ? faNum(i + 1) : i + 1}</span>
         <span class="st">${'★'.repeat(S.stars[i])}${'☆'.repeat(3 - S.stars[i])}</span>
         <span class="nm">${esc(lvlName(i))}</span>`
      : `<span class="n lock">${LOCK_SVG}</span><span class="nm">${esc(t.locked)}</span>`;
    b.addEventListener('click', () => {
      if (!unlocked) { Snd.play('tap'); return; }
      Snd.play('tap'); haptic('select');
      S.current = i; saveS(); paintMap(); startLevel(i);
    });
    grid.append(b);
  });
}
const LOCK_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none">
  <rect x="5.5" y="10.5" width="13" height="9.5" rx="2.6" stroke="currentColor" stroke-width="1.7"/>
  <path d="M8.6 10.5V8.2a3.4 3.4 0 1 1 6.8 0v2.3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;

function faNum(n) { return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]); }

/* ---------- overlays ---------- */
function openOverlay(kind) {
  $('#overlayPause').classList.toggle('show', kind === 'pause');
  $('#overlayWin').classList.toggle('show', kind === 'win');
  const t = T();
  $('#btnResume').dataset.act = 'resume';
  if (kind === 'pause') {
    $('#ovPauseIco').textContent = '❚❚';
    $('#ovPauseT').textContent = t.pause;
    $('#ovPauseB').textContent = `${lvlName(game.li)} — ${lvlHint(game.li)}`;
    $('#lblResume').textContent = t.resume;
  }
  $('#lblRetry2').textContent = t.retry2;
  $('#lblQuit').textContent = t.quit;
  $('#lblRetry').textContent = t.retry2;
  $('#lblMap').textContent = t.toMap;
}
function closeOverlays() {
  $('#overlayPause').classList.remove('show');
  $('#overlayWin').classList.remove('show');
  const ov = $('#overlayOver'); if (ov) ov.classList.remove('show');
}

let lastWinStars = 0;
function showWin(stars) {
  lastWinStars = stars;
  const t = T();
  const isLast = game.li >= LEVELS.length - 1;
  $('#ovWinT').textContent = isLast ? t.finalWin : t.winT;
  $('#ovWinB').textContent = isLast ? t.finalWinB : `${lvlName(game.li)} — ${t.winB}`;
  const ws = $('#winStars');
  ws.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const s = document.createElement('span');
    s.textContent = '★';
    if (i < stars) s.className = 'on';
    ws.append(s);
  }
  const secs = game.time;
  const mm = Math.floor(secs / 60), ss = Math.floor(secs % 60);
  const timeStr = `${mm}:${String(ss).padStart(2, '0')}`;
  $('#winStats').innerHTML = `
    <div class="wstat"><b>${S.lang === 'fa' ? faNum(timeStr) : timeStr}</b><span>${S.lang === 'fa' ? 'زمان' : 'Time'}</span></div>
    <div class="wstat"><b>${S.lang === 'fa' ? faNum(game.gems.filter(g => g.got).length) : game.gems.filter(g => g.got).length}/${game.gems.length}</b><span>${t.goal}</span></div>
    <div class="wstat"><b>${S.lang === 'fa' ? faNum(3 - game.livesLost) : 3 - game.livesLost}</b><span>${t.lives}</span></div>`;
  $('#lblNext').textContent = isLast ? t.finalBtn : t.nextLvl;
  $('#overlayWin').classList.add('show');
}

/* ---------- toast ---------- */
let toastT = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2000);
}

/* ---------- HUD ---------- */
let hudGems = -1, hudLives = -1;
function paintHud() {
  const got = game.gems.filter(g => g.got).length;
  if (got !== hudGems) {
    hudGems = got;
    $('#goalFill').style.width = (got / game.gems.length * 100) + '%';
    $('#goalTxt').textContent = `♦ ${S.lang === 'fa' ? faNum(got) : got}/${game.gems.length}`;
  }
  if (game.lives !== hudLives) {
    hudLives = game.lives;
    $('#hudStars').innerHTML = [0, 1, 2].map(i =>
      `<span class="${i < game.lives ? 'on' : ''}">★</span>`).join('');
  }
}

/* ============================================================
   FLOW
   ============================================================ */
const cdEl = $('#countdown');
let cdTimers = [];

function startLevel(i) {
  Snd.init();
  clearToasts();
  loadLevel(i);
  S.current = i; saveS();
  hudGems = -1; hudLives = -1;
  const L = LEVELS[i];
  $('#hudLvl').textContent = `${T().level} ${S.lang === 'fa' ? faNum(i + 1) : i + 1} · ${lvlName(i)}`;
  const hintEl = $('#hudHint');
  if (hintEl) hintEl.textContent = String(lvlHint(i));
  paintHud();
  closeOverlays();
  const mpModal = $('#modalMP'); if (mpModal) mpModal.classList.remove('show');
  show('play');
  resize();
  startLoop();
  game.state = 'countdown';
  game.paused = false;
  countdown(TEST ? 1 : 3);
  maybePortraitTip();
  if (Net.mode === 'host' && Net.peer) Net.send({ t: 'lvl', i });

}
function countdown(from) {
  cdTimers.forEach(clearTimeout);
  cdTimers = [];
  const seq = [];
  for (let n = from; n > 0; n--) seq.push(String(n));
  seq.push(T().go || 'Go!');
  cdEl.classList.add('show');
  seq.forEach((label, idx) => {
    cdTimers.push(setTimeout(() => {
      cdEl.firstElementChild.textContent = label;
      cdEl.firstElementChild.style.animation = 'none';
      void cdEl.firstElementChild.offsetWidth;
      cdEl.firstElementChild.style.animation = '';
      if (idx === seq.length - 1) {
        Snd.play('go');
        cdEl.classList.remove('show');
        game.state = 'play';
        game.time = 0;
        lastT = performance.now();
      } else Snd.play('count');
    }, idx * (TEST ? 200 : 620)));
  });
}
function clearToasts() { $('#toast').classList.remove('show'); }

let tipShown = false;
function maybePortraitTip() {
  const el = $('#portraitTip');
  if (!el) return;
  const portrait = window.innerHeight > window.innerWidth * 1.12;
  if (portrait && !tipShown) {
    tipShown = true;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 5200);
  } else if (!portrait) {
    el.classList.remove('show');
  }
}

function goMap() {
  closeOverlays();
  stopLoop();
  paintMap();
  show('map');
}
function goTitle() {
  closeOverlays();
  stopLoop();
  paintTitle();
  show('title');
  const startParam = (() => {
    try {
      if (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) return tg.initDataUnsafe.start_param;
    } catch (e) {}
    const m = /startapp=([A-Za-z]{4})/.exec(location.href) || /tgWebAppStartParam=([A-Za-z]{4})/.exec(location.href);
    return m ? m[1] : '';
  })();
  const joinCode = ((URLQ.get('room') || startParam || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4));
  if (joinCode && joinCode.length === 4) {
    setTimeout(() => {
      openMP();
      $('#roomCode').value = joinCode;
      joinRoom(joinCode);
    }, 500);
  }
}
function quitToMap() {
  closeOverlays();
  goMap();
}

function retryLevel() {
  closeOverlays();
  startLevel(game.li);
}
function nextLevel() {
  closeOverlays();
  if (game.li >= LEVELS.length - 1) { goMap(); return; }
  startLevel(game.li + 1);
  if (Net.mode === 'host' && Net.peer) Net.send({ t: 'lvl', i: game.li });
}
function pauseGame() {
  if (game.state !== 'play') return;
  game.paused = true;
  openOverlay('pause');
}
function resumeGame() {
  if (game.state !== 'play') return;
  game.paused = false;
  closeOverlays();
  lastT = performance.now();
}

/* ============================================================
   WIRING
   ============================================================ */
function wire() {
  $('#nameG').addEventListener('input', e => { S.names[0] = e.target.value.slice(0, 10); saveS(); });
  $('#nameB').addEventListener('input', e => { S.names[1] = e.target.value.slice(0, 10); saveS(); });

  document.querySelectorAll('.tg[data-t]').forEach(b => {
    b.addEventListener('click', () => {
      Snd.init(); Snd.play('tap'); haptic('select');
      S.opts[b.dataset.t] = !S.opts[b.dataset.t];
      b.classList.toggle('on', !!S.opts[b.dataset.t]);
      saveS();
    });
  });
  $('#btnLang').addEventListener('click', () => {
    Snd.play('tap');
    S.lang = S.lang === 'fa' ? 'en' : 'fa';
    saveS();
    paintTitle();
    if ($('#map').classList.contains('is-active')) paintMap();
  });

  $('#btnPlay').addEventListener('click', () => {
    Snd.init(); Snd.play('tap'); haptic('select');
    goMap();
  });
  $('#btnHow').addEventListener('click', () => { Snd.play('tap'); $('#modalHow').classList.add('show'); });
  $('#btnHowClose').addEventListener('click', () => { Snd.play('tap'); $('#modalHow').classList.remove('show'); });
  $('#modalHow').addEventListener('click', e => { if (e.target.id === 'modalHow') $('#modalHow').classList.remove('show'); });

  /* ---- one phone / two phones ---- */
  document.querySelectorAll('.mode').forEach(b => {
    b.addEventListener('click', () => {
      Snd.play('tap'); haptic('select');
      modeChoice = b.dataset.mode;
      paintModeUI();
      if (modeChoice === 'two') setTimeout(openMP, 120);
    });
  });
  $('#btnHost').addEventListener('click', () => { Snd.play('tap'); hostRoom(); });
  $('#btnJoin').addEventListener('click', () => { Snd.play('tap'); joinRoom($('#roomCode').value); });
  $('#roomCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
  $('#roomCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom($('#roomCode').value); });
  $('#btnCopyCode').addEventListener('click', async () => {
    Snd.play('tap');
    const ok = await copyText(Net.code || $('#mpCode').textContent);
    toast(ok ? T().mpCopied : (Net.code || ''));
  });
  $('#btnShareLink').addEventListener('click', () => {
    Snd.play('tap'); haptic('light');
    const link = shareLinkFor(Net.code);
    const txt = (S.lang === 'fa' ? 'بیا «گیسو کمند» را با هم بازی کنیم: ' : "Let's play Gisu Kamand together: ") + link;
    if (tg && tg.openTelegramLink) { tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(txt)); return; }
    if (navigator.share) { navigator.share({ text: txt, url: link }).catch(() => {}); return; }
    copyText(txt).then(ok => toast(ok ? T().mpCopied : link));
  });
  $('#btnHostStart').addEventListener('click', () => { Snd.play('tap'); hostStartGame(); });
  $('#btnMPCancel').addEventListener('click', () => { Snd.play('tap'); leaveOnline(); });
  $('#modalMP').addEventListener('click', (e) => { if (e.target.id === 'modalMP') leaveOnline(); });

  /* ---- game over ---- */
  $('#btnOverRetry').addEventListener('click', () => { Snd.play('tap'); closeOverlays(); startLevel(game.li); });
  $('#btnOverMap').addEventListener('click', () => { Snd.play('tap'); closeOverlays(); goMap(); });

  $('#btnReset').addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed === '1') {
      S.stars = new Array(12).fill(0);
      S.best = new Array(12).fill(0);
      S.unlocked = 0; S.current = 0;
      saveS(); b.dataset.armed = '0';
      paintTitle();
      toast(S.lang === 'fa' ? 'همه‌چیز از اول' : 'Fresh start');
      Snd.play('tap');
    } else {
      b.dataset.armed = '1';
      b.style.color = '#ff9ad2';
      toast(T().resetConfirm);
      Snd.play('tap');
      setTimeout(() => { if (b.dataset.armed === '1') { b.dataset.armed = '0'; b.style.color = ''; } }, 2600);
    }
  });

  $('#btnBackTitle').addEventListener('click', () => { Snd.play('tap'); goTitle(); });
  $('#btnStartLevel').addEventListener('click', () => { Snd.play('tap'); startLevel(S.current); });

  $('#btnPause').addEventListener('click', () => { Snd.play('tap'); pauseGame(); });
  $('#btnResume').addEventListener('click', (e) => {
    Snd.play('tap');
    if (e.currentTarget.dataset.act === 'retry') retryLevel(); else resumeGame();
  });
  $('#btnRetry2').addEventListener('click', () => { Snd.play('tap'); retryLevel(); });
  $('#btnQuit').addEventListener('click', () => { Snd.play('tap'); quitToMap(); });

  $('#btnNext').addEventListener('click', () => { Snd.play('tap'); nextLevel(); });
  $('#btnRetry').addEventListener('click', () => { Snd.play('tap'); retryLevel(); });
  $('#btnMap').addEventListener('click', () => { Snd.play('tap'); quitToMap(); });

  // telegram back button
  if (tg && tg.BackButton) {
    try {
      tg.BackButton.onClick(() => {
        if ($('#play').classList.contains('is-active')) quitToMap();
        else if ($('#map').classList.contains('is-active')) goTitle();
      });
    } catch (e) {}
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if ($('#modalHow').classList.contains('show')) $('#modalHow').classList.remove('show');
      else if ($('#play').classList.contains('is-active')) {
        if (game.paused) resumeGame(); else pauseGame();
      }
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!TEST && document.hidden && game.state === 'play' && !game.paused) pauseGame();
  });
}

/* ============================================================
   BOOT
   ============================================================ */
function boot() {
  loadS();
  resize();
  wire();
  paintTitle();
  show('title');
  const startParam = (() => {
    try {
      if (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) return tg.initDataUnsafe.start_param;
    } catch (e) {}
    const m = /startapp=([A-Za-z]{4})/.exec(location.href) || /tgWebAppStartParam=([A-Za-z]{4})/.exec(location.href);
    return m ? m[1] : '';
  })();
  const joinCode = ((URLQ.get('room') || startParam || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4));
  if (joinCode && joinCode.length === 4) {
    setTimeout(() => {
      openMP();
      $('#roomCode').value = joinCode;
      joinRoom(joinCode);
    }, 500);
  }
  // dev hooks for automated testing
  window.__TOLN = {
    S, game, LEVELS, startLevel,
    press(kind, x) { IP[kind].active = true; IP[kind].id = 'test'; IP[kind].x = x; const p = game.players[kind]; if (p) requestJump(p); },
    hold(kind, x) { IP[kind].active = true; IP[kind].id = 'test'; IP[kind].x = x; },
    jump(kind) { const p = game.players[kind]; if (p) requestJump(p); },
    release(kind) { if (IP[kind]) { IP[kind].active = false; IP[kind].id = null; } },
    tp(kind, x, y) { const p = game.players[kind]; if (p) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; } },
    gem(i) { const g = game.gems[i]; if (g) { g.got = true; game.gems.every(x => x.got) && openGate(); } },
    gate() { openGate(); },
    Net, handler, REMOTE, IP,
    netMode(m) { Net.mode = m; modeChoice = m === 'one' ? 'one' : 'two'; paintModeUI(); },
    setPeer(v) { Net.peer = v; },
  };
}
boot();
})();
