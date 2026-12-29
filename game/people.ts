import * as THREE from "three";
import type { Person } from "./assets.ts";
import { onRoad, type Folk } from "./build.ts";
import type { Skin, Spot } from "./scenery.ts";

/*
 * People on the pavement. Each has a recorded walk and a recorded way of
 * standing about. Every moment of both is worked out once, when a road loads,
 * and kept as a picture, so a crowd costs no more to move than to draw.
 */

export const PEOPLE = ["kurta", "shirt", "tunic", "cardigan"] as const;
export type Who = (typeof PEOPLE)[number];

/** Metres covered by two steps, and seconds they take, as recorded. */
const STEPS: Record<Who, [metres: number, seconds: number]> = {
  kurta: [1.263, 1.2], shirt: [1.496, 1.067], tunic: [1.515, 1.2], cardigan: [1.348, 1.4],
};
/** Seconds they stand before starting over. */
const IDLE = 5;

/** Turns bones and weights into a place and a facing for every point at every moment. */
function act({ head, bones, at, facing, bone, weight }: Person) {
  const rows = head.walk + head.idle;
  const places = new Uint16Array(head.verts * rows * 4);
  const facings = new Uint8Array(head.verts * rows * 4);
  const half = THREE.DataUtils.toHalfFloat;
  const one = half(1);
  for (let row = 0; row < rows; row++) {
    const frame = row * head.bones * 12;
    for (let v = 0; v < head.verts; v++) {
      let [x, y, z, nx, ny, nz] = [0, 0, 0, 0, 0, 0];
      const [px, py, pz] = [at[v * 3] * head.scale / 32767, at[v * 3 + 1] * head.scale / 32767, at[v * 3 + 2] * head.scale / 32767];
      const [fx, fy, fz] = [facing[v * 4], facing[v * 4 + 1], facing[v * 4 + 2]];
      for (let j = 0; j < 4; j++) {
        const w = weight[v * 4 + j] / 255;
        if (!w) continue;
        const m = frame + bone[v * 4 + j] * 12;
        x += w * (bones[m] * px + bones[m + 3] * py + bones[m + 6] * pz + bones[m + 9]);
        y += w * (bones[m + 1] * px + bones[m + 4] * py + bones[m + 7] * pz + bones[m + 10]);
        z += w * (bones[m + 2] * px + bones[m + 5] * py + bones[m + 8] * pz + bones[m + 11]);
        nx += w * (bones[m] * fx + bones[m + 3] * fy + bones[m + 6] * fz);
        ny += w * (bones[m + 1] * fx + bones[m + 4] * fy + bones[m + 7] * fz);
        nz += w * (bones[m + 2] * fx + bones[m + 5] * fy + bones[m + 8] * fz);
      }
      const to = (row * head.verts + v) * 4;
      places[to] = half(x);
      places[to + 1] = half(y + head.lift);
      places[to + 2] = half(z);
      places[to + 3] = one;
      const long = Math.hypot(nx, ny, nz) || 1;
      facings[to] = (nx / long) * 127 + 128;
      facings[to + 1] = (ny / long) * 127 + 128;
      facings[to + 2] = (nz / long) * 127 + 128;
      facings[to + 3] = 255;
    }
  }
  const sheet = (data: Uint16Array | Uint8Array, type: THREE.TextureDataType) => {
    const texture = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, head.verts, rows, THREE.RGBAFormat, type);
    texture.needsUpdate = true;
    return texture;
  };
  return { places: sheet(places, THREE.HalfFloatType), facings: sheet(facings, THREE.UnsignedByteType) };
}

/** Everything needed to draw one person many times. Whoever makes it must dispose of `made`. */
export function meet(who: Who, person: Person, lamps: number) {
  const { head } = person;
  const { places, facings } = act(person);
  const geometry = new THREE.BufferGeometry();
  // The real places come from the pictures. These only say how many points there are, and how big the person is.
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(head.verts * 3), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(head.verts * 3).fill(1), 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(person.uv, 2, true));
  geometry.setIndex(new THREE.BufferAttribute(person.index, 1));
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-0.6, 0, -0.6), new THREE.Vector3(0.6, 1.9, 0.6));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.2);
  const made: { dispose(): void }[] = [places, facings, geometry];
  const skin = (clip: THREE.Vector4): Skin => {
    const folk: Folk = { places, facings, clip };
    const look = { map: person.picture, alphaTest: 0.4, side: THREE.DoubleSide } as const;
    const material = onRoad(new THREE.MeshStandardMaterial({ ...look, roughness: 0.85 }), { folk, lamps });
    const shadow = onRoad(new THREE.MeshDepthMaterial(look), { folk });
    made.push(material, shadow);
    return { geometry, material, shadow };
  };
  const [metres] = STEPS[who];
  return {
    walking: skin(new THREE.Vector4(0, head.walk, 0, metres)),
    standing: skin(new THREE.Vector4(head.walk, head.idle, IDLE, 1)),
    made,
  };
}

/** Someone walking along the road: `way` 1 goes with the skater, -1 comes towards them. */
export const stroll = (who: Who, at: number, x: number, y: number, way: 1 | -1, size = 1): Spot => {
  const [metres, seconds] = STEPS[who];
  return { at, x, y, yaw: way > 0 ? Math.PI : 0, size, pace: (way * metres * size) / seconds };
};
