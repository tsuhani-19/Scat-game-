/**
 * Traffic planner: decides what comes down the road and when.
 *
 * The road has five "slots": three lanes (0, 2, 4) and the two gaps between
 * them (1, 3). Cars, buses and trucks fill a lane but leave the gaps open, so
 * the skater can squeeze between them. Scooters ride in the gaps.
 *
 * Everything is placed by the skater distance `s` at which it arrives, not by
 * where it is now. Its position on the road is `(s - travelled) * k`, where
 * `k` is how fast it closes compared with a parked object. That keeps vehicles
 * moving at different speeds while the arrival pattern stays exactly as planned.
 */

export const SLOTS = 5;
export const SLOT_WIDTH = 1.7;
/** Seconds a jump lasts, and how high it goes. */
export const JUMP_TIME = 0.62;
export const JUMP_HEIGHT = 1.5;
/** The same for a launch off a ramp, which clears even a bus. */
export const RAMP_TIME = 1.35;
export const RAMP_HEIGHT = 5.2;
/** Seconds from a ramp to the row of traffic it carries you over. */
export const RAMP_LEAD = 0.42;

/** How much slower or faster than the road's own speed the skater can go. */
export const PACE_MIN = 0.75;
export const PACE_MAX = 1.5;

/** Height above the road `t` seconds into a jump. */
export const arc = (t: number, length: number, height: number) =>
  t <= 0 || t >= length ? 0 : (4 * height * t * (length - t)) / (length * length);

export const slotX = (slot: number) => (slot - 2) * SLOT_WIDTH;
export const isLane = (slot: number) => slot % 2 === 0;

export type VehicleKind =
  | "car"
  | "taxi"
  | "auto"
  | "bus"
  | "truck"
  | "jeep"
  | "tractor"
  | "camel"
  | "scooter";

/** What a road is like to skate. Each map has its own. */
export interface Rules {
  /** Skating speed at the start and, eventually, in metres per second. */
  startSpeed: number;
  topSpeed: number;
  /** Seconds between rows of traffic, at the start and eventually. */
  gapStart: number;
  gapEnd: number;
  /** Seconds the skater takes to cross one slot. */
  stepTime: number;
  /** Relative share of each vehicle in the lanes. */
  mix: Partial<Record<VehicleKind, number>>;
  /** How busy the gaps are compared with the lanes. */
  scooters: number;
  /** Tightest corner, in metres, and how far each corner turns, in radians. */
  corner: { radius: number; angle: number };
}

/** A real turn in the road. No traffic meets the skater inside one. */
export interface Corner {
  /** Skater distance at which it starts, and how long it is. */
  s: number;
  length: number;
  /** -1 turns left, 1 turns right. */
  side: -1 | 1;
  radius: number;
}

export const CITY_RULES: Rules = {
  startSpeed: 14,
  topSpeed: 35,
  gapStart: 1.3,
  gapEnd: 0.66,
  stepTime: 0.13,
  mix: { bus: 6, truck: 5, auto: 5, taxi: 4, car: 5 },
  scooters: 0.6,
  corner: { radius: 27, angle: Math.PI / 2 },
};
export type ItemKind =
  | VehicleKind
  | "pothole"
  | "breaker"
  | "coin"
  | "helmet"
  | "magnet"
  | "ramp"
  | "turbo";

export interface Item {
  id: number;
  kind: ItemKind;
  /** -1 means the full width of the road. */
  slot: number;
  /** Skater distance at which this arrives. */
  s: number;
  /** Closing-speed multiplier. 1 = parked on the road. */
  k: number;
  /** Height above the road, for coins. */
  y: number;
}

/** A point on a route known to be survivable. */
export interface Waypoint {
  s: number;
  slot: number;
  jump: boolean;
}

export const SIZE: Record<VehicleKind, { w: number; h: number; len: number }> = {
  car: { w: 1.9, h: 1.5, len: 4.1 },
  taxi: { w: 1.85, h: 1.65, len: 4.3 },
  auto: { w: 1.55, h: 1.8, len: 2.8 },
  bus: { w: 2.45, h: 3.1, len: 10 },
  truck: { w: 2.4, h: 3.3, len: 7.6 },
  jeep: { w: 1.85, h: 1.95, len: 3.9 },
  tractor: { w: 2.3, h: 2.6, len: 4.2 },
  camel: { w: 1.1, h: 2.4, len: 3 },
  scooter: { w: 0.75, h: 1.7, len: 1.9 },
};
/** Depth along the road of things you jump over. */
export const POTHOLE_LEN = 1.5;
export const BREAKER_LEN = 0.9;

/** One closing speed per slot, so vehicles never drive through each other. */
const SLOT_K = [1.55, 1.95, 1.4, 1.85, 1.7];

export const isVehicle = (kind: ItemKind): kind is VehicleKind => kind in SIZE;

/** 0 at the start of a run, approaching 1 as it goes on. */
export const difficultyAt = (s: number) => 1 - Math.exp(-Math.max(0, s) / 1700);
/** Skating speed in metres per second. */
export const speedAt = (s: number, rules: Rules) =>
  rules.startSpeed + (rules.topSpeed - rules.startSpeed) * difficultyAt(s);

/** Seconds without traffic before a corner. */
const CORNER_LEAD = 0.9;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Small seeded generator, so a run can be replayed in tests. */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TrafficPlanner {
  readonly route: Waypoint[] = [];
  /** Corners in order. The last one is always still to come. */
  readonly corners: Corner[] = [];
  /** Which way the road points after the last corner: -1, 0 or 1 turns to the right. */
  private facing = 0;
  private nextId = 1;
  private cursor = 60;
  private safe = 2;
  private row = 0;
  private sinceBreaker = 0;
  private sincePower = 0;
  private sinceRamp = 0;
  private sinceTurbo = 0;

  private readonly rules: Rules;
  private readonly random: () => number;

  constructor(rules: Rules, random: () => number = Math.random) {
    this.rules = rules;
    this.random = random;
    this.addCorner(190 + random() * 60);
  }

  /** Decided well ahead, so the road never changes shape while in view. */
  private addCorner(s: number) {
    const { radius: tightest, angle } = this.rules.corner;
    const last = this.corners.at(-1);
    // Never more than one turn off straight, so the sun and the skyline come back.
    const side = this.facing !== 0 ? (this.facing > 0 ? -1 : 1) : last ? last.side : this.random() < 0.5 ? -1 : 1;
    this.facing += side;
    const radius = Math.max(tightest, speedAt(s, this.rules) * 1.3);
    this.corners.push({ s, length: radius * angle, side, radius });
  }

  /** Plans everything arriving before distance `s` and returns the new items. */
  planUntil(s: number): Item[] {
    const items: Item[] = [];
    while (this.cursor < s) this.planRow(items);
    return items;
  }

  private add(items: Item[], kind: ItemKind, slot: number, s: number, y = 0) {
    const k = isVehicle(kind) ? SLOT_K[slot] : 1;
    items.push({ id: this.nextId++, kind, slot, s, k, y });
  }

  private planRow(items: Item[]) {
    const { random, rules } = this;
    const at = this.cursor;
    const d = difficultyAt(at);
    const speed = speedAt(at, rules);
    let gapTime = lerp(rules.gapStart, rules.gapEnd, d);

    const corner = this.corners[this.corners.length - 1];
    if (at > corner.s - speed * CORNER_LEAD) {
      this.planCorner(items, corner, speed);
      return;
    }

    this.row++;
    this.sinceBreaker++;
    this.sincePower++;
    this.sinceRamp++;
    this.sinceTurbo++;

    const roomToFly = at + speed * (RAMP_TIME + CORNER_LEAD) < corner.s;
    if (this.row > 5 && this.sinceRamp > 11 && roomToFly && random() < 0.3) {
      this.sinceRamp = 0;
      this.planRamp(items, d, speed);
      return;
    }
    if (this.row > 6 && this.sinceBreaker > 6 && random() < 0.2) {
      // A speed breaker spans the road, so the only way past is over it.
      this.sinceBreaker = 0;
      this.add(items, "breaker", -1, at);
      this.addCoinArc(items, this.safe, at, speed);
      this.route.push({ s: at, slot: this.safe, jump: true });
      gapTime = Math.max(gapTime, 1.05);
    } else {
      const previous = this.safe;
      this.safe = this.pickSafeSlot(previous, d);
      const jump = this.row > 4 && random() < lerp(0.08, 0.2, d);

      const fill = this.row <= 2 ? 0.3 : lerp(0.42, 0.85, d);
      for (let slot = 0; slot < SLOTS; slot++) {
        if (slot === this.safe) continue;
        // Usually block the slot the skater was in, so staying put is a risk.
        const chance = slot === previous ? 0.9 : isLane(slot) ? fill : fill * rules.scooters;
        if (random() > chance) continue;
        if (this.row > 4 && random() < 0.12) this.add(items, "pothole", slot, at);
        else this.add(items, this.pickVehicle(slot), slot, at);
      }

      if (jump) {
        this.add(items, "pothole", this.safe, at);
        this.addCoinArc(items, this.safe, at, speed);
        gapTime = Math.max(gapTime, 1.05);
      } else if (this.sincePower > 14 && random() < 0.3) {
        this.sincePower = 0;
        this.add(items, random() < 0.5 ? "helmet" : "magnet", this.safe, at, 1);
      } else if (this.sinceTurbo > 16 && random() < 0.3) {
        this.sinceTurbo = 0;
        this.add(items, "turbo", this.safe, at, 1);
      } else if (random() < 0.65) {
        const step = Math.max(1.8, speed * 0.075);
        for (let i = -2; i <= 2; i++) {
          this.add(items, "coin", this.safe, at + i * step, 0.9);
        }
      }
      this.route.push({ s: at, slot: this.safe, jump });
    }

    this.cursor += speed * gapTime;
  }

  /** A quiet stretch with a line of coins, so all you have to do is turn. */
  private planCorner(items: Item[], corner: Corner, speed: number) {
    const end = corner.s + corner.length;
    const step = Math.max(2.4, speed * 0.09);
    for (let s = corner.s + corner.length * 0.3; s < end; s += step) this.add(items, "coin", this.safe, s, 0.9);
    this.route.push({ s: end, slot: this.safe, jump: false });
    this.cursor = end + speed * 1.1;
    this.addCorner(end + 260 + this.random() * 130);
  }

  /**
   * A ramp, then a wall of traffic to fly over, then room to land. The way
   * round is left open, so nobody is forced to take the ramp.
   */
  private planRamp(items: Item[], d: number, speed: number) {
    const at = this.cursor;
    const ramp = this.safe;
    this.add(items, "ramp", ramp, at);
    this.route.push({ s: at, slot: ramp, jump: false });

    const wall = at + speed * RAMP_LEAD;
    // Step aside if you like: one neighbour stays clear all the way past.
    const clear = ramp === 0 ? 1 : ramp === SLOTS - 1 ? SLOTS - 2 : ramp + (this.random() < 0.5 ? 1 : -1);
    for (let slot = 0; slot < SLOTS; slot++) {
      if (slot !== clear) this.add(items, this.pickVehicle(slot), slot, wall);
    }
    // Coins along the flight, highest in the middle.
    for (let i = 1; i <= 7; i++) {
      const t = (RAMP_TIME * i) / 8;
      this.add(items, "coin", ramp, at + speed * t, 0.9 + arc(t, RAMP_TIME, RAMP_HEIGHT));
    }
    this.cursor = at + speed * (RAMP_TIME + lerp(0.75, 0.5, d));
  }

  private pickSafeSlot(previous: number, d: number) {
    const reach = d < 0.25 ? 1 : 2;
    const options: number[] = [];
    for (let slot = previous - reach; slot <= previous + reach; slot++) {
      if (slot < 0 || slot >= SLOTS) continue;
      // Standing still is allowed but uncommon.
      if (slot === previous && this.random() < 0.75) continue;
      options.push(slot);
    }
    return options[Math.floor(this.random() * options.length)];
  }

  private pickVehicle(slot: number): VehicleKind {
    if (!isLane(slot)) return "scooter";
    const mix = Object.entries(this.rules.mix) as [VehicleKind, number][];
    let pick = this.random() * mix.reduce((sum, [, share]) => sum + share, 0);
    for (const [kind, share] of mix) if ((pick -= share) < 0) return kind;
    return mix[0][0];
  }

  private addCoinArc(items: Item[], slot: number, at: number, speed: number) {
    for (let i = -2; i <= 2; i++) {
      const t = i / 2.6;
      this.add(items, "coin", slot, at + t * speed * (JUMP_TIME / 2), 0.9 + 1.2 * (1 - t * t));
    }
  }
}
