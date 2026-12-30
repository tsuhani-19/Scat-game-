import { BASE } from "./base.ts";
import { HEARD, type Clip, type Slot } from "./ownSound.ts";
import type { VehicleKind } from "./planner.ts";
import { AIR, FX, HOUSE, PIP, type Fx, type HouseSlot } from "./soundBank.ts";

/** How loud the road is. */
const LOUDNESS = 1.1;
/** Recordings are kept at this rate: enough for all of them, and light on memory. */
const RATE = 32000;

const HORNS: Record<VehicleKind, readonly Fx[]> = {
  bus: ["horn_bus"],
  truck: ["horn_truck"],
  car: ["horn_car1", "horn_car2", "horn_car3", "horn_car4"],
  taxi: ["horn_taxi"],
  jeep: ["horn_car3", "horn_car4"],
  tractor: ["horn_tractor"],
  // Bells, not a horn.
  camel: ["horn_camel"],
  auto: ["horn_auto"],
  scooter: ["horn_scooter"],
};

const PASSING: Record<VehicleKind, Fx> = {
  bus: "pass_big",
  truck: "pass_truck",
  tractor: "pass_truck",
  car: "pass_car",
  taxi: "pass_car",
  jeep: "pass_car",
  auto: "pass_moto",
  scooter: "pass_scooter",
  camel: "pass_scooter",
};

/** A file of recordings. `shift` is how late this browser starts it, in seconds. */
interface Bank {
  buffer: AudioBuffer;
  shift: number;
}

interface HitOptions {
  /** Seconds to wait. */
  at?: number;
  volume?: number;
  /** 1 is as recorded. Higher is faster and higher. */
  rate?: number;
  /** -1 is hard left, 1 hard right. */
  side?: number;
}

const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const about = (rate: number, by = 0.06) => rate * (1 + (Math.random() * 2 - 1) * by);

async function download(file: string): Promise<AudioBuffer> {
  for (let tries = 1; ; tries++) {
    try {
      const reply = await fetch(`${BASE}/sounds/${file}.mp3`);
      if (!reply.ok) throw new Error(`${file}: ${reply.status}`);
      return await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await reply.arrayBuffer());
    } catch (error) {
      // Phones often drop a download or two.
      if (tries === 3) throw error;
      await new Promise((again) => setTimeout(again, 800 * tries));
    }
  }
}

/** Finds the pip at the start, which says how late the file begins. */
function line(buffer: AudioBuffer): Bank {
  const wave = buffer.getChannelData(0);
  const end = Math.min(wave.length, buffer.sampleRate * 0.28);
  for (let i = 0; i < end; i++) if (Math.abs(wave[i]) > 0.3) return { buffer, shift: i / buffer.sampleRate - PIP };
  return { buffer, shift: 0 };
}

/** How loud the game's own tunes are. */
const HOUSE_GAIN = 0.8;
/** How quiet the road goes under a song: in the air, and in a drift, where the tyres should still be heard. */
const DUCKED: Record<Slot, number> = { fly: 0.12, turn: 0.55, crash: 1 };

/** The sounds of the road, recorded on real streets, and the songs. Each is quiet until its file has arrived. */
export class Sound {
  private ctx: AudioContext | null = null;
  /** Everything passes through here on its way out, so it can be muted. */
  private out: GainNode | null = null;
  private mix: GainNode | null = null;
  private roll: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private air: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private muted = false;
  private gone = false;
  private fx: Bank | null = null;
  private road: keyof typeof AIR | null = null;
  private roadAir: { road: keyof typeof AIR; buffer: AudioBuffer } | null = null;
  /** Songs the player picked. */
  private readonly songs: Partial<Record<Slot, { buffer: AudioBuffer; gain: number }>> = {};
  /** The game's own tunes, for when the player has not picked one. */
  private readonly house: Partial<Record<Slot, AudioBuffer>> = {};
  private readonly houseOn: Record<HouseSlot, boolean> = { fly: true, turn: true };
  /** How often each has played, to begin somewhere else next time. */
  private readonly houseTurn: Record<HouseSlot, number> = { fly: 0, turn: 0 };
  /** The song that is playing. */
  private song: { source: AudioBufferSourceNode; gain: GainNode; level: number; slot: Slot; until: number } | null = null;

  constructor() {
    download("fx").then((buffer) => {
      this.fx = line(buffer);
      this.startRolling();
    }, this.shrug);
    for (const slot of ["fly", "turn"] as const) {
      download(HOUSE[slot].file).then((buffer) => {
        this.house[slot] = buffer;
      }, this.shrug);
    }
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
  }

  /** The game plays on in silence. */
  private readonly shrug = (error: unknown) => {
    if (!this.gone) console.warn("A sound did not download.", error);
  };

  /** No traffic noise from a tab nobody is looking at. */
  private readonly onVisibility = () => {
    if (document.hidden) void this.ctx?.suspend();
    else void this.ctx?.resume();
  };

  /** Browsers only allow audio after a tap or key press, so call this from one. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    const out = ctx.createGain();
    out.gain.value = this.muted ? 0 : 1;
    out.connect(ctx.destination);
    // Keeps a crash and a horn together from breaking up.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9;
    limit.knee.value = 6;
    limit.ratio.value = 14;
    limit.attack.value = 0.002;
    limit.release.value = 0.16;
    limit.connect(out);
    const mix = ctx.createGain();
    mix.gain.value = LOUDNESS;
    mix.connect(limit);
    this.ctx = ctx;
    this.out = out;
    this.mix = mix;
    this.startRolling();
    this.startAir();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  /** The sound of the place: a market, the sea, the wind. */
  setRoad(road: keyof typeof AIR) {
    if (this.road === road) return;
    this.road = road;
    download(`air_${road}`).then((buffer) => {
      if (this.road !== road) return;
      this.roadAir = { road, buffer };
      this.startAir();
    }, this.shrug);
  }

  /** Repeats from `start` for `length` seconds. Half a second more is recorded, so the seam is never heard. */
  private loop(buffer: AudioBuffer, start: number, length: number) {
    if (!this.ctx || !this.mix) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = start + 0.2;
    source.loopEnd = start + 0.2 + length;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(this.mix);
    source.start(0, start + 0.2);
    return { source, gain };
  }

  private startRolling() {
    if (this.roll || !this.fx || this.gone) return;
    const [start, length] = FX.roll;
    this.roll = this.loop(this.fx.buffer, start + this.fx.shift, length - 0.5);
  }

  private startAir() {
    if (!this.ctx || !this.roadAir || this.gone) return;
    const { road, buffer } = this.roadAir;
    if (this.air) {
      this.air.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
      this.air.source.stop(this.ctx.currentTime + 1.5);
    }
    this.air = this.loop(buffer, 0, AIR[road]);
    this.air?.gain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.6);
  }

  /** `level` 0 is silent (in the air, paused); 1 is full rolling noise. */
  rolling(speed: number, level: number) {
    if (!this.ctx || !this.roll) return;
    const t = this.ctx.currentTime;
    this.roll.source.playbackRate.setTargetAtTime(Math.min(1.7, 0.6 + speed * 0.024), t, 0.08);
    this.roll.gain.gain.setTargetAtTime(level * Math.min(0.55, 0.16 + speed * 0.01), t, 0.04);
  }

  /** Plays part of a file of recordings. */
  private cut({ buffer, shift }: Bank, [start, length]: readonly [number, number], { at = 0, volume = 1, rate = 1, side = 0 }: HitOptions) {
    const to = this.mix;
    if (!this.ctx || !to) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    if (side && this.ctx.createStereoPanner) {
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.85, Math.min(0.85, side));
      gain.connect(pan).connect(to);
    } else gain.connect(to);
    source.start(this.ctx.currentTime + at, start + shift, length);
  }

  private hit(name: Fx, options: HitOptions = {}) {
    if (this.fx) this.cut(this.fx, FX[name], options);
  }

  // Songs --------------------------------------------------------------------

  setSong(slot: Slot, clip: Clip | null) {
    this.endSong();
    delete this.songs[slot];
    if (!clip || typeof AudioBuffer === "undefined") return;
    const buffer = new AudioBuffer({ length: clip.sides[0].length, numberOfChannels: clip.sides.length, sampleRate: clip.rate });
    clip.sides.forEach((side, i) => buffer.copyToChannel(side, i));
    this.songs[slot] = { buffer, gain: clip.gain * 0.75 };
  }

  /** Whether the player has picked a song of their own for this. */
  hasOwn(slot: Slot) {
    return this.songs[slot] !== undefined;
  }

  /** Turns one of the game's own tunes on or off. */
  setHouse(slot: HouseSlot, on: boolean) {
    this.houseOn[slot] = on;
    if (!on && !this.hasOwn(slot) && this.song?.slot === slot) {
      this.endSong();
      this.duck(null);
    }
  }

  /** The player's own song, or else the game's. */
  private pick(slot: Slot) {
    const own = this.songs[slot];
    if (own) return { ...own, start: 0, loop: null };
    if (slot === "crash" || !this.houseOn[slot]) return null;
    const buffer = this.house[slot];
    if (!buffer) return null;
    const { starts, length } = HOUSE[slot];
    return { buffer, gain: HOUSE_GAIN, start: starts[this.houseTurn[slot]++ % starts.length], loop: length };
  }

  /** Starts the song for this moment, and quietens the road under it. Returns false if there is none. */
  sing(slot: Slot) {
    if (!this.ctx || !this.out) return false;
    const picked = this.pick(slot);
    if (!picked) return false;
    this.endSong();
    const source = this.ctx.createBufferSource();
    source.buffer = picked.buffer;
    if (picked.loop) {
      // A little in, because browsers disagree about how a file begins.
      source.loop = true;
      source.loopStart = 0.2;
      source.loopEnd = 0.2 + picked.loop;
    }
    const gain = this.ctx.createGain();
    const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(picked.gain, t + 0.06);
    source.connect(gain).connect(this.out);
    source.start(0, picked.start);
    this.duck(slot);
    const song = { source, gain, level: picked.gain, slot, until: t + HEARD[slot] };
    source.onended = () => {
      gain.disconnect();
      if (this.song !== song) return;
      this.song = null;
      this.duck(null);
    };
    this.song = song;
    return true;
  }

  /** The song finishes its line, then fades. */
  fadeSong() {
    if (!this.song || !this.ctx) return;
    const { source, gain, until } = this.song;
    const t = Math.max(this.ctx.currentTime, until);
    gain.gain.setTargetAtTime(0, t, 0.22);
    source.stop(t + 1.1);
  }

  /** Another jump before the song has faded: it carries on. */
  keepSong(slot: Slot) {
    if (this.song?.slot !== slot || !this.ctx) return false;
    const { source, gain } = this.song;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(this.song.level, t, 0.05);
    source.stop(t + 60);
    this.song.until = Math.max(this.song.until, t + 1);
    this.duck(slot);
    return true;
  }

  /** The road goes quiet under a song, and comes back for null. */
  duck(under: Slot | null) {
    if (this.ctx && this.mix) this.mix.gain.setTargetAtTime(LOUDNESS * (under ? DUCKED[under] : 1), this.ctx.currentTime, under ? 0.05 : 0.35);
  }

  /** Stops the song at once. */
  endSong() {
    if (!this.song || !this.ctx) return;
    const { source, gain } = this.song;
    this.song = null;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, 0.03);
    source.stop(t + 0.2);
  }

  // The street ----------------------------------------------------------------

  horn(kind: VehicleKind, side: number) {
    this.hit(any(HORNS[kind]), { side, rate: about(1, 0.03) });
  }
  /** Something going past close by. */
  whoosh(kind: VehicleKind, side: number) {
    this.hit(PASSING[kind], { side, rate: about(1) });
  }
  coin(streak: number) {
    this.hit("coin3", { rate: 2 ** (Math.min(streak, 12) / 12), volume: 0.55 });
  }
  /** A shoe on the road. */
  push() {
    this.hit(any(["push1", "push2"]), { rate: about(1.05), volume: 1.2 });
  }
  /** Four wheels hitting the road. */
  land() {
    this.hit(any(["land1", "land2"]), { rate: about(1) });
  }
  /** Wheels sliding sideways. */
  skid(volume = 1.2) {
    this.hit("slide", { rate: about(1), volume });
  }
  thunder() {
    this.hit(any(["thunder1", "thunder2"]), { rate: about(1) });
  }
  bump() {
    this.hit("bump", { rate: about(1), volume: 1.2 });
  }
  crash() {
    this.hit(any(["crash1", "crash2", "crash3"]), { rate: about(1, 0.04) });
  }
  glass() {
    this.hit("glass", { at: 0.06, volume: 0.8 });
  }

  dispose() {
    this.gone = true;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
    void this.ctx?.close();
    this.ctx = null;
  }
}
