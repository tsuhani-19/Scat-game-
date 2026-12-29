import type { CrashCause } from "./engine.ts";

/*
 * What the skater blurts out, in Hindi. The device's own Hindi voice says it, so
 * there are no recordings to load or to need permission for. A caption shows the
 * same words, for devices without such a voice.
 *
 * To add a line, add a pair here. Please write your own: lines and tunes from
 * films belong to somebody.
 */

export type Moment = "crash" | "speed" | "turbo" | "ramp" | "cap" | "saved";
/** What is said, and how the caption spells it. */
export type Line = readonly [hindi: string, caption: string];

export const LINES: Record<Moment, readonly Line[]> = {
  crash: [
    ["मम्मी! ये क्या हो गया?", "Mummy! Yeh kya ho gaya?"],
    ["मम्मी, मैंने किसी का क्या बिगाड़ा था?", "Mummy, maine kisi ka kya bigaada tha?"],
    ["हे भगवान, मेरे साथ ही क्यों?", "Hey bhagwan, mere saath hi kyun?"],
    ["अरे यार, नई जींस थी!", "Arre yaar, nayi jeans thi!"],
    ["किसी ने देखा तो नहीं?", "Kisi ne dekha toh nahi?"],
  ],
  speed: [
    ["हटो हटो, ब्रेक नहीं है!", "Hato hato, brake nahi hai!"],
    ["आज तो चालान पक्का है!", "Aaj toh challan pakka hai!"],
    ["पकड़ सको तो पकड़ लो!", "Pakad sako toh pakad lo!"],
  ],
  turbo: [
    ["रॉकेट चालू!", "Rocket chaalu!"],
    ["साइड प्लीज़, साइड!", "Side please, side!"],
  ],
  ramp: [
    ["मम्मी, देखो! हवाई जहाज़!", "Mummy, dekho! Hawai jahaaz!"],
    ["अरे, ज़मीन कहाँ गई?", "Arre, zameen kahan gayi?"],
  ],
  cap: [
    ["सेफ्टी फर्स्ट, भाई!", "Safety first, bhai!"],
    ["टोपी पहन ली, अब डर कैसा?", "Topi pehen li, ab darr kaisa?"],
  ],
  saved: [
    ["टोपी ने बचा लिया!", "Topi ne bacha liya!"],
    ["बाल बाल बच गए!", "Baal baal bach gaye!"],
  ],
};

/** Some vehicles have a line of their own. */
export const CRASH_LINES: Partial<Record<CrashCause, Line>> = {
  bus: ["टिकट लेना था, टक्कर नहीं!", "Ticket lena tha, takkar nahi!"],
  auto: ["मीटर से चलो भैया, मेरे ऊपर से नहीं!", "Meter se chalo bhaiya, mere upar se nahi!"],
  camel: ["ऊँट के मुँह में, मैं!", "Oont ke muh mein, main!"],
};

/** Seconds between lines. A crash never waits. */
export const REST = 7;

/** Decides what to say, and when to keep quiet. */
export class Chooser {
  private last = -Infinity;
  private readonly said = new Map<Moment, Line>();
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** `now` is in seconds. Returns null if it is too soon to speak again. */
  pick(moment: Moment, now: number, cause?: CrashCause): Line | null {
    if (moment !== "crash" && now - this.last < REST) return null;
    this.last = now;
    const own = cause && CRASH_LINES[cause];
    // Never the same line twice running.
    const lines = [...LINES[moment], ...(own ? [own, own] : [])].filter((l) => l !== this.said.get(moment));
    const line = lines[Math.floor(this.random() * lines.length)];
    this.said.set(moment, line);
    return line;
  }
}

/** Says a line in the device's own Hindi voice, if it has one. */
export class Voice {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private primed = false;
  private readonly synth = typeof speechSynthesis === "undefined" ? null : speechSynthesis;

  /** Phones only let a page speak if it first did so during a tap. */
  unlock() {
    if (this.primed || !this.synth) return;
    this.primed = true;
    const blank = new SpeechSynthesisUtterance(" ");
    blank.volume = 0;
    this.synth.speak(blank);
  }

  say(text: string, wail: boolean, wait = 0) {
    this.hush();
    this.timer = setTimeout(() => {
      // The list of voices arrives late in some browsers, so it is looked at each time.
      const voice = this.synth?.getVoices().find((v) => /^hi\b/i.test(v.lang));
      if (!this.synth || !voice) return;
      const words = new SpeechSynthesisUtterance(text);
      words.voice = voice;
      words.lang = voice.lang;
      words.pitch = wail ? 1.55 : 1.3;
      words.rate = wail ? 0.95 : 1.2;
      this.synth.speak(words);
    }, wait * 1000);
  }

  hush() {
    clearTimeout(this.timer);
    this.synth?.cancel();
  }
}
