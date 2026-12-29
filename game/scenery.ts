import * as THREE from "three";
import type { Model } from "./assets.ts";
import { clock, onRoad, type Look } from "./build.ts";

/** Scenery repeats after this many metres. */
export const LOOP = 300;
/** How far behind the camera things go before they come round again. */
const BEHIND = 36;
/** Only things this near cast shadows. */
const SHADOWS = 46;
/** Things wholly this far behind the skater are out of sight, and their shadows a little later. */
const GONE = 9;
const SHADOW_GONE = 22;
/** Ground is laid in pieces this long. */
export const PIECE = 60;

/** Where one copy of something stands. */
export interface Spot {
  /** Metres along the loop. */
  at: number;
  x: number;
  y?: number;
  yaw?: number;
  size?: number | [number, number, number];
  /** Metres a second it moves along the road. */
  pace?: number;
}

export interface Skin {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Draws its shadow, for pictures of trees. */
  shadow?: THREE.Material;
}

/**
 * Many copies of one thing, drawn together. Copies slide towards the skater
 * and come round again far ahead.
 */
export class Batch {
  readonly root = new THREE.Group();
  /** `z` is where a copy was last sent to the graphics card, `now` where it should be. */
  private readonly spots: { at: number; pace: number; matrix: Float32Array; ahead: number; set: number; z: number; now: number }[];
  /** How far the skater had come at that time. */
  private origin = 0;
  private readonly sets: { matrices: THREE.InstancedBufferAttribute; meshes: THREE.InstancedMesh[] }[] = [];

  constructor(
    skins: Skin[],
    spots: Spot[],
    private readonly options: { reach?: number; shadow?: boolean; receive?: boolean } = {},
  ) {
    const m = new THREE.Matrix4();
    // How far each copy stretches ahead of the point it stands on.
    let [ahead, round] = [0, 0];
    for (const { geometry } of skins) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox as THREE.Box3;
      ahead = Math.max(ahead, -min.z);
      round = Math.max(round, Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z)));
    }
    this.spots = spots.map(({ at, x, y = 0, yaw = 0, size = 1, pace = 0 }) => {
      const scale = typeof size === "number" ? new THREE.Vector3(size, size, size) : new THREE.Vector3(...size);
      m.compose(new THREE.Vector3(x, y, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), scale);
      return { at, pace, matrix: new Float32Array(m.elements), ahead: (yaw ? round : ahead) * Math.max(scale.x, scale.z), set: -2, z: 0, now: 0 };
    });
    for (const casts of options.shadow ? [true, false] : [false]) {
      const matrices = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 16), 16);
      matrices.setUsage(THREE.DynamicDrawUsage);
      const meshes = skins.map(({ geometry, material, shadow }) => {
        const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
        mesh.instanceMatrix = matrices;
        mesh.castShadow = casts;
        mesh.receiveShadow = options.receive !== false;
        mesh.frustumCulled = false;
        if (shadow) mesh.customDepthMaterial = shadow;
        // They never move themselves; only their copies do.
        mesh.matrixAutoUpdate = false;
        this.root.add(mesh);
        return mesh;
      });
      this.sets.push({ matrices, meshes });
    }
  }

  update(s: number) {
    const { reach = 240 } = this.options;
    const split = this.sets.length > 1;
    // Between changes the whole batch slides as one, and nothing is sent to the graphics card.
    let slid = s - this.origin;
    let changed = false;
    for (const spot of this.spots) {
      const z = BEHIND - ((((spot.at + spot.pace * clock.value - s + BEHIND) % LOOP) + LOOP) % LOOP);
      const set = -z > reach || z - spot.ahead > (split ? SHADOW_GONE : GONE) ? -1 : split && z < -SHADOWS ? 1 : 0;
      if (set !== spot.set || (set >= 0 && Math.abs(z - spot.z - slid) > 0.001)) changed = true;
      spot.set = set;
      spot.now = z;
    }
    if (changed) {
      this.origin = s;
      slid = 0;
      const counts = this.sets.map(() => 0);
      for (const spot of this.spots) {
        spot.z = spot.now;
        if (spot.set < 0) continue;
        const out = this.sets[spot.set].matrices.array as Float32Array;
        const to = counts[spot.set]++ * 16;
        out.set(spot.matrix, to);
        out[to + 14] = spot.z;
      }
      this.sets.forEach(({ matrices, meshes }, i) => {
        if (counts[i]) matrices.needsUpdate = true;
        for (const mesh of meshes) {
          mesh.count = counts[i];
          mesh.visible = counts[i] > 0;
        }
      });
    }
    this.root.position.z = slid;
  }
}

const dressed = new Map<string, THREE.Material>();

/** Frees the shared materials that no road is using any more. */
export function undress(used: Set<THREE.Material>) {
  for (const [key, material] of dressed) {
    if (used.has(material)) continue;
    material.dispose();
    dressed.delete(key);
  }
}

/** A model's parts, ready to stand by the road. Materials are shared between roads that look alike. */
export function skins(model: Model, shared: Look = {}): Skin[] {
  return model.parts.map(({ geometry, material }) => {
    // This one has pale walls.
    const look = shared.panes && material.name === "Building_1" ? { ...shared, pale: 0.5 } : shared;
    const key = `${material.uuid} ${JSON.stringify(look)}`;
    let copy = dressed.get(key);
    if (!copy) {
      copy = onRoad(material.clone(), look);
      if (look.tint && "color" in copy) (copy.color as THREE.Color).multiply(new THREE.Color(...look.tint));
      dressed.set(key, copy);
    }
    return { geometry, material: copy };
  });
}

/** Upright picture that always faces the camera, one metre square, standing on the ground. */
const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
{
  // Lit from above and in front, as a tree's leaves are.
  const normal = card.getAttribute("normal");
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 0.75, 0.66);
}

export function cardSkin(map: THREE.Texture, look: Look = {}, brightness = 1.15): Skin {
  return {
    geometry: card,
    material: onRoad(
      new THREE.MeshStandardMaterial({
        map, color: new THREE.Color(brightness, brightness * 0.98, brightness * 0.68), alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.95 }),
      { ...look, shape: "card" },
    ),
    shadow: onRoad(new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide }), { shape: "card" }),
  };
}

/**
 * A long piece of ground. `profile` is its outline across the road, as x and
 * height; `rough` adds lumps, and must repeat every PIECE metres along z.
 * The picture covers `tile` metres, or the whole width if `across` is set.
 */
export function land(
  profile: [x: number, y: number][],
  tile: number,
  { rough, across, columns = 1, rows = 20 }: {
    rough?: (x: number, z: number) => number;
    across?: boolean;
    /** Slices between each pair of points, and along the road. */
    columns?: number;
    rows?: number;
  } = {},
) {
  const line: [number, number, number][] = [];
  let length = 0;
  profile.forEach(([x, y], i) => {
    if (i === 0) return line.push([x, y, 0]);
    const [x0, y0] = profile[i - 1];
    for (let c = 1; c <= columns; c++) {
      const t = c / columns;
      const [px, py] = line[line.length - 1];
      const [nx, ny] = [x0 + (x - x0) * t, y0 + (y - y0) * t];
      length += Math.hypot(nx - px, ny - py);
      line.push([nx, ny, length]);
    }
  });
  // Keep the top side up, whichever way the outline was given.
  const flip = line[line.length - 1][0] < line[0][0];
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const wide = line.length;
  for (let r = 0; r <= rows; r++) {
    const z = (r / rows) * PIECE;
    for (const [x, y, along] of line) {
      position.push(x, y + (rough?.(x, z) ?? 0), z);
      uv.push(across ? along / length : along / tile, -z / tile);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < wide - 1; c++) {
      const a = r * wide + c;
      const quad = [a, a + wide, a + 1, a + 1, a + wide, a + wide + 1];
      index.push(...(flip ? [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]] : quad));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // The lumps repeat, so both ends must agree or a seam shows.
  const n = g.getAttribute("normal");
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let c = 0; c < wide; c++) {
    v.fromBufferAttribute(n, c).add(w.fromBufferAttribute(n, rows * wide + c)).normalize();
    n.setXYZ(c, v.x, v.y, v.z);
    n.setXYZ(rows * wide + c, v.x, v.y, v.z);
  }
  return g;
}

/** Copies of a ground piece, end to end. */
export const pieces = (): Spot[] => Array.from({ length: LOOP / PIECE }, (_, i) => ({ at: i * PIECE, x: 0 }));

/** Lumps for snow and sand. Repeats along the road. */
export function lumps(height: number, seed = 0) {
  const a = (Math.PI * 2) / PIECE;
  return (x: number, z: number) =>
    height *
    (Math.sin(z * a * 3 + x * 0.9 + seed) * 0.34 +
      Math.sin(z * a * 7 - x * 1.7 + seed * 2) * 0.2 +
      Math.sin(z * a * 2 + x * 0.23 + seed * 3) * 0.46);
}
