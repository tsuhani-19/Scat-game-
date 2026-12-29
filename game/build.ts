import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/*
 * Drawing helpers. Everything on the road is placed on a straight one, then
 * bent to the shape in course.ts as it is drawn.
 */

const SAMPLES = 100;
const STEP = 3;
const BACK = 30;

/** The middle of the road every few metres: x, metres ahead, direction, height. */
const points = Array.from({ length: SAMPLES }, () => new THREE.Vector4());
/** The same as a picture, sent to the graphics card once a frame however many things are drawn. */
const path = { value: new THREE.DataTexture(new Float32Array(SAMPLES * 4), SAMPLES, 1, THREE.RGBAFormat, THREE.FloatType) };
/** How far the skater has come, so patterns stay put on the ground. */
export const travelled = { value: 0 };
/** Where the skater is across the road, so nothing hides them. */
export const riderAt = { value: 0 };
/** Seconds, for things that move by themselves. */
export const clock = { value: 0 };

/** Lays out the road ahead of and behind the skater. `d` is metres ahead. */
export function layRoad(curvature: (d: number) => number, height: (d: number) => number) {
  const start = BACK / STEP;
  for (const way of [1, -1]) {
    let x = 0;
    let ahead = 0;
    let turn = 0;
    for (let i = start; i >= 0 && i < SAMPLES; i += way) {
      const d = (i - start) * STEP;
      points[i].set(x, ahead, turn, height(d));
      // Turn half, move, turn the other half: close enough to a true curve.
      const half = (curvature(d + (way * STEP) / 2) * STEP * way) / 2;
      turn += half;
      x += Math.sin(turn) * STEP * way;
      ahead += Math.cos(turn) * STEP * way;
      turn += half;
    }
  }
  const data = path.value.image.data as Float32Array;
  points.forEach((p, i) => p.toArray(data, i * 4));
  path.value.needsUpdate = true;
}

/** Where the middle of the road is `d` metres ahead, seen from the skater, and which way it points. */
export function roadAt(d: number) {
  const t = THREE.MathUtils.clamp((d + BACK) / STEP, 0, SAMPLES - 1.001);
  const i = Math.floor(t);
  const p = points[i].clone().lerp(points[i + 1], t - i);
  return { x: p.x, ahead: p.y, turn: p.z, y: p.w };
}

const BEND = `
uniform highp sampler2D uPath;
vec4 pathAt(int i) { return texelFetch(uPath, ivec2(i, 0), 0); }
attribute float pivot;
float onPath(float d) { return clamp(d, ${(-BACK).toFixed(1)}, ${((SAMPLES - 1) * STEP - BACK - 0.01).toFixed(2)}); }
vec4 roadPoint(float d) {
  float t = (d + ${BACK.toFixed(1)}) / ${STEP.toFixed(1)};
  int i = int(t);
  return mix(pathAt(i), pathAt(i + 1), t - float(i));
}
float roadCurve(float d) {
  int i = int((d + ${BACK.toFixed(1)}) / ${STEP.toFixed(1)});
  return (pathAt(i + 1).z - pathAt(i).z) / ${STEP.toFixed(1)};
}
vec4 bendRoad(vec3 world, float d) {
  d = onPath(d);
  vec4 p = roadPoint(d);
  float past = -world.z - d;
  float c = cos(p.z);
  float s = sin(p.z);
  return vec4(p.x + c * world.x + s * past, world.y + p.w, -(p.y - s * world.x + c * past), 1.0);
}`;

const NOISE = `
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloudy(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}`;

/** How a material behaves on the road. */
export interface Look {
  /**
   * `solid` turns as one piece. `ground` bends at every point, so long strips
   * stay joined. `card` is a flat picture that always faces the camera.
   */
  shape?: "solid" | "ground" | "card";
  /** Opens up whatever comes between the camera and the skater. Everything beside them stays solid. */
  fades?: boolean;
  /** Settled snow, 0 to 1. */
  snow?: number;
  /** Uneven patches of light and dark, so a repeated texture does not show. */
  patchy?: number;
  /** Multiplies the model's own colour: red, green, blue. */
  tint?: [number, number, number];
  /** Lit by the street lamps. */
  lamps?: number;
  /** How far to the side the ground ends. It fades into the haze before that. */
  edge?: number;
  /** Legs that walk. */
  walks?: boolean;
}

function dot(r: number, g: number, b: number) {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}
const WHITE = dot(255, 255, 255);
const FLAT = dot(128, 128, 255);

/**
 * Gives every solid material the same set of pictures, blank where it has
 * none. The graphics card then needs only a handful of programs in all, which
 * is most of the time a road takes to appear.
 */
function alike(material: THREE.MeshStandardMaterial) {
  if (!material.roughnessMap && material.metalnessMap) material.roughnessMap = material.metalnessMap;
  material.map ??= WHITE;
  material.normalMap ??= FLAT;
  material.roughnessMap ??= WHITE;
  material.metalnessMap ??= WHITE;
  material.aoMap = null;
  if (material.emissiveMap && material.emissive.getHex() === 0) material.emissiveMap = null;
  material.vertexColors = false;
  if (material.side === THREE.FrontSide) {
    material.side = THREE.DoubleSide;
    material.shadowSide = THREE.BackSide;
  }
  material.forceSinglePass = true;
}

/** Makes a material follow the road. Everything on it needs this. */
export function onRoad<T extends THREE.Material>(material: T, look: Look = {}): T {
  const { shape = "solid", fades, snow = 0, patchy = 0, lamps = 0, edge = 0, walks } = look;
  const depth = material instanceof THREE.MeshDepthMaterial;
  if (material instanceof THREE.MeshStandardMaterial) alike(material);
  // Amounts are passed in, not written into the program, so programs can be shared.
  const amounts = { value: new THREE.Vector4(snow, patchy, lamps, edge) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uPath: path, uTravel: travelled, uClock: clock, uRider: riderAt, uAmounts: amounts });
    const instanced = "mat4 spot = modelMatrix;\n#ifdef USE_INSTANCING\nspot = modelMatrix * instanceMatrix;\n#endif\n";
    const bend = {
      solid: `vec4 placed = spot * vec4(transformed, 1.0);
        mvPosition = viewMatrix * bendRoad(placed.xyz, -(spot[3].z + pivot));`,
      ground: `vec4 placed = spot * vec4(transformed, 1.0);
        // Ground on the inside of a bend stops at its centre, or it would fold over.
        float curve = roadCurve(onPath(-placed.z));
        if (placed.x * curve > 0.0) placed.x = clamp(placed.x, -0.96 / abs(curve), 0.96 / abs(curve));
        mvPosition = viewMatrix * bendRoad(placed.xyz, -placed.z);`,
      card: `vec2 size = vec2(spot[0][0], length(spot[1].xyz));
        vec4 placed = vec4(spot[3].xyz + vec3(transformed.x * size.x, transformed.y * size.y, 0.0), 1.0);
        mvPosition = viewMatrix * ${depth ? "vec4(spot[3].xyz, 1.0)" : "bendRoad(spot[3].xyz, -spot[3].z)"};
        mvPosition.x += transformed.x * size.x;
        mvPosition.xyz += (viewMatrix * vec4(0.0, transformed.y * size.y, 0.0, 0.0)).xyz;`,
    }[shape];
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\n${BEND}\nuniform float uTravel;\nuniform float uClock;\nvarying vec3 vPlace;\nvarying float vUpward;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${
          walks
            ? `float leg = smoothstep(1.3, 0.1, position.y);
               float beat = uClock * 5.0 + (position.x > 0.0 ? 0.0 : 3.14159) + (position.z < -1.6 ? 1.2 : 0.0);
               transformed.z += leg * 0.34 * sin(beat);
               transformed.y += leg * 0.12 * max(0.0, cos(beat));`
            : ""
        }`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        ${instanced}${bend}
        gl_Position = projectionMatrix * mvPosition;
        vPlace = placed.xyz;
        vUpward = normalize(mat3(spot) * normal).y;`,
      );
    const colour = [
      patchy ? `float patches = cloudy(vec2(vPlace.x, uTravel - vPlace.z) * 0.085) * 0.65 + cloudy(vec2(vPlace.x, uTravel - vPlace.z) * 0.41) * 0.35;
        diffuseColor.rgb *= 1.0 + (patches - 0.5) * uAmounts.y;` : "",
      snow && shape !== "card"
        ? `float settled = smoothstep(0.32, 0.62, vUpward + cloudy(vPlace.xz * 2.0) * 0.16 - 0.08) * uAmounts.x;
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.93), settled);`
        : "",
      snow && shape === "card"
        ? `float open = 1.0 - texture2D(map, vMapUv + vec2(0.0, 0.03), 4.0).a;
           float dusted = clamp(open * 0.8 + smoothstep(0.45, 0.8, cloudy(vMapUv * 18.0)) * 0.7, 0.0, 1.0);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), dusted * uAmounts.x);`
        : "",
    ].join("\n");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${NOISE}\nuniform float uTravel;\nuniform float uRider;\nuniform vec4 uAmounts;\nvarying vec3 vPlace;\nvarying float vUpward;`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        ${
          fades
            ? `float aside = abs(vPlace.x - uRider);
               float gone = smoothstep(0.3, 1.0, vPlace.z) * (1.0 - smoothstep(0.2, 0.36, aside));
               float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
               if (grain < gone) discard;`
            : ""
        }`,
      )
      .replace("#include <map_fragment>", `#include <map_fragment>\n${colour}`)
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        ${
          lamps
            ? `float lampAt = cos((uTravel - vPlace.z - 14.0) * ${((Math.PI * 2) / 30).toFixed(5)}) * 0.5 + 0.5;
               totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.46) * exp(-max(0.0, vPlace.y) * 0.17)
                 * (0.3 + 0.7 * lampAt * lampAt) * exp(-abs(abs(vPlace.x) - 5.0) * 0.05) * uAmounts.z;`
            : ""
        }`,
      )
      .replace("#include <fog_fragment>", `#include <fog_fragment>
        #ifdef USE_FOG
          // Tall things in thick haze thin out, so the sky behind shows and not their outline.
          float thin = smoothstep(0.62, 0.97, smoothstep(fogNear, fogFar, vFogDepth)) * smoothstep(1.5, 5.0, vPlace.y);
          if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy) + 0.5, vec2(0.06711056, 0.00583715)))) < thin) discard;
        #endif
        ${edge ? "gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(uAmounts.w * 0.35, uAmounts.w * 0.95, abs(vPlace.x)));" : ""}`);
  };
  material.customProgramCacheKey = () => `road ${shape} ${!!fades} ${snow > 0} ${patchy > 0} ${lamps > 0} ${edge > 0} ${!!walks}`;
  return material;
}

/** Makes a long model turn about a point `z` along it, rather than its front end. */
export function pivotAt<T extends THREE.BufferGeometry>(geometry: T, z: number): T {
  const count = geometry.getAttribute("position").count;
  geometry.setAttribute("pivot", new THREE.BufferAttribute(new Float32Array(count).fill(z), 1));
  return geometry;
}

export function merge(parts: THREE.BufferGeometry[]) {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(flat);
  if (!merged) throw new Error("Could not merge model parts");
  return merged;
}

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Repeatable "random" numbers, so scenery looks scattered but never changes. */
export const scatter = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** A painted signboard, a little faded and streaked. `font` is a CSS font-family list. */
export function signTexture(text: string, bg: string, fg: string, font: string, w = 512, h = 96) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 3;
    ctx.strokeRect(7, 7, w - 14, h - 14);
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = h * 0.62;
    do ctx.font = `${size}px ${font}`;
    while (ctx.measureText(text).width > w - 48 && (size -= 2) > 10);
    ctx.fillText(text, w / 2, h / 2 + h * 0.03);
    for (let i = 0; i < 90; i++) {
      const x = scatter(i) * w;
      const y = scatter(i + 200) * h;
      const run = 6 + scatter(i + 400) * h * 0.6;
      const g = ctx.createLinearGradient(0, y, 0, y + run);
      g.addColorStop(0, `rgba(50,38,28,${0.05 + scatter(i + 600) * 0.16})`);
      g.addColorStop(1, "rgba(50,38,28,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 1 + scatter(i + 800) * 5, run);
    }
  });
}
