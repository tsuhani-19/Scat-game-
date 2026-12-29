import type { VehicleKind } from "./planner.ts";

/** Two notes per horn, plus how long it sounds. Bigger vehicles are lower. */
const HORNS: Record<VehicleKind, [number, number, number]> = {
  bus: [185, 233, 0.55],
  truck: [147, 220, 0.6],
  car: [392, 494, 0.28],
  taxi: [370, 466, 0.28],
  jeep: [330, 415, 0.3],
  tractor: [196, 247, 0.5],
  // A bell, not a horn.
  camel: [1175, 1568, 0.22],
  auto: [523, 587, 0.2],
  scooter: [659, 698, 0.16],
};

/** All sound is synthesised, so there are no audio files to load. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private roll: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;

  /** Browsers only allow audio after a tap or key press, so call this from one. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    const out = ctx.createGain();
    out.gain.value = this.muted ? 0 : 0.6;
    out.connect(ctx.destination);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Wheels on tarmac.
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(out);
    source.start();

    this.ctx = ctx;
    this.out = out;
    this.noise = noise;
    this.roll = { gain, filter };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(muted ? 0 : 0.6, this.ctx.currentTime, 0.02);
  }

  /** `level` 0 is silent (in the air, paused); 1 is full rolling noise. */
  rolling(speed: number, level: number) {
    if (!this.ctx || !this.roll) return;
    this.roll.filter.frequency.setTargetAtTime(250 + speed * 22, this.ctx.currentTime, 0.05);
    this.roll.gain.gain.setTargetAtTime(level * 0.16, this.ctx.currentTime, 0.04);
  }

  private tone(freq: number, at: number, length: number, volume: number, type: OscillatorType, slideTo?: number) {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.setValueAtTime(volume, t + length * 0.6);
    gain.gain.linearRampToValueAtTime(0, t + length);
    osc.connect(gain).connect(this.out);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  private burst(length: number, volume: number, from: number, to: number) {
    if (!this.ctx || !this.out || !this.noise) return;
    const t = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(t);
    source.stop(t + length);
  }

  horn(kind: VehicleKind) {
    const [low, high, length] = HORNS[kind];
    this.tone(low, 0, length, 0.09, "sawtooth");
    this.tone(high, 0, length, 0.07, "square");
  }
  coin(streak: number) {
    const base = 880 * Math.pow(2, Math.min(streak, 12) / 12);
    this.tone(base, 0, 0.07, 0.12, "triangle");
    this.tone(base * 1.5, 0.06, 0.13, 0.12, "triangle");
  }
  jump() {
    this.tone(260, 0, 0.2, 0.14, "sine", 620);
  }
  /** A shoe scraping back along the road. */
  push() {
    this.burst(0.22, 0.3, 1500, 420);
  }
  /** Something big going past close by. */
  whoosh(size: number) {
    this.burst(0.28 + size * 0.2, 0.22 + size * 0.2, 1500 - size * 500, 160);
  }
  /** The world slowing down, and speeding up again. */
  slow() {
    this.tone(150, 0, 0.7, 0.2, "sine", 42);
    this.burst(0.8, 0.22, 2400, 110);
  }
  thunder() {
    this.burst(2, 0.6, 420, 45);
    this.tone(62, 0, 1.5, 0.16, "triangle", 34);
  }
  /** A flock taking off. */
  flutter() {
    if (!this.ctx) return;
    for (let i = 0; i < 9; i++) setTimeout(() => this.burst(0.05, 0.1, 2600 - i * 130, 700), i * 55 + Math.random() * 25);
  }
  /** Wheels sliding sideways. */
  skid() {
    this.burst(0.75, 0.42, 4200, 1300);
  }
  /** Four wheels hitting the road. */
  land() {
    this.burst(0.09, 0.5, 1800, 240);
    this.tone(150, 0, 0.07, 0.16, "square", 90);
  }
  thrill() {
    this.burst(0.3, 0.35, 3200, 300);
    this.tone(660, 0, 0.09, 0.1, "square");
    this.tone(990, 0.09, 0.14, 0.1, "square");
  }
  turbo() {
    this.burst(1.1, 0.75, 500, 5200);
    this.tone(110, 0, 1, 0.16, "sawtooth", 520);
  }
  launch() {
    this.burst(0.5, 0.4, 900, 3600);
    this.tone(220, 0, 0.4, 0.14, "triangle", 880);
  }
  spin() {
    this.tone(520, 0, 0.26, 0.1, "sine", 1180);
  }
  goal() {
    [659, 784, 988, 1319].forEach((f, i) => this.tone(f, i * 0.09, 0.2, 0.13, "square"));
  }
  power() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.07, 0.12, 0.13, "triangle"));
  }
  bump() {
    this.burst(0.25, 0.6, 1400, 120);
  }
  crash() {
    this.burst(0.7, 0.9, 2600, 80);
    this.tone(170, 0, 0.5, 0.25, "sawtooth", 45);
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
