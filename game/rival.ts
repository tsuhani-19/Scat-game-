import * as THREE from "three";
import { canvasTexture, onRoad, roadAt } from "./build.ts";
import type { Move } from "./race.ts";
import { Skater } from "./skater.ts";
import type { Person } from "./skaters.ts";
import { GROUND_TRICKS, RAMP_TRICKS } from "./tricks.ts";

/** Every trick in one list, so it can be sent as a number. 0 is none. */
export const ALL_TRICKS = [...GROUND_TRICKS, ...RAMP_TRICKS];
/** How far away another rider can be seen, ahead and behind. */
const AHEAD = 150;
const BEHIND = 4.2;
const SHADE_NEAR = 40;

/** Another player, drawn where they say they are. */
export class Rival {
  readonly root = new THREE.Group();
  private readonly skater = new Skater("guest");
  private readonly tag: THREE.Sprite;
  private move: Move | null = null;
  private age = 0;
  private s = 0;
  private x = 0;
  private y = 0;
  /** Seconds into a fall, or -1. */
  private falling = -1;
  private shaded = true;
  private person = "";

  constructor(readonly name: string, font: string) {
    const picture = canvasTexture(512, 128, (ctx) => {
      ctx.font = `64px ${font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const width = Math.min(500, ctx.measureText(name).width + 56);
      ctx.fillStyle = "#1b1a4b";
      ctx.beginPath();
      ctx.roundRect(256 - width / 2, 16, width, 96, 20);
      ctx.fill();
      ctx.fillStyle = "#ffc21a";
      ctx.fillText(name, 256, 68, 460);
    });
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: picture, transparent: true, depthWrite: false, fog: false }));
    this.tag.renderOrder = 5;
    this.root.add(this.skater.root, this.tag);
    this.root.visible = false;
  }

  /** Metres they have come. */
  get metres() {
    return this.move ? this.s : 0;
  }

  wear(person: Person) {
    if (person.id === this.person) return;
    this.person = person.id;
    this.skater.wear(person).then(() => { this.shaded = true; }, (error) => {
      this.person = "";
      console.error(error);
    });
  }

  /** Back to the start line. */
  reset() {
    this.move = null;
    this.falling = -1;
    this.s = this.x = this.y = 0;
    this.skater.reset();
    this.root.visible = false;
  }

  hear(move: Move) {
    // The first word from them, or so far off that sliding there would look silly.
    if (!this.move || Math.abs(move.s - this.s) > 25) [this.s, this.x, this.y] = [move.s, move.x, move.y];
    this.move = move;
    this.age = 0;
  }

  /** `s` and `x` are where this player is. */
  update(dt: number, s: number, x: number) {
    const { move } = this;
    if (!move) {
      this.root.visible = false;
      return;
    }
    this.age += dt;
    // Carry on as they were going until they are heard from again, but not for ever.
    const ahead = Math.min(this.age, 0.5);
    this.s = THREE.MathUtils.damp(this.s + move.speed * dt * (this.age < 0.5 ? 1 : 0), move.s + move.speed * ahead, 9, dt);
    this.x = THREE.MathUtils.damp(this.x, move.x, 14, dt);
    this.y = THREE.MathUtils.damp(this.y, move.y, 22, dt);

    const away = this.s - s;
    // Whoever is right behind would block the camera.
    const inTheWay = away < -0.7 && Math.abs(this.x - x) < 0.9;
    this.root.visible = away < AHEAD && away > -BEHIND && !inTheWay;
    if (!this.root.visible && move.fall < 0) {
      this.falling = -1;
      return;
    }
    const { skater } = this;
    if (move.fall >= 0) {
      if (this.falling < 0) {
        skater.root.position.set(this.x, this.y, 0);
        this.falling = 0;
      } else this.falling += dt;
      skater.tumble(this.falling, move.side < 0 ? -1 : 1, false);
    } else {
      if (this.falling >= 0) skater.reset();
      this.falling = -1;
      skater.setHelmet(move.helmet > 0.5);
      skater.root.position.set(this.x, this.y, 0);
      const { lateral, carve, slide, push, brake, air, flight, turn, soar, turbo } = move;
      skater.ride(dt, {
        lateral, carve, slide, push, brake, air, flight, turn, soar, turbo,
        trick: ALL_TRICKS[Math.round(move.trick) - 1] ?? null, wind: move.speed / 17, facing: 0,
      });
    }
    // Only this player's own picture is bent to the road, so stand them where the road really is.
    const here = roadAt(away);
    this.root.position.set(here.x, here.y, -here.ahead);
    this.root.rotation.set(Math.atan(here.climb), -here.turn, 0, "YXZ");
    // Names stay readable far away.
    const size = Math.max(1, away / 15);
    this.tag.scale.set(1.5 * size, 0.375 * size, 1);
    this.tag.position.set(this.x, this.y + 2.05 + size * 0.2, 0);
    this.shade(away < SHADE_NEAR);
  }

  private shade(on: boolean) {
    if (on === this.shaded) return;
    this.shaded = on;
    this.skater.root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = on; });
  }

  dispose() {
    this.root.removeFromParent();
    this.skater.dispose();
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }
}

/** An arch over the road and a chequered line under it. */
export function finishLine(font: string, edge: number) {
  const root = new THREE.Group();
  const cloth = canvasTexture(1024, 160, (ctx) => {
    ctx.fillStyle = "#1b1a4b";
    ctx.fillRect(0, 0, 1024, 160);
    for (let i = 0; i < 32; i++) for (const [row, y] of [0, 16, 128, 144].entries()) {
      ctx.fillStyle = (i + row) % 2 ? "#fff6e0" : "#1b1a4b";
      ctx.fillRect(i * 32, y, 32, 16);
    }
    ctx.fillStyle = "#ffc21a";
    ctx.font = `76px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Finish", 512, 84);
  });
  const squares = canvasTexture(256, 64, (ctx) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      ctx.fillStyle = (x + y) % 2 ? "#f4f0e4" : "#17171c";
      ctx.fillRect(x * 16, y * 16, 16, 16);
    }
  });
  const post = onRoad(new THREE.MeshStandardMaterial({ color: 0xc9202c, roughness: 0.6 }));
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, shadow = true) => {
    // Moved in the shape itself: the road bends everything about its own middle.
    const mesh = new THREE.Mesh(geometry.translate(x, y, z), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
  };
  for (const side of [-1, 1]) add(new THREE.CylinderGeometry(0.12, 0.12, 5.6, 10), post, side * (edge + 0.5), 2.8, 0);
  add(new THREE.BoxGeometry(edge * 2 + 1, 1.25, 0.08), onRoad(new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.8 })), 0, 5, 0);
  add(new THREE.PlaneGeometry(edge * 2, 1.6, 8, 2).rotateX(-Math.PI / 2), onRoad(new THREE.MeshStandardMaterial({ map: squares, roughness: 0.9 }), { shape: "ground" }), 0, 0.025, 0, false);
  return root;
}
