// All sounds are synthesised with Web Audio: no sound files.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sizzleGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = false;

export function initAudio(): void {
  if (ctx !== null) {
    void ctx.resume();
    return;
  }
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);

  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  // A looping sizzle whose volume follows how many eggs are over the fire.
  const sizzle = ctx.createBufferSource();
  sizzle.buffer = noiseBuffer;
  sizzle.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 3500;
  sizzleGain = ctx.createGain();
  sizzleGain.gain.value = 0;
  sizzle.connect(hp).connect(sizzleGain).connect(master);
  sizzle.start();
}

export function toggleMute(): boolean {
  muted = !muted;
  if (master !== null && ctx !== null) master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx.currentTime, 0.02);
  return muted;
}

export function setSizzle(level: number): void {
  if (ctx === null || sizzleGain === null) return;
  sizzleGain.gain.setTargetAtTime(Math.min(0.12, level * 0.025), ctx.currentTime, 0.1);
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number): void {
  if (ctx === null || master === null) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, freq: number, q = 1, delay = 0): void {
  if (ctx === null || master === null || noiseBuffer === null) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random());
  src.stop(t + dur + 0.02);
}

export const sfx = {
  clank(): void {
    for (const [f, v] of [[520, 0.18], [1310, 0.08], [2230, 0.05]] as const) tone(f, 0.35, 'sine', v);
    noise(0.05, 0.3, 2500, 2);
  },
  crack(): void {
    noise(0.04, 0.6, 1800, 3);
    noise(0.06, 0.4, 900, 2, 0.03);
  },
  splat(): void {
    noise(0.18, 0.5, 300, 1);
  },
  serve(combo: number): void {
    const base = 660 * Math.pow(1.0595, Math.min(combo, 12));
    tone(base, 0.25, 'triangle', 0.25);
    tone(base * 1.5, 0.35, 'triangle', 0.18, 0.08);
  },
  buzz(): void {
    tone(110, 0.5, 'sawtooth', 0.2);
    tone(116, 0.5, 'sawtooth', 0.2);
  },
  crash(): void {
    noise(0.5, 0.6, 1200, 0.7);
    for (const f of [430, 870, 1730]) tone(f, 0.6, 'sine', 0.07);
  },
  tick(): void {
    noise(0.02, 0.15, 4000, 4);
  },
  whistle(): void {
    tone(880, 0.9, 'sine', 0.15, 0, 900);
    tone(1108, 0.9, 'sine', 0.12, 0, 1130);
    noise(0.9, 0.08, 1500, 1);
  },
  lever(): void {
    tone(180, 0.15, 'square', 0.12, 0, 90);
    noise(0.12, 0.3, 700, 2, 0.05);
  },
};
