import { initAudio, setSizzle, sfx, toggleMute } from './audio';

// ---------- World layout (logical pixels, scaled to fit the window) ----------
const W = 1280;
const H = 720;
const BELT_Y = 400; // pans rest here
const BELT_X0 = 180;
const BELT_X1 = 1190;
const SPAWN_X = 220;
const HEAT_X0 = 380;
const HEAT_X1 = 1160;
const TORCHES = Array.from({ length: 10 }, (_, i) => 410 + i * 82);
const FLOOR_Y = 625;
const STACK = { x: 28, y: 300, w: 140, h: 140 };
const HATCH = { x: 870, y: 560, w: 290, h: 120 };
const BIN = { x: 1190, y: 520, w: 85, h: 160 };
const MUTE = { x: 1222, y: 688, w: 50, h: 26 };
const DISPENSERS = [300, 440, 580];
const DISP_Y = 238; // nozzle
const DISP_COOLDOWN = 0.3;
const CATCH = 44; // how far from a pan's centre a falling egg still lands in it
const ZONE_X0 = 1050;
const ZONE_X1 = 1172;
const BUTTON = { x: 1232, y: 258, r: 34 };
const PAN_GAP = 175;
const BASE_SPEED = 50;
const MAX_SPEED = 190;
const LEVEL_SECONDS = 25;

// ---------- Cooking rules (in hundreds of pixels travelled over the fire) ----------
const READY = 4.2;
const BURN = 9.2;
const MAX_EGGS = 3;
const MAX_STRIKES = 3;

type Phase = 'title' | 'play' | 'over';
type Doneness = 'empty' | 'raw' | 'ready' | 'burnt';

interface Pan {
  id: number;
  x: number;
  eggs: number[];
  bump: number;
}
interface Falling {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  eggs: number[];
  id: number;
}
interface Flyer {
  x0: number;
  y0: number;
  t: number;
  eggs: number;
  id: number;
}
interface FallingEgg {
  x: number;
  y: number;
  vy: number;
  rot: number;
}
interface Float {
  x: number;
  y: number;
  text: string;
  color: string;
  t: number;
  size: number;
}
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  kind: 'steam' | 'smoke' | 'spark' | 'shell';
}
interface Splat {
  x: number;
  y: number;
  t: number;
  r: number;
}

// ---------- Canvas ----------
const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');
const canvas = document.createElement('canvas');
canvas.setAttribute('aria-label', 'Modern Time Eggs, a factory game');
app.append(canvas);
const ctxOrNull = canvas.getContext('2d');
if (ctxOrNull === null) throw new Error('No 2D canvas');
const g: CanvasRenderingContext2D = ctxOrNull;

let scale = 1;
let offX = 0;
let offY = 0;
let dpr = 1;
function resize(): void {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = window.innerWidth;
  const ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  scale = Math.min(cw / W, ch / H);
  offX = (cw - W * scale) / 2;
  offY = (ch - H * scale) / 2;
}
window.addEventListener('resize', resize);
resize();

// ---------- State ----------
let phase: Phase = 'title';
let phaseTime = 0;
let clock = 0; // real time, for animation
let shift = 0; // seconds of play
let level = 0;
let speed = BASE_SPEED;
let patience = 100;
let strikes = 0;
let score = 0;
let dishes = 0;
let eggsServed = 0;
let combo = 0;
let firedReason = '';
let best = Number(localStorage.getItem('mte-best') ?? 0) || 0;
let newBest = false;
let pans: Pan[] = [];
let falling: Falling[] = [];
let flyers: Flyer[] = [];
let floats: Float[] = [];
let particles: Particle[] = [];
let splats: Splat[] = [];
let dropping: FallingEgg[] = [];
let dispCool = DISPENSERS.map(() => 0);
let buttonPress = 0;
let clawDrop = 0;
let pointer = { x: 0, y: 0 };
let beltOffset = 0;
let tickAcc = 0;
let gearAngle = 0;
let shake = 0;
let banner: { text: string; t: number } | null = null;
let nextId = 1;
let muted = false;
let feederKick = 0;

function resetGame(): void {
  shift = 0;
  level = 0;
  speed = BASE_SPEED;
  patience = 100;
  strikes = 0;
  score = 0;
  dishes = 0;
  eggsServed = 0;
  combo = 0;
  newBest = false;
  pans = [];
  falling = [];
  flyers = [];
  floats = [];
  particles = [];
  splats = [];
  dropping = [];
  banner = { text: 'CLOCK IN!', t: 0 };
  phase = 'play';
  phaseTime = 0;
  sfx.whistle();
}

// ---------- Rules ----------
function eggDoneness(c: number): Doneness {
  if (c < READY) return 'raw';
  if (c < BURN) return 'ready';
  return 'burnt';
}
function panDoneness(p: { eggs: number[] }): Doneness {
  if (p.eggs.length === 0) return 'empty';
  let raw = false;
  for (const c of p.eggs) {
    const d = eggDoneness(c);
    if (d === 'burnt') return 'burnt';
    if (d === 'raw') raw = true;
  }
  return raw ? 'raw' : 'ready';
}
const inHeat = (x: number): boolean => x >= HEAT_X0 && x <= HEAT_X1;
const inZone = (x: number): boolean => x >= ZONE_X0 && x <= ZONE_X1;
const inRect = (px: number, py: number, r: { x: number; y: number; w: number; h: number }): boolean =>
  px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
const dispenserRect = (x: number): { x: number; y: number; w: number; h: number } => ({
  x: x - 48,
  y: 90,
  w: 96,
  h: DISP_Y - 80,
});
const onButton = (x: number, y: number): boolean => Math.hypot(x - BUTTON.x, y - BUTTON.y) < BUTTON.r + 14;

function float(x: number, y: number, text: string, color = '#f3e6c8', size = 26): void {
  floats.push({ x, y, text, color, t: 0, size });
}

function strike(x: number, y: number, text: string): void {
  strikes++;
  combo = 0;
  shake = 0.45;
  sfx.buzz();
  float(x, y - 40, text, '#ff6a4a', 34);
  if (strikes >= MAX_STRIKES) fire('Three warnings. The factory has no use for you.');
}

function fire(reason: string): void {
  if (phase !== 'play') return;
  phase = 'over';
  phaseTime = 0;
  firedReason = reason;
  setSizzle(0);
  if (score > best) {
    best = score;
    newBest = true;
    localStorage.setItem('mte-best', String(best));
  }
  sfx.whistle();
}

// The feeder puts a new pan on the belt by itself, whenever there is room.
function feedPans(): void {
  const last = pans.reduce((m, p) => Math.min(m, p.x), Infinity);
  if (last >= SPAWN_X + PAN_GAP) {
    pans.push({ id: nextId++, x: SPAWN_X, eggs: [], bump: 1 });
    feederKick = 1;
    sfx.clank();
  }
}

function release(i: number): void {
  if (phase !== 'play') return;
  const x = DISPENSERS[i];
  if (x === undefined || (dispCool[i] ?? 0) > 0) return;
  dispCool[i] = DISP_COOLDOWN;
  dropping.push({ x, y: DISP_Y + 6, vy: 120, rot: 0 });
  sfx.tick();
}

function catchEgg(e: FallingEgg): void {
  const p = pans.find((q) => Math.abs(q.x - e.x) < CATCH);
  if (p !== undefined && p.eggs.length < MAX_EGGS) {
    p.eggs.push(0);
    p.bump = 1;
    sfx.crack();
    for (let i = 0; i < 5; i++) {
      particles.push({
        x: e.x,
        y: BELT_Y - 26,
        vx: (Math.random() - 0.5) * 160,
        vy: -120 - Math.random() * 120,
        life: 0,
        max: 0.7,
        kind: 'shell',
      });
    }
    return;
  }
  float(e.x, BELT_Y - 60, p !== undefined ? 'FULL!' : 'SPLAT', '#c9b99a', 22);
  splats.push({ x: e.x, y: FLOOR_Y + 12 + Math.random() * 60, t: 0, r: 14 + Math.random() * 6 });
  patience = Math.max(0, patience - 2);
  sfx.splat();
}

// The pick-up button: takes the pan that is in the pick-up zone at the end of the belt.
function pickUp(): void {
  if (phase !== 'play') return;
  buttonPress = 1;
  clawDrop = 1;
  const p = pans.find((q) => inZone(q.x));
  if (p === undefined) {
    float((ZONE_X0 + ZONE_X1) / 2, BELT_Y - 70, 'NOTHING THERE', '#c9b99a', 20);
    patience = Math.max(0, patience - 2);
    sfx.tick();
    return;
  }
  pans = pans.filter((q) => q !== p);
  const d = panDoneness(p);
  if (d === 'empty') {
    falling.push({ x: p.x, y: BELT_Y, vx: 200, vy: -300, rot: 0, vr: 6, eggs: [], id: p.id });
    float(p.x, BELT_Y - 60, 'EMPTY PAN', '#c9b99a', 20);
    sfx.clank();
    return;
  }
  if (d === 'ready') {
    combo++;
    const n = p.eggs.length;
    const pts = Math.round(10 * n * (n === MAX_EGGS ? 1.5 : 1) * (1 + (combo - 1) * 0.1));
    score += pts;
    dishes++;
    eggsServed += n;
    patience = Math.min(100, patience + 7 * n);
    flyers.push({ x0: p.x, y0: BELT_Y - 14, t: 0, eggs: n, id: p.id });
    float(p.x, BELT_Y - 70, `+${pts}${combo > 1 ? `  x${combo}` : ''}`, '#ffd35a', 30);
    sfx.serve(combo);
  } else {
    falling.push({ x: p.x, y: BELT_Y, vx: 200, vy: -380, rot: 0, vr: 7, eggs: p.eggs, id: p.id });
    strike(p.x, BELT_Y, d === 'raw' ? 'RAW! SENT BACK' : 'BURNT! SENT BACK');
  }
}

// ---------- Input ----------
function toWorld(e: PointerEvent): { x: number; y: number } {
  return { x: (e.clientX - offX) / scale, y: (e.clientY - offY) / scale };
}

canvas.addEventListener('pointerdown', (e) => {
  initAudio();
  const p = toWorld(e);
  pointer = p;
  if (inRect(p.x, p.y, MUTE)) {
    muted = toggleMute();
    return;
  }
  if (phase === 'title') {
    resetGame();
    return;
  }
  if (phase === 'over') {
    if (phaseTime > 1.2) resetGame();
    return;
  }
  if (onButton(p.x, p.y)) {
    pickUp();
    return;
  }
  DISPENSERS.forEach((x, i) => {
    if (inRect(p.x, p.y, dispenserRect(x))) release(i);
  });
});
canvas.addEventListener('pointermove', (e) => {
  pointer = toWorld(e);
});
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  initAudio();
  if (e.code === 'KeyM') {
    muted = toggleMute();
    return;
  }
  const disp = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
  const disp2 = ['KeyA', 'KeyS', 'KeyD'].indexOf(e.code);
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (phase === 'title' || (phase === 'over' && phaseTime > 1.2)) resetGame();
    else pickUp();
  } else if (disp >= 0) release(disp);
  else if (disp2 >= 0) release(disp2);
});

// ---------- Update ----------
function update(dt: number): void {
  clock += dt;
  phaseTime += dt;
  shake = Math.max(0, shake - dt);
  feederKick = Math.max(0, feederKick - dt * 4);
  buttonPress = Math.max(0, buttonPress - dt * 5);
  clawDrop = Math.max(0, clawDrop - dt * 3);
  for (let i = 0; i < dispCool.length; i++) dispCool[i] = Math.max(0, (dispCool[i] ?? 0) - dt);
  if (banner !== null) {
    banner.t += dt;
    if (banner.t > 1.8) banner = null;
  }

  let sizzling = 0;
  if (phase === 'play') {
    shift += dt;
    const lv = Math.floor(shift / LEVEL_SECONDS);
    if (lv > level) {
      level = lv;
      banner = { text: level % 3 === 0 ? 'FASTER! FASTER!' : 'SPEED UP!', t: 0 };
      sfx.lever();
      setTimeout(() => sfx.whistle(), 150);
    }
    const target = Math.min(MAX_SPEED, BASE_SPEED * Math.pow(1.12, level));
    speed += (target - speed) * Math.min(1, dt * 2);
    patience -= (1 + level * 0.3) * dt;
    if (patience <= 0) {
      patience = 0;
      fire('The foreman ran out of patience. Too slow!');
    }

    feedPans();
    for (const p of pans) {
      p.x += speed * dt;
      p.bump = Math.max(0, p.bump - dt * 3);
      if (inHeat(p.x)) {
        // Cooking follows the distance over the fire, so a faster belt does not change the recipe.
        for (let i = 0; i < p.eggs.length; i++) p.eggs[i] = (p.eggs[i] ?? 0) + (speed * dt) / 100;
        sizzling += p.eggs.length;
      }
      const d = panDoneness(p);
      if (d === 'ready' && Math.random() < dt * 6) {
        particles.push({ x: p.x + (Math.random() - 0.5) * 50, y: BELT_Y - 24, vx: 0, vy: -40, life: 0, max: 1.2, kind: 'steam' });
      } else if (d === 'burnt' && Math.random() < dt * 14) {
        particles.push({ x: p.x + (Math.random() - 0.5) * 40, y: BELT_Y - 24, vx: 10, vy: -50, life: 0, max: 1.8, kind: 'smoke' });
      }
    }
    // Pans not picked up tip off the end into the scrap bin.
    const kept: Pan[] = [];
    for (const p of pans) {
      if (p.x > BELT_X1 + 20) {
        falling.push({ x: p.x, y: BELT_Y, vx: speed * 0.8, vy: -60, rot: 0, vr: 5, eggs: p.eggs, id: p.id });
        if (p.eggs.length > 0) {
          sfx.crash();
          strike(BELT_X1 - 60, BELT_Y, 'WASTE!');
        }
      } else kept.push(p);
    }
    pans = kept;

    for (const e of dropping) {
      e.vy += 2000 * dt;
      e.y += e.vy * dt;
      e.rot += dt * 8;
    }
    const landed = dropping.filter((e) => e.y >= BELT_Y - 18);
    dropping = dropping.filter((e) => e.y < BELT_Y - 18);
    for (const e of landed) catchEgg(e);
  }
  setSizzle(phase === 'play' ? sizzling : 0);

  const beltSpeed = phase === 'play' ? speed : phase === 'title' ? 40 : 0;
  beltOffset += beltSpeed * dt;
  gearAngle += beltSpeed * dt * 0.006;
  tickAcc += beltSpeed * dt;
  if (tickAcc > 60) {
    tickAcc -= 60;
    if (phase === 'play') sfx.tick();
  }

  for (const f of falling) {
    f.vy += 1400 * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.rot += f.vr * dt;
    if (f.x > BIN.x + 20) f.vx *= 0.9;
  }
  falling = falling.filter((f) => f.y < H + 100);
  for (const f of flyers) f.t += dt * 1.6;
  flyers = flyers.filter((f) => f.t < 1);
  for (const f of floats) {
    f.t += dt;
    f.y -= 40 * dt;
  }
  floats = floats.filter((f) => f.t < 1.3);
  for (const s of splats) s.t += dt;
  splats = splats.filter((s) => s.t < 8);
  for (const p of particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'shell') p.vy += 700 * dt;
    if (p.kind === 'spark') p.vy -= 60 * dt;
  }
  particles = particles.filter((p) => p.life < p.max);
  if (Math.random() < dt * 10) {
    const tx = TORCHES[Math.floor(Math.random() * TORCHES.length)] ?? 500;
    particles.push({ x: tx + (Math.random() - 0.5) * 16, y: 455, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, life: 0, max: 0.9, kind: 'spark' });
  }
}

// ---------- Drawing helpers ----------
const INK = '#1b1612';
const PAPER = '#efe2c6';
const SEPIA = '#8a7458';

function roundRect(x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

function lerpColor(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((v, i) => Math.round(v + ((pb[i] ?? 0) - v) * Math.max(0, Math.min(1, t))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function eggColor(c: number): string {
  if (c < READY) return lerpColor('#fff1b8', '#f2c23a', c / READY);
  if (c < BURN) return lerpColor('#f2c23a', '#c98a2a', (c - READY) / (BURN - READY));
  return lerpColor('#6b4220', '#1e140c', Math.min(1, (c - BURN) / 2));
}

// Deterministic pseudo-random per pan and egg so curds do not jump around.
function rand(seed: number): number {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

function drawGear(cx: number, cy: number, r: number, teeth: number, angle: number, color: string): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = (i / (teeth * 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.86;
    g.arc(0, 0, rr, a0, a1);
  }
  g.closePath();
  g.fill();
  g.fillStyle = '#2e2620';
  g.beginPath();
  g.arc(0, 0, r * 0.22, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.beginPath();
    g.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.17, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawBackground(): void {
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#3a3128');
  grd.addColorStop(0.6, '#2b241e');
  grd.addColorStop(1, '#17120e');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);

  // Riveted wall panels.
  g.strokeStyle = 'rgba(239,226,198,0.06)';
  g.lineWidth = 2;
  for (let x = 0; x < W; x += 160) {
    g.beginPath();
    g.moveTo(x, 110);
    g.lineTo(x, FLOOR_Y);
    g.stroke();
  }
  g.fillStyle = 'rgba(239,226,198,0.08)';
  for (let x = 10; x < W; x += 40) {
    g.beginPath();
    g.arc(x, 118, 2.5, 0, Math.PI * 2);
    g.arc(x, 330, 2.5, 0, Math.PI * 2);
    g.fill();
  }

  // Big gears behind everything, turning with the belt.
  drawGear(170, 210, 120, 16, gearAngle, '#3f352b');
  drawGear(345, 150, 75, 11, -gearAngle * 1.6 + 0.1, '#463b30');
  drawGear(1020, 210, 140, 18, -gearAngle * 0.85, '#3f352b');
  drawGear(700, 120, 52, 9, gearAngle * 1.95, '#4a3f33');

  // Factory clock: shift time.
  const cx = 860;
  const cy = 182;
  g.fillStyle = '#d9c9a7';
  g.beginPath();
  g.arc(cx, cy, 62, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = INK;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.fillRect(cx + Math.cos(a) * 50 - 2, cy + Math.sin(a) * 50 - 2, 4, 4);
  }
  const minute = (shift / 60) * Math.PI * 2 - Math.PI / 2;
  const sec = shift * Math.PI * 2 - Math.PI / 2; // one turn per second: the factory clock is in a hurry
  g.lineCap = 'round';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(minute) * 44, cy + Math.sin(minute) * 44);
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = '#8b1e14';
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(sec) * 50, cy + Math.sin(sec) * 50);
  g.stroke();
  g.fillStyle = INK;
  g.beginPath();
  g.arc(cx, cy, 5, 0, Math.PI * 2);
  g.fill();
  g.font = 'bold 11px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('EGGS INC.', cx, cy + 26);

  // Sign.
  g.fillStyle = '#d9c9a7';
  roundRect(690, 258, 340, 34, 4);
  g.fill();
  g.fillStyle = INK;
  g.font = 'bold 17px Georgia, serif';
  g.fillText('SCRAMBLED EGGS — LINE No. 4', 860, 281);

  // Floor.
  g.fillStyle = '#120e0b';
  g.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
  g.strokeStyle = 'rgba(239,226,198,0.08)';
  g.lineWidth = 1;
  for (let x = -40; x < W + 40; x += 60) {
    g.beginPath();
    g.moveTo(x, FLOOR_Y);
    g.lineTo(x + (x - W / 2) * 0.3, H);
    g.stroke();
  }
}

function drawFlame(x: number, y: number, size: number, seed: number): void {
  const t = clock * 9 + seed;
  const h = size * (0.85 + 0.15 * Math.sin(t) + 0.08 * Math.sin(t * 2.7));
  const sway = Math.sin(t * 1.3) * 5;
  g.save();
  g.globalCompositeOperation = 'lighter';
  const glow = g.createRadialGradient(x, y - h * 0.4, 2, x, y - h * 0.4, h * 1.4);
  glow.addColorStop(0, 'rgba(255,140,40,0.35)');
  glow.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = glow;
  g.fillRect(x - h * 1.5, y - h * 2, h * 3, h * 3);
  const layers: [number, string][] = [
    [1, 'rgba(230,70,20,0.9)'],
    [0.72, 'rgba(255,150,30,0.9)'],
    [0.42, 'rgba(255,235,150,0.95)'],
  ];
  for (const [k, col] of layers) {
    const hh = h * k;
    const ww = size * 0.32 * k + 4;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x - ww, y);
    g.quadraticCurveTo(x - ww * 1.1, y - hh * 0.5, x + sway * k, y - hh);
    g.quadraticCurveTo(x + ww * 1.1, y - hh * 0.5, x + ww, y);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function drawTorches(): void {
  for (let i = 0; i < TORCHES.length; i++) {
    const x = TORCHES[i] ?? 0;
    // Post.
    g.fillStyle = '#2a221b';
    g.fillRect(x - 6, 470, 12, FLOOR_Y - 470);
    g.fillStyle = '#4a3e33';
    g.fillRect(x - 14, FLOOR_Y - 10, 28, 10);
    // Bowl.
    g.fillStyle = '#4a3e33';
    g.beginPath();
    g.moveTo(x - 22, 458);
    g.lineTo(x + 22, 458);
    g.lineTo(x + 12, 476);
    g.lineTo(x - 12, 476);
    g.closePath();
    g.fill();
    const roar = phase === 'play' ? 1 + level * 0.05 : 0.9;
    drawFlame(x, 460, 46 * roar, i * 1.7);
  }
}

function drawBelt(): void {
  const y = BELT_Y + 2;
  const h = 24;
  // Rollers.
  for (const rx of [BELT_X0, BELT_X1]) {
    g.fillStyle = '#5b4d3f';
    g.beginPath();
    g.arc(rx, y + h / 2, h / 2 + 4, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.translate(rx, y + h / 2);
    g.rotate(beltOffset / 16);
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-12, 0);
    g.lineTo(12, 0);
    g.moveTo(0, -12);
    g.lineTo(0, 12);
    g.stroke();
    g.restore();
  }
  // Grate: rails with moving bars, so the fire shows through.
  g.fillStyle = '#6d5c4a';
  g.fillRect(BELT_X0, y, BELT_X1 - BELT_X0, 4);
  g.fillRect(BELT_X0, y + h - 4, BELT_X1 - BELT_X0, 4);
  g.fillStyle = '#4e4134';
  const step = 18;
  const off = beltOffset % step;
  for (let x = BELT_X0 + off; x < BELT_X1; x += step) {
    g.fillRect(x, y + 3, 6, h - 6);
  }
  // Support frame.
  g.fillStyle = '#2f271f';
  g.fillRect(BELT_X0 - 6, y + h + 2, BELT_X1 - BELT_X0 + 12, 6);
  for (const lx of [BELT_X0 + 10, 300, BELT_X1 - 10]) g.fillRect(lx - 5, y + h + 2, 10, FLOOR_Y - y - h);
}

function drawPan(x: number, y: number, eggs: number[], id: number, rot = 0, bump = 0): void {
  g.save();
  g.translate(x, y - bump * 8);
  g.rotate(rot);
  // Handle (trailing to the left).
  g.fillStyle = '#1e1915';
  g.save();
  g.translate(-46, -14);
  g.rotate(-0.12);
  roundRect(-58, -5, 60, 10, 5);
  g.fill();
  g.fillStyle = '#6b4a2e';
  roundRect(-58, -6, 30, 12, 6);
  g.fill();
  g.restore();
  // Body.
  g.fillStyle = '#2b2520';
  g.beginPath();
  g.ellipse(0, -6, 46, 16, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#4a423a';
  g.beginPath();
  g.ellipse(0, -14, 48, 17, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1d1915';
  g.beginPath();
  g.ellipse(0, -14, 42, 13, 0, 0, Math.PI * 2);
  g.fill();
  // Contents.
  g.save();
  g.beginPath();
  g.ellipse(0, -14, 41, 12.5, 0, 0, Math.PI * 2);
  g.clip();
  for (let e = 0; e < eggs.length; e++) {
    const c = eggs[e] ?? 0;
    const col = eggColor(c);
    const ex = (e - (eggs.length - 1) / 2) * 24;
    if (c < 0.7) {
      // Freshly cracked: white and a yolk.
      g.fillStyle = 'rgba(250,248,240,0.95)';
      g.beginPath();
      g.ellipse(ex, -14, 17, 8, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f4b623';
      g.beginPath();
      g.ellipse(ex + 2, -15, 6, 4, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      // Scrambling: curds.
      g.fillStyle = col;
      for (let k = 0; k < 7; k++) {
        const r1 = rand(id * 31 + e * 7 + k);
        const r2 = rand(id * 17 + e * 13 + k * 3);
        const wob = Math.sin(clock * 6 + k + e) * 0.8;
        g.beginPath();
        g.ellipse(ex + (r1 - 0.5) * 26 + wob, -14 + (r2 - 0.5) * 12, 6 + r2 * 4, 4 + r1 * 2, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.restore();
  g.restore();
}

function drawCookBar(p: Pan): void {
  if (p.eggs.length === 0) return;
  const w = 78;
  const x = p.x - w / 2;
  const y = BELT_Y - 62;
  const maxV = BURN + 1.4;
  const sx = (v: number): number => x + (Math.min(v, maxV) / maxV) * w;
  g.fillStyle = 'rgba(20,15,10,0.8)';
  roundRect(x - 3, y - 3, w + 6, 14, 4);
  g.fill();
  g.fillStyle = '#8f8676';
  g.fillRect(x, y, sx(READY) - x, 8);
  g.fillStyle = '#e9b53a';
  g.fillRect(sx(READY), y, sx(BURN) - sx(READY), 8);
  g.fillStyle = '#6e1c12';
  g.fillRect(sx(BURN), y, x + w - sx(BURN), 8);
  for (const c of p.eggs) {
    const mx = sx(c);
    g.fillStyle = PAPER;
    g.beginPath();
    g.moveTo(mx, y + 9);
    g.lineTo(mx - 5, y + 16);
    g.lineTo(mx + 5, y + 16);
    g.closePath();
    g.fill();
    g.fillRect(mx - 1, y - 2, 2, 11);
  }
  const d = panDoneness(p);
  if (d === 'ready') {
    const pulse = 0.5 + 0.5 * Math.sin(clock * 10);
    g.strokeStyle = `rgba(255,211,90,${0.4 + pulse * 0.5})`;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(p.x, BELT_Y - 14, 56 + pulse * 4, 24 + pulse * 2, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#ffd35a';
    g.font = 'bold 14px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('READY', p.x, y - 8);
  } else if (d === 'burnt') {
    g.fillStyle = '#ff6a4a';
    g.font = 'bold 14px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('BURNT', p.x, y - 8);
  }
}

function drawStack(): void {
  const cx = STACK.x + STACK.w / 2 + 10;
  g.fillStyle = '#2f271f';
  g.fillRect(STACK.x + 8, STACK.y + 102, STACK.w - 16, 8);
  g.fillRect(STACK.x + 20, STACK.y + 110, 8, FLOOR_Y - STACK.y - 110);
  g.fillRect(STACK.x + STACK.w - 28, STACK.y + 110, 8, FLOOR_Y - STACK.y - 110);
  for (let i = 0; i < 6; i++) {
    const y = STACK.y + 100 - i * 11;
    g.fillStyle = i % 2 === 0 ? '#3a332c' : '#4a423a';
    g.beginPath();
    g.ellipse(cx, y, 46, 11, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#1b1612';
    g.lineWidth = 2;
    g.stroke();
  }
  // Pusher arm that shoves each new pan onto the belt.
  const push = Math.sin(feederKick * Math.PI) * 30;
  g.fillStyle = '#5b4d3f';
  g.fillRect(STACK.x - 10 + push, STACK.y + 84, 60, 10);
  g.fillStyle = PAPER;
  g.font = 'bold 15px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('PANS', cx - 10, STACK.y + 2);
  g.font = '12px Georgia, serif';
  g.fillText('auto feed', cx - 10, STACK.y + 18);
}

function drawEgg(x: number, y: number, s = 1): void {
  g.fillStyle = '#f4ead6';
  g.beginPath();
  g.ellipse(x, y, 11 * s, 14 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.beginPath();
  g.ellipse(x - 4 * s, y - 5 * s, 3 * s, 4 * s, -0.4, 0, Math.PI * 2);
  g.fill();
}

function drawDispensers(): void {
  DISPENSERS.forEach((x, i) => {
    const cool = (dispCool[i] ?? 0) / DISP_COOLDOWN;
    const hover = phase === 'play' && inRect(pointer.x, pointer.y, dispenserRect(x));
    // Pipe from the ceiling.
    g.fillStyle = '#3a3129';
    g.fillRect(x - 9, 0, 18, 100);
    g.fillStyle = '#5b4d3f';
    g.fillRect(x - 13, 92, 26, 8);
    // Glass hopper full of eggs.
    g.save();
    g.beginPath();
    g.moveTo(x - 42, 100);
    g.lineTo(x + 42, 100);
    g.lineTo(x + 42, 170);
    g.lineTo(x + 14, 205);
    g.lineTo(x - 14, 205);
    g.lineTo(x - 42, 170);
    g.closePath();
    g.fillStyle = 'rgba(30,25,20,0.85)';
    g.fill();
    g.clip();
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const ex = x - 30 + c * 20 + (r % 2) * 10;
        const ey = 192 - r * 22 + Math.sin(clock * 3 + c + i) * cool * 3;
        drawEgg(ex, ey, 0.75);
      }
    }
    g.restore();
    g.strokeStyle = hover ? '#ffd35a' : '#8a7458';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x - 42, 100);
    g.lineTo(x - 42, 170);
    g.lineTo(x - 14, 205);
    g.lineTo(x + 14, 205);
    g.lineTo(x + 42, 170);
    g.lineTo(x + 42, 100);
    g.stroke();
    // Nozzle and flap.
    g.fillStyle = '#5b4d3f';
    g.fillRect(x - 14, 205, 28, DISP_Y - 205);
    g.save();
    g.translate(x - 14, DISP_Y);
    g.rotate(cool * 1.2);
    g.fillStyle = '#8b1e14';
    g.fillRect(0, -3, 28, 6);
    g.restore();
    // Number plate.
    g.fillStyle = hover ? '#ffd35a' : PAPER;
    g.beginPath();
    g.arc(x, 125, 15, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK;
    g.font = 'bold 18px Georgia, serif';
    g.textAlign = 'center';
    g.fillText(String(i + 1), x, 131);
    // Drop guide down to the belt.
    g.strokeStyle = hover ? 'rgba(255,211,90,0.5)' : 'rgba(239,226,198,0.12)';
    g.lineWidth = 2;
    g.setLineDash([4, 8]);
    g.beginPath();
    g.moveTo(x, DISP_Y + 8);
    g.lineTo(x, BELT_Y - 30);
    g.stroke();
    g.setLineDash([]);
  });
}

function drawZone(): void {
  // Hazard stripes on the belt where pans can be picked up.
  g.save();
  g.beginPath();
  g.rect(ZONE_X0, BELT_Y - 2, ZONE_X1 - ZONE_X0, 32);
  g.clip();
  g.fillStyle = '#e0b030';
  g.fillRect(ZONE_X0, BELT_Y - 2, ZONE_X1 - ZONE_X0, 32);
  g.fillStyle = INK;
  for (let x = ZONE_X0 - 40; x < ZONE_X1; x += 20) {
    g.beginPath();
    g.moveTo(x, BELT_Y + 30);
    g.lineTo(x + 10, BELT_Y + 30);
    g.lineTo(x + 40, BELT_Y - 2);
    g.lineTo(x + 30, BELT_Y - 2);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function drawClaw(): void {
  const cx = (ZONE_X0 + ZONE_X1) / 2;
  const drop = Math.sin(clawDrop * Math.PI) * 70;
  g.fillStyle = '#3a3129';
  g.fillRect(cx - 6, 0, 12, 240 + drop);
  g.fillStyle = '#5b4d3f';
  g.fillRect(cx - 34, 240 + drop, 68, 10);
  g.strokeStyle = '#5b4d3f';
  g.lineWidth = 6;
  g.lineCap = 'round';
  const open = 10 + clawDrop * 10;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(cx + s * 30, 250 + drop);
    g.lineTo(cx + s * (30 + open), 275 + drop);
    g.lineTo(cx + s * 22, 296 + drop);
    g.stroke();
  }
  g.lineCap = 'butt';
  // Sign on the claw's pipe.
  const has = pans.some((p) => inZone(p.x) && p.eggs.length > 0);
  g.fillStyle = '#2a221b';
  roundRect(cx - 52, 150, 104, 26, 4);
  g.fill();
  g.fillStyle = has && Math.sin(clock * 12) > 0 ? '#ffd35a' : PAPER;
  g.font = 'bold 13px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('PICK-UP ZONE', cx, 168);
}

function drawButton(): void {
  const { x, y, r } = BUTTON;
  const hover = phase === 'play' && onButton(pointer.x, pointer.y);
  const ready = pans.some((p) => inZone(p.x) && panDoneness(p) === 'ready');
  // Housing.
  g.fillStyle = '#2a221b';
  roundRect(x - r - 12, y - r - 12, (r + 12) * 2, (r + 12) * 2 + 40, 8);
  g.fill();
  g.fillStyle = '#4a3e33';
  g.beginPath();
  g.arc(x, y + 6, r + 4, 0, Math.PI * 2);
  g.fill();
  // Mushroom button.
  const press = buttonPress * 6;
  if (ready) {
    const pulse = 0.5 + 0.5 * Math.sin(clock * 10);
    g.fillStyle = `rgba(255,211,90,${0.25 + pulse * 0.35})`;
    g.beginPath();
    g.arc(x, y + press, r + 10, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#5e140c';
  g.beginPath();
  g.arc(x, y + 6, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = hover ? '#d33a24' : '#b22a18';
  g.beginPath();
  g.arc(x, y + press, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.beginPath();
  g.ellipse(x - 10, y - 12 + press, 12, 7, -0.5, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = PAPER;
  g.font = 'bold 13px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('PICK UP', x, y + r + 26);
  g.font = '11px Georgia, serif';
  g.fillStyle = SEPIA;
  g.fillText('Space / Enter', x, y + r + 40);
}

function drawPlaque(): void {
  const x = 30;
  const y = 540;
  const w = 300;
  const h = 130;
  g.fillStyle = '#b8a27c';
  roundRect(x, y, w, h, 6);
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  roundRect(x + 6, y + 6, w - 12, h - 12, 4);
  g.stroke();
  g.fillStyle = INK;
  for (const [cx, cy] of [[x + 14, y + 14], [x + w - 14, y + 14], [x + 14, y + h - 14], [x + w - 14, y + h - 14]] as const) {
    g.beginPath();
    g.arc(cx, cy, 3, 0, Math.PI * 2);
    g.fill();
  }
  g.textAlign = 'center';
  g.font = 'bold 15px Georgia, serif';
  g.fillText('WORKER INSTRUCTIONS', x + w / 2, y + 34);
  g.font = '14px Georgia, serif';
  g.fillText('Click a dispenser (1 2 3): drop an egg', x + w / 2, y + 60);
  g.fillText('Up to 3 eggs in every pan', x + w / 2, y + 80);
  g.fillText('Red button (Space): pick up the pan', x + w / 2, y + 100);
  g.fillText('in the striped zone when it is golden', x + w / 2, y + 118);
}

function drawHatch(): void {
  const { x, y, w, h } = HATCH;
  g.fillStyle = '#2a221b';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#0c0907';
  g.fillRect(x + 12, y + 12, w - 24, h - 40);
  g.fillStyle = PAPER;
  g.font = 'bold 16px Georgia, serif';
  g.textAlign = 'center';
  g.fillText(`SERVING HATCH — ${dishes} served`, x + w / 2, y + h - 10);

  const bx = BIN.x;
  g.fillStyle = '#3a3128';
  g.beginPath();
  g.moveTo(bx, BIN.y);
  g.lineTo(bx + BIN.w, BIN.y);
  g.lineTo(bx + BIN.w - 8, BIN.y + BIN.h);
  g.lineTo(bx + 8, BIN.y + BIN.h);
  g.closePath();
  g.fill();
  g.fillStyle = PAPER;
  g.font = 'bold 13px Georgia, serif';
  g.fillText('SCRAP', bx + BIN.w / 2, BIN.y + 40);
}

function drawPlate(x: number, y: number, eggs: number, id: number): void {
  g.fillStyle = '#f2ece0';
  g.beginPath();
  g.ellipse(x, y, 42, 14, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#b9ab92';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = '#f2c23a';
  for (let k = 0; k < eggs * 4; k++) {
    g.beginPath();
    g.ellipse(x + (rand(id + k) - 0.5) * 40, y - 3 + (rand(id * 3 + k) - 0.5) * 8, 7, 4, 0, 0, Math.PI * 2);
    g.fill();
  }
}

function drawGauge(): void {
  const cx = 640;
  const cy = 690;
  g.fillStyle = '#2a221b';
  g.beginPath();
  g.arc(cx, cy, 62, Math.PI, 0);
  g.fill();
  g.fillStyle = '#d9c9a7';
  g.beginPath();
  g.arc(cx, cy, 54, Math.PI, 0);
  g.fill();
  g.strokeStyle = '#8b1e14';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(cx, cy, 46, Math.PI * 1.75, Math.PI * 2);
  g.stroke();
  const frac = Math.min(1, (speed - 40) / 210);
  const a = Math.PI + frac * Math.PI + Math.sin(clock * 30) * 0.02 * (1 + level);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 46);
  g.stroke();
  g.fillStyle = INK;
  g.font = 'bold 12px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('BELT SPEED', cx, cy - 16);
  g.fillStyle = PAPER;
  g.font = 'bold 14px Georgia, serif';
  g.fillText(`GEAR ${level + 1}`, cx, cy - 70);
}

function drawHud(): void {
  // Score.
  g.textAlign = 'left';
  g.fillStyle = PAPER;
  g.font = 'bold 30px Georgia, serif';
  g.fillText(String(score).padStart(5, '0'), 24, 66);
  g.font = '13px Georgia, serif';
  g.fillStyle = SEPIA;
  g.fillText(`BEST ${best}`, 26, 86);
  if (combo > 1) {
    g.fillStyle = '#ffd35a';
    g.font = 'bold 16px Georgia, serif';
    g.fillText(`COMBO x${combo}`, 130, 64);
  }

  // Patience.
  const bx = 400;
  const bw = 400;
  const by = 50;
  g.fillStyle = PAPER;
  g.font = 'bold 13px Georgia, serif';
  g.textAlign = 'center';
  g.fillText("FOREMAN'S PATIENCE", bx + bw / 2, by - 8);
  g.fillStyle = '#120e0b';
  roundRect(bx, by, bw, 18, 4);
  g.fill();
  const low = patience < 30;
  const flash = low && Math.sin(clock * 16) > 0;
  g.fillStyle = flash ? '#ff6a4a' : low ? '#b8402a' : '#d9c9a7';
  roundRect(bx + 2, by + 2, Math.max(0, (bw - 4) * (patience / 100)), 14, 3);
  g.fill();

  // Warnings.
  g.textAlign = 'right';
  g.fillStyle = PAPER;
  g.font = 'bold 13px Georgia, serif';
  g.fillText('WARNINGS', W - 24, 54);
  for (let i = 0; i < MAX_STRIKES; i++) {
    const x = W - 40 - i * 34;
    const on = i < strikes;
    g.fillStyle = on ? '#8b1e14' : 'rgba(239,226,198,0.15)';
    g.save();
    g.translate(x, 74);
    g.rotate(-0.15 + i * 0.1);
    g.fillRect(-12, -10, 24, 20);
    if (on) {
      g.fillStyle = PAPER;
      g.font = 'bold 14px Georgia, serif';
      g.textAlign = 'center';
      g.fillText('!', 0, 6);
    }
    g.restore();
  }

  // Mute.
  g.textAlign = 'center';
  g.fillStyle = 'rgba(239,226,198,0.5)';
  g.font = '12px Georgia, serif';
  g.fillText(muted ? 'SOUND OFF' : 'SOUND ON', MUTE.x + MUTE.w / 2 - 8, MUTE.y + 17);
}

function drawParticles(): void {
  for (const p of particles) {
    const k = p.life / p.max;
    if (p.kind === 'steam') {
      g.fillStyle = `rgba(240,235,225,${0.35 * (1 - k)})`;
      g.beginPath();
      g.arc(p.x + Math.sin(p.life * 5) * 6, p.y, 5 + k * 10, 0, Math.PI * 2);
      g.fill();
    } else if (p.kind === 'smoke') {
      g.fillStyle = `rgba(20,16,12,${0.6 * (1 - k)})`;
      g.beginPath();
      g.arc(p.x + Math.sin(p.life * 3) * 8, p.y, 7 + k * 18, 0, Math.PI * 2);
      g.fill();
    } else if (p.kind === 'spark') {
      g.fillStyle = `rgba(255,190,80,${1 - k})`;
      g.fillRect(p.x, p.y, 2, 2);
    } else {
      g.fillStyle = `rgba(244,234,214,${1 - k})`;
      g.fillRect(p.x, p.y, 5, 3);
    }
  }
}

// ---------- Film look ----------
const grain: HTMLCanvasElement[] = [];
for (let n = 0; n < 4; n++) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const cg = c.getContext('2d');
  if (cg !== null) {
    const img = cg.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = Math.random() < 0.5 ? 40 : 0;
    }
    cg.putImageData(img, 0, 0);
  }
  grain.push(c);
}

function drawFilm(): void {
  const gc = grain[Math.floor(clock * 24) % grain.length];
  if (gc !== undefined) {
    const pat = g.createPattern(gc, 'repeat');
    if (pat !== null) {
      g.save();
      g.globalAlpha = 0.35;
      g.translate(Math.random() * 256, Math.random() * 256);
      g.fillStyle = pat;
      g.fillRect(-256, -256, W + 512, H + 512);
      g.restore();
    }
  }
  // Scratches.
  if (Math.random() < 0.25) {
    g.strokeStyle = `rgba(239,226,198,${0.08 + Math.random() * 0.1})`;
    g.lineWidth = 1;
    const x = Math.random() * W;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (Math.random() - 0.5) * 20, H);
    g.stroke();
  }
  // Flicker and vignette.
  g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
  g.fillRect(0, 0, W, H);
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.65)');
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
}

function intertitle(lines: { text: string; font: string; color?: string; gap: number }[], alpha: number): void {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(8,6,4,0.94)';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = PAPER;
  g.lineWidth = 3;
  g.strokeRect(150, 70, W - 300, H - 140);
  g.lineWidth = 1;
  g.strokeRect(162, 82, W - 324, H - 164);
  for (const [cx, cy] of [[162, 82], [W - 162, 82], [162, H - 82], [W - 162, H - 82]] as const) {
    g.beginPath();
    g.arc(cx, cy, 10, 0, Math.PI * 2);
    g.stroke();
  }
  let y = 150;
  g.textAlign = 'center';
  for (const l of lines) {
    y += l.gap;
    g.fillStyle = l.color ?? PAPER;
    g.font = l.font;
    g.fillText(l.text, W / 2, y);
  }
  g.restore();
}

function draw(): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const sx = shake > 0 ? (Math.random() - 0.5) * 18 * shake : 0;
  const sy = shake > 0 ? (Math.random() - 0.5) * 18 * shake : 0;
  // Old projector: a gentle frame jitter.
  const jit = Math.random() < 0.08 ? (Math.random() - 0.5) * 3 : 0;
  g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (offX + sx * scale), dpr * (offY + (sy + jit) * scale));
  g.save();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.clip();

  drawBackground();
  drawTorches();
  drawBelt();
  drawZone();
  drawStack();
  drawPlaque();
  drawHatch();
  drawGauge();
  drawButton();

  for (const s of splats) {
    const a = Math.max(0, 1 - s.t / 8);
    g.fillStyle = `rgba(250,246,236,${0.8 * a})`;
    g.beginPath();
    g.ellipse(s.x, s.y, s.r * 1.6, s.r * 0.6, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = `rgba(244,182,35,${a})`;
    g.beginPath();
    g.ellipse(s.x + 3, s.y - 1, s.r * 0.45, s.r * 0.3, 0, 0, Math.PI * 2);
    g.fill();
  }

  for (const p of pans) drawPan(p.x, BELT_Y, p.eggs, p.id, 0, p.bump);
  for (const p of pans) drawCookBar(p);
  for (const e of dropping) {
    g.save();
    g.translate(e.x, e.y);
    g.rotate(Math.sin(e.rot) * 0.4);
    drawEgg(0, 0, 0.9);
    g.restore();
  }
  drawClaw();
  drawDispensers();
  for (const f of falling) drawPan(f.x, f.y, f.eggs, f.id, f.rot);
  for (const f of flyers) {
    const tx = HATCH.x + HATCH.w / 2;
    const ty = HATCH.y + 50;
    const t = f.t;
    const e = t * t * (3 - 2 * t);
    const x = f.x0 + (tx - f.x0) * e;
    const y = f.y0 + (ty - f.y0) * e - Math.sin(t * Math.PI) * 120;
    g.globalAlpha = t > 0.85 ? (1 - t) / 0.15 : 1;
    drawPlate(x, y, f.eggs, f.id);
    g.globalAlpha = 1;
  }
  drawParticles();

  for (const f of floats) {
    g.globalAlpha = Math.max(0, 1 - f.t / 1.3);
    g.fillStyle = f.color;
    g.font = `bold ${f.size}px Georgia, serif`;
    g.textAlign = 'center';
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.strokeText(f.text, f.x, f.y);
    g.fillText(f.text, f.x, f.y);
    g.globalAlpha = 1;
  }

  drawHud();

  if (banner !== null && phase === 'play') {
    const t = banner.t;
    const a = t < 0.15 ? t / 0.15 : t > 1.4 ? Math.max(0, (1.8 - t) / 0.4) : 1;
    g.globalAlpha = a;
    g.fillStyle = 'rgba(8,6,4,0.9)';
    g.fillRect(360, 125, 560, 90);
    g.strokeStyle = PAPER;
    g.lineWidth = 2;
    g.strokeRect(370, 135, 540, 70);
    g.fillStyle = PAPER;
    g.font = 'bold 44px Georgia, serif';
    g.textAlign = 'center';
    g.fillText(banner.text, 640, 186);
    g.globalAlpha = 1;
  }

  // Canvas cursor.
  if (phase === 'play') {
    const hot = onButton(pointer.x, pointer.y) || DISPENSERS.some((x) => inRect(pointer.x, pointer.y, dispenserRect(x)));
    canvas.style.cursor = hot ? 'pointer' : 'default';
  } else canvas.style.cursor = 'pointer';

  if (phase === 'title') {
    intertitle(
      [
        { text: 'EGGS INC. PRESENTS', font: '18px Georgia, serif', color: SEPIA, gap: 20 },
        { text: 'MODERN TIME EGGS', font: 'bold 64px Georgia, serif', gap: 70 },
        { text: '— a tragedy in one shift —', font: 'italic 22px Georgia, serif', color: SEPIA, gap: 40 },
        { text: 'The factory makes scrambled eggs. The factory never stops.', font: '22px Georgia, serif', gap: 60 },
        { text: '1.  Empty pans roll in by themselves. The belt carries them over the fire.', font: '19px Georgia, serif', gap: 44 },
        { text: '2.  Click a dispenser (or press 1, 2, 3) to drop an egg. Aim for the pans: 3 eggs each.', font: '19px Georgia, serif', gap: 32 },
        { text: '3.  When a golden pan reaches the striped zone, hit the red PICK UP button (Space).', font: '19px Georgia, serif', gap: 32 },
        { text: 'Raw, burnt or wasted eggs earn a warning. Three warnings, or an', font: 'italic 18px Georgia, serif', color: SEPIA, gap: 44 },
        { text: 'impatient foreman, and you are fired. Every 25 seconds: faster.', font: 'italic 18px Georgia, serif', color: SEPIA, gap: 26 },
        { text: Math.sin(clock * 4) > -0.3 ? 'CLICK TO CLOCK IN' : '', font: 'bold 26px Georgia, serif', color: '#ffd35a', gap: 58 },
      ],
      1,
    );
  } else if (phase === 'over') {
    const m = Math.floor(shift / 60);
    const s = Math.floor(shift % 60);
    intertitle(
      [
        { text: "YOU'RE FIRED.", font: 'bold 72px Georgia, serif', gap: 90 },
        { text: firedReason, font: 'italic 22px Georgia, serif', color: SEPIA, gap: 50 },
        { text: `Score ${score}${newBest ? '   — a new record!' : `   (best ${best})`}`, font: 'bold 30px Georgia, serif', color: '#ffd35a', gap: 70 },
        { text: `${dishes} dishes · ${eggsServed} eggs scrambled · shift lasted ${m}:${String(s).padStart(2, '0')} · gear ${level + 1}`, font: '20px Georgia, serif', gap: 46 },
        { text: phaseTime > 1.2 && Math.sin(clock * 4) > -0.3 ? 'CLICK TO CLOCK IN AGAIN' : '', font: 'bold 26px Georgia, serif', color: '#ffd35a', gap: 90 },
      ],
      Math.min(1, phaseTime * 2),
    );
  }

  drawFilm();
  g.restore();
}

// ---------- Loop ----------
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For screenshots and testing.
Object.assign(window, {
  __mte: {
    start: resetGame,
    state: () => ({ phase, score, strikes, patience, speed, pans: pans.map((p) => ({ x: p.x, eggs: [...p.eggs] })) }),
    release,
    pickUp,
  },
});
