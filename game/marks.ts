import * as THREE from "three";
import { onRoad } from "./build.ts";

/** Bits of rubber that can be on the road at once. */
const COUNT = 480;
/** Metres between them, and how wide they are. */
const GAP = 0.18;
const WIDTH = 0.075;
const HEIGHT = 0.016;

/** The black lines a drifting board leaves on the road. */
export class Marks {
  readonly object: THREE.Mesh;
  private next = 0;
  /** Where each line has got to: across the road, and metres along it. */
  private readonly ends: ({ x: number; s: number } | null)[] = [null, null];
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.MeshBasicMaterial;

  constructor() {
    this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(COUNT * 18), 3).setUsage(THREE.DynamicDrawUsage));
    this.material = onRoad(new THREE.MeshBasicMaterial({
      color: 0x0b0a0c, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3,
    }), { shape: "ground" });
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.frustumCulled = false;
  }

  /** Carries a line on to here. `s` is metres along the road. */
  draw(line: 0 | 1, x: number, s: number) {
    const from = this.ends[line];
    if (!from) {
      this.ends[line] = { x, s };
      return;
    }
    if (s - from.s < GAP) return;
    const at = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const half = WIDTH / 2;
    const corners = [[from.x - half, from.s], [from.x + half, from.s], [x + half, s], [from.x - half, from.s], [x + half, s], [x - half, s]];
    corners.forEach(([cx, cs], i) => at.setXYZ(this.next * 6 + i, cx, HEIGHT, -cs));
    at.needsUpdate = true;
    this.next = (this.next + 1) % COUNT;
    this.ends[line] = { x, s };
  }

  /** The wheels grip again, or leave the ground. */
  lift() {
    this.ends[0] = this.ends[1] = null;
  }

  /** The road moves, not the skater. */
  update(s: number) {
    this.object.position.z = s;
  }

  clear() {
    this.lift();
    const at = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    (at.array as Float32Array).fill(0);
    at.needsUpdate = true;
  }
}
