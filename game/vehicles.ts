import * as THREE from "three";
import { loadModel, type Model, type Part } from "./assets.ts";
import { canvasTexture, merge, onRoad, pivotAt } from "./build.ts";
import { findWheels } from "./pieces.ts";
import type { GameMap } from "./maps.ts";
import { SIZE, type VehicleKind } from "./planner.ts";

/** The models each kind of vehicle is picked from. A list inside is drawn together: a scooter and its rider. */
const MODELS: Record<VehicleKind, string[][]> = {
  car: [["hatch"], ["suv"], ["sedan"], ["coupe"]],
  taxi: [["taxi"]],
  auto: [["auto"]],
  bus: [["busred"], ["busyellow"], ["buswhite"]],
  truck: [["truck"]],
  jeep: [["jeep"]],
  tractor: [["tractor"]],
  camel: [["camel"]],
  scooter: [["vespa", "r_shirt"], ["vespawhite", "r_vest"], ["vespa", "r_vest"], ["vespawhite", "r_shirt"]],
};

/** Names of the models that turn up on a road. */
export function modelsFor(map: GameMap) {
  const kinds = [...Object.keys(map.rules.mix), "scooter"] as VehicleKind[];
  return [...new Set(kinds.flatMap((kind) => MODELS[kind].flat()))];
}

/** Two soft lamps above, and the pool of light they throw on the road below. */
function beamTexture() {
  return canvasTexture(128, 256, (ctx) => {
    const spot = (x: number, y: number, r: number, color: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, y - r, 128, r * 2);
    };
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 128, 256);
    spot(64, 64, 62, "rgba(255,240,190,1)");
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 128, 128, 128);
    ctx.clip();
    ctx.translate(0, 192);
    ctx.scale(1, 1.03);
    spot(64, 0, 62, "rgba(255,220,140,.42)");
    ctx.restore();
  });
}

function beamGeometry(kind: VehicleKind) {
  const { w } = SIZE[kind];
  const quads: THREE.BufferGeometry[] = [];
  const lampY = kind === "bus" ? 0.88 : kind === "truck" ? 1.05 : 0.8;
  const xs = kind === "auto" || kind === "scooter" ? [0] : [-w * 0.37, w * 0.37];
  const half = (g: THREE.BufferGeometry, from: number) => {
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setY(i, from + uv.getY(i) * 0.5);
    return g;
  };
  for (const x of xs) quads.push(half(new THREE.PlaneGeometry(1.5, 1.5).translate(x, lampY, 0.12), 0.5));
  quads.push(half(new THREE.PlaneGeometry(w * 1.5, 9).rotateX(-Math.PI / 2).translate(0, 0.05, 4), 0));
  return merge(quads);
}


interface Shape {
  kind: VehicleKind;
  parts: Part[];
}

/** Trims a model to the space the game keeps for it, so what you see is what you hit. */
function fit(models: Model[], kind: VehicleKind): Part[] {
  const { w, len } = SIZE[kind];
  const size = models[0].box.getSize(new THREE.Vector3());
  const long = Math.min(1.06, len / size.z);
  // Mirrors may stick out a little.
  const wide = kind === "scooter" ? long : Math.min(long, (w + 0.12) / size.x);
  const scale = new THREE.Matrix4().makeScale(wide, (long + wide) / 2, long);
  return models.flatMap(({ parts }) =>
    parts.map(({ geometry, material }) => ({ geometry: pivotAt(geometry.clone().applyMatrix4(scale), -len / 2), material })),
  );
}

/** Every vehicle on one road. Hands out reusable copies. */
export class Garage {
  private readonly shapes = new Map<VehicleKind, Shape[]>();
  private readonly free = new Map<Shape, THREE.Group[]>();
  private readonly beams = new Map<VehicleKind, THREE.BufferGeometry>();
  private readonly beam: THREE.MeshBasicMaterial;
  private readonly made: { dispose(): void }[] = [];

  static async load(map: GameMap) {
    const names = modelsFor(map);
    const models = await Promise.all(names.map(loadModel));
    return new Garage(map, new Map(names.map((name, i) => [name, models[i]])));
  }

  private constructor(
    private readonly map: GameMap,
    models: Map<string, Model>,
  ) {
    const kinds = [...Object.keys(map.rules.mix), "scooter"] as VehicleKind[];
    const dressed = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    for (const kind of kinds) {
      this.shapes.set(kind, MODELS[kind].map((names) => {
        const parts = fit(names.map((n) => models.get(n)).filter((m) => m !== undefined), kind);
        // A scooter's rider comes second, and has no wheels.
        if (kind !== "camel") findWheels(parts.slice(0, models.get(names[0])?.parts.length).map(({ geometry }) => geometry));
        return {
          kind,
          parts: parts.map(({ geometry, material }) => {
            const paint = dressed.get(material) ??
              onRoad(material.clone(), { fades: true, lamps: map.night ? 0.3 : 0, walks: kind === "camel", rolls: kind !== "camel" });
            dressed.set(material, paint);
            this.made.push(geometry);
            return { geometry, material: paint };
          }),
        };
      }));
    }
    const lamp = beamTexture();
    this.beam = onRoad(new THREE.MeshBasicMaterial({
      map: lamp, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    }));
    this.made.push(...dressed.values(), lamp, this.beam);
  }

  take(kind: VehicleKind): THREE.Object3D {
    const options = this.shapes.get(kind) ?? [];
    const shape = options[Math.floor(Math.random() * options.length)];
    const vehicle = this.free.get(shape)?.pop() ?? this.make(shape);
    vehicle.visible = true;
    vehicle.rotation.set(0, 0, 0);
    if (vehicle.userData.beam) vehicle.userData.beam.visible = true;
    return vehicle;
  }

  /** One of everything, so it can all be made ready before it is needed. */
  samples() {
    return [...this.shapes.values()].flat().map((shape) => {
      const vehicle = this.make(shape);
      this.put(vehicle);
      return vehicle;
    });
  }

  /** Only near ones cast shadows. From further off nobody can tell. */
  shade(vehicle: THREE.Object3D, near: boolean) {
    if (vehicle.userData.shaded === near) return;
    vehicle.userData.shaded = near;
    for (const part of vehicle.children) part.castShadow = near && part !== vehicle.userData.beam;
  }

  /** Switches the headlights off once a vehicle has gone past. */
  passed(vehicle: THREE.Object3D) {
    if (vehicle.userData.beam) vehicle.userData.beam.visible = false;
  }

  put(vehicle: THREE.Object3D) {
    vehicle.visible = false;
    const shape = vehicle.userData.shape as Shape;
    this.free.set(shape, [...(this.free.get(shape) ?? []), vehicle as THREE.Group]);
  }

  dispose() {
    for (const list of this.free.values()) for (const vehicle of list) vehicle.removeFromParent();
    for (const shape of this.beams.values()) shape.dispose();
    for (const thing of this.made) thing.dispose();
  }

  private make(shape: Shape) {
    const vehicle = new THREE.Group();
    vehicle.userData.shape = shape;
    vehicle.userData.long = Math.max(...shape.parts.map(({ geometry }) => {
      geometry.computeBoundingBox();
      return -(geometry.boundingBox?.min.z ?? 0);
    }));
    for (const { geometry, material } of shape.parts) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      vehicle.add(mesh);
    }
    if (this.map.night) {
      const light = this.beams.get(shape.kind) ?? pivotAt(beamGeometry(shape.kind), -SIZE[shape.kind].len / 2);
      this.beams.set(shape.kind, light);
      const beam = new THREE.Mesh(light, this.beam);
      beam.frustumCulled = false;
      vehicle.add(beam);
      vehicle.userData.beam = beam;
    }
    return vehicle;
  }
}
