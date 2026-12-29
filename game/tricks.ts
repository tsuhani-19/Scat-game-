/** Every trick, as numbers the rider's pose is worked out from. */
export interface Trick {
  name: string;
  /** Seconds it takes in the air. */
  time: number;
  points: number;
  /** Whole turns head over heels. Positive is backwards. */
  flip?: number;
  /** Whole turns about the upright. */
  spin?: number;
  /** How far the somersault leans over to one side, 0 to 1. */
  tilt?: number;
  /** Whole turns of the board alone: rolling over, and flat like a tray. */
  roll?: number;
  shove?: number;
  /** Lets go of the board with the feet. */
  pose?: "superman" | "airwalk";
}

/** Short enough for an ordinary jump. */
export const GROUND_TRICKS: Trick[] = [
  { name: "Kickflip", time: 0.32, points: 60, roll: 1 },
  { name: "360 shove-it", time: 0.32, points: 60, shove: 1 },
  { name: "360 spin", time: 0.34, points: 70, spin: 1 },
  { name: "360 flip", time: 0.36, points: 90, roll: 1, shove: 1 },
];

/** Need the height of a ramp. Two fit in one flight. */
export const RAMP_TRICKS: Trick[] = [
  { name: "Backflip", time: 0.56, points: 150, flip: 1 },
  { name: "Superman", time: 0.58, points: 180, pose: "superman" },
  { name: "Corkscrew", time: 0.58, points: 220, flip: 1, spin: 1, tilt: 0.55 },
  { name: "Airwalk", time: 0.54, points: 180, pose: "airwalk" },
  { name: "Front flip", time: 0.56, points: 170, flip: -1 },
  { name: "720 spin", time: 0.58, points: 200, spin: 2 },
  { name: "Double backflip", time: 0.6, points: 300, flip: 2 },
];
