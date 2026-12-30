/*
 * Where each sound sits in the files in public/sounds, as [start, length] in seconds.
 * A short pip at PIP lines them up, because browsers disagree about how a file begins.
 */
export const PIP = 0.1;

export const FX = {
  bump: [0.3, 0.6],
  coin3: [0.96, 0.5],
  crash1: [1.52, 1.9],
  crash2: [3.48, 1.4],
  crash3: [4.94, 1.8],
  glass: [6.8, 1.4],
  horn_auto: [8.26, 0.304],
  horn_bus: [8.624, 2.249],
  horn_camel: [10.933, 1.214],
  horn_car1: [12.208, 0.75],
  horn_car2: [13.018, 0.46],
  horn_car3: [13.538, 0.75],
  horn_car4: [14.348, 0.95],
  horn_scooter: [15.358, 0.46],
  horn_taxi: [15.878, 1.0],
  horn_tractor: [16.938, 1.451],
  horn_truck: [18.45, 2.741],
  land1: [21.252, 0.75],
  land2: [22.062, 0.5],
  pass_big: [22.622, 2.401],
  pass_car: [25.084, 1.925],
  pass_moto: [27.07, 1.74],
  pass_scooter: [28.87, 1.819],
  pass_truck: [30.749, 2.933],
  push1: [33.743, 0.75],
  push2: [34.553, 0.75],
  roll: [35.363, 6.5],
  slide: [41.923, 1.1],
  thunder1: [43.083, 4.6],
  thunder2: [47.743, 6.0],
} as const;

/** Seconds before the sound of each road repeats. */
export const AIR = {
  barf: 11.5,
  pahadi: 15.6,
  raat: 11.0,
  registan: 12.6,
  samundar: 17.6,
  sheher: 11.6,
} as const;

/**
 * The game's own tunes, made by tools/music/make.py. `length` is seconds before one repeats, and
 * `starts` are the places it may begin, taken in turn. Both begin where a phrase does.
 */
export const HOUSE = {
  fly: { file: "song_fly", title: "Pagal Udaan", length: 13.333, starts: [0, 1.667, 3.333, 5, 6.667, 8.333, 10, 11.667] },
  turn: { file: "song_turn", title: "Garam Tyre", length: 13.333, starts: [0, 6.667] },
} as const;
export type HouseSlot = keyof typeof HOUSE;

export type Fx = keyof typeof FX;
