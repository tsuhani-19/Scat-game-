import * as THREE from "three";
import { Sound } from "./audio.ts";
import { letGo, picturesOf, type Part } from "./assets.ts";
import { clock, layRoad, riderAt, roadAt, travelled } from "./build.ts";
import { curvatureAt, hillAt } from "./course.ts";
import type { GameMap, MapId } from "./maps.ts";
import type { RunStats } from "./goals.ts";
import {
  JUMP_HEIGHT,
  JUMP_TIME,
  PACE_MAX,
  PACE_MIN,
  RAMP_HEIGHT,
  RAMP_TIME,
  SIZE,
  SLOTS,
  SLOT_WIDTH,
  TrafficPlanner,
  arc,
  isVehicle,
  seededRandom,
  slotX,
  speedAt,
  type Corner,
  type Item,
  type VehicleKind,
} from "./planner.ts";
import { RAMP_LENGTH, RAMP_RISE, buildHazards, buildPickups, type PropKind } from "./props.ts";
import { Chooser, type Moment, type Sticker } from "./memes.ts";
import type { Move } from "./race.ts";
import { ALL_TRICKS, Rival, finishLine } from "./rival.ts";
import { SWING, Skater } from "./skater.ts";
import { Film, untone } from "./film.ts";
import type { Clip, Slot } from "./ownSound.ts";
import { Drift, Kites, Flashes, Flock, Splashes, Storm } from "./life.ts";
import { GROUND_TRICKS, RAMP_TRICKS, type Trick } from "./tricks.ts";
import { Particles } from "./particles.ts";
import type { Person } from "./skaters.ts";
import { Marks } from "./marks.ts";
import { undress } from "./scenery.ts";
import { Sky } from "./sky.ts";
import type { HouseSlot } from "./soundBank.ts";
import { EDGE, Street, loadKit } from "./street.ts";
import { Garage, modelsFor } from "./vehicles.ts";
import { Weather } from "./weather.ts";

export interface Hud {
  score: number;
  coins: number;
  multiplier: number;
  /** How much of the multiplier's time is left, 0 to 1. */
  comboLeft: number;
  /** How much of the magnet's time is left, 0 to 1. */
  magnetLeft: number;
  helmet: boolean;
  /** How full the turbo is, 0 to 1. Drains while in use. */
  fuel: number;
  turbo: boolean;
  /** Speed in km/h, and how hard they are pushing, from 0 to 1. */
  speed: number;
  pace: number;
  /** Set while a corner is waiting for the player to turn. */
  turn: "left" | "right" | null;
  stats: RunStats;
  race: RaceHud | null;
}

export interface RaceHud {
  /** 1 is in front. */
  place: number;
  of: number;
  /** Metres to the finish. */
  left: number;
  /** Seconds to the off, or 0 once it has gone. */
  countdown: number;
  /** Seconds left for whoever has not finished, or null while nobody has. */
  lastCall: number | null;
}

export interface RaceStart {
  seed: number;
  length: number;
  /** Seconds until the off. */
  countdown: number;
  /** This player's place in the line-up, from 0. */
  lane: number;
}

export type CrashCause = VehicleKind | "pothole" | "breaker";

export interface Result {
  score: number;
  stats: RunStats;
  cause: CrashCause;
  map: MapId;
}

export interface GameEvents {
  onHud(hud: Hud): void;
  onPop(text: string, points: number): void;
  /** Something funny happened. `big` ones are for crashes. */
  onMeme(sticker: Sticker, text: string, big: boolean): void;
  onOver(result: Result): void;
  /** How much of a road has loaded, 0 to 1, then null once it is ready. */
  onLoad(share: number | null): void;
  /** A road could not be loaded. */
  onTrouble(): void;
  /** This player's race is over. `time` is in milliseconds, or 0 if they ran out of time. */
  onRaceEnd(time: number, metres: number, coins: number): void;
}

type Mode = "demo" | "playing" | "paused" | "crashed";

interface Entry {
  item: Item;
  mesh: THREE.Object3D | null;
  z: number;
  /** Last time the skater was in this vehicle's way. */
  threatAt: number;
  passed: boolean;
  honked: boolean;
  /** Progress of a coin being pulled in by the magnet. */
  pull: number;
  done: boolean;
  /** Seconds since the turbo knocked this aside, and which way it went. */
  shoved: number;
  shoveTo: number;
  /** How far a turbo hit has knocked it along the road. */
  push: number;
  /** Nose-down from braking, 0 to 1. */
  dive: number;
}

const VIEW = 230;
const TICK = 1 / 120;
/** Milliseconds the graphics card may spend on one picture, which leaves some to spare at 60 a second. */
const BUDGET = 6.5;
/** How much quicker than usual a late trick may be done, so a press is not wasted. */
const HURRY = 0.7;
const COINS = 96;
/** Metres climbed between one announcement and the next. */
const HEIGHT_EVERY = 25;
/** Vehicles nearer than this cast shadows. */
const SHADE_NEAR = 44;
const SKATER_HALF = 0.24;
const COMBO_TIME = 6;
const MAGNET_TIME = 8;
/** Turbo: how long it lasts and how much faster it is. */
const TURBO_TIME = 3.6;
const TURBO_BOOST = 0.75;
/** One kick against the road: how long it takes, and the speed it adds. */
const PUSH_TIME = 0.62;
const PUSH_GAIN = 0.14;
/** Seconds of the fall that are shown before the menu, and how soon a tap can skip them. */
const FALL_TIME = 1.25;
const FALL_SKIP = 0.3;
/** In a race: seconds on the ground after a crash, and of safety after getting up. */
const RACE_FALL = 1.6;
const RACE_SAFE = 2.4;
/** Where a race lines up, best spread first. */
const LINE_UP = [2, 1, 3, 0, 4, 2];
/** Real seconds between moments of slow motion for a squeeze. */
const BULLET_REST = 8;
const BULLET_TIME = 0.42;
/** What a turbo does to each vehicle: how high it is thrown, and how many times it rolls. */
const TOSS: Record<VehicleKind, [number, number]> = {
  car: [3, 1], taxi: [3, 1], auto: [3.8, 2], jeep: [2.7, 1], tractor: [2, 1], bus: [1.3, 0.07], truck: [1.2, 0.07], camel: [0.5, 0], scooter: [0.6, 0],
};
/** Seconds before a corner that turning into it starts to count. */
const TURN_EARLY = 1;
/** How far round the corner is too late. */
const TURN_LATE = 0.4;
/** Seconds between squeals in a long drift. */
const SQUEAL = 0.75;
/** How far each pair of wheels is from the middle of the board. */
const TRUCK = 0.27;
const freshStats = (): RunStats => ({
  distance: 0, coins: 0, squeezes: 0, tricks: 0, ramps: 0, turbos: 0, shoves: 0, turns: 0, flights: 0, topSpeed: 0,
});

/** One road with everything on it, loaded and ready. */
interface World {
  map: GameMap;
  street: Street;
  sky: Sky;
  garage: Garage;
  light: THREE.WebGLRenderTarget;
  props: Record<PropKind, Part[]>;
}

const NO_SUN = new THREE.Color(0);
const DUST = { dry: 0xb0a48f, snow: 0xe6edf6, wet: 0x6c6a78, spark: 0xffc46a, smoke: 0x4d4944, sand: 0xc79f6e, spray: 0x9aa2b6, tyre: 0xd6d1c8 };

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly film: Film;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
  private readonly sun = new THREE.DirectionalLight();
  private readonly sunWay = new THREE.Vector3(0, 1, 0);
  /** Street light on the skater at night. */
  private readonly lamp = new THREE.PointLight(0xffdcb6, 0, 16, 1.6);
  private readonly fog = new THREE.Fog(0xffffff);
  private readonly pmrem: THREE.PMREMGenerator;
  private world: World | null = null;
  /** The road being loaded, so a slow one cannot replace a newer choice. */
  private wanted = "";
  private weather: Weather | null = null;
  private readonly rush = new Weather("rush");
  private readonly skater = new Skater();
  /** Tips the skater with the slope of the road. */
  private readonly mount = new THREE.Group();
  /** The highest they have been told about, in metres. */
  private toldHeight = 0;
  private readonly rivals = new Map<string, Rival>();
  /** Times are on the page's own clock, which keeps going while the tab is hidden. */
  private race: { length: number; offAt: number; lastCallAt: number; over: boolean } | null = null;
  private line: THREE.Group | null = null;
  private readonly sound = new Sound();
  private readonly chooser = new Chooser();
  private stickers = true;
  private muted = false;
  /** Already cheered for going flat out. */
  private flatOut = false;
  private readonly pickups = buildPickups();
  private readonly freeProps = new Map<PropKind, THREE.Object3D[]>();
  private readonly particles = new Particles();
  private readonly marks = new Marks();
  private readonly flashes = new Flashes();
  /** Every coin in view, drawn together. */
  private readonly coins = new THREE.InstancedMesh(this.pickups.coin[0].geometry, this.pickups.coin[0].material, COINS);
  private flock: Flock | null = null;
  private storm: Storm | null = null;
  private splashes: Splashes | null = null;
  private kites: Kites | null = null;
  private leaves: Drift | null = null;

  private mode: Mode = "demo";
  private planner: TrafficPlanner;
  private entries: Entry[] = [];
  private s = 0;
  private time = 0;
  private x = 0;
  private lean = 0;
  private slot = 2;
  /** Seconds into the current jump, or -1 on the ground. */
  private airTime = -1;
  private airLength = JUMP_TIME;
  private airHeight = JUMP_HEIGHT;
  /** Height carried over from the top of a ramp. */
  private airFrom = 0;
  private onRamp = 0;
  private trickTime = -1;
  /** Seconds it will take, a little quicker than usual if there is not much air left. */
  private trickLasts = 1;
  /** Asked for another while still busy with one. */
  private trickNext = false;
  /** The trick being done, and how many have been, to pick the next. */
  private trick: Trick = GROUND_TRICKS[0];
  private groundTricks = 0;
  private rampTricks = 0;
  private tricksInAir: Trick[] = [];
  /** Speed as a share of the road's own speed. Pushing raises it. */
  private pace = 1;
  private pushTime = -1;
  private pushQueued = false;
  private pushHeld = false;
  private brakeHeld = false;
  private braking = 0;
  /** How the current corner is going. */
  private cornering: "ahead" | "turned" | "wide" = "ahead";
  /** Which way the road points now, in radians. */
  private heading = 0;
  private carve = 0;
  /** Corners still in view behind. */
  private passed: Corner[] = [];
  private slide = 0;
  /** When the wheels last squealed in this drift, or null if they grip. */
  private squealAt: number | null = null;
  /** How far a corner has dragged the skater outwards. */
  private drift = 0;
  private fuel = 0;
  private turboUntil = 0;
  private turboPower = 0;
  private facing = 1;
  private jumpQueuedAt = -9;
  private crashAt = 0;
  private cause: CrashCause = "car";
  /** Which way the crash throws the skater. */
  private thrown: -1 | 1 = 1;
  private overSent = false;
  private safeUntil = 0;
  private helmet = false;
  private magnetUntil = 0;
  private score = 0;
  private stats = freshStats();
  private multiplier = 1;
  private comboUntil = 0;
  private coinStreak = 0;
  private lastCoinAt = -9;
  private closeSide: [number, number] = [-9, -9];
  private lastSqueezeAt = -9;
  /** Real seconds left of a slow moment, and since the last one. */
  private bullet = 0;
  private sinceBullet = 99;
  /** Which side the camera swings to, and how far round it is, 0 to 1. */
  private orbitSide: -1 | 1 = 1;
  private orbit = 0;
  private orbitRoom = 1;
  /** Jolt at the start of a turbo or a crash, 0 to 1. */
  private punch = 0;
  private travelledBefore = 0;

  private frame = 0;
  private last = 0;
  private hudAt = 0;
  /** Recent gaps between pictures, and the usual one on this screen, in seconds. */
  private readonly gaps: number[] = [];
  private period = 1 / 60;
  /** Pictures that came late lately, and how many to wait before judging again. */
  private late = 0;
  /** How things were before quality was last lowered, to see whether that helped. */
  private before: { late: number; sharpness: number; quality: number; budget: number } | null = null;
  private settling = 90;
  /** What the last cut in quality was meant to cure. Null once cuts are known not to help. */
  /** Milliseconds a picture may take. Shrinks whenever real play turns out slower than the quick test. */
  private budget = BUDGET;
  /** Dots drawn for each dot of the page. Set from the size of the screen. */
  private sharpness = 0;
  private menuView = 1;
  private baseFov = 56;
  /** Where the menu panel starts, as a share of the screen height. */
  /** The part of the picture a menu leaves free: from the left, and from the top. */
  private free = { across: 1, down: 1 };
  /** The poster hides the road, so there is nothing to draw. */
  private covered = true;
  private shake = 0;
  private disposed = false;

  /** Lets the demo skater drive a real run. Used for testing. */
  autopilot = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly signFont: string,
    private map: GameMap,
    private readonly events: GameEvents,
    private readonly calm: boolean,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.film = new Film(this.renderer, calm);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.fog = this.fog;
    this.sun.target.position.set(0, 0, -20);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.022;
    Object.assign(this.sun.shadow.camera, { left: -32, right: 32, top: 34, bottom: -34, near: 1, far: 150 });
    this.lamp.position.set(0.5, 5, 2.4);
    this.scene.add(this.sun, this.sun.target, this.lamp, this.mount);
    this.mount.add(this.skater.root);

    this.planner = new TrafficPlanner(map.rules);
    this.rush.object.visible = false;
    this.scene.add(this.rush.object);

    this.scene.add(this.marks.object, this.particles.object, this.flashes.object, this.coins);
    Object.assign(this.coins, { frustumCulled: false, castShadow: true, count: 0 });
    this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Checking for mistakes in shaders makes the page wait for each one.
    this.renderer.debug.checkShaderErrors = false;

    this.resize();
    window.addEventListener("resize", this.resize);
    this.frame = requestAnimationFrame(this.loop);
    void this.load(map);
  }

  // Controls -----------------------------------------------------------------

  /** Moves to another road and shows it behind the menu. */
  setMap(map: GameMap) {
    if (map.id !== this.wanted) void this.load(map);
    else if (this.ready()) this.showDemo();
  }

  /** Whether the chosen road can be skated yet. */
  ready() {
    return this.world !== null && this.world.map.id === this.wanted;
  }

  /** Fetches a road, then swaps it in all at once. The old one stays up meanwhile. */
  private async load(map: GameMap) {
    this.wanted = map.id;
    const current = () => !this.disposed && this.wanted === map.id;
    if (this.world?.map.id === map.id) {
      this.events.onLoad(null);
      this.showDemo();
      return;
    }
    this.events.onLoad(0);
    try {
      const [kit, sky, garage] = await Promise.all([
        loadKit(map, modelsFor(map), (share) => current() && this.events.onLoad(share * 0.98)),
        Sky.load(map, this.film.works),
        Garage.load(map),
      ]);
      if (!current()) {
        sky.dispose();
        garage.dispose();
        return;
      }
      const world: World = {
        map, sky, garage,
        street: new Street(map, this.signFont, kit),
        light: this.pmrem.fromEquirectangular(sky.light),
        props: { ...this.pickups, ...buildHazards(map, kit) },
      };
      await this.warm(world);
      if (!current()) {
        this.discard(world);
        return;
      }
      this.leave();
      this.world = world;
      this.map = map;
      this.scene.add(world.street.root, sky.root);
      this.dress(world);
      this.tidy(world);
      this.showDemo();
      this.animate(0);
      this.aimCamera(0);
      this.rehearseExtras();
      this.tune();
      this.last = 0;
      this.events.onLoad(null);
      this.sound.setRoad(map.id);
    } catch (error) {
      if (!current()) return;
      this.wanted = "";
      this.events.onLoad(null);
      this.events.onTrouble();
      console.error(error);
    }
  }

  /** Takes down the current road. */
  private leave() {
    this.clearRoad();
    const { world } = this;
    if (!world) return;
    this.world = null;
    for (const kind of ["pothole", "breaker"] as const) {
      this.freeProps.get(kind)?.forEach((mesh) => mesh.removeFromParent());
      this.freeProps.delete(kind);
    }
    this.discard(world);
  }

  /**
   * Hands everything on a road to the graphics card before it is shown, so
   * nothing stutters the first time it comes into view.
   */
  private async warm(world: World) {
    const stage = new THREE.Group();
    stage.visible = false;
    stage.add(world.street.root, world.sky.root, ...world.garage.samples());
    for (const kind of Object.keys(world.props) as PropKind[]) {
      for (const { geometry, material } of world.props[kind]) stage.add(new THREE.Mesh(geometry, material));
    }
    this.scene.environment ??= world.light.texture;
    this.scene.add(stage);
    await this.film.compile(this.scene, this.camera);
    const textures = new Set<THREE.Texture>();
    stage.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const value of Object.values(o.material as THREE.Material)) if (value instanceof THREE.Texture) textures.add(value);
    });
    let since = performance.now();
    for (const texture of textures) {
      this.renderer.initTexture(texture);
      // Let the page breathe every so often.
      if (performance.now() - since < 8) continue;
      await new Promise((next) => setTimeout(next));
      since = performance.now();
    }
    await this.rehearse(stage);
    stage.removeFromParent();
  }

  /** Draws every part of a hidden stage once, a few at a time, so the menu keeps moving. */
  private async rehearse(stage: THREE.Group) {
    const parts: THREE.Mesh[] = [];
    stage.traverse((o) => { if (o instanceof THREE.Mesh) parts.push(o); });
    const own = new Map<THREE.Object3D, boolean>();
    stage.traverse((o) => { own.set(o, o.visible); });
    for (let i = 0; i < parts.length; i += 14) {
      if (this.disposed) return;
      const some = new Set<THREE.Object3D>(parts.slice(i, i + 14));
      const others = this.scene.children.filter((o) => o !== stage && !(o instanceof THREE.Light) && o.visible);
      for (const o of others) o.visible = false;
      stage.traverse((o) => { o.visible = !(o instanceof THREE.Mesh) || some.has(o); });
      this.film.prime(this.scene, this.camera);
      stage.visible = false;
      for (const o of others) o.visible = true;
      await new Promise((next) => setTimeout(next));
    }
    for (const [o, visible] of own) o.visible = visible;
    stage.visible = false;
  }

  /** The same for the few things that belong to every road but are not always in view. */
  private rehearseExtras() {
    const hidden: THREE.Object3D[] = [];
    // Kites and the like may be out of the camera's sight just now, but must be ready all the same.
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled && o !== this.world?.street.root) {
        culled.push(o);
        o.frustumCulled = false;
      }
      if (o.visible || o === this.world?.street.root) return;
      hidden.push(o);
      o.visible = true;
    });
    this.coins.count = 1;
    this.film.prime(this.scene, this.camera);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  /** Finds out how fast the graphics card draws this road, and picks a sharpness it can keep up with. */
  private tune() {
    if (!this.film.works || document.hidden) return;
    this.film.quality = 2;
    this.sharpness = 0;
    this.resize();
    const take = { travel: 0.3, rider: new THREE.Vector3(0, 0.85, 0), punch: 0, time: 0, sun: { way: new THREE.Vector3(0.1, 0.2, -1), hue: this.world?.sky.glare ?? NO_SUN } };
    for (let tries = 0; tries < 3; tries++) {
      const cost = this.film.time(this.scene, this.camera, take);
      if (cost <= this.budget) return;
      if (this.sharpness <= 0.76) {
        this.film.quality = 1;
        return;
      }
      // About a third of the cost does not depend on how many dots there are.
      const fixed = cost / 3;
      const share = Math.max(0.35, (this.budget - fixed) / (cost - fixed));
      this.sharpness = Math.max(0.75, this.sharpness * Math.sqrt(share));
      this.resize();
    }
  }

  /** Gives back the memory of everything the new road has no use for. */
  private tidy(world: World) {
    const materials = new Set<THREE.Material>();
    const shapes = new Set<THREE.BufferGeometry>();
    const note = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.Mesh)) return;
      shapes.add(o.geometry as THREE.BufferGeometry);
      for (const material of [o.material, o.customDepthMaterial].flat()) if (material) materials.add(material as THREE.Material);
    };
    this.scene.traverse(note);
    for (const vehicle of world.garage.samples()) vehicle.traverse(note);
    for (const { geometry, material } of Object.values(world.props).flat()) {
      shapes.add(geometry);
      materials.add(material);
    }
    undress(materials);
    letGo(new Set([...materials].flatMap(picturesOf)), shapes);
  }

  private discard(world: World) {
    world.street.dispose();
    world.sky.dispose();
    world.garage.dispose();
    world.light.dispose();
    for (const kind of ["pothole", "breaker"] as const) {
      for (const { geometry, material } of world.props[kind]) {
        geometry.dispose();
        // Painted for this road alone. Photographs are shared, and freed by `tidy`.
        for (const picture of picturesOf(material)) if (picture instanceof THREE.CanvasTexture) picture.dispose();
        material.dispose();
      }
    }
  }

  /** Lets the skater cruise on their own behind the menu. */
  showDemo() {
    this.race = null;
    this.reset();
    this.mode = "demo";
  }

  /** Lines up for a race on a road everyone shares. */
  startRace({ seed, length, countdown, lane }: RaceStart) {
    if (!this.ready()) return false;
    this.sound.unlock();
    this.reset(seededRandom(seed));
    this.slot = LINE_UP[lane % LINE_UP.length];
    this.x = slotX(this.slot);
    this.race = { length, offAt: performance.now() + countdown * 1000, lastCallAt: 0, over: false };
    if (!this.line) {
      this.line = finishLine(this.signFont, EDGE);
      this.scene.add(this.line);
    }
    for (const rival of this.rivals.values()) rival.reset();
    // Drawn once now, while everyone is standing still, so none of it can cause a hitch later.
    const hidden = [this.line, ...[...this.rivals.values()].map((r) => r.root)];
    for (const o of hidden) o.visible = true;
    this.film.prime(this.scene, this.camera);
    for (const o of hidden) o.visible = false;
    this.mode = "playing";
    this.sendHud();
    return true;
  }

  /** Someone has finished, so the rest have this many seconds. */
  lastCall(seconds: number) {
    if (this.race && !this.race.lastCallAt) this.race.lastCallAt = performance.now() + seconds * 1000;
  }

  /** The other players in the room. */
  setRivals(list: { id: string; name: string; person: Person }[]) {
    for (const [id, rival] of this.rivals) {
      if (list.some((r) => r.id === id && r.name === rival.name)) continue;
      rival.dispose();
      this.rivals.delete(id);
    }
    for (const { id, name, person } of list) {
      let rival = this.rivals.get(id);
      if (!rival) {
        rival = new Rival(name, this.signFont);
        this.rivals.set(id, rival);
        this.scene.add(rival.root);
      }
      rival.wear(person);
    }
  }

  moveRival(id: string, move: Move) {
    if (this.race) this.rivals.get(id)?.hear(move);
  }

  /** How far another player has come. */
  rivalMetres(id: string) {
    return this.rivals.get(id)?.metres ?? 0;
  }

  /** What the others need to draw this player, or null outside a race. */
  report(): Move | null {
    if (!this.race) return null;
    const y = this.height();
    return {
      s: this.s, x: this.x, y, speed: this.speed(), ...this.riding(y), trick: this.trickTime < 0 ? 0 : ALL_TRICKS.indexOf(this.trick) + 1,
      fall: this.mode === "crashed" ? this.time - this.crashAt : -1, side: this.thrown, helmet: this.helmet ? 1 : 0,
    };
  }

  start() {
    if (!this.ready()) return false;
    this.race = null;
    this.sound.unlock();
    this.reset();
    this.mode = "playing";
    this.sendHud();
    return true;
  }

  /** Sets the light, haze and weather for the current map. */
  private dress({ map, light, sky }: World) {
    sky.use();
    this.sun.color.set(map.light.sun);
    this.sun.intensity = map.light.sunPower;
    this.scene.environment = light.texture;
    this.scene.environmentIntensity = map.light.sky;
    this.scene.background = new THREE.Color(map.haze.color);
    this.renderer.toneMappingExposure = map.light.exposure;
    this.lamp.intensity = map.night ? 17 : 0;
    this.fog.color.set(map.haze.color);
    if (this.film.works) this.fog.color.copy(untone(this.fog.color, map.light.exposure));
    this.film.look({
      exposure: map.light.exposure,
      floor: (map.night ? 0.75 : map.weather === "snow" ? 2.1 : 1.7) / map.light.exposure,
      glow: map.night ? 0.16 : 0.13,
      wet: map.weather === "rain" ? 0.85 : 0,
    });
    this.flock?.dispose();
    this.flock = Flock.lives(map.id) ? new Flock(map.id) : null;
    this.storm?.dispose();
    this.storm = map.weather === "rain" && !this.calm ? new Storm() : null;
    this.splashes?.dispose();
    this.splashes = map.weather === "rain" ? new Splashes() : null;
    this.kites?.dispose();
    this.kites = Kites.fly(map.id) ? new Kites(map.id) : null;
    this.leaves?.dispose();
    this.leaves = Drift.blows(map.id) && !this.calm ? new Drift(map.id) : null;
    for (const thing of [this.flock, this.storm, this.splashes, this.kites, this.leaves]) if (thing) this.scene.add(thing.object);
    const { weather } = map;
    if (this.weather) {
      this.weather.object.removeFromParent();
      this.weather.dispose();
    }
    this.weather = weather ? new Weather(weather) : null;
    if (this.weather) this.scene.add(this.weather.object);
  }

  private reset(random?: () => number) {
    this.clearRoad();
    this.planner = new TrafficPlanner(this.map.rules, random);
    this.s = 0;
    this.x = 0;
    this.lean = 0;
    this.slot = 2;
    this.airTime = -1;
    this.airFrom = 0;
    this.onRamp = 0;
    this.trickTime = -1;
    this.groundTricks = this.rampTricks = 0;
    this.tricksInAir = [];
    this.bullet = 0;
    this.sinceBullet = 99;
    this.orbit = this.punch = 0;
    this.flock?.reset();
    this.pace = 1;
    this.pushTime = -1;
    this.pushQueued = this.pushHeld = this.brakeHeld = false;
    this.braking = 0;
    this.cornering = "ahead";
    this.heading = 0;
    this.passed = [];
    this.carve = this.slide = this.drift = 0;
    this.squealAt = null;
    this.marks.clear();
    this.toldHeight = 0;
    this.fuel = 0;
    this.turboUntil = 0;
    this.turboPower = 0;
    this.jumpQueuedAt = -9;
    this.score = 0;
    this.stats = freshStats();
    this.multiplier = 1;
    this.comboUntil = 0;
    this.magnetUntil = 0;
    this.safeUntil = 0;
    this.helmet = false;
    this.overSent = false;
    this.closeSide = [-9, -9];
    this.flatOut = false;
    this.stopSong();
    this.skater.reset();
  }

  move(direction: -1 | 1) {
    if (this.mode !== "playing") return;
    const corner = this.corner();
    if (direction === corner.side && this.turnDue()) {
      this.cornering = "turned";
      this.sendHud();
      // Once in the corner the key only turns. Before it, it still changes lane.
      if (this.s >= corner.s) return;
    }
    this.slot = THREE.MathUtils.clamp(this.slot + direction, 0, SLOTS - 1);
  }

  /** Kicks against the road to go faster. */
  push() {
    if (this.mode === "playing") this.pushQueued = true;
  }

  /** Keeps kicking, or dragging the tail to slow down, for as long as it is held. */
  hold(control: "push" | "brake", on: boolean) {
    if (control === "push") this.pushHeld = on;
    else this.brakeHeld = on;
  }

  /** Jumps from the ground. Pressed again in the air, does a trick. */
  jump() {
    if (this.skipFall() || this.mode !== "playing") return;
    if (!this.flip()) this.jumpQueuedAt = this.time;
  }

  /** Starts a trick if there is time to finish it before landing. */
  flip() {
    if (this.mode !== "playing" || this.airTime < 0) return false;
    if (this.trickTime >= 0) {
      this.trickNext = this.tricksInAir.length < 1;
      return true;
    }
    const high = this.soaring();
    const next = high ? RAMP_TRICKS[this.rampTricks % RAMP_TRICKS.length] : GROUND_TRICKS[this.groundTricks % GROUND_TRICKS.length];
    const left = this.airLength - this.airTime - 0.02;
    if (left < next.time * HURRY) return false;
    if (high) this.rampTricks++;
    else this.groundTricks++;
    this.trick = next;
    this.trickLasts = Math.min(next.time, left);
    this.trickTime = 0;
    return true;
  }

  /** Whether this flight is off a ramp. */
  private soaring() {
    return this.airTime >= 0 && this.airLength === RAMP_TIME;
  }

  /** Goes straight to the menu once the crash has been seen. */
  private skipFall() {
    if (this.mode !== "crashed" || this.race || this.overSent || this.time - this.crashAt < FALL_SKIP) return false;
    this.finish();
    return true;
  }

  /** On a phone one tap does the useful thing: a push, or a trick in the air. */
  tap() {
    if (this.skipFall()) return;
    if (this.airTime >= 0) this.flip();
    else this.push();
  }

  /** Burns a full tank: much faster, and traffic gets shoved aside. */
  turbo() {
    if (this.mode !== "playing" || this.fuel < 1) return false;
    this.fuel = 0;
    this.turboUntil = this.time + TURBO_TIME;
    this.stats.turbos++;
    this.punch = 1;
    this.shake = Math.max(this.shake, 0.5);
    this.events.onPop("Turbo", 0);
    this.react("turbo");
    return true;
  }

  /** Tells the camera where the menu is not, as shares of the screen from the left and the top. */
  setFree(across: number, down: number) {
    this.free = { across: THREE.MathUtils.clamp(across, 0.4, 1), down: THREE.MathUtils.clamp(down, 0.2, 1) };
  }

  /** While something covers the whole road, nothing is drawn, which keeps menus quick and laptops cool. */
  cover(on: boolean) {
    if (this.covered && !on) {
      this.last = 0;
      this.settling = Math.max(this.settling, 90);
    }
    this.covered = on;
  }

  /** Changes who is skating. Resolves once their model has loaded. */
  setSkater(person: Person) {
    return this.skater.wear(person);
  }

  pause() {
    // The others would not wait.
    if (this.mode !== "playing" || this.race) return false;
    this.mode = "paused";
    this.pushHeld = this.brakeHeld = false;
    this.sound.rolling(0, 0);
    this.stopSong();
    return true;
  }

  resume() {
    if (this.mode === "paused") {
      this.sound.unlock();
      this.mode = "playing";
      // Paused in the middle of a flight.
      if (this.airTime >= 0) this.startFlightSong();
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.sound.setMuted(muted);
  }

  /** Music or a sound of the player's own. */
  setSong(slot: Slot, clip: Clip | null) {
    this.sound.setSong(slot, clip);
  }

  /** Turns the game's own tune for jumps or drifts on or off. */
  setHouseSong(slot: HouseSlot, on: boolean) {
    this.sound.setHouse(slot, on);
  }

  /** Lets the player hear a song from the menu. Call it from a click, even if the song is still being read. */
  trySong(slot: Slot | null) {
    this.sound.unlock();
    this.stopSong();
    if (slot && this.sound.sing(slot)) this.sound.fadeSong();
  }

  stopSong() {
    this.sound.endSong();
    this.sound.duck(null);
  }

  /** Turns the stickers on or off. */
  setMemes(on: boolean) {
    this.stickers = on;
  }

  /** The song of a jump. It stops when they land. */
  private startFlightSong() {
    this.sound.sing("fly");
  }

  /** Slaps a joke on this moment, if there has been a break since the last one. */
  private react(moment: Moment, cause?: CrashCause) {
    const own = moment === "crash" && this.sound.sing("crash");
    if (own) this.sound.fadeSong();
    if (!this.stickers) return;
    const meme = this.chooser.pick(moment, performance.now() / 1000, cause);
    if (!meme) return;
    // The player's own sound does the talking.
    this.events.onMeme(meme.sticker, own ? "" : meme.text, moment === "crash");
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.resize);
    this.sound.dispose();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      }
    });
    this.leave();
    for (const rival of this.rivals.values()) rival.dispose();
    for (const thing of [this.flock, this.storm, this.splashes, this.kites, this.leaves, this.flashes, this.film]) thing?.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }

  // Loop ---------------------------------------------------------------------

  private loop = (now: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    if (!this.world || this.covered) return;
    const real = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    this.easeQuality(real);
    const dt = Math.min(0.07, this.steady(real));
    if (this.race && !this.race.over) this.referee(this.race);

    if (this.mode !== "paused") {
      // Small steps, so nothing fast can skip past the skater. They always add up to exactly
      // the time that has passed: a step too many or too few each picture looks like a stutter.
      const span = dt * this.timeScale(dt);
      const steps = Math.ceil(span / TICK - 0.01);
      for (let i = 0; i < steps; i++) this.tick(span / steps);
      this.animate(span);
    }
    this.aimCamera(dt);
    this.film.render(this.scene, this.camera, {
      travel: Math.max(0, this.s - this.travelledBefore),
      rider: this.skater.root.position.clone().add(new THREE.Vector3(0, 0.85, 0)),
      punch: this.punch,
      sun: { way: this.sunWay, hue: this.world?.sky.glare ?? NO_SUN },
      time: now / 1000,
    });
    this.travelledBefore = this.s;

    if (this.mode === "playing" && now - this.hudAt > 80) {
      this.hudAt = now;
      this.sendHud();
    }
  };

  /** Screens show pictures at an even beat, but the clock reads a little early or late. This is the beat. */
  private steady(real: number) {
    if (real > 0 && real < 0.1) {
      this.gaps.push(real);
      if (this.gaps.length > 40) this.gaps.shift();
      if (this.gaps.length % 10 === 0) this.period = [...this.gaps].sort((a, b) => a - b)[Math.floor(this.gaps.length * 0.3)];
    }
    const beats = Math.max(1, Math.round(real / this.period));
    return real > 0 && Math.abs(real - beats * this.period) < this.period * 0.25 ? beats * this.period : real;
  }

  /** How fast time runs. The road, the traffic and the rider all slow together, so nothing gets harder. */
  private timeScale(dt: number) {
    this.sinceBullet += dt;
    this.bullet = Math.max(0, this.bullet - dt);
    const { smoothstep } = THREE.MathUtils;
    // In a race everyone's time has to run alike.
    if (this.race) return 1;
    if (this.mode === "crashed") {
      if (this.calm) return 0.8;
      const t = this.time - this.crashAt;
      return THREE.MathUtils.lerp(0.2, 0.85, smoothstep(t, 0.12, 0.5));
    }
    if (this.mode !== "playing" || this.calm) return 1;
    let slow = 1;
    if (this.soaring()) {
      const f = this.airTime / this.airLength;
      slow = 1 - 0.6 * smoothstep(f, 0.05, 0.16) * (1 - smoothstep(f, 0.66, 0.92));
    }
    return this.bullet > 0 ? Math.min(slow, 1 - 0.68 * this.slowed() ** 0.6) : slow;
  }

  /** How deep into a slow moment, 0 to 1. */
  private slowed() {
    return this.bullet > 0 ? Math.sin(Math.min(1, this.bullet / BULLET_TIME) * Math.PI * 0.5) : 0;
  }

  private tick(dt: number) {
    this.time += dt;
    const live = this.mode === "playing";
    const speed = this.speed();

    clock.value += dt;
    if (this.waiting()) {
      // On the start line. Lanes can still be changed.
      this.x += THREE.MathUtils.clamp(slotX(this.slot) - this.x, -dt * 6, dt * 6);
    } else if (this.mode !== "crashed") {
      this.s += speed * dt;
      this.heading += curvatureAt(this.s, this.bends(), this.map.winding) * speed * dt;
      // Riding fast is worth more.
      if (live) this.score += speed * dt * this.multiplier * Math.max(1, this.pace);
      if (!live || this.autopilot) this.steer(speed);
      this.updatePace(dt, live);
      this.updateCorner(dt, live);

      // Moves get quicker with speed, so a lane change covers the same road.
      const step = (SLOT_WIDTH / this.map.rules.stepTime) * this.pace * dt;
      this.x += THREE.MathUtils.clamp(slotX(this.slot) + this.drift - this.x, -step, step);

      if (this.airTime >= 0) {
        // A ramp throws you the same distance at any pace, past the same traffic.
        const pace = this.soaring() ? this.pace : 1;
        this.airTime += dt * pace;
        this.updateTrick(dt * pace);
        // Behind the menu, and when testing, tricks happen by themselves.
        if ((!live || this.autopilot) && this.trickTime < 0 && this.airTime > 0.1 && this.tricksInAir.length < 2) this.stunt();
        if (this.airTime >= this.airLength) this.land();
      } else if (this.time - this.jumpQueuedAt < 0.14) {
        this.takeOff(JUMP_TIME, JUMP_HEIGHT);
        if (this.mode === "playing") this.startFlightSong();
      }
      if (this.multiplier > 1 && this.time > this.comboUntil) this.multiplier = 1;

      const burning = this.time < this.turboUntil;
      const before = this.turboPower;
      this.turboPower = THREE.MathUtils.clamp(before + (burning ? dt * 5 : -dt * 2.5), 0, 1);
      // A moment of safety when it runs out, to find a gap again.
      if (burning) this.safeUntil = Math.max(this.safeUntil, this.turboUntil + 1.2);
      this.stats.distance = Math.floor(this.s);
      if (this.mode === "playing") this.tellHeight();
      this.stats.topSpeed = Math.max(this.stats.topSpeed, Math.floor(speed * 3.6));
    } else {
      // Everything stops where it is, so the crash stays in view.
      if (this.race) {
        if (this.time - this.crashAt > RACE_FALL) this.getUp();
      } else if (!this.overSent && this.time - this.crashAt > FALL_TIME) this.finish();
    }

    for (const item of this.planner.planUntil(this.s + VIEW + 10)) {
      this.entries.push({
        item, mesh: null, z: -VIEW, threatAt: -9, passed: false, honked: false, pull: 0, done: false,
        shoved: -1, shoveTo: 1, push: 0, dive: 0,
      });
    }
    for (const entry of this.entries) this.updateEntry(entry, dt, speed);
    if (this.entries.some((e) => e.done)) this.entries = this.entries.filter((e) => !e.done);
  }

  /** On a road that climbs, says how high they have come. */
  private tellHeight() {
    const { climb, from = 0 } = this.map.winding;
    if (!climb || hillAt(this.s, this.map.winding).height < this.toldHeight + HEIGHT_EVERY) return;
    this.toldHeight += HEIGHT_EVERY;
    this.events.onPop(`${(from + this.toldHeight).toLocaleString("en-IN")} m up`, 0);
  }

  /** Whether the race has yet to start. */
  private waiting() {
    return this.race !== null && performance.now() < this.race.offAt;
  }

  /** Back on the board after a crash in a race. */
  private getUp() {
    this.skater.reset();
    this.mode = "playing";
    this.airTime = this.trickTime = -1;
    this.airFrom = this.onRamp = 0;
    this.tricksInAir = [];
    this.pace = PACE_MIN;
    this.multiplier = 1;
    this.pushTime = -1;
    this.pushQueued = false;
    this.safeUntil = this.time + RACE_SAFE;
    this.sendHud();
  }

  /** Ends this player's race at the line, or when time runs out. */
  private referee(race: NonNullable<Game["race"]>) {
    const now = performance.now();
    const there = this.s >= race.length;
    if (!there && (race.lastCallAt === 0 || now < race.lastCallAt)) return;
    const won = there && this.raceHud()?.place === 1;
    race.over = true;
    if (this.mode === "crashed") this.getUp();
    // They ride on by themselves behind the results.
    this.mode = "demo";
    this.turboUntil = 0;
    this.sound.rolling(0, 0);
    this.react(won ? "win" : "lose");
    this.events.onRaceEnd(there ? Math.max(1, Math.round(now - race.offAt)) : 0, Math.floor(Math.min(this.s, race.length)), this.stats.coins);
  }

  private raceHud(): RaceHud | null {
    const { race } = this;
    if (!race) return null;
    const now = performance.now();
    const others = [...this.rivals.values()].map((r) => r.metres);
    return {
      place: 1 + others.filter((m) => m > this.s).length,
      of: others.length + 1,
      left: Math.max(0, Math.ceil(race.length - this.s)),
      countdown: Math.max(0, Math.ceil((race.offAt - now) / 1000)),
      lastCall: race.lastCallAt ? Math.max(0, Math.ceil((race.lastCallAt - now) / 1000)) : null,
    };
  }

  private speed() {
    if (this.mode === "crashed" || this.waiting()) return 0;
    return speedAt(this.s, this.map.rules) * (this.pace + TURBO_BOOST * this.turboPower);
  }

  private updatePace(dt: number, live: boolean) {
    const grounded = this.airTime < 0;
    const wantsPush = this.pushQueued || (this.pushHeld && this.pace < PACE_MAX - PUSH_GAIN * 0.6);
    if (this.pushTime < 0 && wantsPush && live && grounded && this.slide === 0 && this.turboPower < 0.1) {
      this.pushTime = 0;
      this.pushQueued = false;
    }
    if (this.pushTime >= 0) {
      const before = this.pushTime;
      this.pushTime += dt;
      // The speed comes while the foot is on the road.
      if (before < PUSH_TIME * 0.25 && this.pushTime >= PUSH_TIME * 0.25) {
        this.sound.push();
      }
      if (this.pushTime > PUSH_TIME * 0.25 && this.pushTime < PUSH_TIME * 0.65) {
        this.pace += (PUSH_GAIN / (PUSH_TIME * 0.4)) * dt;
      }
      if (this.pushTime >= PUSH_TIME || !grounded) this.pushTime = -1;
    }
    const brake = this.brakeHeld && live && grounded && this.turboPower < 0.1;
    this.braking = THREE.MathUtils.clamp(this.braking + (brake ? dt * 7 : -dt * 7), 0, 1);
    if (brake) this.pace -= dt * 0.9;
    // Left alone, it drifts back to the speed of the road.
    else this.pace += this.pace > 1 ? -Math.min(dt * 0.04, this.pace - 1) : Math.min(dt * 0.25, 1 - this.pace);
    this.pace = THREE.MathUtils.clamp(this.pace, PACE_MIN, PACE_MAX);
    // Holding the key stops just short of the very top.
    if (!this.flatOut && live && this.mode === "playing" && this.pace > PACE_MAX - PUSH_GAIN * 0.6) {
      this.flatOut = true;
      this.react("speed");
    } else if (this.pace < 1.2) this.flatOut = false;
  }

  private finish() {
    this.overSent = true;
    this.events.onOver({ score: Math.floor(this.score), stats: { ...this.stats }, cause: this.cause, map: this.map.id });
  }

  // Corners ------------------------------------------------------------------

  private corner() {
    return this.planner.corners[0];
  }

  /** Whether turning now would count. */
  private turnDue() {
    const { s, length } = this.corner();
    return this.cornering === "ahead" && this.s > s - this.speed() * TURN_EARLY && this.s < s + length * TURN_LATE;
  }

  private updateCorner(dt: number, live: boolean) {
    const corner = this.corner();
    const into = this.s - corner.s;
    const inside = into > 0 && into < corner.length;
    // The demo and the autopilot never miss.
    if (inside && this.cornering === "ahead" && (!live || this.autopilot)) this.cornering = "turned";

    if (inside && this.cornering === "ahead") {
      // Not turning yet, so the corner drags them towards the outside.
      this.drift = -corner.side * SLOT_WIDTH * 0.75 * (into / (corner.length * TURN_LATE));
      if (into > corner.length * TURN_LATE) this.runWide(corner.side);
    } else {
      this.drift *= Math.exp(-dt * 7);
    }

    const sliding = inside && this.cornering === "turned" && into < corner.length * 0.86;
    const slide = sliding ? corner.side : 0;
    if (!sliding) this.squealAt = null;
    else if (live && this.airTime < 0) this.squeal();
    this.slide += THREE.MathUtils.clamp(slide - this.slide, -dt * 5, dt * 5);

    if (into > corner.length && this.cornering !== "ahead" && this.planner.corners.length > 1) {
      if (this.cornering === "turned" && live) {
        this.stats.turns++;
        this.thrill("Nice drift", 80);
      }
      this.cornering = "ahead";
      this.passed.push(corner);
      if (this.passed.length > 2) this.passed.shift();
      this.planner.corners.shift();
    }
  }

  /** Drifting: the wheels squeal all the way round, and the song for it starts. */
  private squeal() {
    if (this.squealAt === null) {
      this.sound.skid();
      this.shake = Math.max(this.shake, 0.3);
      if (this.sound.sing("turn")) this.sound.fadeSong();
      // The player's own sound does the talking.
      if (!this.sound.hasOwn("turn")) this.react("turn");
    } else if (this.time - this.squealAt > SQUEAL) this.sound.skid(0.8);
    else return;
    this.squealAt = this.time;
  }

  /** Smoke off the wheels, and the lines they leave. */
  private burnRubber(dt: number, speed: number) {
    const heel = this.skater.heel(new THREE.Vector3());
    if (Math.random() < dt * 75) {
      const color = this.wetOrSoft() ? this.dust() : DUST.tyre;
      this.particles.burst(heel, 5, color, true, 0.7, { carried: speed * 0.18, big: 3.2 });
    }
    // Snow does not hold a tyre mark.
    if (this.map.weather === "snow") return;
    const across = Math.sin(this.slide * SWING) * TRUCK;
    const along = Math.cos(this.slide * SWING) * TRUCK;
    this.marks.draw(0, this.x + across, this.s + along);
    this.marks.draw(1, this.x - across, this.s - along);
  }

  /** Missed the turn: hits the kerb, and loses speed and the multiplier. */
  private runWide(side: -1 | 1) {
    this.cornering = "wide";
    this.slot = side > 0 ? 0 : SLOTS - 1;
    this.pace = PACE_MIN;
    this.multiplier = 1;
    this.shake = Math.max(this.shake, 0.7);
    this.sound.bump();
    this.burst(new THREE.Vector3(this.x - side * 0.5, 0.2, 0), 26, DUST.dry);
    this.events.onPop("Too wide", 0);
    this.sendHud();
  }

  /** Every corner that can be seen. */
  private bends() {
    return [...this.passed, ...this.planner.corners];
  }

  /** Bends the picture to the shape of the road. */
  private showRoad(world: World) {
    const { winding } = this.map;
    const corners = this.bends();
    const here = hillAt(this.s, winding);
    layRoad(
      (d) => curvatureAt(this.s + d, corners, winding),
      (d) => hillAt(this.s + d, winding).height - here.height,
    );
    this.mount.rotation.x = Math.atan(here.slope);
    travelled.value = this.s;
    riderAt.value = this.x;
    const last = this.passed.at(-1);
    const near = last && this.s - last.s - last.length < 20 ? last : this.corner();
    world.street.setCorner(near, this.s);
    world.sky.turn(this.heading, this.scene, this.sunWay);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunWay, 75);
  }

  private height() {
    if (this.airTime < 0) return this.onRamp;
    const drop = this.airFrom * Math.max(0, 1 - this.airTime / (this.airLength * 0.6));
    return arc(this.airTime, this.airLength, this.airHeight) + drop;
  }

  private takeOff(length: number, height: number) {
    this.airFrom = this.onRamp;
    this.onRamp = 0;
    this.airTime = 0;
    this.airLength = length;
    this.airHeight = height;
    this.trickTime = -1;
    this.trickNext = false;
    this.tricksInAir = [];
    this.jumpQueuedAt = -9;
  }

  private land() {
    const high = this.soaring();
    this.airTime = -1;
    this.airFrom = 0;
    this.trickTime = -1;
    if (this.mode === "playing") {
      this.sound.landSong();
      this.sound.land();
    }
    const done = this.tricksInAir;
    if (done.length && this.mode === "playing") {
      const points = done.reduce((sum, trick) => sum + trick.points, 0) * done.length;
      this.thrill(done.map(({ name }) => name).join(" + "), points);
      this.fuel = Math.min(1, this.fuel + 0.06 * done.length);
      if (high) this.react("trick");
    }
    this.tricksInAir = [];
    // Coming down from a height, everything jumps.
    if (high && this.mode === "playing") {
      this.shake = Math.max(this.shake, 0.6);
      this.burst(new THREE.Vector3(this.x, 0.05, 0.3), 26, this.dust());
      if (!this.wetOrSoft()) this.burst(new THREE.Vector3(this.x, 0.04, 0.3), 16, DUST.spark);
    }
    this.burst(new THREE.Vector3(this.x, 0.05, 0.2), 10, this.dust());
  }

  private wetOrSoft() {
    return this.map.weather === "snow" || this.map.weather === "rain";
  }

  /** Colour of what the wheels throw up. */
  private dust() {
    return this.map.weather === "snow" ? DUST.snow : this.map.night ? DUST.wet : DUST.dry;
  }

  private updateTrick(dt: number) {
    if (this.trickTime < 0) return;
    this.trickTime += dt;
    if (this.trickTime < this.trickLasts) return;
    this.trickTime = -1;
    this.tricksInAir.push(this.trick);
    this.stats.tricks++;
    if (this.soaring()) this.stats.flights++;
    if (this.trickNext) {
      this.trickNext = false;
      this.flip();
    }
  }

  /** Starts a trick without being asked, if there is time. */
  private stunt() {
    if (this.mode === "playing") {
      this.flip();
      return;
    }
    const list = this.soaring() ? RAMP_TRICKS : GROUND_TRICKS;
    const next = list[Math.floor(Math.random() * list.length)];
    if (this.airLength - this.airTime < next.time + 0.02) return;
    this.trick = next;
    this.trickLasts = next.time;
    this.trickTime = 0;
  }

  /** Follows the planner's known-safe route. */
  private steer(speed: number) {
    const { route } = this.planner;
    while (route.length > 1 && route[0].s + 8 < this.s) route.shift();
    const next = route[0];
    if (!next) return;
    this.slot = next.slot;
    if (next.jump && next.s > this.s && next.s - this.s < speed * JUMP_TIME * 0.5) this.jumpQueuedAt = this.time;
  }

  // Things on the road -------------------------------------------------------

  private updateEntry(entry: Entry, dt: number, speed: number) {
    const { item } = entry;
    // One hit on turbo is batted along ahead of the skater, so it stays in view.
    if (entry.shoved >= 0 && entry.shoved < 0.7) entry.push += speed * item.k * dt * (1.12 - entry.shoved * 0.75);
    entry.z = (this.s - item.s) * item.k - entry.push;
    if (entry.z < -VIEW) return;

    if (!entry.mesh) {
      if (!this.world) return;
      entry.mesh = isVehicle(item.kind) ? this.world.garage.take(item.kind) : this.takeProp(item.kind, this.world);
      // Always on the road itself. A spare may still belong to the hidden stage it was made ready on.
      if (entry.mesh.parent !== this.scene) this.scene.add(entry.mesh);
    }
    const x = item.slot < 0 ? 0 : slotX(item.slot);
    entry.mesh.position.set(x, item.y, entry.z);

    if (isVehicle(item.kind)) this.updateVehicle(entry, item.kind, x, dt, speed);
    else this.updateProp(entry, item.kind, x, dt);

    const length = isVehicle(item.kind) ? this.lengthOf(entry, item.kind) : 1;
    if (entry.mesh && isVehicle(item.kind)) {
      if (entry.z > 0.8) this.world?.garage.passed(entry.mesh);
      this.world?.garage.shade(entry.mesh, entry.z > -SHADE_NEAR);
    }
    if (entry.z - length > 10) this.remove(entry);
  }

  /** As long as the vehicle that is drawn. Buses differ. */
  private lengthOf(entry: Entry, kind: VehicleKind) {
    return Math.min(SIZE[kind].len, (entry.mesh?.userData.long as number | undefined) ?? Infinity);
  }

  /** Exhaust from the back, and whatever the wheels throw up from the road. */
  private trail(entry: Entry, kind: VehicleKind, x: number, dt: number, speed: number) {
    const { w } = SIZE[kind];
    const heavy = kind === "bus" || kind === "truck" || kind === "tractor";
    const loose = this.map.weather === "rain" ? DUST.spray : this.map.weather === "snow" ? DUST.snow : this.map.weather === "dust" ? DUST.sand : 0;
    const puff = (color: number, across: number, up: number, back: number, big: number) => {
      const z = entry.z - this.lengthOf(entry, kind) * back;
      const road = roadAt(-z);
      const at = new THREE.Vector3(road.x + Math.cos(road.turn) * (x + across), road.y + up, -road.ahead + Math.sin(road.turn) * (x + across));
      this.particles.burst(at, 1, color, true, 0.6, { carried: speed * 0.92, big });
    };
    if (Math.random() < dt * (heavy ? 16 : 5)) puff(DUST.smoke, w * 0.3, heavy ? 0.55 : 0.3, 1.02, heavy ? 2.4 : 1.2);
    if (loose && Math.random() < dt * (heavy ? 34 : 22)) puff(loose, (Math.random() < 0.5 ? -0.5 : 0.5) * w, 0.12, 0.25 + Math.random() * 0.8, heavy ? 3.2 : 2.2);
  }

  private updateVehicle(entry: Entry, kind: VehicleKind, x: number, dt: number, speed: number) {
    const { item } = entry;
    // Camels sway as they walk.
    if (kind === "camel" && entry.mesh) entry.mesh.position.y = Math.abs(Math.sin(clock.value * 5)) * 0.05;
    if (entry.shoved >= 0) {
      this.toss(entry, kind, x, dt);
      return;
    }
    const { w, h } = SIZE[kind];
    if (entry.mesh && kind !== "camel" && this.mode !== "crashed") {
      // Springs that never quite settle, and a nose that dips as the driver brakes.
      const wobble = clock.value * (kind === "bus" || kind === "truck" ? 7 : 11) + item.s;
      entry.dive += ((entry.honked && !entry.passed ? 1 : 0) - entry.dive) * Math.min(1, dt * 9);
      entry.mesh.position.y = Math.abs(Math.sin(wobble)) * 0.012;
      entry.mesh.rotation.z = Math.sin(wobble * 0.53) * 0.007;
      entry.mesh.rotation.x = (entry.dive * 0.11 + Math.sin(wobble * 0.8) * 0.012) / SIZE[kind].len;
    }
    if (kind !== "camel" && entry.z > -70 && this.mode !== "crashed") this.trail(entry, kind, x, dt, speed);
    if (this.mode !== "playing") return;
    const len = this.lengthOf(entry, kind);
    const dx = x - this.x;
    const y = this.height();
    const inTheWay = Math.abs(dx) < w / 2 + SKATER_HALF;
    if (inTheWay) entry.threatAt = this.time;

    // A horn is a real warning: it only sounds for vehicles heading at you.
    const eta = -entry.z / (speed * entry.item.k);
    if (inTheWay && !entry.honked && eta > 0.35 && eta < 1.15) {
      entry.honked = true;
      this.sound.horn(kind, dx * 0.4);
      if (entry.mesh && kind !== "camel") this.flashes.flash(entry.mesh, w, kind === "truck" ? 1.05 : 0.82);
    }

    if (inTheWay && entry.z > (this.turboPower > 0.3 ? -1.6 : -0.25) && entry.z - len < 0.25 && y < h) {
      if (this.turboPower > 0.3) {
        entry.shoved = 0;
        entry.shoveTo = Math.abs(dx) > 0.2 ? Math.sign(dx) : Math.random() < 0.5 ? -1 : 1;
        this.stats.shoves++;
        this.score += 25 * this.multiplier;
        this.shake = Math.max(this.shake, 0.6);
        this.punch = Math.max(this.punch, 0.5);
        // The first hit of a turbo is worth a good look.
        if (this.sinceBullet > BULLET_REST && !this.calm && !this.race && TOSS[kind][0] > 1) {
          this.bullet = BULLET_TIME * 1.6;
          this.sinceBullet = 0;
        }
        this.sound.bump();
        this.burst(new THREE.Vector3(this.x + dx * 0.5, 0.7, -0.6), 34, DUST.spark, 1.6);
        this.burst(new THREE.Vector3(this.x + dx * 0.5, 0.3, -0.4), 10, this.dust(), 1.5);
        return;
      }
      this.hit(kind, dx);
      return;
    }

    if (!entry.passed && entry.z > 0.3) {
      entry.passed = true;
      if (Math.abs(dx) < w / 2 + 1.5 && y < h) {
        // Its wind catches the rider.
        const size = THREE.MathUtils.clamp((SIZE[kind].len - 2) / 8, 0, 1);
        this.sound.whoosh(kind, dx * 0.4);
        this.shake = Math.max(this.shake, 0.18 + size * 0.22);
        this.burst(new THREE.Vector3(x - Math.sign(dx) * w * 0.5, 0.15, 0.2), 3 + Math.round(size * 5), this.dust());
      }
      if (Math.abs(dx) > w / 2 + 1.15 || y >= h || this.turboPower > 0.3) return;
      const side = dx < 0 ? 0 : 1;
      this.closeSide[side] = this.time;
      if (this.time - this.closeSide[1 - side] < 0.2 && this.time - this.lastSqueezeAt > 0.3) {
        this.lastSqueezeAt = this.time;
        this.stats.squeezes++;
        if (this.sinceBullet > BULLET_REST && !this.calm && !this.race) {
          this.bullet = BULLET_TIME;
          this.sinceBullet = 0;
        }
        this.thrill("Squeezed through", 100, true);
      } else if (this.time - entry.threatAt < 0.32) {
        this.thrill("Close one", 50, Math.random() < 0.3);
      }
    }
  }

  /** Sends a vehicle hit on turbo flying off the road. */
  private toss(entry: Entry, kind: VehicleKind, x: number, dt: number) {
    const { mesh, shoveTo } = entry;
    if (!mesh) return;
    if (this.mode !== "crashed") entry.shoved += dt;
    const [lift, rolls] = this.calm ? [0.7, 0] : TOSS[kind];
    const t = Math.min(1, entry.shoved / (0.45 + lift * 0.12));
    const ease = 1 - (1 - t) ** 2;
    const roll = rolls >= 1 ? t * rolls * Math.PI * 2 : Math.sin(t * Math.PI) * Math.max(0.22, rolls * Math.PI * 2);
    const turn = -shoveTo * roll;
    // Rolls about its middle, not its wheels.
    const middle = SIZE[kind].h / 2;
    mesh.position.x = x + shoveTo * ease * (4.6 + lift * 0.7) + Math.sin(turn) * middle;
    mesh.position.y = Math.sin(t * Math.PI) * lift + middle * (1 - Math.cos(turn));
    mesh.rotation.set(0, shoveTo * ease * (0.7 + lift * 0.15), turn);
    if (t < 1 || entry.dive < 0) return;
    entry.dive = -1;
    if (lift < 1 || this.mode !== "playing") return;
    this.shake = Math.max(this.shake, 0.4);
    this.burst(mesh.position, 22, this.dust(), 1.4);
    this.burst(mesh.position, 14, DUST.spark, 1.3);
  }

  /** Rolls up the ramp and launches off the end. */
  private updateRamp(entry: Entry, mesh: THREE.Object3D, dx: number, y: number) {
    // It lies flat until close, so traffic ahead of it can drive over.
    mesh.scale.y = THREE.MathUtils.smoothstep(entry.z, -44, -34) * 0.97 + 0.03;
    if (this.mode === "crashed" || entry.passed || Math.abs(dx) > 0.95) {
      if (Math.abs(dx) > 0.95 && entry.z > -RAMP_LENGTH && entry.z < 0.5 && this.airTime < 0) this.onRamp = 0;
      return;
    }
    if (entry.z > -RAMP_LENGTH && entry.z < 0 && this.airTime < 0) {
      this.onRamp = RAMP_RISE * (1 + entry.z / RAMP_LENGTH);
    }
    if (entry.z >= 0 && entry.z < 1.5 && y < RAMP_RISE + 0.4) {
      entry.passed = true;
      this.onRamp = RAMP_RISE;
      this.takeOff(RAMP_TIME, RAMP_HEIGHT);
      // Swing out over the middle of the road, where there is most room.
      this.orbitSide = Math.abs(this.x) > 0.3 ? (this.x > 0 ? -1 : 1) : Math.random() < 0.5 ? -1 : 1;
      if (this.mode !== "playing") return;
      this.startFlightSong();
      this.burst(new THREE.Vector3(this.x, RAMP_RISE, 0.3), 14, DUST.spark);
      this.stats.ramps++;
      this.fuel = Math.min(1, this.fuel + 0.15);
      this.events.onPop("Big air", 0);
      this.react("ramp");
    }
  }

  private updateProp(entry: Entry, kind: PropKind, x: number, dt: number) {
    const mesh = entry.mesh;
    if (!mesh) return;
    const y = this.height();
    const dx = x - this.x;

    if (kind === "ramp") {
      this.updateRamp(entry, mesh, dx, y);
      return;
    }
    if (kind === "pothole" || kind === "breaker") {
      if (this.mode !== "playing" || y > 0.25) return;
      const depth = kind === "breaker" ? 0.4 : 0.7;
      if (Math.abs(entry.z) < depth && (kind === "breaker" || Math.abs(dx) < 0.75)) this.hit(kind);
      return;
    }

    mesh.rotation.y = this.time * 3.2 + entry.item.s * 0.2;
    if (this.mode === "crashed") {
      // Clear the view of whoever is sitting on the road.
      if (entry.z > -5) mesh.visible = false;
      return;
    }

    if (kind === "coin" && this.time < this.magnetUntil && entry.z > -16) {
      entry.pull = Math.min(1, entry.pull + dt * 4);
      mesh.position.lerp(new THREE.Vector3(this.x, y + 0.9, 0), entry.pull);
    }
    const reached = Math.abs(entry.z) < 0.7 && Math.abs(dx) < 0.95 && Math.abs(y + 0.9 - entry.item.y) < 1.1;
    if (!reached && entry.pull < 1) return;

    this.burst(mesh.position, kind === "coin" ? 4 : 14, kind === "magnet" ? 0xff6a5a : DUST.spark);
    this.remove(entry);
    if (this.mode !== "playing") return;
    if (kind === "coin") {
      this.coinStreak = this.time - this.lastCoinAt < 0.8 ? this.coinStreak + 1 : 0;
      this.lastCoinAt = this.time;
      this.stats.coins++;
      if (this.time > this.turboUntil) this.fuel = Math.min(1, this.fuel + 0.02);
      this.score += 10 * this.multiplier;
      this.sound.coin(this.coinStreak);
      if (this.coinStreak === 14) this.react("rich");
    } else {
      if (kind === "helmet") {
        this.helmet = true;
        this.skater.setHelmet(true);
        this.events.onPop("Helmet on", 0);
        this.react("cap");
      } else if (kind === "turbo") {
        const burning = this.time < this.turboUntil;
        if (burning) this.turboUntil = this.time + TURBO_TIME;
        else this.fuel = 1;
        this.events.onPop(burning ? "More turbo" : "Turbo ready", 0);
      } else {
        this.magnetUntil = this.time + MAGNET_TIME;
        this.events.onPop("Coin magnet", 0);
      }
    }
  }

  private thrill(text: string, points: number, near = false) {
    const earned = points * this.multiplier;
    this.score += earned;
    this.fuel = Math.min(1, this.fuel + 0.09);
    this.multiplier = Math.min(5, this.multiplier + 1);
    this.comboUntil = this.time + COMBO_TIME;
    this.events.onPop(text, earned);
    if (near) this.react("close");
  }

  private hit(cause: CrashCause, dx = 0) {
    if (this.time < this.safeUntil || this.turboPower > 0.3) return;
    this.shake = 1;
    const at = new THREE.Vector3(this.x, 1, 0);
    if (this.helmet) {
      this.helmet = false;
      this.skater.setHelmet(false);
      this.safeUntil = this.time + 1.4;
      this.sound.bump();
      this.burst(at, 24, 0xd2571a);
      this.events.onPop("Helmet saved you", 0);
      this.react("saved");
      return;
    }
    this.cause = cause;
    // Away from the vehicle, or towards the middle of the road if head-on.
    this.thrown = (Math.abs(dx) > 0.2 ? dx : this.x) > 0 ? -1 : 1;
    this.crashAt = this.time;
    this.mode = "crashed";
    this.punch = 1;
    this.orbitSide = this.roomierSide();
    // They will be up again in a moment, so the camera stays behind them.
    if (this.race) this.orbitRoom = 0;
    this.sound.rolling(0, 0);
    this.stopSong();
    this.sound.crash();
    if (cause !== "pothole" && cause !== "breaker" && cause !== "camel") this.sound.glass();
    this.react("crash", cause);
    this.burst(at.clone().setZ(-0.3), 70, DUST.spark, 1.9);
    this.burst(at.setY(0.2), 40, this.dust(), 1.5);
    this.sendHud();
  }

  /** The side with more space for the camera to swing out to after a crash. */
  private roomierSide(): -1 | 1 {
    const crowd = (side: number) => this.entries.filter(({ item, z, mesh }) => {
      if (!mesh || !isVehicle(item.kind)) return false;
      const { w, len } = SIZE[item.kind];
      return Math.abs(slotX(item.slot) - this.x - side * 2.6) < w / 2 + 1 && z > 0 && z - len < 6;
    }).length;
    const [left, right] = [crowd(-1), crowd(1)];
    // With nowhere to go, it stays behind.
    this.orbitRoom = Math.min(left, right) === 0 ? 1 : 0;
    if (left !== right) return left < right ? -1 : 1;
    return this.x > 0 ? -1 : 1;
  }

  private takeProp(kind: PropKind, world: World) {
    const thing = this.freeProps.get(kind)?.pop() ?? new THREE.Group();
    if (!thing.children.length && kind !== "coin") {
      for (const { geometry, material } of world.props[kind]) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.castShadow = kind !== "breaker" && !material.transparent;
        mesh.receiveShadow = true;
        thing.add(mesh);
      }
    }
    thing.visible = true;
    thing.rotation.set(0, 0, 0);
    thing.scale.set(1, 1, 1);
    return thing;
  }

  private remove(entry: Entry) {
    entry.done = true;
    if (!entry.mesh) return;
    if (isVehicle(entry.item.kind)) {
      this.world?.garage.put(entry.mesh);
    } else {
      entry.mesh.visible = false;
      const list = this.freeProps.get(entry.item.kind) ?? [];
      list.push(entry.mesh);
      this.freeProps.set(entry.item.kind, list);
    }
    entry.mesh = null;
  }

  private clearRoad() {
    for (const entry of this.entries) if (!entry.done) this.remove(entry);
    this.entries = [];
  }

  // Drawing ------------------------------------------------------------------

  private burst(at: THREE.Vector3, count: number, color: number, power = 1) {
    this.particles.burst(at, count, color, color !== DUST.spark && Object.values(DUST).includes(color), power);
  }

  private animate(dt: number) {
    const speed = this.speed();
    if (!this.world) return;
    this.showRoad(this.world);
    this.world.street.update(this.s);
    this.marks.update(this.s);
    this.weather?.update(dt, speed);
    this.rush.object.visible = this.turboPower > 0.05 && !this.calm;
    if (this.rush.object.visible) {
      (this.rush.object.material as THREE.Material).opacity = this.turboPower * 0.5;
      this.rush.update(dt, speed * 1.6);
    }

    const { near, far } = this.map.haze;
    // Dust storms roll in and out.
    const dust = this.map.weather === "dust" ? THREE.MathUtils.smoothstep(Math.sin(this.s / 150 - 1.2), 0.2, 0.9) : 0;
    this.fog.near = THREE.MathUtils.lerp(near, 14, dust);
    this.fog.far = THREE.MathUtils.lerp(far, 115, dust);
    this.world.sky.setDust(dust);

    this.stackCoins();
    for (const rival of this.rivals.values()) {
      if (this.race) rival.update(dt, this.s, this.x);
      else rival.root.visible = false;
    }
    if (this.line) {
      const ahead = (this.race?.length ?? Infinity) - this.s;
      this.line.visible = ahead < VIEW && ahead > -12;
      if (this.line.visible) this.line.position.z = -ahead;
    }
    this.particles.update(dt);
    this.flashes.update(dt);
    this.splashes?.update(dt, this.s);
    this.kites?.update(this.s, clock.value);
    this.leaves?.update(this.s, clock.value);
    this.flock?.update(dt, this.s, speed, this.time);
    if (this.storm) {
      const glow = this.storm.update(dt, () => this.mode === "playing" && this.sound.thunder());
      this.scene.environmentIntensity = this.map.light.sky * (1 + glow * 1.6);
      this.world.sky.setFlash(glow);
    }

    if (this.mode === "crashed") {
      this.skater.root.visible = true;
      this.skater.tumble(this.time - this.crashAt, this.thrown, this.cause === "pothole" || this.cause === "breaker");
      return;
    }
    const y = this.height();
    const offset = THREE.MathUtils.clamp((slotX(this.slot) - this.x) / SLOT_WIDTH, -1, 1);
    // On ice the body swings after the feet.
    const icy = this.map.weather === "snow";
    this.lean = THREE.MathUtils.damp(this.lean, offset * (icy ? 1.5 : 1), icy ? 8 : 16, dt);
    // As far over as the bend and the speed call for.
    const pull = (curvatureAt(this.s + 3, this.bends(), this.map.winding) * speed * speed) / 9.8;
    this.carve = THREE.MathUtils.damp(this.carve, THREE.MathUtils.clamp(pull / 0.55, -1, 1), 5, dt);
    if (y === 0 && (Math.abs(this.slide) > 0.5 || this.braking > 0.5) && Math.random() < dt * 90) {
      this.burst(this.skater.heel(new THREE.Vector3()), 2, this.dust());
    }
    if (y === 0 && Math.abs(this.slide) > 0.35 && this.mode !== "demo") this.burnRubber(dt, speed);
    else this.marks.lift();
    if (icy && y === 0 && Math.abs(offset) > 0.2 && Math.random() < dt * 60) {
      this.burst(new THREE.Vector3(this.x, 0.05, 0.2), 2, DUST.snow);
    }
    this.skater.root.position.set(this.x, y, 0);
    // On the menu they roll backwards, so you can see who they are.
    const facing = this.mode === "demo" ? 1 : 0;
    this.facing = this.calm ? facing : THREE.MathUtils.damp(this.facing, facing, 7, dt);
    this.skater.ride(dt, {
      ...this.riding(y),
      wind: speed / 17,
      trick: this.trickTime < 0 ? null : this.trick,
      facing: this.facing,
    });
    const blinking = this.time < this.safeUntil && this.time > this.turboUntil;
    this.skater.root.visible = !blinking || Math.floor(this.time * 14) % 2 === 0;
    if (this.turboPower > 0.2) {
      const heel = this.skater.heel(new THREE.Vector3());
      this.burst(heel, 4, Math.random() < 0.5 ? 0xff5a12 : 0x3f8cff, 1.2);
    }
    // Metal on tar, sliding round a corner.
    if (y === 0 && Math.abs(this.slide) > 0.6 && !this.wetOrSoft() && Math.random() < dt * 70) {
      this.burst(this.skater.heel(new THREE.Vector3()), 3, DUST.spark);
    }

    if (this.mode === "playing") this.sound.rolling(speed, y > 0 ? 0 : 1);
  }

  /** The parts of a rider's pose that other players see too. */
  private riding(y: number) {
    return {
      lateral: this.lean,
      carve: this.carve,
      slide: this.slide,
      push: this.pushTime < 0 ? 0 : this.pushTime / PUSH_TIME,
      brake: this.braking,
      air: this.airTime < 0 ? 0 : Math.min(1, y / JUMP_HEIGHT),
      flight: this.airTime < 0 ? 0 : this.airTime / this.airLength,
      turn: this.trickTime < 0 ? 0 : Math.min(1, this.trickTime / this.trickLasts),
      soar: this.soaring() ? THREE.MathUtils.smoothstep(this.airTime, 0.1, 0.25) * (1 - THREE.MathUtils.smoothstep(this.airTime, RAMP_TIME - 0.4, RAMP_TIME - 0.15)) : 0,
      turbo: this.turboPower,
    };
  }

  private stackCoins() {
    let count = 0;
    for (const { item, mesh } of this.entries) {
      if (item.kind !== "coin" || !mesh?.visible || count >= COINS) continue;
      mesh.updateMatrix();
      this.coins.setMatrixAt(count++, mesh.matrix);
    }
    this.coins.count = count;
    this.coins.instanceMatrix.needsUpdate = true;
  }

  private aimCamera(dt: number) {
    const { camera } = this;
    const playing = this.mode === "playing";
    // Next to a menu the picture slides over, so the skater is not behind it.
    const narrow = camera.aspect < 1;
    const shift = playing || (this.mode === "crashed" && !this.overSent) ? 0 : 1;
    this.menuView = this.calm ? shift : THREE.MathUtils.damp(this.menuView, shift, 6, dt);
    this.shake = this.calm ? 0 : Math.max(0, this.shake - dt * 2.2);
    this.punch = this.calm ? 0 : Math.max(0, this.punch - dt * 1.5);
    const jolt = this.shake * this.shake * 0.35;

    // Right behind them, so a bus in the next lane passes beside the camera, not through it.
    const x = this.x * 0.92;
    camera.position.set(
      x + (Math.random() - 0.5) * jolt,
      (narrow ? 3.7 : 2.9) + (Math.random() - 0.5) * jolt,
      narrow ? 6.3 : 5.3,
    );
    // Lie back on the way up and look down on the way down, so a hill looks like one.
    const slope = Math.tan(this.mount.rotation.x);
    camera.position.y -= slope * camera.position.z * 0.7;
    // Rise with big jumps, and pull the view wide at turbo speed.
    const lift = Math.max(0, this.height() - JUMP_HEIGHT) * 0.55;
    camera.position.y += lift;
    // Look into corners, to see round them, and tip with the turn.
    const next = roadAt(16);
    const glance = Math.atan2(next.x, next.ahead + camera.position.z) * (narrow ? 1 : 0.75);
    const aim = new THREE.Vector3(this.x * 0.62 + Math.tan(glance) * (8 + camera.position.z), (narrow ? 1.45 : 1.15) + lift * 0.7 + slope * 5, -8);
    this.swing(aim, dt, narrow);
    camera.lookAt(aim);
    if (!this.calm) camera.rotateZ(-this.slide * 0.085 - this.carve * 0.075 - this.lean * 0.012 + this.orbit * this.orbitSide * 0.1);
    const slowed = this.slowed();
    camera.fov = this.baseFov + (this.calm ? 0 : this.turboPower * (narrow ? 9 : 17) + this.punch * 5 - slowed * 9);

    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    // Slide the picture so the skater is seen beside the menu, or just above it,
    // and widen it when there is little room, so the street still shows.
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    const feet = (1 - new THREE.Vector3(x, 0, 0.6 + (this.mode === "crashed" ? this.skater.root.position.z : 0)).project(camera).y) / 2;
    const { across, down } = this.free;
    const wide = THREE.MathUtils.clamp(0.72 / down, 1, narrow ? 1.7 : 1.5);
    const zoom = THREE.MathUtils.lerp(1, wide, this.menuView);
    const up = down < 1 ? this.menuView * (feet - wide * (down - 0.025)) : 0;
    const aside = this.menuView * (1 - across) * 0.5;
    camera.setViewOffset(width, height, width * ((1 - zoom) / 2 + aside), up * height, width * zoom, height * zoom);
  }

  /** Swings the camera out to the side: round a rider in flight, or down low beside a fall. */
  private swing(aim: THREE.Vector3, dt: number, narrow: boolean) {
    const { smoothstep } = THREE.MathUtils;
    const { position } = this.camera;
    if (this.calm) return;
    if (this.mode === "crashed") {
      const wanted = this.overSent ? 0 : this.orbitRoom * smoothstep(this.time - this.crashAt, 0, 0.35);
      this.orbit = THREE.MathUtils.damp(this.orbit, wanted, 5, dt);
      const rider = this.skater.root.position;
      const angle = this.orbitSide * 0.62;
      const far = narrow ? 5.6 : 4.6;
      const out = new THREE.Vector3(rider.x + Math.sin(angle) * far, 1.25, rider.z + Math.cos(angle) * far);
      position.lerp(out, this.orbit);
      aim.lerp(new THREE.Vector3(rider.x, 0.75 + rider.y * 0.6, rider.z), this.orbit);
      return;
    }
    const f = this.soaring() && this.mode !== "demo" ? this.airTime / this.airLength : 0;
    // Back behind them in good time to see the landing.
    this.orbit = smoothstep(f, 0.05, 0.3) * (1 - smoothstep(f, 0.5, 0.78));
    if (this.orbit === 0) return;
    const middle = new THREE.Vector3(this.x, this.height() + 0.95, 0);
    const angle = this.orbitSide * this.orbit * 0.85;
    const far = narrow ? 4.6 : 3.5;
    const out = new THREE.Vector3(middle.x + Math.sin(angle) * far, middle.y + 0.35, middle.z + Math.cos(angle) * far);
    position.lerp(out, this.orbit);
    // Always over the roof of a bus.
    position.y = Math.max(position.y, 3.8 * Math.min(1, this.orbit * 3));
    aim.lerp(middle, this.orbit);
  }

  private resize = () => {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    this.sharpness ||= Math.min(window.devicePixelRatio, 2, Math.max(0.75, Math.sqrt(0.95e6 / (width * height))));
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(width, height, false);
    this.film.resize();
    this.camera.aspect = width / height;
    // Keep the whole road in view on tall, narrow screens.
    const wide = THREE.MathUtils.degToRad(54);
    const vertical = 2 * Math.atan(Math.tan(wide / 2) / this.camera.aspect);
    this.baseFov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vertical), 56, 82);
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  };

  /** Lowers quality in a few big steps when pictures come late. A smooth game matters more than a sharp one. */
  private easeQuality(real: number) {
    if (real > 0.4 || real === 0) return;
    this.late += ((real > this.period * 1.5 ? 1 : 0) - this.late) / 60;
    if (--this.settling > 0) return;
    const { before } = this;
    this.before = null;
    if (before && this.late > before.late * 0.75) {
      // It made no difference, so something else is keeping this computer busy. Give the picture back.
      this.sharpness = before.sharpness;
      this.film.quality = before.quality;
      this.budget = before.budget;
      this.resize();
      this.settling = 1800;
      return;
    }
    if (this.late < 0.2) return;
    this.before = { late: this.late, sharpness: this.sharpness, quality: this.film.quality, budget: this.budget };
    if (this.sharpness > 0.76) {
      this.sharpness = Math.max(0.75, this.sharpness * 0.85);
      this.resize();
    } else if (this.film.quality > 0) {
      this.film.quality--;
    } else {
      this.before = null;
      return;
    }
    this.settling = 150;
    this.budget *= 0.85;
  }

  private sendHud() {
    this.events.onHud({
      score: Math.floor(this.score),
      coins: this.stats.coins,
      multiplier: this.multiplier,
      comboLeft: this.multiplier > 1 ? Math.max(0, (this.comboUntil - this.time) / COMBO_TIME) : 0,
      magnetLeft: Math.max(0, (this.magnetUntil - this.time) / MAGNET_TIME),
      helmet: this.helmet,
      fuel: this.time < this.turboUntil ? (this.turboUntil - this.time) / TURBO_TIME : this.fuel,
      turbo: this.time < this.turboUntil,
      speed: Math.round(this.speed() * 3.6),
      pace: (this.pace - PACE_MIN) / (PACE_MAX - PACE_MIN),
      turn: this.turnDue() ? (this.corner().side < 0 ? "left" : "right") : null,
      stats: { ...this.stats },
      race: this.raceHud(),
    });
  }
}
