import * as THREE from "three";
import { canvasTexture } from "./build.ts";

const WIDE = 15;
const HIGH = 13;
const FAR = 48;
const NEAR = 2;

const KINDS = {
  snow: { count: 900, fall: 2.6, drift: 1.2, color: 0xffffff, size: 0.13, opacity: 0.95 },
  dust: { count: 520, fall: 0.15, drift: 9, color: 0xf5d59a, size: 0.09, opacity: 0.75 },
  /** Streaks of air at turbo speed. */
  rush: { count: 130, fall: 0, drift: 0, color: 0xffffff, size: 0, opacity: 0.5 },
  rain: { count: 1100, fall: 24, drift: 0.8, color: 0xc8d4ee, size: 0, opacity: 0.2 },
};

/** Soft round dot, so nearby flakes are not squares. */
function flake() {
  return canvasTexture(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 6, 16, 16, 16);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  });
}

/** Snow, rain or blowing dust in a box around the camera. Reuses its particles for ever. */
export class Weather {
  readonly object: THREE.Points | THREE.LineSegments;
  private readonly kind: (typeof KINDS)[keyof typeof KINDS];
  private readonly spots: Float32Array;
  private readonly positions: THREE.BufferAttribute;
  private readonly streak: number;
  private time = 0;

  constructor(name: keyof typeof KINDS) {
    this.kind = KINDS[name];
    const { count, color, size, opacity } = this.kind;
    this.spots = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = Math.random() * 2 - 1;
      // Air streaks keep to the sides, so they never cover the skater.
      this.spots[i * 3] = name === "rush" ? Math.sign(x) * (3.4 + Math.abs(x) * 7) : x * WIDE;
      this.spots[i * 3 + 1] = Math.random() * HIGH;
      this.spots[i * 3 + 2] = NEAR - Math.random() * (FAR + NEAR);
    }
    this.streak = name === "rain" || name === "rush" ? 2 : 1;
    this.positions = new THREE.BufferAttribute(new Float32Array(count * 3 * this.streak), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry().setAttribute("position", this.positions);
    const shared = { color, opacity, transparent: true, depthWrite: false };
    this.object =
      this.streak === 2
        ? new THREE.LineSegments(geometry, new THREE.LineBasicMaterial(shared))
        : new THREE.Points(geometry, new THREE.PointsMaterial({ ...shared, size, map: flake() }));
    this.object.frustumCulled = false;
  }

  /** `speed` is the skater's, so the weather rushes past as they go faster. */
  update(dt: number, speed: number) {
    this.time += dt;
    const { count, fall, drift } = this.kind;
    const p = this.positions.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      const sway = drift > 5 ? drift : Math.sin(this.time * 0.9 + i) * drift;
      let x = this.spots[j] + sway * dt;
      let y = this.spots[j + 1] - fall * dt;
      let z = this.spots[j + 2] + speed * dt;
      if (x > WIDE) x -= WIDE * 2;
      if (y < 0) y += HIGH;
      if (z > NEAR) z -= FAR + NEAR;
      this.spots[j] = x;
      this.spots[j + 1] = y;
      this.spots[j + 2] = z;
      if (this.streak === 1) {
        p[j] = x;
        p[j + 1] = y;
        p[j + 2] = z;
      } else {
        // Rain falls in short lines; rushing air stretches along the road.
        if (fall > 0) p.set([x, y, z, x, y + 0.35 + (i % 5) * 0.12, z - speed * 0.02], j * 2);
        else p.set([x, y, z, x, y, z - speed * 0.07], j * 2);
      }
    }
    this.positions.needsUpdate = true;
  }

  dispose() {
    const material = this.object.material as THREE.PointsMaterial;
    this.object.geometry.dispose();
    material.map?.dispose();
    material.dispose();
  }
}
