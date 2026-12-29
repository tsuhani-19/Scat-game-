import type { Winding } from "./course.ts";
import { CITY_RULES, type Rules } from "./planner.ts";

/** Everything that makes one road different from another. No three.js here, so menus can import it. */

export type MapId = "sheher" | "pahadi" | "barf" | "registan" | "samundar" | "raat";

interface Copy {
  title: string;
  tip: string;
}

export interface GameMap {
  id: MapId;
  name: string;
  /** What is different about skating here. */
  note: string;
  rules: Rules;
  sky: {
    /** The part of the sky photograph to skate towards, and where its sun is, both 0 to 1 across. */
    ahead: number;
    sunAcross: number;
    /** Height of the sun in degrees. */
    sunUp: number;
    /** Degrees the photograph is raised, so a low sun clears the scenery. */
    lift?: number;
  };
  light: { sun: number; sunPower: number; sky: number; exposure: number; /** Sunlight in the lens. */ glare?: number };
  /** Colour of the air, and the distances at which it starts and hides everything. */
  haze: { color: number; near: number; far: number; /** How much it covers the horizon, 0 to 1. */ thick?: number };
  winding: Winding;
  weather?: "snow" | "rain" | "dust";
  night?: boolean;
  /** What you jump over: one-slot hazards, and ones across the whole road. */
  low: Copy;
  wide: Copy;
}

const POTHOLE: Copy = { title: "You hit a pothole", tip: "Jump just before you reach it." };
const BREAKER: Copy = {
  title: "You hit a speed breaker",
  tip: "It covers the whole road, so you have to jump.",
};

export const MAPS: GameMap[] = [
  {
    id: "sheher",
    name: "Sheher",
    note: "City street. Slip between the buses and take the corners.",
    rules: CITY_RULES,
    sky: { ahead: 0.56, sunAcross: 0.6, sunUp: 20, lift: 6 },
    light: { sun: 0xffc98a, sunPower: 5, sky: 1, exposure: 1 },
    haze: { color: 0xe2cfb4, near: 25, far: 225 },
    winding: { bend: 0.006, every: 210, hill: 0.8, hillEvery: 260 },
    low: POTHOLE,
    wide: BREAKER,
  },
  {
    id: "pahadi",
    name: "Pahadi Rasta",
    note: "Mountain road. It winds the whole way, so keep leaning.",
    rules: {
      ...CITY_RULES,
      startSpeed: 15,
      topSpeed: 34,
      gapStart: 1.35,
      gapEnd: 0.72,
      mix: { truck: 4, bus: 3, jeep: 4, car: 2, tractor: 2 },
      scooters: 0.45,
      corner: { radius: 34, angle: Math.PI / 2 },
    },
    sky: { ahead: 0.34, sunAcross: 0.6, sunUp: 36 },
    light: { sun: 0xffe6c0, sunPower: 4, sky: 0.95, exposure: 1 },
    haze: { color: 0xa9bccb, near: 40, far: 235, thick: 0.3 },
    winding: { bend: 0.0125, every: 130, hill: 5, hillEvery: 210 },
    low: { title: "You hit a fallen rock", tip: "Rocks roll off the slope. Jump just before you reach them." },
    wide: { title: "You hit a fallen tree", tip: "It blocks the whole road, so you have to jump." },
  },
  {
    id: "barf",
    name: "Barf",
    note: "Snow and ice. You slide, so start every move early.",
    rules: {
      ...CITY_RULES,
      startSpeed: 13,
      topSpeed: 29,
      gapStart: 1.45,
      gapEnd: 0.86,
      stepTime: 0.2,
      mix: { jeep: 5, truck: 3, bus: 2, car: 3 },
      scooters: 0.45,
      corner: { radius: 42, angle: 1.25 },
    },
    sky: { ahead: 0.54, sunAcross: 0.6, sunUp: 13, lift: 4 },
    light: { sun: 0xffc890, sunPower: 4.2, sky: 1.1, exposure: 0.95 },
    haze: { color: 0xd9d6da, near: 25, far: 215, thick: 0.25 },
    winding: { bend: 0.0085, every: 180, hill: 2.4, hillEvery: 230 },
    weather: "snow",
    low: { title: "You hit a snow heap", tip: "Jump just before you reach it." },
    wide: { title: "You hit a snow drift", tip: "It covers the whole road, so you have to jump." },
  },
  {
    id: "registan",
    name: "Registan",
    note: "Desert highway. Fast and open, until the dust blows in.",
    rules: {
      ...CITY_RULES,
      startSpeed: 16,
      topSpeed: 37,
      gapEnd: 0.68,
      mix: { camel: 4, truck: 4, jeep: 3, tractor: 2, bus: 2 },
      scooters: 0.4,
      corner: { radius: 46, angle: 1.25 },
    },
    sky: { ahead: 0.54, sunAcross: 0.6, sunUp: 15, lift: 5 },
    light: { sun: 0xffbf7a, sunPower: 5, sky: 2.6, exposure: 0.95 },
    haze: { color: 0xe0b98a, near: 35, far: 240, thick: 0.35 },
    winding: { bend: 0.0065, every: 260, hill: 3, hillEvery: 240 },
    weather: "dust",
    low: { title: "You hit a sand heap", tip: "Jump just before you reach it." },
    wide: { title: "You hit a sand drift", tip: "It covers the whole road, so you have to jump." },
  },
  {
    id: "samundar",
    name: "Samundar",
    note: "Beach road. Scooters fill the gaps, so look before you squeeze.",
    rules: {
      ...CITY_RULES,
      startSpeed: 14,
      topSpeed: 33,
      gapEnd: 0.72,
      mix: { car: 4, jeep: 3, bus: 2, taxi: 2, auto: 2 },
      scooters: 1,
      corner: { radius: 34, angle: 1.35 },
    },
    sky: { ahead: 0.53, sunAcross: 0.6, sunUp: 15 },
    light: { sun: 0xffb878, sunPower: 4.2, sky: 1.1, exposure: 1 },
    haze: { color: 0xe3b9a0, near: 40, far: 240, thick: 0.2 },
    winding: { bend: 0.0085, every: 190, hill: 1, hillEvery: 250 },
    low: { title: "You hit some coconuts", tip: "They drop from the palms. Jump just before you reach them." },
    wide: BREAKER,
  },
  {
    id: "raat",
    name: "Raat",
    note: "City at night in the rain. Watch for headlights.",
    rules: {
      ...CITY_RULES,
      startSpeed: 15,
      gapEnd: 0.7,
      mix: { taxi: 4, auto: 3, bus: 3, truck: 2, car: 2 },
    },
    sky: { ahead: 0.55, sunAcross: 0.4, sunUp: 55 },
    light: { sun: 0xb4c4ee, sunPower: 1.3, sky: 0.82, exposure: 1.5 },
    haze: { color: 0x2c3148, near: 40, far: 230, thick: 0.6 },
    winding: { bend: 0.006, every: 200, hill: 0.8, hillEvery: 260 },
    weather: "rain",
    night: true,
    low: POTHOLE,
    wide: BREAKER,
  },
];

export const mapById = (id: string | null) => MAPS.find((m) => m.id === id) ?? MAPS[0];
