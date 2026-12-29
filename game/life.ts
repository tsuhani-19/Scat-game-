import * as THREE from "three";
import { canvasTexture, onRoad, roadAt } from "./build.ts";
import type { MapId } from "./maps.ts";

/* Small things that make a road feel alive: birds, lightning, splashes and headlights. */

const BIRDS: Partial<Record<MapId, number>> = {
  sheher: 0x5d6470, samundar: 0xe4e6e4, pahadi: 0x24242a, barf: 0x26272c, registan: 0x7a6248,
};
const FLOCK = 18;

/** Puts something on the bent road: `d` metres ahead, `x` across. */
function place(target: THREE.Vector3, x: number, y: number, d: number) {
  const road = roadAt(d);
  return target.set(road.x + Math.cos(road.turn) * x, road.y + y, -road.ahead + Math.sin(road.turn) * x);
}

/** A body, a tail, and two wings that hinge at the shoulder. Beak towards -z, about 30 cm long. */
function birdShape() {
  const at: number[] = [];
  const wing: number[] = [];
  const tri = (points: number[][], side: number) => {
    for (const p of points) {
      at.push(...p);
      wing.push(side);
    }
  };
  const body = new THREE.SphereGeometry(1, 8, 6).scale(0.055, 0.055, 0.13).toNonIndexed().getAttribute("position");
  for (let i = 0; i < body.count; i++) tri([[body.getX(i), body.getY(i), body.getZ(i)]], 0);
  const head = new THREE.SphereGeometry(1, 7, 5).scale(0.036, 0.038, 0.045).translate(0, 0.045, -0.13).toNonIndexed().getAttribute("position");
  for (let i = 0; i < head.count; i++) tri([[head.getX(i), head.getY(i), head.getZ(i)]], 0);
  tri([[0, 0.01, 0.08], [-0.05, 0.005, 0.24], [0.05, 0.005, 0.24]], 0);
  for (const s of [-1, 1]) {
    tri([[s * 0.03, 0.03, -0.08], [s * 0.18, 0.03, -0.09], [s * 0.03, 0.03, 0.07]], s);
    tri([[s * 0.18, 0.03, -0.09], [s * 0.17, 0.03, 0.05], [s * 0.03, 0.03, 0.07]], s);
    tri([[s * 0.18, 0.03, -0.09], [s * 0.36, 0.03, 0.03], [s * 0.17, 0.03, 0.05]], s);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  shape.setAttribute("wing", new THREE.Float32BufferAttribute(wing, 1));
  shape.computeVertexNormals();
  return shape;
}

/** Birds pecking about on the road, which burst into the air as the skater comes. */
export class Flock {
  readonly object: THREE.InstancedMesh;
  private readonly flap = new THREE.InstancedBufferAttribute(new Float32Array(FLOCK * 2), 2);
  private readonly birds = Array.from({ length: FLOCK }, () => ({ x: 0, d: 0, turn: 0, up: 0, side: 0, ahead: 0, late: 0, beat: 0 }));
  /** Where on the road they are. */
  private at = 90;
  private flying = -1;
  private readonly dummy = new THREE.Object3D();

  constructor(map: MapId) {
    const material = new THREE.MeshStandardMaterial({ color: BIRDS[map] ?? 0, roughness: 0.85, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float wing;\nattribute vec2 flap;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          if (wing != 0.0) {
            // Folded along the back on the ground, beating in the air.
            float out_ = max(0.0, abs(position.x) - 0.03) * flap.y;
            float tip = flap.x * (1.0 + abs(position.x) * 1.4);
            transformed.x = wing * (0.03 + cos(tip) * out_);
            transformed.y += sin(tip) * out_ - (1.0 - flap.y) * 0.02;
            transformed.z += (1.0 - flap.y) * abs(position.x) * 0.45;
          }`);
    };
    material.customProgramCacheKey = () => "bird";
    this.object = new THREE.InstancedMesh(birdShape(), material, FLOCK);
    this.object.geometry.setAttribute("flap", this.flap);
    this.object.frustumCulled = false;
    this.object.castShadow = false;
    this.settle(90);
  }

  static lives(map: MapId) {
    return BIRDS[map] !== undefined;
  }

  /** Starts again at the beginning of a road. */
  reset() {
    this.settle(70 + Math.random() * 40);
  }

  private settle(at: number) {
    this.at = at;
    this.flying = -1;
    const middle = (Math.random() - 0.5) * 4;
    for (const bird of this.birds) {
      bird.x = THREE.MathUtils.clamp(middle + (Math.random() - 0.5) * 5, -4.4, 4.4);
      bird.d = (Math.random() - 0.5) * 7;
      bird.turn = Math.random() * 6.28;
      bird.up = 2.6 + Math.random() * 2.6;
      bird.side = Math.sign(bird.x || 1) * (1.5 + Math.random() * 5);
      bird.ahead = 5 + Math.random() * 8;
      bird.late = Math.random() * 0.35;
      bird.beat = 24 + Math.random() * 10;
    }
  }

  /** Returns true at the moment they take off. */
  update(dt: number, s: number, speed: number, time: number) {
    const gap = this.at - s;
    let left = false;
    if (this.flying < 0 && gap < Math.max(13, speed * 0.85)) {
      this.flying = 0;
      left = true;
    }
    if (this.flying >= 0) this.flying += dt;
    if (gap < -12 || this.flying > 5) {
      this.settle(s + 170 + Math.random() * 170);
      return left;
    }
    this.object.visible = gap < 170;
    this.birds.forEach((bird, i) => {
      const t = Math.max(0, this.flying - bird.late);
      const away = Math.min(1, t * 3);
      place(this.dummy.position, bird.x + bird.side * t, 0.06 + bird.up * t * (0.4 + 0.6 * away), gap + bird.d + bird.ahead * t);
      const peck = t > 0 ? 0 : Math.max(0, Math.sin(time * 2.2 + i * 2.7)) ** 8;
      const face = Math.atan2(-bird.side, bird.ahead);
      this.dummy.rotation.set(away * 0.35 - peck * 0.7, t > 0 ? face : bird.turn, 0, "YXZ");
      // Never right in front of the lens.
      this.dummy.scale.setScalar(1.7 * THREE.MathUtils.smoothstep(gap + bird.d + bird.ahead * t, 2.5, 6));
      this.dummy.updateMatrix();
      this.object.setMatrixAt(i, this.dummy.matrix);
      this.flap.setXY(i, Math.sin(t * bird.beat + i) * 0.95 + 0.15, away);
    });
    this.object.instanceMatrix.needsUpdate = this.flap.needsUpdate = true;
    return left;
  }

  dispose() {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
    this.object.dispose();
  }
}

/** A fork of lightning far off, and how brightly it lights the street. */
export class Storm {
  readonly object: THREE.Mesh;
  private wait = 5;
  private age = 9;
  private thunder = -1;

  constructor() {
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * 6 * 40), 3));
    this.object = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: new THREE.Color(9, 10, 16), fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  private strike() {
    const p = this.object.geometry.getAttribute("position") as THREE.BufferAttribute;
    let n = 0;
    const branch = (x: number, y: number, steps: number, wide: number, drift: number) => {
      for (let i = 0; i < steps && n < p.count; i++) {
        const nx = x + (Math.random() - 0.5) * 11 + drift;
        const ny = y - 6 - Math.random() * 5;
        const w = wide * (1 - (i / steps) * 0.6);
        for (const [px, py] of [[x - w, y], [x + w, y], [nx + w, ny], [x - w, y], [nx + w, ny], [nx - w, ny]]) p.setXYZ(n++, px, py, 0);
        if (wide > 0.3 && Math.random() < 0.3) branch(nx, ny, 5, wide * 0.45, (Math.random() - 0.5) * 12);
        x = nx;
        y = ny;
      }
    };
    branch(0, 135, 16, 0.6, 0);
    this.object.geometry.setDrawRange(0, n);
    p.needsUpdate = true;
    const across = (Math.random() - 0.5) * 0.5;
    this.object.position.set(Math.sin(across) * 280, 0, -Math.cos(across) * 280);
    this.object.rotation.y = -across;
  }

  /** Light from the sky, 0 to 1. Calls `rumble` when the thunder arrives. */
  update(dt: number, rumble: () => void) {
    this.wait -= dt;
    this.age += dt;
    if (this.wait < 0) {
      this.wait = 9 + Math.random() * 10;
      this.age = 0;
      this.thunder = 0.7 + Math.random() * 0.9;
      this.strike();
    }
    if (this.thunder > 0 && (this.thunder -= dt) <= 0) rumble();
    // One swell of light that dies away, not a strobe.
    const glow = this.age > 0.7 ? 0 : Math.min(1, this.age / 0.05) * Math.exp(-this.age * 6);
    this.object.visible = this.age < 0.32;
    (this.object.material as THREE.MeshBasicMaterial).opacity = glow;
    return glow;
  }

  dispose() {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

const DROPS = 170;

/** Rain breaking on the road. */
export class Splashes {
  readonly object: THREE.Points;
  private readonly drops = Array.from({ length: DROPS }, () => ({ x: 0, s: -99, age: 1 }));
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DROPS * 3), 3));
    geometry.setAttribute("age", new THREE.BufferAttribute(new Float32Array(DROPS), 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uHeight: { value: 800 } },
      vertexShader: `
        attribute float age;
        uniform float uHeight;
        varying float vAge;
        void main() {
          vAge = age;
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * seen;
          gl_PointSize = (0.07 + age * 0.13) * projectionMatrix[1][1] * uHeight * 0.5 / max(0.4, -seen.z);
        }`,
      fragmentShader: `
        varying float vAge;
        void main() {
          // A little crown of water, seen from low down.
          vec2 p = (gl_PointCoord - vec2(0.5, 0.72)) * vec2(2.0, 3.4);
          float ring = smoothstep(0.32, 0.0, abs(length(p) - 0.62));
          float spray = smoothstep(0.5, 0.0, abs(p.x)) * smoothstep(-1.6, 0.0, p.y) * step(p.y, 0.0) * (1.0 - vAge);
          gl_FragColor = vec4(vec3(0.62, 0.7, 0.85), (ring * 0.5 + spray * 0.4) * (1.0 - vAge));
          #include <colorspace_fragment>
        }`,
    });
    this.object = new THREE.Points(geometry, this.material);
    this.object.frustumCulled = false;
    this.object.onBeforeRender = (renderer) => {
      this.material.uniforms.uHeight.value = (renderer.getRenderTarget() ?? renderer.domElement).height;
    };
  }

  update(dt: number, s: number) {
    const position = this.object.geometry.getAttribute("position") as THREE.BufferAttribute;
    const age = this.object.geometry.getAttribute("age") as THREE.BufferAttribute;
    const at = new THREE.Vector3();
    this.drops.forEach((drop, i) => {
      drop.age += dt * 4.5;
      if (drop.age >= 1 || drop.s < s - 4) {
        drop.age = Math.random() * 0.4;
        drop.x = (Math.random() - 0.5) * 11;
        drop.s = s - 3 + Math.random() ** 1.6 * 30;
      }
      place(at, drop.x, 0.03, drop.s - s);
      position.setXYZ(i, at.x, at.y, at.z);
      age.setX(i, drop.age);
    });
    position.needsUpdate = age.needsUpdate = true;
  }

  dispose() {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.material.dispose();
  }
}

const LAMPS = 4;

/** Drivers flash their headlights along with the horn. */
export class Flashes {
  readonly object = new THREE.Group();
  private readonly pairs: { lamps: THREE.Mesh[]; on: THREE.Object3D | null; age: number; w: number; h: number }[] = [];
  private next = 0;

  constructor() {
    const glow = canvasTexture(64, 64, (ctx) => {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "#fff");
      g.addColorStop(0.18, "rgba(255,255,255,.75)");
      g.addColorStop(0.45, "rgba(255,255,255,.12)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    });
    const material = onRoad(new THREE.MeshBasicMaterial({
      map: glow, color: new THREE.Color(3.2, 2.9, 2.4), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }), { shape: "card" });
    const shape = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < LAMPS; i++) {
      const lamps = [0, 1].map(() => {
        const lamp = new THREE.Mesh(shape, material);
        lamp.frustumCulled = false;
        lamp.visible = false;
        this.object.add(lamp);
        return lamp;
      });
      this.pairs.push({ lamps, on: null, age: 9, w: 0, h: 0 });
    }
  }

  /** Flashes the lights of a vehicle `w` wide with lamps `h` high. A narrow one has a single lamp. */
  flash(vehicle: THREE.Object3D, w: number, h: number) {
    Object.assign(this.pairs[this.next], { on: vehicle, age: 0, w, h });
    this.next = (this.next + 1) % LAMPS;
  }

  update(dt: number) {
    for (const pair of this.pairs) {
      pair.age += dt;
      const { on, age, w, h, lamps } = pair;
      // Two soft blinks.
      const lit = on?.visible && age < 0.62 ? Math.abs(Math.sin((age / 0.31) * Math.PI)) : 0;
      lamps.forEach((lamp, i) => {
        lamp.visible = lit > 0.02 && !!on && (i === 0 || w > 1);
        if (!lamp.visible || !on) return;
        lamp.position.copy(on.position).add(new THREE.Vector3(w > 1 ? (i ? 1 : -1) * w * 0.36 : 0, h, 0.12));
        lamp.scale.setScalar(0.3 + lit * 0.5);
      });
    }
  }

  dispose() {
    const { geometry, material } = this.pairs[0].lamps[0];
    geometry.dispose();
    (material as THREE.MeshBasicMaterial).map?.dispose();
    (material as THREE.Material).dispose();
  }
}
