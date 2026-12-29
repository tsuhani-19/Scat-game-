/** Counted from the start of each run. */
export interface RunStats {
  distance: number;
  coins: number;
  squeezes: number;
  tricks: number;
  ramps: number;
  turbos: number;
  shoves: number;
  turns: number;
  /** Tricks big enough to need a ramp. */
  flights: number;
  /** In km/h. */
  topSpeed: number;
}

export interface Goal {
  text: string;
  stat: keyof RunStats;
  target: number;
}

/** Done one at a time, in order. Each must be finished within a single run. */
export const GOALS: Goal[] = [
  { text: "Skate 200 metres", stat: "distance", target: 200 },
  { text: "Push up to 70 km/h", stat: "topSpeed", target: 70 },
  { text: "Collect 20 coins", stat: "coins", target: 20 },
  { text: "Take a corner cleanly", stat: "turns", target: 1 },
  { text: "Use turbo once", stat: "turbos", target: 1 },
  { text: "Squeeze through 3 times", stat: "squeezes", target: 3 },
  { text: "Fly off a ramp", stat: "ramps", target: 1 },
  { text: "Do a trick in the air", stat: "tricks", target: 1 },
  { text: "Skate 600 metres", stat: "distance", target: 600 },
  { text: "Shove 5 vehicles with turbo", stat: "shoves", target: 5 },
  { text: "Take 4 corners cleanly", stat: "turns", target: 4 },
  { text: "Collect 80 coins", stat: "coins", target: 80 },
  { text: "Do 5 tricks", stat: "tricks", target: 5 },
  { text: "Squeeze through 10 times", stat: "squeezes", target: 10 },
  { text: "Fly off 4 ramps", stat: "ramps", target: 4 },
  { text: "Skate 1,500 metres", stat: "distance", target: 1500 },
  { text: "Use turbo 5 times", stat: "turbos", target: 5 },
  { text: "Reach 200 km/h", stat: "topSpeed", target: 200 },
  { text: "Do 15 tricks", stat: "tricks", target: 15 },
  { text: "Skate 3,000 metres", stat: "distance", target: 3000 },
  { text: "Do 2 big tricks off ramps", stat: "flights", target: 2 },
  { text: "Do 8 big tricks off ramps", stat: "flights", target: 8 },
];
