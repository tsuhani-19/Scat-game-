import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { BASE } from "./base.ts";
import type { MapId } from "./maps.ts";
import { Skater } from "./skater.ts";
import type { Person } from "./skaters.ts";

/*
 * The skater on the first screen, live: hanging in the air over the poster, lit by
 * the sky of the chosen road, with hair and clothes in the wind. The street behind
 * is a picture, so this canvas is clear wherever the skater is not.
 */

/** Sun and sky for each road: colour, strength, and how much the sky alone lights. */
const LIGHT: Record<MapId, { sun: string; power: number; sky: number; rim: string; from: [number, number, number] }> = {
  sheher: { sun: "#ffe9cf", power: 3.4, sky: 0.75, rim: "#ffd2a0", from: [-2.4, 3, 3.4] },
  pahadi: { sun: "#fff1dc", power: 3.3, sky: 0.8, rim: "#dfeaff", from: [-2.4, 3, 3.4] },
  barf: { sun: "#fff3e4", power: 2.9, sky: 0.95, rim: "#cfe2ff", from: [-2.2, 3, 3.4] },
  registan: { sun: "#ffdfb4", power: 3.7, sky: 0.75, rim: "#ffb872", from: [-2.6, 2.6, 3.2] },
  samundar: { sun: "#ffe2c0", power: 3.4, sky: 0.8, rim: "#ffbd84", from: [-2.6, 2.8, 3.3] },
  raat: { sun: "#cfd9ff", power: 2.9, sky: 0.35, rim: "#a9bcff", from: [-2.2, 2.8, 3.4] },
};

export class Heroine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  private readonly skater = new Skater("close");
  private readonly sun = new THREE.DirectionalLight();
  private readonly rim = new THREE.DirectionalLight();
  private readonly skies = new Map<MapId, Promise<THREE.Texture>>();
  private readonly pointer = new THREE.Vector2();
  private readonly look = new THREE.Vector2();
  private clock = 0;
  private last = 0;
  private frame = 0;
  private turn = 0;
  private readonly yaw = -2.1;
  /** Phones and tablets draw a little less, to stay smooth and cool. */
  private readonly light = matchMedia("(pointer: coarse)").matches;

  /** `calm` is for people who ask for less movement. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly calm: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(this.light ? 1024 : 2048);
    Object.assign(this.sun.shadow.camera, { left: -1.4, right: 1.4, top: 1.5, bottom: -1.3, near: 0.5, far: 10 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.006;
    this.sun.shadow.radius = 4;
    this.sun.target.position.set(0, 0.9, 0);
    this.rim.target.position.set(0, 0.9, 0);
    this.scene.add(this.skater.root, this.sun, this.sun.target, this.rim, this.rim.target);
  }

  private sky(road: MapId) {
    let loading = this.skies.get(road);
    if (!loading) {
      loading = new HDRLoader().loadAsync(`${BASE}/sky/${road}.hdr`).then((picture) => {
        picture.mapping = THREE.EquirectangularReflectionMapping;
        const maker = new THREE.PMREMGenerator(this.renderer);
        const light = maker.fromEquirectangular(picture).texture;
        maker.dispose();
        picture.dispose();
        return light;
      });
      this.skies.set(road, loading);
      loading.catch(() => this.skies.delete(road));
    }
    return loading;
  }

  /** Changes who is skating and where. True if nothing newer was asked for meanwhile. */
  async show(person: Person, road: MapId) {
    const mine = ++this.turn;
    const [light] = await Promise.all([this.sky(road), this.skater.wear(person)]);
    if (mine !== this.turn) return false;
    const { sun, power, sky, rim, from } = LIGHT[road];
    this.scene.environment = light;
    this.scene.environmentIntensity = sky;
    this.sun.color.set(sun);
    this.sun.intensity = power;
    this.sun.position.set(...from).add(this.sun.target.position);
    this.rim.color.set(rim);
    this.rim.intensity = power * 0.9;
    this.rim.position.set(2.6, 2.2, -3);
    this.pose(0.8);
    await this.renderer.compileAsync(this.scene, this.camera);
    return mine === this.turn;
  }

  /** One moment of a jump that never lands. */
  private pose(dt: number) {
    this.clock += dt;
    const t = this.clock;
    const hang = Math.sin(t * 1.1);
    // The board is held level against whatever way the rider is turned, so they ride first and are turned after.
    this.skater.root.rotation.y = 0;
    this.skater.ride(dt, {
      lateral: hang * 0.12, carve: 0, slide: 0, push: 0, brake: 0, air: 0.78 + Math.sin(t * 0.9 + 1) * 0.08, flight: 0.45,
      trick: null, turn: 0, soar: 1, turbo: 0, wind: 0.62 + Math.sin(t * 0.7) * 0.16, facing: 0,
    });
    this.skater.root.rotation.y = this.yaw + this.look.x * 0.18;
    this.skater.root.rotation.z += 0.1 + hang * 0.025;
    this.skater.root.position.y = Math.sin(t * 1.25) * 0.03;
  }

  /** Where the mouse is, -1 to 1 each way. */
  point(x: number, y: number) {
    this.pointer.set(x, y);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const ratio = Math.min(devicePixelRatio, this.light ? 1.75 : 2);
    if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) {
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(w, h, false);
    }
    this.camera.aspect = w / Math.max(1, h);
    // Everything fits, whichever way round the space is.
    const away = 3.35 / Math.min(1, this.camera.aspect * 1.02);
    // From below, so the picture under the board shows.
    this.camera.position.set(0.06, -0.7, away);
    this.camera.lookAt(0.06, 0.66, 0);
    this.camera.updateProjectionMatrix();
  }

  render(dt: number) {
    this.resize();
    this.look.lerp(this.pointer, Math.min(1, dt * 5));
    this.pose(dt);
    this.renderer.render(this.scene, this.camera);
  }

  play() {
    if (this.frame) return;
    this.last = performance.now();
    if (this.calm) return this.render(0);
    const next = (now: number) => {
      this.frame = requestAnimationFrame(next);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.render(dt);
    };
    this.frame = requestAnimationFrame(next);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  dispose() {
    this.turn++;
    this.stop();
    this.skater.dispose();
    this.renderer.dispose();
  }
}
