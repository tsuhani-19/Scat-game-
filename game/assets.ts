import * as THREE from "three";
import { BASE } from "./base.ts";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { merge } from "./build.ts";

/*
 * Loads the photographs and models in public/. Each is fetched once and kept
 * while a road uses it. `letGo` drops the rest, or a phone would run out of memory
 * after a few roads. The browser still has the files, so going back is quick.
 */

/** One material's worth of a model. */
export interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}
export interface Model {
  parts: Part[];
  box: THREE.Box3;
}

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/** Tries a download again after a moment, since phones often drop one or two. */
async function patiently<T>(load: () => Promise<T>) {
  for (const wait of [400, 1500]) {
    try {
      return await load();
    } catch {
      await new Promise((next) => setTimeout(next, wait));
    }
  }
  return load();
}

/** What has been asked for, and what has arrived. */
class Shelf<T> {
  private readonly asked = new Map<string, Promise<T>>();
  private readonly here = new Map<string, T>();

  get(key: string, load: () => Promise<T>) {
    let loading = this.asked.get(key);
    if (!loading) {
      loading = patiently(load);
      this.asked.set(key, loading);
      loading.then(
        (thing) => this.here.set(key, thing),
        // Let a failed download be tried again.
        () => this.asked.delete(key),
      );
    }
    return loading;
  }

  /** Forgets everything that `free` says it has freed. Anything still on its way is left alone. */
  sweep(free: (thing: T) => boolean) {
    for (const [key, thing] of [...this.here]) {
      if (!free(thing)) continue;
      this.here.delete(key);
      this.asked.delete(key);
    }
  }
}

const models = new Shelf<Model>();
const textures = new Shelf<THREE.Texture>();
const lights = new Shelf<THREE.DataTexture>();

/** The pictures a material uses. */
export const picturesOf = (material: THREE.Material) =>
  Object.values(material).filter((value): value is THREE.Texture => value instanceof THREE.Texture);

/** Frees every model, photograph and sky that is not among the pictures and shapes still in use. */
export function letGo(pictures: Set<THREE.Texture>, shapes: Set<THREE.BufferGeometry>) {
  const drop = (texture: THREE.Texture) => {
    if (pictures.has(texture)) return false;
    texture.dispose();
    return true;
  };
  models.sweep(({ parts }) => {
    if (parts.some((part) => shapes.has(part.geometry) || picturesOf(part.material).some((t) => pictures.has(t)))) return false;
    for (const { geometry, material } of parts) {
      geometry.dispose();
      for (const texture of picturesOf(material)) texture.dispose();
      material.dispose();
    }
    return true;
  });
  people.sweep(({ picture }) => !pictures.has(picture));
  textures.sweep(drop);
  lights.sweep(drop);
}

/** Copies a packed attribute out to plain numbers, so models can be moved and merged. */
function unpack(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number) {
  const out = new Float32Array(attribute.count * size);
  for (let i = 0; i < attribute.count; i++) {
    for (let j = 0; j < size; j++) out[i * size + j] = attribute.getComponent(i, j);
  }
  return new THREE.BufferAttribute(out, size);
}

export function loadModel(name: string) {
  return models.get(name, async () => {
    const { scene } = await gltf.loadAsync(`${BASE}/models/${name}.glb`);
    scene.updateMatrixWorld(true);
    const groups = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const source = o.geometry as THREE.BufferGeometry;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", unpack(source.getAttribute("position"), 3));
      const count = source.getAttribute("position").count;
      if (source.hasAttribute("normal")) g.setAttribute("normal", unpack(source.getAttribute("normal"), 3));
      g.setAttribute(
        "uv",
        source.hasAttribute("uv")
          ? unpack(source.getAttribute("uv"), 2)
          : new THREE.BufferAttribute(new Float32Array(count * 2), 2),
      );
      g.setIndex(source.index);
      g.applyMatrix4(o.matrixWorld);
      if (!g.hasAttribute("normal")) g.computeVertexNormals();
      const material = o.material as THREE.MeshStandardMaterial;
      groups.set(material, [...(groups.get(material) ?? []), g]);
    });
    const box = new THREE.Box3();
    const parts = [...groups].map(([material, list]) => {
      const geometry = list.length > 1 ? merge(list) : list[0];
      geometry.computeBoundingBox();
      if (geometry.boundingBox) box.union(geometry.boundingBox);
      if (material.map) material.map.anisotropy = 4;
      // Real refraction draws the whole scene a second time. Dark tinted glass looks the same from here.
      if (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0) {
        material.transmission = 0;
        material.transparent = true;
        material.opacity = 0.55;
        material.color.multiplyScalar(0.25);
        material.roughness = Math.min(material.roughness, 0.15);
      }
      return { geometry, material };
    });
    return { parts, box };
  });
}

/** A photograph. Colour unless `data` says it holds surface relief. */
export function loadTexture(path: string, data = false) {
  return textures.get(path, async () => {
    const texture = await new THREE.TextureLoader().loadAsync(`${BASE}/${path}.webp`);
    texture.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  });
}

/** A person as packed by the makers: a body, and where its bones are at each moment of a walk and of standing about. */
export interface Person {
  head: { verts: number; tris: number; bones: number; walk: number; idle: number; scale: number; lift: number };
  /** For every moment and bone, how it turns (9 numbers) and moves (3). */
  bones: Float32Array;
  at: Int16Array;
  uv: Uint16Array<ArrayBuffer>;
  facing: Int8Array;
  bone: Uint8Array;
  weight: Uint8Array;
  index: Uint16Array<ArrayBuffer>;
  picture: THREE.Texture;
}
const people = new Shelf<Person>();

export function loadPerson(name: string) {
  return people.get(name, async () => {
    const [reply, picture] = await Promise.all([fetch(`${BASE}/people/${name}.bin`), loadTexture(`people/${name}`)]);
    if (!reply.ok) throw new Error(`${name} did not download`);
    // These were packed the way models are: the first row is the top.
    picture.flipY = false;
    const file = await reply.arrayBuffer();
    const size = new Uint32Array(file, 0, 1)[0];
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Person["head"];
    let from = 4 + size;
    const take = (bytes: number) => (from += bytes) - bytes;
    const frames = (head.walk + head.idle) * head.bones * 12;
    return {
      head,
      bones: new Float32Array(file, take(frames * 4), frames),
      at: new Int16Array(file, take(head.verts * 6), head.verts * 3),
      uv: new Uint16Array(file, take(head.verts * 4), head.verts * 2),
      facing: new Int8Array(file, take(head.verts * 4), head.verts * 4),
      bone: new Uint8Array(file, take(head.verts * 4), head.verts * 4),
      weight: new Uint8Array(file, take(head.verts * 4), head.verts * 4),
      index: new Uint16Array(file, take(head.tris * 6), head.tris * 3),
      picture,
    };
  });
}

/** The light coming from every direction of a sky. */
export function loadLight(name: string) {
  return lights.get(name, async () => {
    const texture = await new HDRLoader().loadAsync(`${BASE}/sky/${name}.hdr`);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return texture;
  });
}
