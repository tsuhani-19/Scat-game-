import type { CrashCause } from "./engine.ts";

/*
 * The jokes: which sticker is slapped on the screen, and its words. They make no
 * sound. To add one, add it here, in your own words: film lines belong to somebody.
 */

export type Moment = "crash" | "speed" | "turbo" | "ramp" | "cap" | "saved" | "turn" | "close" | "trick" | "rich" | "win" | "lose";

/** The pictures in public/stickers. */
export const STICKERS = [
  "skull", "crying", "scream", "stone", "violin", "cricket", "goat", "clown", "dizzy", "melting", "zany", "ghost", "bus", "taxi", "camel",
  "hot", "eyes", "cool", "rocket", "bolt", "plane", "star", "rooster", "butterfly", "helmet", "bandage", "pleading", "monocle", "boom",
  "party", "rich", "laughing", "fire",
  "cow",
] as const;
export type Sticker = (typeof STICKERS)[number];

export interface Meme {
  sticker: Sticker;
  text: string;
  /** How often it comes up next to the others. 1 if left out. */
  weight?: number;
}

export const MEMES: Record<Moment, readonly Meme[]> = {
  crash: [
    { sticker: "skull", text: "FAAAAAH!", weight: 5 },
    { sticker: "crying", text: "FAAAAAAAH!", weight: 3 },
    { sticker: "scream", text: "FAAAH!", weight: 3 },
    { sticker: "stone", text: "Bruh.", weight: 2 },
    { sticker: "violin", text: "Aww..." },
    { sticker: "cricket", text: "..." },
    { sticker: "goat", text: "MEHHHH!" },
    { sticker: "clown", text: "Booooo!" },
    { sticker: "dizzy", text: "Bonk!" },
    { sticker: "melting", text: "Oof!" },
    { sticker: "zany", text: "Pfffft!" },
    { sticker: "ghost", text: "Muhahaha!" },
  ],
  speed: [
    { sticker: "hot", text: "Hato hato, brake nahi hai!" },
    { sticker: "eyes", text: "Aaj toh challan pakka hai!" },
    { sticker: "cool", text: "Pakad sako toh pakad lo!" },
    { sticker: "fire", text: "Aag laga di!" },
  ],
  turbo: [
    { sticker: "rocket", text: "Rocket chaalu!" },
    { sticker: "bolt", text: "Side please, side!" },
  ],
  ramp: [
    { sticker: "scream", text: "Arre, zameen kahan gayi?" },
    { sticker: "plane", text: "Dekho dekho, hawai jahaaz!" },
    { sticker: "star", text: "Woaaaah!" },
    { sticker: "butterfly", text: "Udd gaye!" },
    { sticker: "rooster", text: "Kukdoo koo!" },
  ],
  cap: [
    { sticker: "cool", text: "Safety first, bhai!" },
    { sticker: "helmet", text: "Topi pehen li, ab darr kaisa?" },
  ],
  saved: [
    { sticker: "bandage", text: "Topi ne bacha liya!" },
    { sticker: "pleading", text: "Baal baal bach gaye!" },
  ],
  turn: [
    { sticker: "monocle", text: "Yeh kaun hai bhai? Kidhar se aa gaya?", weight: 2 },
    { sticker: "boom", text: "Saamne dekho, saamne!" },
    { sticker: "cool", text: "Left right, sab apna hai!" },
    { sticker: "eyes", text: "Ooooh!" },
    { sticker: "fire", text: "Tyre garam, dimaag thanda!", weight: 2 },
  ],
  close: [
    { sticker: "scream", text: "Arre baap re!" },
    { sticker: "eyes", text: "Itna paas?" },
    { sticker: "cow", text: "Araam se, beta.", weight: 2 },
    { sticker: "laughing", text: "Missed me!" },
  ],
  trick: [
    { sticker: "star", text: "Kya baat hai!" },
    { sticker: "party", text: "Ek number!" },
    { sticker: "fire", text: "Kamaal!" },
  ],
  win: [
    { sticker: "party", text: "Jeet gaye! Mithai khilao!" },
  ],
  lose: [
    { sticker: "pleading", text: "Agli baar pakka!" },
  ],
  rich: [
    { sticker: "rich", text: "Ameer ho gaye!" },
  ],
};

/** Some vehicles have a joke of their own. */
export const CRASH_MEMES: Partial<Record<CrashCause, Meme>> = {
  bus: { sticker: "bus", text: "Ticket lena tha, takkar nahi!", weight: 4 },
  auto: { sticker: "taxi", text: "Meter se chalo bhaiya, mere upar se nahi!", weight: 4 },
  camel: { sticker: "camel", text: "Oont ke muh mein, main!", weight: 4 },
};

/** Seconds between jokes. These never wait. */
export const REST = 6;
const URGENT: readonly Moment[] = ["crash", "win", "lose"];

/** Decides which joke to make, and when to keep quiet. */
export class Chooser {
  private last = -Infinity;
  private readonly made = new Map<Moment, Meme>();
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** `now` is in seconds. Returns null if it is too soon for another. */
  pick(moment: Moment, now: number, cause?: CrashCause): Meme | null {
    if (!URGENT.includes(moment) && now - this.last < REST) return null;
    this.last = now;
    const own = moment === "crash" && cause ? CRASH_MEMES[cause] : undefined;
    const all = own ? [...MEMES[moment], own] : MEMES[moment];
    // Never the same one twice running, unless there is only one.
    const fresh = all.length > 1 ? all.filter((m) => m !== this.made.get(moment)) : all;
    let left = this.random() * fresh.reduce((sum, m) => sum + (m.weight ?? 1), 0);
    const meme = fresh.find((m) => (left -= m.weight ?? 1) < 0) ?? fresh[fresh.length - 1];
    this.made.set(moment, meme);
    return meme;
  }
}
