'use strict';

/* ============================================================
   CORE GUARD — 2D Top-Down Base Building & Defense
   ============================================================ */

/* ---------------- helpers ---------------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
function angLerp(a, b, t) { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * clamp(t, 0, 1); }
function hash2(x, y) { let h = x * 374761393 + y * 668265263; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967295; }
function rr(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function poly(g, cx, cy, r, sides, rot) {
  g.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * TAU;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
}

/* ---------------- DOM ---------------- */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const $ = id => document.getElementById(id);
const ui = {
  iron: $('iron'), crystal: $('crystal'), corefill: $('corefill'), coretext: $('coretext'),
  phaselabel: $('phaselabel'), timer: $('timer'), wave: $('wave'), enemycount: $('enemycount'),
  startwave: $('startwave'), bonus: $('bonus'), mute: $('mute'),
  builder: $('builder'),
  bmenu: $('bmenu'), bmName: $('bm-name'), bmLvl: $('bm-lvl'), bmStats: $('bm-stats'),
  bmUpgrade: $('bm-upgrade'), bmSell: $('bm-sell'),
  bossbar: $('bossbar'), bossfill: $('bossfill'), bossname: $('bossname'),
  toast: $('toast'), over: $('over'), overWaves: $('over-waves'), restart: $('restart')
};

/* ---------------- audio ---------------- */
let actx = null, master = null, noiseBuf = null, muted = false;
const sfxTime = {};

function initAudio() {
  try {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const gain = ac.createGain();
    gain.gain.value = muted ? 0 : 0.5;
    gain.connect(ac.destination);
    const len = Math.floor(ac.sampleRate * 0.7);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    actx = ac;
    master = gain;
    noiseBuf = buf;
  } catch (err) {
    actx = null;
    master = null;
    noiseBuf = null;
  }
}
function throttle(name, gap) {
  const now = performance.now() / 1000;
  if (sfxTime[name] && now - sfxTime[name] < gap) return false;
  sfxTime[name] = now;
  return true;
}
function tone(freq, dur, o) {
  if (!actx || muted) return;
  o = o || {};
  const t0 = actx.currentTime;
  const osc = actx.createOscillator();
  const g = actx.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t0 + dur);
  const v = o.vol == null ? 0.12 : o.vol;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(v, t0 + (o.attack || 0.006));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.03);
}
function noiseBurst(dur, o) {
  if (!actx || muted || !noiseBuf) return;
  o = o || {};
  const t0 = actx.currentTime;
  const src = actx.createBufferSource();
  src.buffer = noiseBuf;
  const flt = actx.createBiquadFilter();
  flt.type = 'lowpass';
  flt.frequency.setValueAtTime(o.cut || 1400, t0);
  if (o.slide) flt.frequency.exponentialRampToValueAtTime(Math.max(60, o.slide), t0 + dur);
  const g = actx.createGain();
  g.gain.setValueAtTime(o.vol == null ? 0.1 : o.vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(flt); flt.connect(g); g.connect(master);
  src.start(t0); src.stop(t0 + dur + 0.02);
}
const SFX = {
  place() { tone(280, 0.1, { type: 'square', slide: 520, vol: 0.07 }); noiseBurst(0.09, { vol: 0.05, cut: 2600 }); },
  upgrade() { tone(430, 0.1, { type: 'triangle', vol: 0.1 }); setTimeout(() => tone(720, 0.16, { type: 'triangle', vol: 0.09 }), 85); },
  sell() { tone(420, 0.22, { type: 'sawtooth', slide: 120, vol: 0.06 }); },
  error() { tone(110, 0.16, { type: 'square', vol: 0.06 }); },
  shoot() { if (throttle('shoot', 0.055)) tone(880, 0.06, { type: 'square', slide: 340, vol: 0.03 }); },
  heavy() { if (throttle('heavy', 0.07)) { tone(1500, 0.22, { type: 'sawtooth', slide: 180, vol: 0.07 }); noiseBurst(0.14, { vol: 0.03, cut: 2200 }); } },
  boom() { if (throttle('boom', 0.06)) { noiseBurst(0.42, { vol: 0.15, cut: 800, slide: 110 }); tone(90, 0.36, { type: 'sine', slide: 38, vol: 0.13 }); } },
  mine() { if (throttle('mine', 0.1)) tone(1250, 0.05, { type: 'triangle', vol: 0.025 }); },
  alarm() { if (throttle('alarm', 0.5)) { tone(540, 0.26, { type: 'square', vol: 0.05 }); setTimeout(() => tone(400, 0.3, { type: 'square', vol: 0.05 }), 260); } },
  hit() { if (throttle('hit', 0.05)) noiseBurst(0.04, { vol: 0.025, cut: 2800 }); },
  pick() { if (throttle('pick', 0.04)) tone(700, 0.05, { type: 'square', vol: 0.03 }); },
  win() { tone(520, 0.12, { type: 'triangle', vol: 0.08 }); setTimeout(() => tone(660, 0.12, { type: 'triangle', vol: 0.08 }), 110); setTimeout(() => tone(880, 0.22, { type: 'triangle', vol: 0.08 }), 220); }
};

/* ---------------- definitions ---------------- */
const TILE = 40;
const MAP_W = 46, MAP_H = 34;
const WORLD_W = MAP_W * TILE, WORLD_H = MAP_H * TILE;
const GROUND = 0, IRON = 1, CRYSTAL = 2, ROCK = 3;

const CORE_TX = (MAP_W >> 1) - 1;
const CORE_TY = (MAP_H >> 1) - 1;
const CORE_CX = (CORE_TX + 1.5) * TILE;
const CORE_CY = (CORE_TY + 1.5) * TILE;

const BUILD_TIME = 35;
const MAX_LEVEL = 3;

const BUILD_DEFS = {
  miner: { key: '1', name: 'Bohrer', cost: { iron: 30 }, hp: 130, interval: 2.0, color: '#ffb347' },
  wall: { key: '2', name: 'Mauer', cost: { iron: 12 }, hp: 320, color: '#9db4c9' },
  turret: { key: '3', name: 'Geschützturm', cost: { iron: 45 }, hp: 190, range: 5.4 * TILE, dmg: 14, cd: 0.9, color: '#4fe3c1' },
  heavy: { key: '4', name: 'Laserturm', cost: { iron: 60, crystal: 30 }, hp: 240, range: 7.0 * TILE, dmg: 62, cd: 2.1, splash: 64, color: '#7aa8ff' },
  pylon: { key: '5', name: 'Energie-Pylon', cost: { iron: 25, crystal: 15 }, hp: 160, radius: 4.6 * TILE, color: '#ffd166' },
  repair: { key: '6', name: 'Drohnenstation', cost: { iron: 35 }, hp: 170, radius: 3.8 * TILE, color: '#6ee7a8' }
};
const TYPES = ['miner', 'wall', 'turret', 'heavy', 'pylon', 'repair'];

const ENEMY_DEFS = {
  scout: { hp: 38, speed: 84, dmg: 7, r: 11, cd: 0.8 },
  swarm: { hp: 17, speed: 126, dmg: 4, r: 8, cd: 0.5 },
  breaker: { hp: 220, speed: 46, dmg: 24, r: 17, cd: 1.1, armor: 0.25 },
  ranger: { hp: 72, speed: 60, dmg: 9, r: 12, cd: 1.7, range: 250, ranged: true },
  boss: { hp: 1800, speed: 35, dmg: 55, r: 36, cd: 1.3, armor: 0.15 }
};

/* ---------------- state ---------------- */
let game, core, buildings, enemies, projectiles, particles, texts, beams, rings;
let terrain, occ, oreTiles, rocks, flow, bg;
let waveState, shake = 0, timeNow = 0, ambientVignette = null;
const cam = { x: CORE_CX, y: CORE_CY, zoom: 1 };
const view = { w: window.innerWidth, h: window.innerHeight };
const keys = new Set();
const mouse = { x: 0, y: 0, wx: 0, wy: 0, tx: -1, ty: -1 };
const drag = { down: false, moved: false, button: 0, sx: 0, sy: 0, lx: 0, ly: 0, ctrl: false, painted: false };
const paint = { active: false, tx: -1, ty: -1, broke: false };
let lastPlaceSfx = 0;

function defaultGame() {
  return {
    iron: 170, crystal: 40,
    wave: 1, phase: 'build', timer: BUILD_TIME,
    over: false, kills: 0,
    buildType: null, selected: null
  };
}

/* ---------------- world ---------------- */
const idx = (x, y) => y * MAP_W + x;
const inBounds = (x, y) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
const isCoreTile = (x, y) => x >= CORE_TX && x <= CORE_TX + 2 && y >= CORE_TY && y <= CORE_TY + 2;

function nearCore(x, y, d) {
  const dx = x + 0.5 - (CORE_TX + 1.5), dy = y + 0.5 - (CORE_TY + 1.5);
  return dx * dx + dy * dy < d * d;
}

function generateWorld() {
  terrain = new Uint8Array(MAP_W * MAP_H);
  oreTiles = [];
  rocks = [];

  // rock clusters
  for (let i = 0; i < 30; i++) {
    const sx = randi(4, MAP_W - 5), sy = randi(4, MAP_H - 5);
    if (nearCore(sx, sy, 6.5)) continue;
    const n = randi(2, 5);
    for (let k = 0; k < n; k++) {
      const x = Math.round(sx + rand(-1.6, 1.6)), y = Math.round(sy + rand(-1.6, 1.6));
      if (!inBounds(x, y) || nearCore(x, y, 4.5) || terrain[idx(x, y)] !== GROUND) continue;
      terrain[idx(x, y)] = ROCK;
      rocks.push({ tx: x, ty: y, s: hash2(x, y) });
    }
  }

  // ore fields
  const oreSeed = (type, cx, cy, count) => {
    let x = cx, y = cy;
    for (let k = 0; k < count; k++) {
      x = clamp(Math.round(x + rand(-1.4, 1.4)), 3, MAP_W - 4);
      y = clamp(Math.round(y + rand(-1.4, 1.4)), 3, MAP_H - 4);
      if (nearCore(x, y, 4.6)) continue;
      const i = idx(x, y);
      if (terrain[i] !== GROUND) continue;
      terrain[i] = type;
      oreTiles.push({ tx: x, ty: y, type, s: hash2(x, y) });
    }
  };
  const spread = 8 + Math.random() * 4;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + rand(-0.3, 0.3);
    oreSeed(IRON, Math.round(CORE_TX + 1.5 + Math.cos(a) * spread), Math.round(CORE_TY + 1.5 + Math.sin(a) * spread), randi(7, 12));
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.6 + rand(-0.35, 0.35);
    const r = 9 + rand(0, 7);
    oreSeed(CRYSTAL, Math.round(CORE_TX + 1.5 + Math.cos(a) * r), Math.round(CORE_TY + 1.5 + Math.sin(a) * r), randi(5, 9));
  }
  // clear the core plaza
  for (let y = CORE_TY - 2; y <= CORE_TY + 4; y++) {
    for (let x = CORE_TX - 2; x <= CORE_TX + 4; x++) {
      if (!inBounds(x, y)) continue;
      if (!isCoreTile(x, y) && terrain[idx(x, y)] === ROCK) terrain[idx(x, y)] = GROUND;
    }
  }
  buildBackground();
}

function buildBackground() {
  bg = document.createElement('canvas');
  bg.width = WORLD_W; bg.height = WORLD_H;
  const g = bg.getContext('2d');
  g.fillStyle = '#060a11';
  g.fillRect(0, 0, WORLD_W, WORLD_H);

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const h = hash2(x, y);
      const v = 7 + Math.floor(h * 7);
      g.fillStyle = `rgb(${v + 1},${v + 6},${v + 13})`;
      g.fillRect(x * TILE, y * TILE, TILE + 1, TILE + 1);
    }
  }

  // ground detail: plates, gravel, decals
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const h = hash2(x + 7, y + 3);
      const px = x * TILE, py = y * TILE;
      if (h > 0.9) {
        const w = TILE * (0.24 + h * 0.28);
        g.fillStyle = 'rgba(42,64,84,0.5)';
        rr(g, px + 6, py + 8, w, TILE * 0.16, 2);
        g.fill();
        g.strokeStyle = 'rgba(120,180,220,0.10)';
        g.lineWidth = 1;
        g.stroke();
        g.fillStyle = 'rgba(150,200,235,0.07)';
        g.fillRect(px + 6, py + 8, w, 1.5);
      } else if (h > 0.76) {
        for (let k = 0; k < 3; k++) {
          const hh = hash2(x * 3 + k, y * 5 + k);
          g.fillStyle = `rgba(96,128,158,${0.08 + hh * 0.10})`;
          g.beginPath();
          g.arc(px + 6 + hh * (TILE - 12), py + 6 + hash2(y * 7 + k, x) * (TILE - 12), 0.8 + hh * 1.5, 0, TAU);
          g.fill();
        }
      }
    }
  }

  // minor grid
  g.strokeStyle = 'rgba(90,160,215,0.06)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= MAP_W; x++) { g.moveTo(x * TILE + 0.5, 0); g.lineTo(x * TILE + 0.5, WORLD_H); }
  for (let y = 0; y <= MAP_H; y++) { g.moveTo(0, y * TILE + 0.5); g.lineTo(WORLD_W, y * TILE + 0.5); }
  g.stroke();

  // major grid every 5 tiles
  g.strokeStyle = 'rgba(96,178,228,0.13)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= MAP_W; x += 5) { g.moveTo(x * TILE + 0.5, 0); g.lineTo(x * TILE + 0.5, WORLD_H); }
  for (let y = 0; y <= MAP_H; y += 5) { g.moveTo(0, y * TILE + 0.5); g.lineTo(WORLD_W, y * TILE + 0.5); }
  g.stroke();

  // map frame
  g.strokeStyle = 'rgba(80,165,220,0.28)';
  g.lineWidth = 4;
  g.strokeRect(2, 2, WORLD_W - 4, WORLD_H - 4);
  g.strokeStyle = 'rgba(60,230,205,0.18)';
  g.lineWidth = 2;
  g.strokeRect(10, 10, WORLD_W - 20, WORLD_H - 20);

  // base apron: approach roads
  const ax = CORE_CX - 110, ay = CORE_CY - 110;
  g.fillStyle = '#0a1219';
  g.fillRect(CORE_CX - 22, ay - 70, 44, 80);
  g.fillRect(CORE_CX - 22, ay + 200, 44, 80);
  g.fillRect(ax - 70, CORE_CY - 22, 80, 44);
  g.fillRect(ax + 200, CORE_CY - 22, 80, 44);
  g.strokeStyle = 'rgba(120,180,220,0.12)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(CORE_CX - 22, ay - 70); g.lineTo(CORE_CX - 22, ay);
  g.moveTo(CORE_CX + 22, ay - 70); g.lineTo(CORE_CX + 22, ay);
  g.moveTo(CORE_CX - 22, ay + 220); g.lineTo(CORE_CX - 22, ay + 290);
  g.moveTo(CORE_CX + 22, ay + 220); g.lineTo(CORE_CX + 22, ay + 290);
  g.moveTo(ax - 70, CORE_CY - 22); g.lineTo(ax, CORE_CY - 22);
  g.moveTo(ax - 70, CORE_CY + 22); g.lineTo(ax, CORE_CY + 22);
  g.moveTo(ax + 220, CORE_CY - 22); g.lineTo(ax + 290, CORE_CY - 22);
  g.moveTo(ax + 220, CORE_CY + 22); g.lineTo(ax + 290, CORE_CY + 22);
  g.stroke();
  g.setLineDash([8, 10]);
  g.strokeStyle = 'rgba(200,170,60,0.22)';
  g.beginPath();
  g.moveTo(CORE_CX, ay - 70); g.lineTo(CORE_CX, ay);
  g.moveTo(CORE_CX, ay + 220); g.lineTo(CORE_CX, ay + 290);
  g.moveTo(ax - 70, CORE_CY); g.lineTo(ax, CORE_CY);
  g.moveTo(ax + 220, CORE_CY); g.lineTo(ax + 290, CORE_CY);
  g.stroke();
  g.setLineDash([]);

  // octagonal pad
  g.fillStyle = '#0b131b';
  poly(g, CORE_CX, CORE_CY, 112, 8, Math.PI / 8);
  g.fill();
  g.fillStyle = 'rgba(28,45,60,0.62)';
  poly(g, CORE_CX, CORE_CY, 106, 8, Math.PI / 8);
  g.fill();

  g.save();
  poly(g, CORE_CX, CORE_CY, 106, 8, Math.PI / 8);
  g.clip();
  g.strokeStyle = 'rgba(120,175,215,0.09)';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = -3; i <= 3; i++) {
    g.moveTo(CORE_CX + i * 40 + 0.5, CORE_CY - 110);
    g.lineTo(CORE_CX + i * 40 + 0.5, CORE_CY + 110);
    g.moveTo(CORE_CX - 110, CORE_CY + i * 40 + 0.5);
    g.lineTo(CORE_CX + 110, CORE_CY + i * 40 + 0.5);
  }
  g.stroke();
  g.restore();

  g.strokeStyle = 'rgba(90,170,220,0.30)';
  g.lineWidth = 2;
  poly(g, CORE_CX, CORE_CY, 112, 8, Math.PI / 8);
  g.stroke();

  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    g.save();
    g.translate(CORE_CX + Math.cos(a) * 104, CORE_CY + Math.sin(a) * 104);
    g.rotate(a + Math.PI / 2);
    g.fillStyle = 'rgba(200,160,40,0.4)';
    for (let k = -2; k <= 2; k++) g.fillRect(k * 8 - 2, -7, 3, 14);
    g.restore();
  }

  g.strokeStyle = 'rgba(70,240,210,0.14)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(CORE_CX, CORE_CY, 92, 0, TAU); g.stroke();
  g.setLineDash([10, 12]);
  g.strokeStyle = 'rgba(120,200,235,0.12)';
  g.lineWidth = 2;
  g.beginPath(); g.arc(CORE_CX, CORE_CY, 100, 0, TAU); g.stroke();
  g.setLineDash([]);
  g.fillStyle = 'rgba(130,195,225,0.28)';
  g.font = '700 11px ui-monospace, Menlo, monospace';
  g.textAlign = 'center';
  g.fillText('SECTOR 7', CORE_CX, ay + 208);
  g.textAlign = 'left';

  // core plaza
  const plaza = g.createRadialGradient(CORE_CX, CORE_CY, 20, CORE_CX, CORE_CY, TILE * 5.5);
  plaza.addColorStop(0, 'rgba(55,225,200,0.10)');
  plaza.addColorStop(1, 'rgba(55,225,200,0)');
  g.fillStyle = plaza;
  g.fillRect(CORE_CX - TILE * 6, CORE_CY - TILE * 6, TILE * 12, TILE * 12);

  // rocks
  for (const rk of rocks) {
    const cx = (rk.tx + 0.5) * TILE, cy = (rk.ty + 0.5) * TILE;
    g.save();
    g.translate(cx, cy);
    g.fillStyle = 'rgba(0,0,0,0.45)';
    poly(g, 2, 7, 19 + rk.s * 2, 6, rk.s * TAU);
    g.fill();
    g.fillStyle = '#0c131c';
    poly(g, 0, 3, 18 + rk.s * 2, 6, rk.s * TAU);
    g.fill();
    g.fillStyle = '#1b2833';
    poly(g, -1, 0, 15 + rk.s * 2, 6, rk.s * TAU + 0.2);
    g.fill();
    g.fillStyle = '#2a3c4a';
    poly(g, -3, -4, 9, 5, rk.s * 3);
    g.fill();
    g.fillStyle = 'rgba(150,195,230,0.16)';
    poly(g, -5, -6, 4.5, 4, rk.s * 5);
    g.fill();
    g.strokeStyle = 'rgba(130,180,220,0.20)';
    g.lineWidth = 1.5;
    poly(g, -1, 0, 15 + rk.s * 2, 6, rk.s * TAU + 0.2);
    g.stroke();
    g.strokeStyle = 'rgba(6,10,15,0.65)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(-4, -8);
    g.lineTo(0, -1);
    g.lineTo(-6, 6);
    g.stroke();
    g.restore();
  }

  // ore tiles
  for (const o of oreTiles) {
    const cx = (o.tx + 0.5) * TILE, cy = (o.ty + 0.5) * TILE;
    const isIron = o.type === IRON;
    const rgb = isIron ? '255,170,70' : '90,210,255';

    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.ellipse(cx, cy + 8, TILE * 0.36, TILE * 0.18, 0, 0, TAU);
    g.fill();

    const grd = g.createRadialGradient(cx, cy, 2, cx, cy, TILE * 0.95);
    grd.addColorStop(0, `rgba(${rgb},0.34)`);
    grd.addColorStop(0.45, `rgba(${rgb},0.12)`);
    grd.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grd;
    g.fillRect(cx - TILE, cy - TILE, TILE * 2, TILE * 2);

    // ground veins
    g.strokeStyle = `rgba(${rgb},0.22)`;
    g.lineWidth = 1.2;
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = o.s * 9 + k * 2.3;
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a) * 15, cy + Math.sin(a) * 12);
    }
    g.stroke();

    g.save();
    g.translate(cx, cy);
    const shards = [[0, 0, 1.35], [-9, 5, 0.8], [8, 6, 0.7]];
    for (let k = 0; k < shards.length; k++) {
      const ox = shards[k][0], oy = shards[k][1], sc = shards[k][2];
      const s = (5 + ((o.s * 13 + k * 5) % 4)) * sc;
      const lean = (o.s - 0.5) * 0.5 + k * 0.4;
      const tipX = ox + Math.sin(lean) * s * 1.1;
      const tipY = oy - s * 1.7;
      g.fillStyle = isIron ? '#8a4f18' : '#1c5f80';
      g.beginPath();
      g.moveTo(tipX, tipY);
      g.lineTo(ox + s * 0.9, oy - s * 0.25);
      g.lineTo(ox + s * 0.35, oy + s * 0.45);
      g.lineTo(ox - s * 0.55, oy + s * 0.2);
      g.closePath();
      g.fill();
      g.fillStyle = isIron ? '#ffb347' : '#63d6ff';
      g.beginPath();
      g.moveTo(tipX, tipY);
      g.lineTo(ox + s * 0.1, oy + s * 0.2);
      g.lineTo(ox - s * 0.55, oy + s * 0.2);
      g.lineTo(ox - s * 0.1, oy - s * 0.3);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.beginPath();
      g.moveTo(tipX, tipY);
      g.lineTo(ox - s * 0.02, oy - s * 0.15);
      g.lineTo(ox - s * 0.08, oy + s * 0.02);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
}

function createCore() {
  core = {
    type: 'core', tx: CORE_TX, ty: CORE_TY,
    x: CORE_TX * TILE, y: CORE_TY * TILE, w: TILE * 3, h: TILE * 3,
    level: 1, hp: 1650, maxHp: 1650, cd: 0, angle: 0, powered: false,
    flash: 0, hit: 0, dead: false, investedIron: 0, investedCrystal: 0, links: []
  };
  core.cx = core.x + core.w / 2;
  core.cy = core.y + core.h / 2;
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) occ[idx(CORE_TX + x, CORE_TY + y)] = core;
  buildings.push(core);
}

/* ---------------- flow field ---------------- */
function flowCost(x, y) {
  const i = idx(x, y);
  if (terrain[i] === ROCK) return 0;
  const o = occ[i];
  if (o === core) return 0;
  if (o) return 6;
  return 1;
}

function computeFlow() {
  flow.fill(Infinity);
  const hd = [], hi = [];
  const push = (d, i) => {
    hd.push(d); hi.push(i);
    let k = hd.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (hd[p] <= hd[k]) break;
      let t = hd[p]; hd[p] = hd[k]; hd[k] = t;
      t = hi[p]; hi[p] = hi[k]; hi[k] = t;
      k = p;
    }
  };
  const pop = () => {
    const top = hi[0];
    const ld = hd.pop(), li = hi.pop();
    if (hd.length) {
      hd[0] = ld; hi[0] = li;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1, r = l + 1;
        let s = k;
        if (l < hd.length && hd[l] < hd[s]) s = l;
        if (r < hd.length && hd[r] < hd[s]) s = r;
        if (s === k) break;
        let t = hd[k]; hd[k] = hd[s]; hd[s] = t;
        t = hi[k]; hi[k] = hi[s]; hi[s] = t;
        k = s;
      }
    }
    return top;
  };

  for (let y = CORE_TY - 1; y <= CORE_TY + 3; y++) {
    for (let x = CORE_TX - 1; x <= CORE_TX + 3; x++) {
      if (!inBounds(x, y) || isCoreTile(x, y)) continue;
      if (terrain[idx(x, y)] === ROCK) continue;
      flow[idx(x, y)] = 0;
      push(0, idx(x, y));
    }
  }

  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  while (hd.length) {
    const d = hd[0];
    const i = pop();
    if (d > flow[i]) continue;
    const x = i % MAP_W, y = (i / MAP_W) | 0;
    for (const dir of DIRS) {
      const nx = x + dir[0], ny = y + dir[1];
      if (!inBounds(nx, ny)) continue;
      const c = flowCost(nx, ny);
      if (!c) continue;
      const nd = d + c * dir[2];
      const ni = idx(nx, ny);
      if (nd < flow[ni] - 0.0001) {
        flow[ni] = nd;
        push(nd, ni);
      }
    }
  }
}

function computePower() {
  for (const b of buildings) b.powered = false;
  for (const b of buildings) {
    if (b.type !== 'pylon' || b.dead) continue;
    const r = BUILD_STATS.radius(b);
    b.links.length = 0;
    for (const o of buildings) {
      if (o === b || o.dead || o.type === 'core' || o.type === 'pylon') continue;
      if (dist2(b.cx, b.cy, o.cx, o.cy) <= r * r) {
        o.powered = true;
        b.links.push(o);
      }
    }
  }
}

const BUILD_STATS = {
  maxHp: b => BUILD_DEFS[b.type].hp * (1 + 0.5 * (b.level - 1)),
  range: b => (BUILD_DEFS[b.type].range || 0) + (b.level - 1) * TILE * 0.35,
  dmg: b => (BUILD_DEFS[b.type].dmg || 0) * (1 + 0.45 * (b.level - 1)),
  cd: b => (BUILD_DEFS[b.type].cd || 1) / (1 + 0.22 * (b.level - 1)),
  splash: b => (BUILD_DEFS[b.type].splash || 0) * (1 + 0.15 * (b.level - 1)),
  radius: b => (BUILD_DEFS[b.type].radius || 0) + (b.level - 1) * TILE * 0.28,
  interval: b => (BUILD_DEFS[b.type].interval || 1) / (1 + 0.3 * (b.level - 1))
};

/* ---------------- buildings ---------------- */
function makeBuilding(type, tx, ty, level) {
  const d = BUILD_DEFS[type];
  const b = {
    type, tx, ty, level: level || 1,
    x: tx * TILE, y: ty * TILE, w: TILE, h: TILE,
    hp: d.hp * (1 + 0.5 * ((level || 1) - 1)),
    maxHp: d.hp * (1 + 0.5 * ((level || 1) - 1)),
    cd: rand(0, 0.4), angle: -Math.PI / 2, flash: 0, hit: 0, powered: false,
    dead: false, links: [], oreType: terrain[idx(tx, ty)],
    investedIron: d.cost.iron || 0, investedCrystal: d.cost.crystal || 0,
    spin: rand(0, TAU)
  };
  b.cx = b.x + b.w / 2;
  b.cy = b.y + b.h / 2;
  return b;
}

function addBuilding(type, tx, ty, level) {
  const b = makeBuilding(type, tx, ty, level);
  occ[idx(tx, ty)] = b;
  buildings.push(b);
  return b;
}

function canBuildAt(type, tx, ty) {
  if (!inBounds(tx, ty)) return 'Außerhalb der Karte';
  const i = idx(tx, ty);
  if (isCoreTile(tx, ty)) return 'Der Kern steht hier';
  if (occ[i]) return 'Feld ist belegt';
  if (terrain[i] === ROCK) return 'Fels im Weg';
  if (type === 'miner') {
    if (terrain[i] !== IRON && terrain[i] !== CRYSTAL) return 'Bohrer braucht ein Erzfeld';
  } else if (terrain[i] === IRON || terrain[i] === CRYSTAL) {
    return 'Erzfelder sind für Bohrer reserviert';
  }
  return null;
}

function canAfford(cost) {
  return game.iron >= (cost.iron || 0) && game.crystal >= (cost.crystal || 0);
}
function pay(cost) {
  game.iron -= cost.iron || 0;
  game.crystal -= cost.crystal || 0;
}

function tryPlace(tx, ty, quiet) {
  if (!game.buildType) return 'stop';
  const type = game.buildType;
  const err = canBuildAt(type, tx, ty);
  if (err) {
    if (!quiet) { SFX.error(); toast(err); }
    return 'blocked';
  }
  const cost = BUILD_DEFS[type].cost;
  if (!canAfford(cost)) {
    if (!quiet) { SFX.error(); toast('Nicht genug Ressourcen'); }
    return 'poor';
  }
  pay(cost);
  addBuilding(type, tx, ty, 1);
  computeFlow();
  computePower();
  const now = performance.now();
  if (!quiet || now - lastPlaceSfx > 70) { SFX.place(); lastPlaceSfx = now; }
  spawnParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, 10, BUILD_DEFS[type].color, 70);
  return 'ok';
}

/* drag build: place every free tile on the line from (x0,y0) to (x1,y1) */
function paintLine(x0, y0, x1, y1) {
  if (!game.buildType || paint.broke) return;
  let x = x0, y = y0;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 512; guard++) {
    if (x === x1 && y === y1) return;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (tileUnderHUD(x, y)) continue;
    const r = tryPlace(x, y, true);
    if (r === 'stop') return;
    if (r === 'poor') { paint.broke = true; toast('Nicht genug Ressourcen'); return; }
  }
}

function upgradeCost(b) {
  if (b.type === 'core' || b.level >= MAX_LEVEL) return null;
  const base = BUILD_DEFS[b.type].cost;
  const mul = b.level === 1 ? 0.8 : 1.25;
  return { iron: Math.round((base.iron || 0) * mul), crystal: Math.round((base.crystal || 0) * mul) };
}

function tryUpgrade(b) {
  if (!b || b.type === 'core') return;
  const cost = upgradeCost(b);
  if (!cost) { SFX.error(); return; }
  if (!canAfford(cost)) { SFX.error(); toast('Nicht genug Ressourcen für das Upgrade'); return; }
  pay(cost);
  b.investedIron += cost.iron;
  b.investedCrystal += cost.crystal;
  const oldMax = b.maxHp;
  b.level++;
  b.maxHp = BUILD_STATS.maxHp(b);
  b.hp += b.maxHp - oldMax;
  SFX.upgrade();
  spawnParticles(b.cx, b.cy, 16, BUILD_DEFS[b.type].color, 90);
  addText(b.cx, b.y - 6, 'STUFE ' + b.level, BUILD_DEFS[b.type].color);
  computePower();
}

function sellBuilding(b) {
  if (!b || b.type === 'core') return;
  const ri = Math.floor(b.investedIron * 0.7);
  const rc = Math.floor(b.investedCrystal * 0.7);
  game.iron += ri; game.crystal += rc;
  addText(b.cx, b.y - 4, '+' + ri + ' Eisen', '#ffb347');
  if (rc > 0) addText(b.cx, b.y - 24, '+' + rc + ' Kristalle', '#63d6ff');
  destroyBuilding(b, true);
  SFX.sell();
}

function destroyBuilding(b, sold) {
  if (b.dead) return;
  b.dead = true;
  const i = idx(b.tx, b.ty);
  if (occ[i] === b) occ[i] = null;
  for (let y = 0; y < b.h / TILE; y++) for (let x = 0; x < b.w / TILE; x++) {
    const j = idx(b.tx + x, b.ty + y);
    if (occ[j] === b) occ[j] = null;
  }
  if (!sold) {
    spawnParticles(b.cx, b.cy, 22, '#ff9a5c', 170);
    spawnParticles(b.cx, b.cy, 10, '#ffe0a0', 110);
    shake = Math.max(shake, 6);
    SFX.boom();
  } else {
    spawnParticles(b.cx, b.cy, 12, '#7fb3d5', 80);
  }
  if (game.selected === b) { game.selected = null; hideMenu(); }
  computeFlow();
  computePower();
}

/* ---------------- waves ---------------- */
function waveComposition(w) {
  const list = [];
  const scouts = 4 + Math.round(w * 1.6);
  for (let i = 0; i < scouts; i++) list.push('scout');
  if (w >= 3) for (let i = 0; i < Math.round((w - 2) * 1.15); i++) list.push('breaker');
  if (w >= 5) {
    for (let i = 0; i < Math.round((w - 4) * 0.75); i++) list.push('ranger');
    for (let i = 0; i < Math.round(4 + (w - 5) * 1.4); i++) list.push('swarm');
  }
  if (w % 5 === 0) list.push('boss');
  return list;
}

function randomEdgeTile() {
  const side = randi(0, 3);
  let best = null;
  for (let tries = 0; tries < 60; tries++) {
    let x, y;
    if (side === 0) { x = randi(2, MAP_W - 3); y = randi(0, 2); }
    else if (side === 1) { x = randi(MAP_W - 3, MAP_W - 1); y = randi(2, MAP_H - 3); }
    else if (side === 2) { x = randi(2, MAP_W - 3); y = randi(MAP_H - 3, MAP_H - 1); }
    else { x = randi(0, 2); y = randi(2, MAP_H - 3); }
    if (!inBounds(x, y)) continue;
    if (terrain[idx(x, y)] === ROCK) continue;
    if (occ[idx(x, y)]) continue;
    if (flow[idx(x, y)] === Infinity) continue;
    best = { x, y };
    break;
  }
  if (!best) {
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if ((x < 3 || y < 3 || x > MAP_W - 4 || y > MAP_H - 4) && !occ[idx(x, y)] && terrain[idx(x, y)] !== ROCK) best = { x, y };
    }
  }
  if (!best) best = { x: 0, y: 0 };
  return { x: (best.x + 0.5) * TILE, y: (best.y + 0.5) * TILE };
}

function startWave(manual) {
  if (game.over || game.phase !== 'build') return;
  if (manual) {
    const bi = Math.floor(4 + game.timer * 1.1);
    const bc = Math.floor(2 + game.timer * 0.5);
    game.iron += bi; game.crystal += bc;
    addText(core.cx, core.y - 20, '+' + bi + ' Eisen  +' + bc + ' Kristalle', '#ffd166');
    toast(`Frühstart-Bonus: +${bi} Eisen · +${bc} Kristalle`);
  }
  const q = waveComposition(game.wave).filter(t => t !== 'boss');
  shuffle(q);
  if (game.wave % 5 === 0) q.push('boss');
  waveState.queue = q;
  waveState.timer = 1.1;
  waveState.gates = [];
  const gateCount = 1 + Math.min(2, Math.floor(game.wave / 4));
  for (let i = 0; i < gateCount; i++) waveState.gates.push(randomEdgeTile());
  game.phase = 'wave';
  game.timer = 0;
  SFX.alarm();
  toast('WELLE ' + game.wave + ' — ANGRIFF');
  shake = Math.max(shake, 4);
}

function updateSpawn(dt) {
  if (game.phase !== 'wave' || !waveState.queue.length) return;
  waveState.timer -= dt;
  if (waveState.timer > 0) return;
  let count = 1 + Math.floor(Math.random() * 2) + Math.floor(game.wave / 5);
  while (count-- > 0 && waveState.queue.length) {
    const type = waveState.queue.shift();
    spawnEnemy(type);
    if (type === 'boss') {
      waveState.timer = 2.4;
      return;
    }
  }
  waveState.timer = Math.max(0.5, 1.05 - game.wave * 0.03);
}

function spawnEnemy(type) {
  const def = ENEMY_DEFS[type];
  const w = game.wave;
  const hpMul = 1 + 0.17 * (w - 1);
  const dmgMul = 1 + 0.09 * (w - 1);
  const gate = waveState.gates.length ? waveState.gates[randi(0, waveState.gates.length - 1)] : randomEdgeTile();
  const e = {
    type, x: gate.x + rand(-26, 26), y: gate.y + rand(-26, 26),
    hp: def.hp * hpMul, maxHp: def.hp * hpMul, r: def.r,
    speed: def.speed * (1 + Math.min(0.22, (w - 1) * 0.01)),
    dmg: def.dmg * dmgMul, cd: rand(0.3, 0.9),
    atkCd: def.cd, angle: 0, hitFlash: 0, slow: 0, dead: false,
    ranged: !!def.ranged, range: def.range || 0, armor: def.armor || 0,
    slamCd: 3.5, boss: type === 'boss', wobble: rand(0, TAU)
  };
  if (type === 'boss') {
    e.hp = e.maxHp = 950 + w * 210;
    e.r = 36; e.speed = 36;
  }
  e.angle = Math.atan2(core.cy - e.y, core.cx - e.x);
  enemies.push(e);
  rings.push({ x: e.x, y: e.y, max: type === 'boss' ? 140 : 60, life: 0.55, color: type === 'boss' ? '#ff4d5e' : '#ff9a5c' });
  if (type === 'boss') { SFX.boom(); shake = Math.max(shake, 10); toast('BOSS ERSCHEINT'); }
}

function checkWaveEnd() {
  if (game.phase !== 'wave' || game.over) return;
  if (waveState.queue.length || enemies.length) return;
  const cleared = game.wave;
  game.wave++;
  game.phase = 'build';
  game.timer = BUILD_TIME;
  const ri = 22 + cleared * 6;
  const rc = 8 + cleared * 2;
  game.iron += ri;
  game.crystal += rc;
  toast(`Welle ${cleared} überstanden: +${ri} Eisen · +${rc} Kristalle`);
  SFX.win();
}

/* ---------------- enemies ---------------- */
function centerX(o) { return o.cx !== undefined ? o.cx : o.x; }
function centerY(o) { return o.cy !== undefined ? o.cy : o.y; }

function rectDistTo(x, y, b) {
  const nx = clamp(x, b.x, b.x + b.w);
  const ny = clamp(y, b.y, b.y + b.h);
  return Math.hypot(x - nx, y - ny);
}

function nearestBuilding(e, maxDist, types) {
  let best = null, bd = maxDist;
  for (const b of buildings) {
    if (b.dead) continue;
    if (types && types.indexOf(b.type) < 0) continue;
    const d = rectDistTo(e.x, e.y, b);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function nearestTurret(e, maxDist) {
  let best = null, bd = maxDist;
  for (const b of buildings) {
    if (b.dead) continue;
    if (b.type !== 'turret' && b.type !== 'heavy') continue;
    const d = Math.hypot(e.x - b.cx, e.y - b.cy);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function enemyMoveToward(e, x, y, dt) {
  const dx = x - e.x, dy = y - e.y;
  const d = Math.hypot(dx, dy) || 1;
  const sp = e.speed * (e.slow > 0 ? 0.5 : 1);
  const step = Math.min(d, sp * dt);
  e.x += (dx / d) * step;
  e.y += (dy / d) * step;
  e.angle = angLerp(e.angle, Math.atan2(dy, dx), dt * 10);
}

function pathNext(e) {
  const tx = clamp(Math.floor(e.x / TILE), 0, MAP_W - 1);
  const ty = clamp(Math.floor(e.y / TILE), 0, MAP_H - 1);
  let bd = flow[idx(tx, ty)];
  if (bd === Infinity) bd = 1e9;
  let bx = -1, by = -1;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = tx + dx, ny = ty + dy;
      if (!inBounds(nx, ny)) continue;
      const f = flow[idx(nx, ny)];
      if (f < bd) { bd = f; bx = nx; by = ny; }
    }
  }
  if (bx < 0) return null;
  return { x: (bx + 0.5) * TILE, y: (by + 0.5) * TILE };
}

function enemyShoot(e, target) {
  const ang = Math.atan2(centerY(target) - e.y, centerX(target) - e.x);
  projectiles.push({
    x: e.x + Math.cos(ang) * (e.r + 4), y: e.y + Math.sin(ang) * (e.r + 4),
    vx: Math.cos(ang) * 330, vy: Math.sin(ang) * 330,
    speed: 330, dmg: e.dmg, team: 'enemy', life: 1.6, size: 3.2,
    color: '#ff7a5a', target: null
  });
  e.flash = 0.08;
  SFX.hit();
}

function bossSlam(e) {
  rings.push({ x: e.x, y: e.y, max: 130, life: 0.5, color: '#ff4d5e' });
  shake = Math.max(shake, 9);
  SFX.boom();
  for (const b of buildings) {
    if (b.dead) continue;
    if (Math.hypot(b.cx - e.x, b.cy - e.y) < 120) damageBuilding(b, e.dmg * 0.8);
  }
  spawnParticles(e.x, e.y, 26, '#ff5c6c', 160);
}

function updateEnemy(e, dt) {
  e.cd -= dt;
  e.hitFlash = Math.max(0, e.hitFlash - dt);
  e.slow = Math.max(0, e.slow - dt);
  e.flash = Math.max(0, (e.flash || 0) - dt);
  e.wobble += dt * 6;

  if (e.type === 'boss') {
    e.slamCd -= dt;
    if (e.slamCd <= 0) { e.slamCd = 4.5; bossSlam(e); }
  }

  // breakers focus walls and turrets
  if (e.type === 'breaker') {
    const t = nearestBuilding(e, 170, ['wall', 'turret', 'heavy']);
    if (t) {
      const d = rectDistTo(e.x, e.y, t);
      e.angle = Math.atan2(t.cy - e.y, t.cx - e.x);
      if (d > e.r + 8) enemyMoveToward(e, t.cx, t.cy, dt);
      else if (e.cd <= 0) { e.cd = e.atkCd; damageBuilding(t, e.dmg); enemyMeleeFX(e, t); }
      return;
    }
  }

  // ranged units stop and shoot turrets
  if (e.ranged) {
    const t = nearestTurret(e, 320);
    if (t) {
      const d = Math.hypot(e.x - t.cx, e.y - t.cy);
      e.angle = Math.atan2(t.cy - e.y, t.cx - e.x);
      if (d <= e.range) {
        if (e.cd <= 0) { e.cd = e.atkCd; enemyShoot(e, t); }
        return;
      }
      if (d > e.range * 0.92) { enemyMoveToward(e, t.cx, t.cy, dt); return; }
    }
  }

  // melee contact
  const near = nearestBuilding(e, e.r + 11);
  if (near) {
    const d = rectDistTo(e.x, e.y, near);
    e.angle = Math.atan2(near.cy - e.y, near.cx - e.x);
    if (d <= e.r + 9 && e.cd <= 0) {
      e.cd = e.atkCd;
      damageBuilding(near, e.dmg);
      enemyMeleeFX(e, near);
    }
  }

  const p = pathNext(e);
  if (p) enemyMoveToward(e, p.x, p.y, dt);
  else enemyMoveToward(e, core.cx, core.cy, dt);
}

function enemyMeleeFX(e, b) {
  const x = lerp(e.x, b.cx, 0.45), y = lerp(e.y, b.cy, 0.45);
  spawnParticles(x, y, 4, '#ffb08a', 90);
  SFX.hit();
}

function updateEnemies(dt) {
  for (const e of enemies) if (!e.dead) updateEnemy(e, dt);

  // separation
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    if (a.dead) continue;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      if (b.dead) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.001 && d2 < min * min) {
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
      }
    }
  }

  // keep out of buildings
  for (const e of enemies) {
    if (e.dead) continue;
    for (const b of buildings) {
      if (b.dead) continue;
      if (e.x + e.r < b.x || e.x - e.r > b.x + b.w || e.y + e.r < b.y || e.y - e.r > b.y + b.h) continue;
      const nx = clamp(e.x, b.x, b.x + b.w);
      const ny = clamp(e.y, b.y, b.y + b.h);
      const dx = e.x - nx, dy = e.y - ny;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.0001) {
        const d = Math.sqrt(d2);
        if (d < e.r) {
          e.x += (dx / d) * (e.r - d);
          e.y += (dy / d) * (e.r - d);
        }
      } else {
        // inside the rect: push out on the shortest axis
        const left = e.x - b.x, right = b.x + b.w - e.x;
        const top = e.y - b.y, bottom = b.y + b.h - e.y;
        const m = Math.min(left, right, top, bottom);
        if (m === left) e.x = b.x - e.r;
        else if (m === right) e.x = b.x + b.w + e.r;
        else if (m === top) e.y = b.y - e.r;
        else e.y = b.y + b.h + e.r;
      }
    }
  }
  enemies = enemies.filter(e => !e.dead);
}

/* ---------------- combat ---------------- */
function damageEnemy(e, amount) {
  if (e.dead) return;
  e.hp -= amount * (1 - (e.armor || 0));
  e.hitFlash = 0.14;
  if (e.hp <= 0) {
    e.dead = true;
    game.kills++;
    spawnParticles(e.x, e.y, e.boss ? 60 : 12, e.type === 'ranger' ? '#c77dff' : '#ff7a5a', e.boss ? 240 : 110);
    if (e.boss) { SFX.boom(); shake = Math.max(shake, 14); }
  }
}

function damageBuilding(b, amount) {
  if (b.dead) return;
  b.hp -= amount;
  b.hit = 0.14;
  if (b.type === 'core') {
    shake = Math.max(shake, 3);
    if (b.hp <= 0) { b.hp = 0; gameOver(); }
    return;
  }
  if (b.hp <= 0) { b.hp = 0; destroyBuilding(b, false); }
}

function fireTurret(b, target) {
  const ang = Math.atan2(target.y - b.cy, target.x - b.cx);
  b.angle = ang;
  b.cd = BUILD_STATS.cd(b) / (b.powered ? 1.25 : 1);
  b.flash = 0.08;
  const mx = b.cx + Math.cos(ang) * TILE * 0.44;
  const my = b.cy + Math.sin(ang) * TILE * 0.44;
  projectiles.push({
    x: mx, y: my, vx: Math.cos(ang) * 640, vy: Math.sin(ang) * 640,
    speed: 640, dmg: BUILD_STATS.dmg(b), team: 'ally', life: 1.1, size: 3,
    color: '#7cf5d8', target, trail: 1
  });
  spawnParticles(mx, my, 2, '#c9fff2', 40);
  SFX.shoot();
}

function fireHeavy(b, target) {
  const ang = Math.atan2(target.y - b.cy, target.x - b.cx);
  b.angle = ang;
  b.cd = BUILD_STATS.cd(b) / (b.powered ? 1.25 : 1);
  b.flash = 0.12;
  const mx = b.cx + Math.cos(ang) * TILE * 0.5;
  const my = b.cy + Math.sin(ang) * TILE * 0.5;
  const dmg = BUILD_STATS.dmg(b);
  const splash = BUILD_STATS.splash(b);

  beams.push({ x1: mx, y1: my, x2: target.x, y2: target.y, life: 0.16, max: 0.16, color: '#9fc0ff', width: 6 });
  damageEnemy(target, dmg);
  for (const e of enemies) {
    if (e === target || e.dead) continue;
    if (Math.hypot(e.x - target.x, e.y - target.y) < splash) damageEnemy(e, dmg * 0.5);
  }
  spawnParticles(target.x, target.y, 18, '#9fc0ff', 150);
  rings.push({ x: target.x, y: target.y, max: splash, life: 0.3, color: '#8fb8ff' });
  shake = Math.max(shake, 4);
  SFX.heavy();
}

function updateBuildings(dt) {
  for (const b of buildings) {
    if (b.dead) continue;
    if (b.hit > 0) b.hit -= dt;
    if (b.flash > 0) b.flash -= dt;
    if (b.type === 'core') continue;

    const stats = BUILD_STATS;

    if (b.type === 'miner') {
      b.cd -= dt * (b.powered ? 1.25 : 1);
      if (b.cd <= 0) {
        b.cd = stats.interval(b);
        if (b.oreType === IRON) {
          game.iron += 1;
          addText(b.cx, b.y - 4, '+1', '#ffb347');
          SFX.mine();
        } else if (b.oreType === CRYSTAL) {
          game.crystal += 1;
          addText(b.cx, b.y - 4, '+1', '#63d6ff');
          SFX.mine();
        }
        b.flash = 0.2;
      }
    } else if (b.type === 'turret' || b.type === 'heavy') {
      b.cd -= dt;
      const range = stats.range(b);
      let target = null, best = Infinity;
      for (const e of enemies) {
        if (e.dead) continue;
        const d = dist2(b.cx, b.cy, e.x, e.y);
        if (d < range * range && d < best) { best = d; target = e; }
      }
      if (target) {
        const desired = Math.atan2(target.y - b.cy, target.x - b.cx);
        b.angle = angLerp(b.angle, desired, dt * 9);
        let diff = ((desired - b.angle + Math.PI) % TAU + TAU) % TAU - Math.PI;
        if (b.cd <= 0 && Math.abs(diff) < 0.28) {
          if (b.type === 'turret') fireTurret(b, target);
          else fireHeavy(b, target);
        }
      } else {
        b.angle += dt * 0.25;
      }
    } else if (b.type === 'repair') {
      b.cd -= dt;
      if (b.cd <= 0) {
        b.cd = 0.45;
        const radius = stats.radius(b);
        let target = null, worst = 0;
        for (const o of buildings) {
          if (o === b || o.dead || o.hp >= o.maxHp) continue;
          if (dist2(b.cx, b.cy, o.cx, o.cy) > radius * radius) continue;
          const miss = o.maxHp - o.hp;
          if (miss > worst) { worst = miss; target = o; }
        }
        if (target) {
          const amount = Math.min(worst, 8 * (1 + 0.5 * (b.level - 1)));
          const cost = amount * 0.055;
          if (game.iron >= cost) {
            game.iron -= cost;
            target.hp = Math.min(target.maxHp, target.hp + amount);
            spawnParticles(target.cx, target.cy, 3, '#6ee7a8', 40);
            b.flash = 0.12;
          }
        }
      }
    }
  }
}

/* ---------------- projectiles & fx ---------------- */
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    if (p.life <= 0) { projectiles.splice(i, 1); continue; }
    if (p.target && p.target.dead) p.target = null;
    if (p.target) {
      const tx = centerX(p.target), ty = centerY(p.target);
      const a = Math.atan2(ty - p.y, tx - p.x);
      p.vx = Math.cos(a) * p.speed;
      p.vy = Math.sin(a) * p.speed;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    let hit = false;
    if (p.team === 'ally') {
      for (const e of enemies) {
        if (e.dead) continue;
        if (dist2(p.x, p.y, e.x, e.y) < (e.r + p.size) * (e.r + p.size)) {
          damageEnemy(e, p.dmg);
          spawnParticles(p.x, p.y, 5, p.color, 110);
          hit = true;
          break;
        }
      }
    } else {
      for (const b of buildings) {
        if (b.dead) continue;
        if (rectDistTo(p.x, p.y, b) < p.size + 3) {
          damageBuilding(b, p.dmg);
          spawnParticles(p.x, p.y, 5, '#ff9a72', 90);
          hit = true;
          break;
        }
      }
    }
    if (hit) projectiles.splice(i, 1);
  }
}

function spawnParticles(x, y, n, color, speed) {
  if (particles.length > 700) n = Math.min(n, 3);
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(0.25, 1) * (speed || 100);
    const life = rand(0.25, 0.7);
    particles.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life, max: life, size: rand(1.5, 3.6), color
    });
  }
}

function addText(x, y, text, color) {
  texts.push({ x, y, text, color: color || '#fff', life: 1.15, max: 1.15, vy: -28 });
}

function updateEffects(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94; p.vy *= 0.94;
  }
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i];
    t.life -= dt;
    t.y += t.vy * dt;
    t.vy *= 0.94;
    if (t.life <= 0) texts.splice(i, 1);
  }
  for (let i = beams.length - 1; i >= 0; i--) {
    beams[i].life -= dt;
    if (beams[i].life <= 0) beams.splice(i, 1);
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    rings[i].life -= dt;
    if (rings[i].life <= 0) rings.splice(i, 1);
  }
  shake = Math.max(0, shake - dt * 26);
}

/* ---------------- main update ---------------- */
function update(dt) {
  timeNow = performance.now() / 1000;
  if (game.over) return;

  const pan = 900 / cam.zoom * dt;
  if (keys.has('w') || keys.has('arrowup')) cam.y -= pan;
  if (keys.has('s') || keys.has('arrowdown')) cam.y += pan;
  if (keys.has('a') || keys.has('arrowleft')) cam.x -= pan;
  if (keys.has('d') || keys.has('arrowright')) cam.x += pan;
  clampCamera();

  if (game.phase === 'build') {
    game.timer -= dt;
    if (game.timer <= 0) { game.timer = 0; startWave(false); }
  }

  computePower();
  updateSpawn(dt);
  updateBuildings(dt);
  updateEnemies(dt);
  updateProjectiles(dt);
  updateEffects(dt);

  buildings = buildings.filter(b => !b.dead);

  checkWaveEnd();
  updateHUD();
}

/* ---------------- camera ---------------- */
function clampCamera() {
  const halfW = view.w / 2 / cam.zoom, halfH = view.h / 2 / cam.zoom;
  if (WORLD_W <= halfW * 2) cam.x = WORLD_W / 2;
  else cam.x = clamp(cam.x, halfW, WORLD_W - halfW);
  if (WORLD_H <= halfH * 2) cam.y = WORLD_H / 2;
  else cam.y = clamp(cam.y, halfH, WORLD_H - halfH);
}

function screenToWorld(sx, sy) {
  return {
    x: cam.x + (sx - view.w / 2) / cam.zoom,
    y: cam.y + (sy - view.h / 2) / cam.zoom
  };
}

function resize() {
  view.w = window.innerWidth;
  view.h = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(view.w * dpr);
  canvas.height = Math.floor(view.h * dpr);
  canvas.style.width = view.w + 'px';
  canvas.style.height = view.h + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ambientVignette = ctx.createRadialGradient(
    view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.34,
    view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.78
  );
  ambientVignette.addColorStop(0, 'rgba(0,0,0,0)');
  ambientVignette.addColorStop(1, 'rgba(0,0,0,0.52)');
  clampCamera();
}

/* ============================================================
   RENDER
   ============================================================ */
function render() {
  const t = timeNow;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#04070c';
  ctx.fillRect(0, 0, view.w, view.h);

  const shx = shake ? rand(-shake, shake) : 0;
  const shy = shake ? rand(-shake, shake) : 0;

  ctx.save();
  ctx.translate(view.w / 2 + shx, view.h / 2 + shy);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  ctx.drawImage(bg, 0, 0);
  renderOre(t);
  renderLinks(t);
  renderBuildings(t);
  renderEnemies(t);
  renderProjectiles();
  renderParticles();
  renderRings();
  renderGhost(t);
  ctx.restore();

  renderVignette();
}

function renderOre(t) {
  const vw = view.w / cam.zoom, vh = view.h / cam.zoom;
  const x0 = cam.x - vw / 2 - TILE, x1 = cam.x + vw / 2 + TILE;
  const y0 = cam.y - vh / 2 - TILE, y1 = cam.y + vh / 2 + TILE;
  ctx.globalCompositeOperation = 'lighter';
  for (const o of oreTiles) {
    const cx = (o.tx + 0.5) * TILE, cy = (o.ty + 0.5) * TILE;
    if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue;
    const pulse = 0.35 + 0.35 * Math.sin(t * 2 + o.s * 12);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = o.type === IRON ? '#ffb347' : '#63d6ff';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function renderLinks(t) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of buildings) {
    if (b.type !== 'pylon' || b.dead) continue;
    for (const o of b.links) {
      if (o.dead) continue;
      const grd = ctx.createLinearGradient(b.cx, b.cy, o.cx, o.cy);
      grd.addColorStop(0, 'rgba(255,209,102,0.55)');
      grd.addColorStop(0.5, 'rgba(255,232,160,0.85)');
      grd.addColorStop(1, 'rgba(255,209,102,0.25)');
      ctx.strokeStyle = grd;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset = -t * 26;
      ctx.beginPath();
      ctx.moveTo(b.cx, b.cy);
      ctx.lineTo(o.cx, o.cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,225,150,0.9)';
      const k = (t * 0.6 + o.spin) % 1;
      ctx.beginPath();
      ctx.arc(lerp(b.cx, o.cx, k), lerp(b.cy, o.cy, k), 2.2, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();

  // hover radius for pylon / repair / turret
  if (game.buildType) {
    const def = BUILD_DEFS[game.buildType];
    if ((def.range || def.radius) && mouse.tx >= 0) {
      const cx = (mouse.tx + 0.5) * TILE, cy = (mouse.ty + 0.5) * TILE;
      const r = def.range || def.radius;
      ctx.strokeStyle = 'rgba(120,220,255,0.35)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(80,190,255,0.05)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();
    }
  }
  if (game.selected && game.selected.type !== 'core' && !game.selected.dead) {
    const b = game.selected;
    const def = BUILD_DEFS[b.type];
    if (def.range || def.radius) {
      ctx.strokeStyle = 'rgba(80,240,220,0.45)';
      ctx.setLineDash([5, 7]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.cx, b.cy, BUILD_STATS.range(b) || BUILD_STATS.radius(b), 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function renderBuildings(t) {
  for (const b of buildings) {
    if (b.dead) continue;
    if (b.type === 'core') { drawCore(t); continue; }

    if (b.hit > 0) {
      ctx.save();
      ctx.globalAlpha = b.hit * 2.4;
      ctx.fillStyle = 'rgba(255,120,120,0.5)';
      ctx.fillRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
      ctx.restore();
    }

    drawStructure(ctx, b.type, b.cx, b.cy, TILE, {
      angle: b.angle, level: b.level, flash: b.flash, powered: b.powered,
      t, hpFrac: b.hp / b.maxHp, oreType: b.oreType, spin: b.spin
    });

    if (b.hp < b.maxHp) {
      drawBar(b.x + 4, b.y - 7, b.w - 8, 4, b.hp / b.maxHp, b.powered ? '#ffd166' : '#5ef0cf');
    }
    if (game.selected === b) {
      ctx.strokeStyle = 'rgba(90,255,225,0.85)';
      ctx.lineWidth = 1.5;
      rr(ctx, b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3, 5);
      ctx.stroke();
      ctx.fillStyle = 'rgba(90,255,225,0.07)';
      ctx.fill();
    }
    if (b.powered) {
      ctx.fillStyle = 'rgba(255,211,102,0.95)';
      ctx.beginPath();
      ctx.arc(b.x + b.w - 6, b.y + 6, 2.4, 0, TAU);
      ctx.fill();
    }
  }
}

function drawBar(x, y, w, h, frac, color, border) {
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y + 1, Math.max(0, (w - 2) * clamp(frac, 0, 1)), h - 2);
  if (border) {
    ctx.strokeStyle = 'rgba(160,210,235,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
}

function drawCore(t) {
  const b = core;
  const cx = b.cx, cy = b.cy;
  const frac = clamp(b.hp / b.maxHp, 0, 1);
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  const danger = frac < 0.35;
  const col = danger ? '255,90,110' : '70,240,210';

  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 14, 84, 48, 0, 0, TAU);
  ctx.fill();

  // outer energy ring
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-t * 0.25);
  ctx.strokeStyle = `rgba(${col},0.22)`;
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, 88, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // platform
  ctx.fillStyle = '#0a1118';
  poly(ctx, cx, cy, 78, 8, Math.PI / 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,220,0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#111c26';
  poly(ctx, cx, cy, 70, 8, Math.PI / 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,150,190,0.20)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // panel seams + bolts
  ctx.strokeStyle = 'rgba(5,10,16,0.55)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
    ctx.lineTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(160,200,230,0.35)';
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66, 1.6, 0, TAU);
    ctx.fill();
  }

  // hazard chevrons
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * 73, cy + Math.sin(a) * 73);
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(200,160,40,0.5)';
    for (let k = -1; k <= 1; k++) ctx.fillRect(k * 7 - 2, -6, 3, 12);
    ctx.restore();
  }

  // radar module (top-left)
  ctx.save();
  ctx.translate(cx - 40, cy - 40);
  ctx.fillStyle = '#0d1720';
  rr(ctx, -12, -10, 24, 20, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,220,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#1b2b38';
  ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
  ctx.rotate(t * 0.8);
  ctx.fillStyle = '#3a5670';
  ctx.beginPath(); ctx.ellipse(0, -7, 4.5, 10, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(160,220,255,0.55)';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -16); ctx.stroke();
  ctx.restore();

  // antenna module (top-right)
  ctx.save();
  ctx.translate(cx + 40, cy - 40);
  ctx.fillStyle = '#0d1720';
  rr(ctx, -10, -8, 20, 16, 3); ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,220,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = '#3a5670';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, -20); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-5, -13); ctx.lineTo(5, -13); ctx.stroke();
  const blink = 0.5 + 0.5 * Math.sin(t * 4);
  ctx.fillStyle = `rgba(255,80,90,${0.35 + blink * 0.65})`;
  ctx.beginPath(); ctx.arc(0, -22, 2.4, 0, TAU); ctx.fill();
  ctx.restore();

  // generator module (bottom-left)
  ctx.save();
  ctx.translate(cx - 40, cy + 40);
  ctx.fillStyle = '#0d1720';
  rr(ctx, -12, -10, 24, 20, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,220,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#1b2b38';
  rr(ctx, -8, -6, 16, 12, 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,170,70,0.75)';
  for (let k = 0; k < 3; k++) ctx.fillRect(-6 + k * 5, -3, 3, 6);
  ctx.restore();

  // shield emitter (bottom-right)
  ctx.save();
  ctx.translate(cx + 40, cy + 40);
  ctx.fillStyle = '#0d1720';
  rr(ctx, -12, -10, 24, 20, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,220,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = `rgba(${col},0.75)`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 7 + Math.sin(t * 3) * 1.5, 0, TAU); ctx.stroke();
  ctx.fillStyle = `rgba(${col},0.9)`;
  ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, TAU); ctx.fill();
  ctx.restore();

  // cables from modules to the reactor
  ctx.strokeStyle = 'rgba(70,110,140,0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
    ctx.lineTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
    ctx.stroke();
  }

  // reactor glow
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const grd = ctx.createRadialGradient(cx, cy, 6, cx, cy, 70);
  grd.addColorStop(0, `rgba(${col},${0.22 + pulse * 0.14})`);
  grd.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = grd;
  ctx.fillRect(cx - 80, cy - 80, 160, 160);
  ctx.restore();

  // reactor housing
  ctx.fillStyle = '#0b1219';
  poly(ctx, cx, cy, 42, 6, Math.PI / 6);
  ctx.fill();
  ctx.strokeStyle = `rgba(${col},0.55)`;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#131f2a';
  poly(ctx, cx, cy, 35, 6, Math.PI / 6);
  ctx.fill();

  // rotating rings
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.5);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `rgba(${col},${0.55 - i * 0.13})`;
    ctx.lineWidth = 2.6 - i * 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, 28 - i * 5, i * 0.9, i * 0.9 + 1.8);
    ctx.stroke();
  }
  ctx.restore();

  // core glow
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const coreGrd = ctx.createRadialGradient(cx, cy, 1, cx, cy, 22);
  coreGrd.addColorStop(0, '#ffffff');
  coreGrd.addColorStop(0.35, `rgba(${col},0.9)`);
  coreGrd.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = coreGrd;
  ctx.beginPath();
  ctx.arc(cx, cy, 22 + pulse * 3, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-t * 0.9);
  ctx.fillStyle = '#eafffb';
  poly(ctx, 0, 0, 11 + pulse * 1.2, 4, 0.4);
  ctx.fill();
  ctx.fillStyle = `rgba(${col},0.95)`;
  poly(ctx, 0, 0, 7, 4, 0.4);
  ctx.fill();
  ctx.restore();

  // light rays
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const a = t * 0.5 + i * Math.PI / 2;
    const len = 58 + Math.sin(t * 2 + i) * 5;
    const ray = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ray.addColorStop(0, `rgba(${col},0.18)`);
    ray.addColorStop(1, `rgba(${col},0)`);
    ctx.strokeStyle = ray;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();

  // floodlights on the platform edge
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const lx = cx + Math.cos(a) * 74, ly = cy + Math.sin(a) * 74;
    ctx.fillStyle = '#0b141c';
    ctx.beginPath(); ctx.arc(lx, ly, 3.4, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,190,0.85)';
    ctx.beginPath(); ctx.arc(lx, ly, 1.6, 0, TAU); ctx.fill();
  }

  // steam from the generator
  for (let k = 0; k < 3; k++) {
    const ph = (t * 0.45 + k / 3) % 1;
    ctx.globalAlpha = (1 - ph) * 0.18;
    ctx.fillStyle = '#cfe6f5';
    ctx.beginPath();
    ctx.arc(cx - 40 + Math.sin(ph * 6) * 4, cy + 30 - ph * 30, 3 + ph * 8, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // corner beacons
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const bl = 0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.7);
    ctx.fillStyle = `rgba(${col},${0.25 + bl * 0.6})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68, 2, 0, TAU);
    ctx.fill();
  }

  drawBar(cx - 62, cy - 96, 124, 6, frac, danger ? '#ff4d5e' : '#46f0d2', true);
}

/* ---------------- structures ---------------- */
function drawStructure(g, type, cx, cy, u, o) {
  o = o || {};
  const ang = o.angle || 0;
  const level = o.level || 1;
  const t = o.t || 0;
  const flash = o.flash || 0;
  const hpFrac = o.hpFrac == null ? 1 : o.hpFrac;
  const powered = !!o.powered;
  const accent = BUILD_DEFS[type] ? BUILD_DEFS[type].color : '#4fe3c1';

  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.beginPath();
  g.ellipse(cx, cy + u * 0.27, u * 0.42, u * 0.19, 0, 0, TAU);
  g.fill();

  if (type === 'wall') {
    const s = u * 0.88;
    g.fillStyle = '#101a24';
    rr(g, cx - s / 2, cy - s / 2, s, s, u * 0.1); g.fill();
    g.fillStyle = '#1c2b3a';
    rr(g, cx - s / 2 + 2, cy - s / 2 + 2, s - 4, s - 4, u * 0.08); g.fill();
    g.fillStyle = '#2a3f53';
    rr(g, cx - s / 2 + 5, cy - s / 2 + 5, s - 10, s * 0.32, 3); g.fill();

    const wallGrad = g.createLinearGradient(cx, cy - s / 2, cx, cy + s / 2);
    wallGrad.addColorStop(0, 'rgba(180,225,255,0.13)');
    wallGrad.addColorStop(0.45, 'rgba(180,225,255,0.02)');
    wallGrad.addColorStop(1, 'rgba(0,0,0,0.30)');
    g.fillStyle = wallGrad;
    rr(g, cx - s / 2 + 2, cy - s / 2 + 2, s - 4, s - 4, u * 0.08); g.fill();
    g.strokeStyle = 'rgba(5,10,16,0.5)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx - s * 0.22, cy - s * 0.36); g.lineTo(cx - s * 0.22, cy + s * 0.3);
    g.moveTo(cx + s * 0.22, cy - s * 0.36); g.lineTo(cx + s * 0.22, cy + s * 0.3);
    g.stroke();
    g.strokeStyle = 'rgba(150,200,235,0.22)';
    g.lineWidth = 1.5;
    rr(g, cx - s / 2 + 2, cy - s / 2 + 2, s - 4, s - 4, u * 0.08); g.stroke();

    g.save();
    rr(g, cx - s / 2 + 5, cy + s * 0.02, s - 10, s * 0.4, 3);
    g.clip();
    g.fillStyle = '#0b131b';
    g.fillRect(cx - s, cy, s * 2, s);
    g.fillStyle = 'rgba(200,160,40,0.75)';
    for (let i = -1; i < 5; i++) {
      g.save();
      g.translate(cx - s / 2 + i * s * 0.24, cy + s * 0.42);
      g.rotate(-0.6);
      g.fillRect(-3, -s, 6, s * 2);
      g.restore();
    }
    g.restore();

    g.fillStyle = 'rgba(175,205,230,0.55)';
    const pts = [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]];
    for (const p of pts) {
      g.beginPath();
      g.arc(cx + p[0] * s, cy + p[1] * s + 2, u * 0.028, 0, TAU);
      g.fill();
    }
    if (hpFrac < 0.7) {
      g.strokeStyle = 'rgba(5,8,12,0.8)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx - s * 0.2, cy - s * 0.38);
      g.lineTo(cx - s * 0.05, cy - s * 0.1);
      g.lineTo(cx - s * 0.22, cy + s * 0.05);
      g.stroke();
    }
  } else if (type === 'turret' || type === 'heavy') {
    const heavy = type === 'heavy';
    const baseR = u * (heavy ? 0.47 : 0.41);
    g.fillStyle = '#0c151d';
    g.beginPath(); g.arc(cx, cy, baseR + 3, 0, TAU); g.fill();
    g.fillStyle = heavy ? '#1a2738' : '#17242f';
    g.beginPath(); g.arc(cx, cy, baseR, 0, TAU); g.fill();
    g.strokeStyle = heavy ? 'rgba(122,168,255,0.55)' : 'rgba(79,227,193,0.4)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, baseR - 1, 0, TAU); g.stroke();

    const baseGrad = g.createRadialGradient(cx, cy - baseR * 0.4, baseR * 0.1, cx, cy, baseR);
    baseGrad.addColorStop(0, 'rgba(150,210,240,0.10)');
    baseGrad.addColorStop(1, 'rgba(0,0,0,0.30)');
    g.fillStyle = baseGrad;
    g.beginPath(); g.arc(cx, cy, baseR - 2, 0, TAU); g.fill();
    g.fillStyle = 'rgba(4,9,14,0.55)';
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      g.beginPath();
      g.arc(cx + Math.cos(a) * baseR * 0.72, cy + Math.sin(a) * baseR * 0.72, u * 0.026, 0, TAU);
      g.fill();
    }

    if (heavy) {
      g.fillStyle = '#21324a';
      poly(g, cx, cy, baseR * 0.78, 6, t * 0.2);
      g.fill();
    }

    g.save();
    g.translate(cx, cy);
    g.rotate(ang);
    g.fillStyle = heavy ? '#3a5680' : '#39536b';
    if (heavy) {
      rr(g, u * 0.02, -u * 0.17, u * 0.52, u * 0.11, 2); g.fill();
      rr(g, u * 0.02, u * 0.06, u * 0.52, u * 0.11, 2); g.fill();
      g.fillStyle = '#7aa8ff';
      rr(g, u * 0.44, -u * 0.16, u * 0.11, u * 0.09, 2); g.fill();
      rr(g, u * 0.44, u * 0.07, u * 0.11, u * 0.09, 2); g.fill();
      g.fillStyle = 'rgba(150,190,255,0.5)';
      rr(g, u * 0.05, -u * 0.155, u * 0.4, u * 0.02, 1); g.fill();
      rr(g, u * 0.05, u * 0.135, u * 0.4, u * 0.02, 1); g.fill();
    } else {
      rr(g, u * 0.02, -u * 0.1, u * 0.5, u * 0.2, u * 0.05); g.fill();
      g.fillStyle = '#5d7f9b';
      rr(g, u * 0.37, -u * 0.075, u * 0.13, u * 0.15, 2); g.fill();
      g.fillStyle = 'rgba(170,215,240,0.45)';
      rr(g, u * 0.05, -u * 0.085, u * 0.4, u * 0.025, 1); g.fill();
    }
    if (flash > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, flash * 9);
      const mx = heavy ? u * 0.58 : u * 0.48;
      const grd = g.createRadialGradient(mx, 0, 1, mx, 0, u * 0.2);
      grd.addColorStop(0, heavy ? '#dce9ff' : '#fff3c4');
      grd.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(mx, 0, u * 0.2, 0, TAU); g.fill();
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();

    g.fillStyle = heavy ? '#2b4463' : '#244055';
    g.beginPath(); g.arc(cx, cy, u * (heavy ? 0.19 : 0.165), 0, TAU); g.fill();
    g.fillStyle = accent;
    g.globalAlpha = powered ? 1 : 0.75;
    g.beginPath(); g.arc(cx, cy, u * 0.075, 0, TAU); g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(190,235,255,0.35)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, u * (heavy ? 0.19 : 0.165), 0, TAU); g.stroke();

    g.save();
    g.globalCompositeOperation = 'lighter';
    const lens = g.createRadialGradient(cx, cy, 0, cx, cy, u * 0.36);
    lens.addColorStop(0, accent);
    lens.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = (powered ? 0.5 : 0.3) + Math.sin(t * 3) * 0.05;
    g.fillStyle = lens;
    g.beginPath(); g.arc(cx, cy, u * 0.36, 0, TAU); g.fill();
    g.restore();
  } else if (type === 'pylon') {
    g.strokeStyle = 'rgba(255,209,102,0.20)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, u * 0.45, 0, TAU); g.stroke();
    g.fillStyle = 'rgba(255,209,102,0.05)';
    g.beginPath(); g.arc(cx, cy, u * 0.45, 0, TAU); g.fill();
    g.fillStyle = '#101a23';
    poly(g, cx, cy, u * 0.38, 6, Math.PI / 6);
    g.fill();
    g.strokeStyle = 'rgba(255,209,102,0.45)';
    g.lineWidth = 2;
    g.stroke();
    g.save();
    g.translate(cx, cy);
    for (let i = 0; i < 3; i++) {
      const a = t * 1.4 + i * (TAU / 3);
      g.strokeStyle = `rgba(255,225,150,${0.5 - i * 0.1})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, u * 0.3, a, a + 1.1);
      g.stroke();
    }
    g.restore();
    const pulse = 0.7 + 0.3 * Math.sin(t * 3 + (o.spin || 0));
    g.save();
    g.globalCompositeOperation = 'lighter';
    const grd = g.createRadialGradient(cx, cy, 1, cx, cy, u * 0.34);
    grd.addColorStop(0, `rgba(255,245,200,${0.95 * pulse})`);
    grd.addColorStop(0.5, `rgba(255,209,102,${0.55 * pulse})`);
    grd.addColorStop(1, 'rgba(255,209,102,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(cx, cy, u * 0.34, 0, TAU); g.fill();
    g.restore();
    g.fillStyle = '#fff6d5';
    g.beginPath(); g.arc(cx, cy, u * 0.075, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,242,190,0.9)';
    for (let i = 0; i < 3; i++) {
      const a = t * 1.9 + i * (TAU / 3);
      g.beginPath();
      g.arc(cx + Math.cos(a) * u * 0.31, cy + Math.sin(a) * u * 0.31, u * 0.022, 0, TAU);
      g.fill();
    }
  } else if (type === 'repair') {
    const s = u * 0.8;
    g.fillStyle = '#0f1a18';
    rr(g, cx - s / 2, cy - s / 2, s, s, u * 0.1); g.fill();
    g.fillStyle = '#16302a';
    rr(g, cx - s / 2 + 3, cy - s / 2 + 3, s - 6, s - 6, u * 0.07); g.fill();
    g.strokeStyle = 'rgba(110,231,168,0.4)';
    g.lineWidth = 1.5;
    rr(g, cx - s / 2 + 3, cy - s / 2 + 3, s - 6, s - 6, u * 0.07); g.stroke();
    g.fillStyle = '#6ee7a8';
    g.fillRect(cx - u * 0.055, cy - u * 0.19, u * 0.11, u * 0.38);
    g.fillRect(cx - u * 0.19, cy - u * 0.055, u * 0.38, u * 0.11);
    const da = t * 1.7;
    const ddx = cx + Math.cos(da) * u * 0.31, ddy = cy + Math.sin(da) * u * 0.31 * 0.72;
    g.fillStyle = '#0c1a16';
    g.beginPath(); g.arc(ddx, ddy, u * 0.065, 0, TAU); g.fill();
    g.fillStyle = '#b8ffe0';
    g.beginPath(); g.arc(ddx, ddy, u * 0.029, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(160,255,210,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(ddx - u * 0.1, ddy - u * 0.05);
    g.lineTo(ddx + u * 0.1, ddy - u * 0.05);
    g.stroke();
    for (let i = 0; i < 4; i++) {
      const a = t * 2 + i * (TAU / 4);
      g.fillStyle = 'rgba(160,255,210,0.9)';
      g.beginPath();
      g.arc(cx + Math.cos(a) * u * 0.3, cy + Math.sin(a) * u * 0.3, 1.8, 0, TAU);
      g.fill();
    }
  } else if (type === 'miner') {
    const s = u * 0.82;
    const isIron = o.oreType === IRON;
    g.fillStyle = isIron ? 'rgba(255,170,70,0.14)' : 'rgba(90,210,255,0.14)';
    rr(g, cx - s / 2, cy - s / 2, s, s, u * 0.1); g.fill();
    g.fillStyle = '#101a24';
    rr(g, cx - s / 2, cy - s / 2, s, s, u * 0.1); g.fill();
    g.fillStyle = '#1d2c39';
    rr(g, cx - s / 2 + 3, cy - s / 2 + 3, s - 6, s - 6, u * 0.07); g.fill();

    g.save();
    g.translate(cx, cy);
    g.rotate(t * 2.4 + (o.spin || 0));
    g.fillStyle = '#c9d6e2';
    for (let i = 0; i < 3; i++) {
      g.save();
      g.rotate((i / 3) * TAU);
      g.beginPath();
      g.moveTo(0, -u * 0.24);
      g.lineTo(u * 0.07, -u * 0.05);
      g.lineTo(-u * 0.07, -u * 0.05);
      g.closePath();
      g.fill();
      g.restore();
    }
    g.fillStyle = isIron ? '#ffb347' : '#63d6ff';
    g.beginPath(); g.arc(0, 0, u * 0.075, 0, TAU); g.fill();
    g.restore();

    g.strokeStyle = isIron ? 'rgba(255,179,71,0.5)' : 'rgba(99,214,255,0.5)';
    g.lineWidth = 1.5;
    rr(g, cx - s / 2 + 2, cy - s / 2 + 2, s - 4, s - 4, u * 0.08); g.stroke();
  }

  if (powered && (type === 'turret' || type === 'heavy' || type === 'miner' || type === 'repair')) {
    g.strokeStyle = 'rgba(255,209,102,0.45)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, cy, u * 0.44, 0, TAU);
    g.stroke();
  }

  if (type !== 'core') {
    for (let i = 0; i < level; i++) {
      g.fillStyle = accent;
      g.beginPath();
      g.arc(cx - u * 0.18 + i * u * 0.18, cy + u * 0.38, u * 0.028, 0, TAU);
      g.fill();
    }
  }
}

/* ---------------- enemies render ---------------- */
function renderEnemies(t) {
  for (const e of enemies) {
    if (e.dead) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + e.r * 0.55, e.r * 0.95, e.r * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = e.type === 'ranger' ? '#c77dff' : (e.boss ? '#ff3355' : '#ff7a5a');
    ctx.globalAlpha = e.boss ? 0.09 : 0.055;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * (1.75 - k * 0.34), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle);
    const r = e.r;

    if (e.type === 'scout') {
      ctx.fillStyle = '#2a0f14';
      ctx.beginPath();
      ctx.moveTo(r * 1.25, 0);
      ctx.lineTo(-r * 0.85, r * 0.85);
      ctx.lineTo(-r * 0.35, 0);
      ctx.lineTo(-r * 0.85, -r * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff6b5a';
      ctx.beginPath();
      ctx.moveTo(r * 0.95, 0);
      ctx.lineTo(-r * 0.6, r * 0.6);
      ctx.lineTo(-r * 0.2, 0);
      ctx.lineTo(-r * 0.6, -r * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe6b0';
      ctx.beginPath();
      ctx.arc(r * 0.18, 0, r * 0.18, 0, TAU);
      ctx.fill();
    } else if (e.type === 'swarm') {
      ctx.fillStyle = '#ff9d4d';
      poly(ctx, 0, 0, r, 4, 0);
      ctx.fill();
      ctx.fillStyle = '#3a1305';
      poly(ctx, 0, 0, r * 0.45, 4, 0);
      ctx.fill();
    } else if (e.type === 'breaker') {
      ctx.fillStyle = '#1a0d12';
      poly(ctx, 0, 0, r * 1.1, 6, 0);
      ctx.fill();
      ctx.fillStyle = '#ff4d5e';
      poly(ctx, 0, 0, r * 0.92, 6, 0);
      ctx.fill();
      ctx.fillStyle = '#8c1d2b';
      poly(ctx, 0, 0, r * 0.62, 6, 0.3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,190,190,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r * 0.2, -r * 0.85);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(r * 0.2, r * 0.85);
      ctx.stroke();
    } else if (e.type === 'ranger') {
      ctx.fillStyle = '#1d1030';
      poly(ctx, 0, 0, r * 1.05, 4, 0);
      ctx.fill();
      ctx.fillStyle = '#c77dff';
      poly(ctx, 0, 0, r * 0.85, 4, 0);
      ctx.fill();
      ctx.fillStyle = '#3c2258';
      ctx.fillRect(r * 0.3, -r * 0.18, r * 0.95, r * 0.36);
      ctx.fillStyle = '#ffe6ff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.24, 0, TAU);
      ctx.fill();
    } else if (e.type === 'boss') {
      const pulse = 0.6 + 0.4 * Math.sin(t * 4);
      ctx.fillStyle = '#170609';
      poly(ctx, 0, 0, r * 1.15, 8, t * 0.3);
      ctx.fill();
      ctx.fillStyle = '#ff3355';
      poly(ctx, 0, 0, r, 8, t * 0.3);
      ctx.fill();
      ctx.fillStyle = '#6d0f1e';
      poly(ctx, 0, 0, r * 0.7, 8, -t * 0.2);
      ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,220,120,${pulse})`;
      poly(ctx, 0, 0, r * 0.36, 4, t);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffd7a0';
      ctx.beginPath();
      ctx.arc(r * 0.75, 0, r * 0.1, 0, TAU);
      ctx.fill();
    }

    if (e.hitFlash > 0) {
      ctx.globalAlpha = e.hitFlash * 5;
      ctx.fillStyle = '#ffffff';
      if (e.type === 'scout' || e.type === 'swarm' || e.type === 'ranger') poly(ctx, 0, 0, r * 0.9, e.type === 'ranger' ? 4 : 3, 0);
      else poly(ctx, 0, 0, r * 0.95, 6, 0);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    if (e.hp < e.maxHp) {
      const w = Math.max(20, e.r * 2.2);
      drawBar(e.x - w / 2, e.y - e.r - 12, w, 4, e.hp / e.maxHp, e.type === 'boss' ? '#ff3355' : '#ff8080');
    }
  }
}

function renderProjectiles() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of projectiles) {
    if (p.trail) {
      const len = 0.035;
      ctx.strokeStyle = p.team === 'ally' ? 'rgba(120,250,220,0.55)' : 'rgba(255,120,90,0.55)';
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(p.x - p.vx * len, p.y - p.vy * len);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, TAU);
    ctx.fill();
  }
  for (const b of beams) {
    const a = b.life / b.max;
    ctx.strokeStyle = b.color;
    ctx.globalAlpha = a;
    ctx.lineWidth = b.width * a;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
    ctx.globalAlpha = a * 0.35;
    ctx.lineWidth = b.width * 2.5 * a;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  for (const t of texts) {
    const a = clamp(t.life / t.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = t.color;
    ctx.font = '700 13px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(t.text, t.x, t.y);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'left';
}

function renderParticles() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * a, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function renderRings() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const r of rings) {
    const k = 1 - r.life / r.max;
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.8;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.max * k, 0, TAU);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function renderGhost(t) {
  if (game.over) return;
  if (game.buildType && mouse.tx >= 0 && inBounds(mouse.tx, mouse.ty)) {
    if (paint.active && drag.down) {
      const bx = mouse.tx * TILE, by = mouse.ty * TILE;
      ctx.strokeStyle = paint.broke ? 'rgba(255,190,90,0.7)' : 'rgba(90,255,225,0.6)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx + 1.5, by + 1.5, TILE - 3, TILE - 3);
      return;
    }
    const type = game.buildType;
    const err = canBuildAt(type, mouse.tx, mouse.ty);
    const ok = !err && canAfford(BUILD_DEFS[type].cost);
    const x = mouse.tx * TILE, y = mouse.ty * TILE;
    ctx.save();
    ctx.fillStyle = ok ? 'rgba(70,240,200,0.16)' : 'rgba(255,70,90,0.18)';
    ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
    ctx.strokeStyle = ok ? 'rgba(90,255,225,0.85)' : 'rgba(255,90,110,0.9)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3);
    ctx.globalAlpha = 0.6;
    drawStructure(ctx, type, x + TILE / 2, y + TILE / 2, TILE, {
      angle: -Math.PI / 2, level: 1, t, oreType: terrain[idx(mouse.tx, mouse.ty)]
    });
    ctx.globalAlpha = 1;
    ctx.restore();
    if (!ok && err) drawOverlayText(err, x + TILE / 2, y - 8);
  } else if (!game.buildType && mouse.tx >= 0 && inBounds(mouse.tx, mouse.ty)) {
    ctx.fillStyle = 'rgba(120,200,255,0.05)';
    ctx.fillRect(mouse.tx * TILE, mouse.ty * TILE, TILE, TILE);
    ctx.strokeStyle = 'rgba(120,200,255,0.14)';
    ctx.strokeRect(mouse.tx * TILE + 0.5, mouse.ty * TILE + 0.5, TILE - 1, TILE - 1);
  }
}

function drawOverlayText(text, x, y) {
  ctx.font = '600 11px ui-monospace, Menlo, monospace';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = 'rgba(10,4,8,0.85)';
  rr(ctx, x - w / 2, y - 18, w, 17, 4);
  ctx.fill();
  ctx.fillStyle = '#ffb3bb';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y - 6);
  ctx.textAlign = 'left';
}

function renderVignette() {
  if (ambientVignette) {
    ctx.fillStyle = ambientVignette;
    ctx.fillRect(0, 0, view.w, view.h);
  }
  const h = core.hp / core.maxHp;
  if (h > 0.4) return;
  const g = ctx.createRadialGradient(view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.3, view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.72);
  g.addColorStop(0, 'rgba(255,30,50,0)');
  g.addColorStop(1, `rgba(255,30,50,${(0.4 - h) * 0.8})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
}

/* ============================================================
   UI
   ============================================================ */
let toastTimer = null;
let lastMenuSync = 0;
function toast(msg) {
  ui.toast.textContent = msg;
  ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 2100);
}

function buildToolbar() {
  ui.builder.innerHTML = '';
  TYPES.forEach((type, i) => {
    const d = BUILD_DEFS[type];
    const btn = document.createElement('button');
    btn.className = 'build';
    btn.dataset.type = type;
    btn.title = d.name + (d.cost.crystal ? ` — ${d.cost.iron} Eisen, ${d.cost.crystal} Kristalle` : ` — ${d.cost.iron} Eisen`);
    const cost = `<span class="cost"><i>${d.cost.iron}</i>${d.cost.crystal ? `<i class="c">${d.cost.crystal}</i>` : ''}</span>`;
    btn.innerHTML = `<span class="key">${i + 1}</span><canvas width="64" height="64"></canvas><span class="nm">${d.name}</span>${cost}`;
    btn.addEventListener('click', () => pickType(type, true));
    ui.builder.appendChild(btn);
    const c = btn.querySelector('canvas');
    const g = c.getContext('2d');
    drawStructure(g, type, 32, 33, 56, { level: 1, t: 0.5, angle: -Math.PI / 2, oreType: IRON });
  });
}

/* wheel hotbar: step through the building types like a Minecraft hotbar */
function cycleBuild(dir) {
  if (game.over) return;
  const n = TYPES.length;
  const i = TYPES.indexOf(game.buildType);
  const next = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
  pickType(TYPES[next]);
}

function pickType(type, fromClick) {
  initAudio();
  if (game.over) return;
  paint.active = false;
  paint.broke = false;
  wheelAcc = 0;
  if (game.buildType === type) game.buildType = null;
  else {
    game.buildType = type;
    game.selected = null;
    hideMenu();
  }
  if (game.buildType) SFX.pick();
  if (fromClick) canvas.focus();
  updateCursor();
}

function updateBuilderButtons() {
  for (const btn of ui.builder.children) {
    const type = btn.dataset.type;
    btn.classList.toggle('picked', game.buildType === type);
    btn.classList.toggle('poor', !canAfford(BUILD_DEFS[type].cost));
  }
}

function showMenu(b) {
  game.selected = b;
  ui.bmName.textContent = b.type === 'core' ? 'CORE' : BUILD_DEFS[b.type].name;
  ui.bmenu.classList.remove('hidden');
  updateMenu();
}

function hideMenu() {
  ui.bmenu.classList.add('hidden');
}

function updateMenu() {
  const b = game.selected;
  if (!b || b.dead) { hideMenu(); return; }
  if (b.type === 'core') {
    ui.bmenu.classList.add('hidden');
    return;
  }
  const d = BUILD_DEFS[b.type];
  ui.bmLvl.textContent = 'STUFE ' + b.level + '/' + MAX_LEVEL;
  const lines = [`<em>HP</em> ${Math.ceil(b.hp)}/${Math.ceil(b.maxHp)}`];
  if (b.type === 'turret' || b.type === 'heavy') {
    lines.push(`<em>DMG</em> ${BUILD_STATS.dmg(b).toFixed(0)} · <em>TAKT</em> ${BUILD_STATS.cd(b).toFixed(2)}s`);
    lines.push(`<em>REICHWEITE</em> ${(BUILD_STATS.range(b) / TILE).toFixed(1)} Felder`);
  } else if (b.type === 'miner') {
    lines.push(`<em>ABBAU</em> ${BUILD_STATS.interval(b).toFixed(2)}s / +1`);
    lines.push(b.oreType === CRYSTAL ? '<em>FÖRDERT</em> Energie-Kristalle' : '<em>FÖRDERT</em> Eisen');
  } else if (b.type === 'pylon') {
    lines.push(`<em>RADIUS</em> ${(BUILD_STATS.radius(b) / TILE).toFixed(1)} Felder`);
    lines.push('<em>+25%</em> Feuerrate / Abbau');
  } else if (b.type === 'repair') {
    lines.push(`<em>RADIUS</em> ${(BUILD_STATS.radius(b) / TILE).toFixed(1)} Felder`);
    lines.push('<em>REPARATUR</em> gegen Eisen');
  } else if (b.type === 'wall') {
    lines.push('<em>BLOCKIERT</em> Gegnerpfade');
  }
  if (b.powered) lines.push('<em style="color:#ffd166">⚡ MIT ENERGIE VERSORGT</em>');
  ui.bmStats.innerHTML = lines.join('<br>');

  const c = upgradeCost(b);
  if (!c) {
    ui.bmUpgrade.textContent = 'Maximale Stufe';
    ui.bmUpgrade.disabled = true;
  } else {
    const parts = [];
    if (c.iron) parts.push(c.iron + ' E');
    if (c.crystal) parts.push(c.crystal + ' K');
    ui.bmUpgrade.textContent = `Upgrade auf Stufe ${b.level + 1} — ${parts.join(' · ')}`;
    ui.bmUpgrade.disabled = !canAfford(c);
  }
  const ri = Math.floor(b.investedIron * 0.7);
  const rc = Math.floor(b.investedCrystal * 0.7);
  ui.bmSell.textContent = `Abreißen +${ri}${rc ? ' / +' + rc : ''}`;

  const sx = (b.x + b.w / 2 - cam.x) * cam.zoom + view.w / 2;
  const sy = (b.y - cam.y) * cam.zoom + view.h / 2;
  const mw = 214, mh = ui.bmenu.offsetHeight || 190;
  let left = clamp(sx - mw / 2, 10, view.w - mw - 10);
  let top = sy - mh - 16;
  if (top < 84) top = sy + b.h * cam.zoom + 16;
  top = clamp(top, 84, view.h - mh - 120);
  ui.bmenu.style.left = left + 'px';
  ui.bmenu.style.top = top + 'px';
}

function updateHUD() {
  ui.iron.textContent = Math.floor(game.iron);
  ui.crystal.textContent = Math.floor(game.crystal);
  ui.wave.textContent = game.wave;
  const frac = clamp(core.hp / core.maxHp, 0, 1);
  ui.corefill.style.width = (frac * 100).toFixed(1) + '%';
  ui.corefill.style.background = frac < 0.35
    ? 'linear-gradient(90deg,#ff2d44,#ff8a5c)'
    : 'linear-gradient(90deg,#2ce6c2,#6ff8dd)';
  ui.coretext.textContent = Math.ceil(frac * 100) + '%';

  if (game.phase === 'build') {
    ui.phaselabel.textContent = 'BAUPHASE';
    ui.phaselabel.style.color = '#3ff2d0';
    ui.timer.textContent = Math.ceil(game.timer) + 's';
    ui.enemycount.textContent = 'Nächste Welle: ' + waveComposition(game.wave).length + ' Gegner';
    ui.startwave.disabled = false;
    const bi = Math.floor(4 + game.timer * 1.1);
    ui.bonus.textContent = '+' + bi;
  } else {
    ui.phaselabel.textContent = 'ANGRIFF';
    ui.phaselabel.style.color = '#ff6a78';
    ui.timer.textContent = (waveState.queue.length + enemies.length);
    ui.enemycount.textContent = 'Gegner übrig';
    ui.startwave.disabled = true;
    ui.bonus.textContent = '';
  }

  const boss = enemies.find(e => e.boss && !e.dead);
  if (boss) {
    ui.bossbar.classList.remove('hidden');
    ui.bossfill.style.width = (clamp(boss.hp / boss.maxHp, 0, 1) * 100).toFixed(1) + '%';
    ui.bossname.textContent = 'BRECHER-BOSS · WELLE ' + game.wave;
  } else {
    ui.bossbar.classList.add('hidden');
  }

  updateBuilderButtons();
  if (game.selected) {
    const now = performance.now();
    if (now - lastMenuSync > 90) { lastMenuSync = now; updateMenu(); }
  } else if (!ui.bmenu.classList.contains('hidden')) hideMenu();
}

function gameOver() {
  if (game.over) return;
  game.over = true;
  game.buildType = null;
  game.selected = null;
  hideMenu();
  ui.overWaves.textContent = game.wave - 1;
  ui.over.classList.remove('hidden');
  updateCursor();
  shake = 18;
  SFX.boom();
  spawnParticles(core.cx, core.cy, 80, '#ff6070', 300);
}

/* ---------------- reset ---------------- */
function resetGame() {
  game = defaultGame();
  buildings = [];
  enemies = [];
  projectiles = [];
  particles = [];
  texts = [];
  beams = [];
  rings = [];
  waveState = { queue: [], timer: 0, gates: [] };
  occ = new Array(MAP_W * MAP_H).fill(null);
  flow = new Float32Array(MAP_W * MAP_H).fill(Infinity);
  shake = 0;
  drag.down = false; drag.moved = false; drag.painted = false; drag.ctrl = false;
  paint.active = false; paint.broke = false;
  resetWheel();
  ui.over.classList.add('hidden');
  ui.bossbar.classList.add('hidden');
  hideMenu();
  generateWorld();
  createCore();
  computeFlow();
  computePower();
  cam.x = core.cx;
  cam.y = core.cy;
  cam.zoom = 1;
  clampCamera();
  updateCursor();
  updateHUD();
}

/* ============================================================
   INPUT
   ============================================================ */
function handleCanvasClick(clientX, clientY) {
  if (game.over) return;
  const w = screenToWorld(clientX, clientY);
  let hit = null;
  for (const b of buildings) {
    if (b.dead) continue;
    if (w.x >= b.x && w.x <= b.x + b.w && w.y >= b.y && w.y <= b.y + b.h) hit = b;
  }
  if (hit) showMenu(hit);
  else { game.selected = null; hideMenu(); }
}

/* true when the pointer is over a HUD bar that lets clicks pass through */
function overHUD(x, y) {
  for (const id of ['topbar', 'bottombar']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  if (!ui.bmenu.classList.contains('hidden')) {
    const r = ui.bmenu.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  return false;
}

/* true when a tile center sits behind a HUD bar or outside the visible area */
function tileUnderHUD(tx, ty) {
  const px = (tx + 0.5) * TILE;
  const py = (ty + 0.5) * TILE;
  const sx = (px - cam.x) * cam.zoom + view.w / 2;
  const sy = (py - cam.y) * cam.zoom + view.h / 2;
  if (sx < 8 || sy < 8 || sx > view.w - 8 || sy > view.h - 8) return true;
  return overHUD(sx, sy);
}

function cancelBuild() {
  game.buildType = null;
  game.selected = null;
  paint.active = false;
  hideMenu();
  updateCursor();
}

function updateCursor() {
  if (game.over) { canvas.style.cursor = 'default'; return; }
  if (game.buildType) { canvas.style.cursor = 'crosshair'; return; }
  if (drag.down && drag.moved) { canvas.style.cursor = 'grabbing'; return; }
  canvas.style.cursor = 'grab';
}

canvas.addEventListener('pointerdown', e => {
  initAudio();
  if (game.over) return;
  drag.down = true;
  drag.moved = false;
  drag.painted = false;
  drag.button = e.button;
  drag.ctrl = e.ctrlKey && e.button === 0;
  drag.sx = e.clientX; drag.sy = e.clientY;
  drag.lx = e.clientX; drag.ly = e.clientY;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  if (e.button === 1) e.preventDefault();
  if (e.button === 0 && !drag.ctrl && game.buildType && !overHUD(e.clientX, e.clientY)) {
    const w = screenToWorld(e.clientX, e.clientY);
    const tx = Math.floor(w.x / TILE), ty = Math.floor(w.y / TILE);
    paint.active = true;
    paint.tx = tx; paint.ty = ty;
    paint.broke = false;
    drag.painted = true;
    if (!tileUnderHUD(tx, ty) && tryPlace(tx, ty) === 'poor') paint.broke = true;
    updateCursor();
  }
});

canvas.addEventListener('contextmenu', e => e.preventDefault());

window.addEventListener('pointermove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  const w = screenToWorld(e.clientX, e.clientY);
  mouse.wx = w.x; mouse.wy = w.y;
  mouse.tx = Math.floor(w.x / TILE);
  mouse.ty = Math.floor(w.y / TILE);

  if (paint.active && drag.down) {
    if (!game.buildType) paint.active = false;
    else if (overHUD(e.clientX, e.clientY)) {
      paint.tx = mouse.tx; paint.ty = mouse.ty;
    } else if (mouse.tx !== paint.tx || mouse.ty !== paint.ty) {
      paintLine(paint.tx, paint.ty, mouse.tx, mouse.ty);
      paint.tx = mouse.tx; paint.ty = mouse.ty;
    }
  }

  if (drag.down) {
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) {
      drag.moved = true;
      updateCursor();
    }
    if (drag.moved && !drag.painted) {
      cam.x -= (e.clientX - drag.lx) / cam.zoom;
      cam.y -= (e.clientY - drag.ly) / cam.zoom;
      clampCamera();
      drag.lx = e.clientX; drag.ly = e.clientY;
    }
  }
  if (game.selected) updateMenu();
});

window.addEventListener('pointerup', e => {
  if (!drag.down) return;
  const wasCtrl = drag.ctrl;
  const wasPaint = drag.painted;
  drag.down = false;
  drag.ctrl = false;
  drag.painted = false;
  paint.active = false;
  updateCursor();
  if (wasPaint) return;
  if (drag.moved) return;
  if (e.button === 2 || wasCtrl) { cancelBuild(); return; }
  if (e.button !== 0) return;
  if (document.elementFromPoint(e.clientX, e.clientY) !== canvas) return;
  handleCanvasClick(e.clientX, e.clientY);
});

window.addEventListener('pointercancel', () => {
  drag.down = false;
  drag.moved = false;
  drag.ctrl = false;
  drag.painted = false;
  paint.active = false;
  updateCursor();
});

/* one mouse notch or a short trackpad swipe = one building slot */
const WHEEL = { notch: 60, trackpadStep: 120, stepGap: 90, gestureGap: 300, maxTrackpadSteps: 2 };
let wheelAcc = 0, wheelAt = 0, wheelStepAt = 0, wheelSteps = 0;
function resetWheel() { wheelAcc = 0; wheelAt = 0; wheelStepAt = 0; wheelSteps = 0; }

function wheelHotbar(e) {
  const now = performance.now();
  if (now - wheelAt > WHEEL.gestureGap) { wheelAcc = 0; wheelSteps = 0; }
  wheelAt = now;
  const dir = e.deltaY > 0 ? 1 : -1;
  if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= WHEEL.notch) {
    wheelAcc = 0;
    wheelStepAt = now;
    wheelSteps = WHEEL.maxTrackpadSteps;
    cycleBuild(dir);
    return;
  }
  if (wheelSteps >= WHEEL.maxTrackpadSteps) return;
  if (now - wheelStepAt < WHEEL.stepGap) return;
  if (wheelAcc !== 0 && Math.sign(e.deltaY) !== Math.sign(wheelAcc)) wheelAcc = 0;
  wheelAcc += e.deltaY;
  if (Math.abs(wheelAcc) < WHEEL.trackpadStep) return;
  wheelAcc = 0;
  wheelStepAt = now;
  wheelSteps++;
  cycleBuild(dir);
}

window.addEventListener('wheel', e => {
  if (game.over) return;
  e.preventDefault();
  if (!ui.bmenu.classList.contains('hidden')) {
    const r = ui.bmenu.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
  }
  if (e.ctrlKey || e.metaKey) {
    const before = screenToWorld(e.clientX, e.clientY);
    const factor = Math.exp(-e.deltaY * 0.0011);
    cam.zoom = clamp(cam.zoom * factor, 0.55, 1.9);
    const after = screenToWorld(e.clientX, e.clientY);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    clampCamera();
    if (game.selected) updateMenu();
    return;
  }
  wheelHotbar(e);
}, { passive: false });

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'enter'].includes(k)) e.preventDefault();
  if (k === 'enter' || k === ' ') {
    if (game.over) { if (k === 'enter') resetGame(); return; }
    if (game.phase === 'build') { startWave(true); initAudio(); }
    return;
  }
  keys.add(k === ' ' ? ' ' : k);
  initAudio();

  if (k === 'escape') {
    game.buildType = null;
    game.selected = null;
    paint.active = false;
    hideMenu();
    return;
  }
  const n = parseInt(k, 10);
  if (n >= 1 && n <= 6) {
    pickType(TYPES[n - 1]);
    return;
  }
  if (k === 'shift') keys.add('shift');
});

window.addEventListener('keyup', e => {
  keys.delete(e.key.toLowerCase() === ' ' ? ' ' : e.key.toLowerCase());
});

ui.startwave.addEventListener('click', () => { if (game.phase === 'build') startWave(true); initAudio(); ui.startwave.blur(); });
ui.mute.addEventListener('click', () => {
  muted = !muted;
  initAudio();
  if (master) master.gain.value = muted ? 0 : 0.5;
  ui.mute.classList.toggle('off', muted);
  ui.mute.textContent = muted ? 'MUTED' : 'SFX';
  ui.mute.blur();
});
ui.bmUpgrade.addEventListener('click', () => { if (game.selected) tryUpgrade(game.selected); ui.bmUpgrade.blur(); });
ui.bmSell.addEventListener('click', () => { if (game.selected) sellBuilding(game.selected); ui.bmSell.blur(); });
ui.restart.addEventListener('click', () => { initAudio(); resetGame(); });

window.addEventListener('resize', () => { resize(); if (game.selected) updateMenu(); });
window.addEventListener('blur', () => {
  keys.clear();
  drag.down = false;
  drag.moved = false;
  drag.ctrl = false;
  drag.painted = false;
  paint.active = false;
  updateCursor();
});

/* ============================================================
   LOOP
   ============================================================ */
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  timeNow = now / 1000;
  if (!game.over) update(dt);
  else {
    updateEffects(dt);
    updateHUD();
  }
  render();
  requestAnimationFrame(frame);
}

/* ============================================================
   BOOT
   ============================================================ */
resize();
buildToolbar();
resetGame();
requestAnimationFrame(frame);
