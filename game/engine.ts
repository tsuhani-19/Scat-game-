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
  slotX,
  speedAt,
  type Corner,
  type Item,
  type VehicleKind,
} from "./planner.ts";
import { RAMP_LENGTH, RAMP_RISE, buildHazards, buildPickups, type PropKind } from "./props.ts";
import { Skater, type Trick } from "./skater.ts";
import { Particles } from "./particles.ts";
import type { Person } from "./skaters.ts";
import { undress } from "./scenery.ts";
import { Sky } from "./sky.ts";
import { Street, loadKit } from "./street.ts";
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
  onOver(result: Result): void;
  /** How much of a road has loaded, 0 to 1, then null once it is ready. */
  onLoad(share: number | null): void;
  /** A road could not be loaded. */
  onTrouble(): void;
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
}

const VIEW = 230;
const TICK = 1 / 120;
const SKATER_HALF = 0.24;
const COMBO_TIME = 6;
const MAGNET_TIME = 8;
/** Turbo: how long it lasts and how much faster it is. */
const TURBO_TIME = 3.6;
const TURBO_BOOST = 0.75;
/** One kick against the road: how long it takes, and the speed it adds. */
const PUSH_TIME = 0.62;
const PUSH_GAIN = 0.14;
const TRICK_TIME = 0.32;
const TRICKS: [Trick, string][] = [["kickflip", "Kickflip"], ["shove-it", "360 shove-it"], ["spin", "360 spin"]];
/** Seconds before a corner that turning into it starts to count. */
const TURN_EARLY = 1;
/** How far round the corner is too late. */
const TURN_LATE = 0.4;
const freshStats = (): RunStats => ({
  distance: 0, coins: 0, squeezes: 0, tricks: 0, ramps: 0, turbos: 0, shoves: 0, turns: 0, topSpeed: 0,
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

const DUST = { dry: 0xb0a48f, snow: 0xe6edf6, wet: 0x6c6a78, spark: 0xffc46a };

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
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
  private readonly sound = new Sound();
  private readonly pickups = buildPickups();
  private readonly freeProps = new Map<PropKind, THREE.Object3D[]>();
  private readonly particles = new Particles();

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
  private trick = 0;
  private tricksInAir = 0;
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

  private frame = 0;
  private last = 0;
  private carry = 0;
  private hudAt = 0;
  private slowFrames = 0;
  private menuView = 1;
  private baseFov = 56;
  /** Where the menu panel starts, as a share of the screen height. */
  private menuTop = 0.5;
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
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.fog = this.fog;
    this.sun.target.position.set(0, 0, -20);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.022;
    Object.assign(this.sun.shadow.camera, { left: -32, right: 32, top: 34, bottom: -34, near: 1, far: 150 });
    this.lamp.position.set(0.5, 5, 2.4);
    this.scene.add(this.sun, this.sun.target, this.lamp, this.skater.root);

    this.planner = new TrafficPlanner(map.rules);
    this.rush.object.visible = false;
    this.scene.add(this.rush.object);

    this.scene.add(this.particles.object);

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
        Sky.load(map),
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
      this.events.onLoad(null);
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
    await this.renderer.compileAsync(this.scene, this.camera);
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
    stage.removeFromParent();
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
        material.dispose();
      }
    }
  }

  /** Lets the skater cruise on their own behind the menu. */
  showDemo() {
    this.reset();
    this.mode = "demo";
  }

  start() {
    if (!this.ready()) return false;
    this.sound.unlock();
    this.reset();
    this.mode = "playing";
    this.sendHud();
    return true;
  }

  /** Sets the light, haze and weather for the current map. */
  private dress({ map, light }: World) {
    this.sun.color.set(map.light.sun);
    this.sun.intensity = map.light.sunPower;
    this.scene.environment = light.texture;
    this.scene.environmentIntensity = map.light.sky;
    this.scene.background = new THREE.Color(map.haze.color);
    this.renderer.toneMappingExposure = map.light.exposure;
    this.lamp.intensity = map.night ? 17 : 0;
    this.fog.color.set(map.haze.color);
    const { weather } = map;
    if (this.weather) {
      this.weather.object.removeFromParent();
      this.weather.dispose();
    }
    this.weather = weather ? new Weather(weather) : null;
    if (this.weather) this.scene.add(this.weather.object);
  }

  private reset() {
    this.clearRoad();
    this.planner = new TrafficPlanner(this.map.rules);
    this.s = 0;
    this.x = 0;
    this.lean = 0;
    this.slot = 2;
    this.airTime = -1;
    this.airFrom = 0;
    this.onRamp = 0;
    this.trickTime = -1;
    this.trick = 0;
    this.tricksInAir = 0;
    this.pace = 1;
    this.pushTime = -1;
    this.pushQueued = this.pushHeld = this.brakeHeld = false;
    this.braking = 0;
    this.cornering = "ahead";
    this.heading = 0;
    this.passed = [];
    this.carve = this.slide = this.drift = 0;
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
    if (this.mode !== "playing") return;
    if (!this.flip()) this.jumpQueuedAt = this.time;
  }

  /** Starts a trick if there is time to finish it before landing. */
  flip() {
    if (this.mode !== "playing" || this.airTime < 0) return false;
    if (this.airLength - this.airTime < TRICK_TIME + 0.02) return false;
    if (this.trickTime < 0) {
      this.trickTime = 0;
      this.sound.spin();
    }
    return true;
  }

  /** On a phone one tap does the useful thing: a push, or a trick in the air. */
  tap() {
    if (this.airTime >= 0) this.flip();
    else this.push();
  }

  /** Burns a full tank: much faster, and traffic gets shoved aside. */
  turbo() {
    if (this.mode !== "playing" || this.fuel < 1) return false;
    this.fuel = 0;
    this.turboUntil = this.time + TURBO_TIME;
    this.stats.turbos++;
    this.sound.turbo();
    this.events.onPop("Turbo", 0);
    return true;
  }

  /** Tells the camera how much of the screen the menu leaves free. */
  setMenuTop(share: number) {
    this.menuTop = THREE.MathUtils.clamp(share, 0.2, 1);
  }

  /** Changes who is skating. Resolves once their model has loaded. */
  setSkater(person: Person) {
    return this.skater.wear(person);
  }

  /** Plays a little fanfare. */
  cheer() {
    this.sound.goal();
  }

  pause() {
    if (this.mode !== "playing") return false;
    this.mode = "paused";
    this.pushHeld = this.brakeHeld = false;
    this.sound.rolling(0, 0);
    return true;
  }

  resume() {
    if (this.mode === "paused") {
      this.sound.unlock();
      this.mode = "playing";
    }
  }

  setMuted(muted: boolean) {
    this.sound.setMuted(muted);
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
    this.pmrem.dispose();
    this.renderer.dispose();
  }

  // Loop ---------------------------------------------------------------------

  private loop = (now: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    if (!this.world) return;
    const real = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    const dt = Math.min(0.05, real);
    this.easeQuality(real);

    if (this.mode !== "paused") {
      const slow = this.mode === "crashed" ? 0.55 : 1;
      // Small fixed steps, so nothing fast can skip past the skater.
      this.carry += dt * slow;
      while (this.carry >= TICK) {
        this.carry -= TICK;
        this.tick(TICK);
      }
      this.animate(dt * slow);
    }
    this.aimCamera(dt);
    this.renderer.render(this.scene, this.camera);

    if (this.mode === "playing" && now - this.hudAt > 80) {
      this.hudAt = now;
      this.sendHud();
    }
  };

  private tick(dt: number) {
    this.time += dt;
    const live = this.mode === "playing";
    const speed = this.speed();

    clock.value += dt;
    if (this.mode !== "crashed") {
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
        this.airTime += dt * (this.airLength === RAMP_TIME ? this.pace : 1);
        this.updateTrick(dt);
        if (this.airTime >= this.airLength) this.land();
      } else if (this.time - this.jumpQueuedAt < 0.14) {
        this.takeOff(JUMP_TIME, JUMP_HEIGHT);
        if (live) this.sound.jump();
      }
      if (this.multiplier > 1 && this.time > this.comboUntil) this.multiplier = 1;

      const burning = this.time < this.turboUntil;
      const before = this.turboPower;
      this.turboPower = THREE.MathUtils.clamp(before + (burning ? dt * 5 : -dt * 2.5), 0, 1);
      // A moment of safety when it runs out, to find a gap again.
      if (burning) this.safeUntil = Math.max(this.safeUntil, this.turboUntil + 1.2);
      this.stats.distance = Math.floor(this.s);
      this.stats.topSpeed = Math.max(this.stats.topSpeed, Math.floor(speed * 3.6));
    } else {
      // Everything stops where it is, so the crash stays in view.
      if (!this.overSent && this.time - this.crashAt > 0.85) {
        this.overSent = true;
        this.events.onOver({
          score: Math.floor(this.score),
          stats: { ...this.stats },
          cause: this.cause,
          map: this.map.id,
        });
      }
    }

    for (const item of this.planner.planUntil(this.s + VIEW + 10)) {
      this.entries.push({
        item, mesh: null, z: -VIEW, threatAt: -9, passed: false, honked: false, pull: 0, done: false,
        shoved: -1, shoveTo: 1,
      });
    }
    for (const entry of this.entries) this.updateEntry(entry, dt, speed);
    if (this.entries.some((e) => e.done)) this.entries = this.entries.filter((e) => !e.done);
  }

  private speed() {
    if (this.mode === "crashed") return 0;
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
      if (before < PUSH_TIME * 0.25 && this.pushTime >= PUSH_TIME * 0.25) this.sound.push();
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
    if (sliding && this.slide === 0 && live) this.sound.skid();
    this.slide += THREE.MathUtils.clamp(slide - this.slide, -dt * 5, dt * 5);

    if (into > corner.length && this.cornering !== "ahead" && this.planner.corners.length > 1) {
      if (this.cornering === "turned" && live) {
        this.stats.turns++;
        this.thrill("Clean turn", 80);
      }
      this.cornering = "ahead";
      this.passed.push(corner);
      if (this.passed.length > 2) this.passed.shift();
      this.planner.corners.shift();
    }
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
    // Seen from the skater, who tilts with the slope.
    layRoad(
      (d) => curvatureAt(this.s + d, corners, winding),
      (d) => hillAt(this.s + d, winding).height - here.height - here.slope * d,
    );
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
    this.tricksInAir = 0;
    this.jumpQueuedAt = -9;
  }

  private land() {
    this.airTime = -1;
    this.airFrom = 0;
    this.trickTime = -1;
    if (this.mode === "playing") this.sound.land();
    if (this.tricksInAir > 0 && this.mode === "playing") {
      const count = this.tricksInAir;
      const last = TRICKS[(this.trick + TRICKS.length - 1) % TRICKS.length][1];
      this.thrill(count > 1 ? `${count} tricks` : last, 60 * count * count);
      this.fuel = Math.min(1, this.fuel + 0.06 * count);
    }
    this.tricksInAir = 0;
    this.burst(new THREE.Vector3(this.x, 0.05, 0.2), 10, this.dust());
  }

  /** Colour of what the wheels throw up. */
  private dust() {
    return this.map.weather === "snow" ? DUST.snow : this.map.night ? DUST.wet : DUST.dry;
  }

  private updateTrick(dt: number) {
    if (this.trickTime < 0) return;
    this.trickTime += dt;
    if (this.trickTime < TRICK_TIME) return;
    this.trickTime = -1;
    this.trick = (this.trick + 1) % TRICKS.length;
    this.tricksInAir++;
    this.stats.tricks++;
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
    entry.z = (this.s - item.s) * item.k;
    if (entry.z < -VIEW) return;

    if (!entry.mesh) {
      if (!this.world) return;
      entry.mesh = isVehicle(item.kind) ? this.world.garage.take(item.kind) : this.takeProp(item.kind, this.world);
      // Always on the road itself. A spare may still belong to the hidden stage it was made ready on.
      if (entry.mesh.parent !== this.scene) this.scene.add(entry.mesh);
    }
    const x = item.slot < 0 ? 0 : slotX(item.slot);
    entry.mesh.position.set(x, item.y, entry.z);

    if (isVehicle(item.kind)) this.updateVehicle(entry, item.kind, x, speed);
    else this.updateProp(entry, item.kind, x, dt);

    const length = isVehicle(item.kind) ? this.lengthOf(entry, item.kind) : 1;
    if (entry.mesh && isVehicle(item.kind) && entry.z > 0.8) this.world?.garage.passed(entry.mesh);
    if (entry.z - length > 10) this.remove(entry);
  }

  /** As long as the vehicle that is drawn. Buses differ. */
  private lengthOf(entry: Entry, kind: VehicleKind) {
    return Math.min(SIZE[kind].len, (entry.mesh?.userData.long as number | undefined) ?? Infinity);
  }

  private updateVehicle(entry: Entry, kind: VehicleKind, x: number, speed: number) {
    // Camels sway as they walk.
    if (kind === "camel" && entry.mesh) entry.mesh.position.y = Math.abs(Math.sin(clock.value * 5)) * 0.05;
    if (entry.shoved >= 0) {
      this.slideAside(entry, x);
      return;
    }
    if (this.mode !== "playing") return;
    const { w, h } = SIZE[kind];
    const len = this.lengthOf(entry, kind);
    const dx = x - this.x;
    const y = this.height();
    const inTheWay = Math.abs(dx) < w / 2 + SKATER_HALF;
    if (inTheWay) entry.threatAt = this.time;

    // A horn is a real warning: it only sounds for vehicles heading at you.
    const eta = -entry.z / (speed * entry.item.k);
    if (inTheWay && !entry.honked && eta > 0.35 && eta < 1.15) {
      entry.honked = true;
      this.sound.horn(kind);
    }

    if (inTheWay && entry.z > (this.turboPower > 0.3 ? -1.6 : -0.25) && entry.z - len < 0.25 && y < h) {
      if (this.turboPower > 0.3) {
        entry.shoved = 0;
        entry.shoveTo = Math.abs(dx) > 0.2 ? Math.sign(dx) : Math.random() < 0.5 ? -1 : 1;
        this.stats.shoves++;
        this.score += 25 * this.multiplier;
        this.shake = Math.max(this.shake, 0.55);
        this.sound.bump();
        this.burst(new THREE.Vector3(this.x + dx * 0.5, 0.7, -0.6), 26, DUST.spark);
        return;
      }
      this.hit(kind, dx);
      return;
    }

    if (!entry.passed && entry.z > 0.3) {
      entry.passed = true;
      if (Math.abs(dx) > w / 2 + 1.15 || y >= h || this.turboPower > 0.3) return;
      const side = dx < 0 ? 0 : 1;
      this.closeSide[side] = this.time;
      if (this.time - this.closeSide[1 - side] < 0.2 && this.time - this.lastSqueezeAt > 0.3) {
        this.lastSqueezeAt = this.time;
        this.stats.squeezes++;
        this.thrill("Squeezed through", 100);
      } else if (this.time - entry.threatAt < 0.32) {
        this.thrill("Close one", 50);
      }
    }
  }

  /** Skids a vehicle out of the way of a skater on turbo. */
  private slideAside(entry: Entry, x: number) {
    if (!entry.mesh) return;
    if (this.mode !== "crashed") entry.shoved += TICK;
    const t = Math.min(1, entry.shoved / 0.5);
    const ease = 1 - (1 - t) ** 3;
    entry.mesh.position.x = x + entry.shoveTo * ease * 4.6;
    entry.mesh.position.y = Math.sin(t * Math.PI) * 0.7;
    entry.mesh.rotation.y = entry.shoveTo * ease * 0.7;
    entry.mesh.rotation.z = -entry.shoveTo * Math.sin(t * Math.PI) * 0.22;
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
      if (this.mode !== "playing") return;
      this.stats.ramps++;
      this.fuel = Math.min(1, this.fuel + 0.15);
      this.sound.launch();
      this.events.onPop("Big air", 0);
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
    } else {
      this.sound.power();
      if (kind === "helmet") {
        this.helmet = true;
        this.skater.setHelmet(true);
        this.events.onPop("Helmet on", 0);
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

  private thrill(text: string, points: number) {
    const earned = points * this.multiplier;
    this.score += earned;
    this.fuel = Math.min(1, this.fuel + 0.09);
    this.multiplier = Math.min(5, this.multiplier + 1);
    this.comboUntil = this.time + COMBO_TIME;
    this.sound.thrill();
    this.events.onPop(text, earned);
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
      return;
    }
    this.cause = cause;
    // Away from the vehicle, or towards the middle of the road if head-on.
    this.thrown = (Math.abs(dx) > 0.2 ? dx : this.x) > 0 ? -1 : 1;
    this.crashAt = this.time;
    this.mode = "crashed";
    this.sound.rolling(0, 0);
    this.sound.crash();
    this.burst(at.setY(0.2), 40, this.dust());
    this.sendHud();
  }

  private takeProp(kind: PropKind, world: World) {
    const thing = this.freeProps.get(kind)?.pop() ?? new THREE.Group();
    if (!thing.children.length) {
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

  private burst(at: THREE.Vector3, count: number, color: number) {
    this.particles.burst(at, count, color, color !== DUST.spark && Object.values(DUST).includes(color));
  }

  private animate(dt: number) {
    const speed = this.speed();
    if (!this.world) return;
    this.showRoad(this.world);
    this.world.street.update(this.s);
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

    this.particles.update(dt);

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
    if (icy && y === 0 && Math.abs(offset) > 0.2 && Math.random() < dt * 60) {
      this.burst(new THREE.Vector3(this.x, 0.05, 0.2), 2, DUST.snow);
    }
    this.skater.root.position.set(this.x, y, 0);
    // On the menu they roll backwards, so you can see who they are.
    const facing = this.mode === "demo" ? 1 : 0;
    this.facing = this.calm ? facing : THREE.MathUtils.damp(this.facing, facing, 7, dt);
    this.skater.ride(dt, {
      wind: speed / 17,
      lateral: this.lean,
      carve: this.carve,
      slide: this.slide,
      push: this.pushTime < 0 ? 0 : this.pushTime / PUSH_TIME,
      brake: this.braking,
      air: this.airTime < 0 ? 0 : Math.min(1, y / JUMP_HEIGHT),
      flight: this.airTime < 0 ? 0 : this.airTime / this.airLength,
      trick: this.trickTime < 0 ? null : TRICKS[this.trick][0],
      turn: this.trickTime < 0 ? 0 : this.trickTime / TRICK_TIME,
      turbo: this.turboPower,
      facing: this.facing,
    });
    const blinking = this.time < this.safeUntil && this.time > this.turboUntil;
    this.skater.root.visible = !blinking || Math.floor(this.time * 14) % 2 === 0;
    if (this.turboPower > 0.2) {
      const heel = this.skater.heel(new THREE.Vector3());
      this.burst(heel, 2, Math.random() < 0.5 ? 0xff8a2a : DUST.spark);
    }

    if (this.mode === "playing") this.sound.rolling(speed, y > 0 ? 0 : 1);
  }

  private aimCamera(dt: number) {
    const { camera } = this;
    const playing = this.mode === "playing";
    // Behind a menu the picture slides up and widens, so the skater and the
    // street both fit above the panel.
    const narrow = camera.aspect < 1;
    const shift = playing || (this.mode === "crashed" && !this.overSent) ? 0 : 1;
    this.menuView = this.calm ? shift : THREE.MathUtils.damp(this.menuView, shift, 6, dt);
    this.shake = this.calm ? 0 : Math.max(0, this.shake - dt * 2.2);
    const jolt = this.shake * this.shake * 0.35;

    // Right behind them, so a bus in the next lane passes beside the camera, not through it.
    const x = this.x * 0.92;
    camera.position.set(
      x + (Math.random() - 0.5) * jolt,
      (narrow ? 3.7 : 2.9) + (Math.random() - 0.5) * jolt,
      narrow ? 6.3 : 5.3,
    );
    // Rise with big jumps, and pull the view wide at turbo speed.
    const lift = Math.max(0, this.height() - JUMP_HEIGHT) * 0.55;
    camera.position.y += lift;
    // Look into corners, to see round them, and tip with the turn.
    const next = roadAt(16);
    const glance = Math.atan2(next.x, next.ahead + camera.position.z) * (narrow ? 1 : 0.75);
    camera.lookAt(this.x * 0.62 + Math.tan(glance) * (8 + camera.position.z), (narrow ? 1.45 : 1.15) + lift * 0.7, -8);
    if (!this.calm) camera.rotateZ(-this.slide * 0.05 - this.carve * 0.045 - this.lean * 0.012);
    camera.fov = this.baseFov + (this.calm ? 0 : this.turboPower * (narrow ? 9 : 17));

    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    // Slide the picture so the skater's feet rest just above the panel, and
    // widen it when there is little room, so the street still shows.
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    const feet = (1 - new THREE.Vector3(x, 0, 0.6).project(camera).y) / 2;
    const wide = THREE.MathUtils.clamp(0.72 / this.menuTop, 1, narrow ? 1.7 : 1.5);
    const zoom = THREE.MathUtils.lerp(1, wide, this.menuView);
    const up = this.menuView * (feet - wide * (this.menuTop - 0.025));
    camera.setViewOffset(width, height, (width * (1 - zoom)) / 2, up * height, width * zoom, height * zoom);
  }

  private resize = () => {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Keep the whole road in view on tall, narrow screens.
    const wide = THREE.MathUtils.degToRad(54);
    const vertical = 2 * Math.atan(Math.tan(wide / 2) / this.camera.aspect);
    this.baseFov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vertical), 56, 82);
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  };

  /** Lowers resolution, then shadows, on devices that cannot keep up. */
  private easeQuality(real: number) {
    if (real > 0.5) return;
    this.slowFrames = Math.max(0, this.slowFrames + (real > 0.024 ? 1 : -1));
    if (this.slowFrames < 70) return;
    this.slowFrames = 0;
    const ratio = this.renderer.getPixelRatio();
    if (ratio > 1) {
      this.renderer.setPixelRatio(Math.max(1, ratio - 0.5));
      this.resize();
    } else {
      this.sun.castShadow = false;
    }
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
    });
  }
}
