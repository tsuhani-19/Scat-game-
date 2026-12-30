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
/** The colour of the air in every direction: a small, soft copy of the sky. Far things melt into what is behind them. */
export const air = {
  uAir: { value: null as THREE.Texture | null },
  /** How far the sky is turned, and how it is laid out from top to bottom. */
  uAirLay: { value: new THREE.Vector3(0, 1, 0) },
  /** Colour of a dust storm, and how thick it is. */
  uDusty: { value: new THREE.Vector4() },
};
/** Where the sun is, and its colour as it shines through leaves. */
export const sunlight = { uSunWay: { value: new THREE.Vector3(0, 1, 0) }, uSunHue: { value: new THREE.Color() } };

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
  return { x: p.x, ahead: p.y, turn: p.z, y: p.w, /** Metres it rises in each metre. */ climb: (points[i + 1].w - points[i].w) / STEP };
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
float roadClimb(float d) {
  float t = (d + ${BACK.toFixed(1)}) / ${STEP.toFixed(1)};
  int i = clamp(int(t), 1, ${SAMPLES - 3});
  float a = pathAt(i).w;
  float b = pathAt(i + 1).w;
  return mix(b - pathAt(i - 1).w, pathAt(i + 2).w - a, clamp(t - float(i), 0.0, 1.0)) / ${(STEP * 2).toFixed(1)};
}
vec4 bendRoad(vec3 world, float d) {
  d = onPath(d);
  vec4 p = roadPoint(d);
  float past = -world.z - d;
  float c = cos(p.z);
  float s = sin(p.z);
  return vec4(p.x + c * world.x + s * past, world.y + p.w + roadClimb(d) * past, -(p.y - s * world.x + c * past), 1.0);
}`;

const NOISE = `
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloudy(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}`;

const AIR = `
uniform sampler2D uAir;
uniform vec3 uAirLay;
uniform vec4 uDusty;
vec3 airAt(vec3 way) {
  way = normalize(way);
  float round_ = atan(way.z, -way.x) - uAirLay.x;
  float down = acos(clamp(way.y, -1.0, 1.0));
  vec3 c = textureLod(uAir, vec2(1.0 - round_ / 6.2831853, 1.0 - (down + uAirLay.z) * uAirLay.y), 0.0).rgb;
  return mix(c, uDusty.rgb, uDusty.a);
}`;

/** Moving people, as pictures: a row for each moment, a dot for each point of the body. */
export interface Folk {
  places: THREE.DataTexture;
  facings: THREE.DataTexture;
  /** First row, number of rows, seconds a round takes (or 0), metres a round covers. */
  clip: THREE.Vector4;
}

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
  /** Wheels that turn. The shape needs an `axle` for every point. */
  rolls?: boolean;
  /** Cloth that flaps, held along its top edge. */
  flaps?: boolean;
  /** White panes become glass by day, and lit or dark rooms by night. */
  panes?: "day" | "night";
  /** How bright a pane is in the picture, to tell it from the wall. */
  pale?: number;
  /** The panes are the dark parts instead. */
  dim?: boolean;
  /** The panes are the shiny parts instead, as the model marks them. */
  gloss?: boolean;
  /** The sea, with its shore at this distance across. */
  shore?: number;
  /** Sand or snow blowing low over the ground. */
  blows?: boolean;
  folk?: Folk;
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
  const { shape = "solid", fades, snow = 0, patchy = 0, lamps = 0, edge = 0, walks, rolls, flaps, panes, pale = 0.3, dim, gloss, shore = 0, blows, folk } = look;
  const depth = material instanceof THREE.MeshDepthMaterial;
  if (material instanceof THREE.MeshStandardMaterial) alike(material);
  /** Leaves, and not the glow round a lamp. */
  const plant = shape === "card" && !(material instanceof THREE.MeshBasicMaterial);
  // Amounts are passed in, not written into the program, so programs can be shared.
  const amounts = { value: new THREE.Vector4(snow, patchy, lamps, shore) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uPath: path, uTravel: travelled, uClock: clock, uRider: riderAt, uAmounts: amounts, ...air, ...sunlight });
    if (folk) Object.assign(shader.uniforms, { uPlaces: { value: folk.places }, uFacings: { value: folk.facings }, uClip: { value: folk.clip } });
    const instanced = "mat4 spot = modelMatrix;\n#ifdef USE_INSTANCING\nspot = modelMatrix * instanceMatrix;\n#endif\n";
    const bend = {
      solid: `vec4 placed = spot * vec4(transformed, 1.0);
        mvPosition = viewMatrix * bendRoad(placed.xyz, -(spot[3].z + pivot));`,
      ground: `vec4 placed = spot * vec4(transformed, 1.0);
        // Ground on the inside of a bend stops at its centre, or it would fold over. What is left over sinks out of sight.
        float curve = roadCurve(onPath(-placed.z));
        float over = max(0.0, placed.x * sign(curve) - 0.96 / max(1e-5, abs(curve)));
        placed.x -= sign(curve) * over;
        placed.y -= over * 0.7;
        mvPosition = viewMatrix * bendRoad(placed.xyz, -placed.z);`,
      card: `vec2 size = vec2(spot[0][0], length(spot[1].xyz));
        vec4 placed = vec4(spot[3].xyz + vec3(transformed.x * size.x, transformed.y * size.y, 0.0), 1.0);
        mvPosition = viewMatrix * ${depth ? "vec4(spot[3].xyz, 1.0)" : "bendRoad(spot[3].xyz, -spot[3].z)"};
        // Wind: slow gusts along the road, and a quicker shiver of each plant's own.
        float own = uTravel - spot[3].z + spot[3].x * 3.0;
        float gust = 0.6 + 0.4 * sin(uClock * 0.7 - (uTravel - spot[3].z) * 0.06);
        float sway = (sin(uClock * 1.5 + own) + 0.45 * sin(uClock * 3.7 + own * 2.3)) * gust * ${plant ? "pow(transformed.y, 1.7) * size.y * 0.02" : "0.0"};
        mvPosition.x += transformed.x * size.x + sway;
        mvPosition.xyz += (viewMatrix * vec4(0.0, transformed.y * size.y, 0.0, 0.0)).xyz;`,
    }[shape];
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\n${BEND}\nuniform float uTravel;\nuniform float uClock;\nvarying vec3 vPlace;\nvarying float vUpward;\nvarying vec3 vSeen;
        ${rolls ? `attribute vec3 axle;
          vec2 rolled(vec2 yz) {
            float a = -(uTravel - modelMatrix[3].z) / axle.z;
            return vec2(yz.x * cos(a) - yz.y * sin(a), yz.x * sin(a) + yz.y * cos(a));
          }` : ""}
        ${folk ? `uniform highp sampler2D uPlaces;
          uniform highp sampler2D uFacings;
          uniform vec4 uClip;
          vec4 bodyAt(highp sampler2D rows) {
            mat4 me = modelMatrix * instanceMatrix;
            // Steps go by the ground covered, so feet never slide.
            float along = uTravel - me[3].z;
            float t = uClip.z > 0.0 ? uClock / uClip.z + along * 0.37 : -along * sign(me[2].z) / (uClip.w * length(me[1].xyz));
            float row = fract(t) * uClip.y;
            float first = floor(row);
            vec4 a = texelFetch(rows, ivec2(gl_VertexID, int(uClip.x + first)), 0);
            vec4 b = texelFetch(rows, ivec2(gl_VertexID, int(uClip.x + mod(first + 1.0, uClip.y))), 0);
            return mix(a, b, row - first);
          }` : ""}`,
      )
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        ${rolls ? "if (axle.z > 0.0) objectNormal.yz = rolled(objectNormal.yz);" : ""}
        ${folk ? "objectNormal = bodyAt(uFacings).xyz * 2.0 - 1.0;" : ""}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${rolls ? "if (axle.z > 0.0) transformed.yz = axle.xy + rolled(transformed.yz - axle.xy);" : ""}
        ${folk ? "transformed = bodyAt(uPlaces).xyz;" : ""}
        ${
          flaps
            ? `float loose = 1.0 - uv.y;
               float flap = uClock * 6.0 + position.x * 1.9 + (uTravel - (modelMatrix * instanceMatrix)[3].z);
               transformed.z += loose * (0.16 * sin(flap) + 0.07 * sin(flap * 2.3 + uv.y * 3.0) + 0.16);
               transformed.y += loose * 0.05 * (1.0 + cos(flap));`
            : ""
        }
        ${
          shore
            ? `float out_ = position.x - ${shore.toFixed(2)};
               float swell = sin(out_ * 0.42 + uClock * 1.1 + sin((uTravel - (modelMatrix * instanceMatrix * vec4(position, 1.0)).z) * 0.105) * 1.4);
               transformed.y += (swell * 0.5 + 0.5) * 0.42 * smoothstep(1.0, 9.0, out_) * smoothstep(90.0, 20.0, out_);`
            : ""
        }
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
        depth && shape !== "card" ? "#include <project_vertex>" : `#include <project_vertex>
        ${instanced}${bend}
        gl_Position = projectionMatrix * mvPosition;
        vPlace = placed.xyz;
        vSeen = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
        vUpward = ${shape === "card" ? "sign(spot[0][0])" : "normalize(mat3(spot) * normal).y"};`,
      );
    const colour = [
      patchy ? `float patches = cloudy(vec2(vPlace.x, uTravel - vPlace.z) * 0.085) * 0.65 + cloudy(vec2(vPlace.x, uTravel - vPlace.z) * 0.41) * 0.35;
        // Shadows of clouds, drifting.
        float cloud = smoothstep(0.35, 0.7, cloudy(vec2(vPlace.x, uTravel - vPlace.z) * 0.016 + uClock * 0.03));
        diffuseColor.rgb *= (1.0 + (patches - 0.5) * uAmounts.y) * (1.0 - 0.2 * cloud);` : "",
      panes && gloss
        ? `float shine = texture2D(roughnessMap, vRoughnessMapUv).g;
           float window = 1.0 - smoothstep(0.32, 0.46, shine);
           float pale = ${panes === "night" ? "window" : "1.0 - smoothstep(0.08, 0.2, shine)"};
           float lit = step(0.55, hash2(floor(vec2((uTravel - vPlace.z) / 2.9, vPlace.y / 2.9))));
           diffuseColor.rgb = ${panes === "night" ? "diffuseColor.rgb * (1.0 - 0.65 * window * (1.0 - lit))" : "mix(diffuseColor.rgb, vec3(0.022, 0.028, 0.034), pale)"};` : "",
      panes && !gloss ? `float pale = ${dim ? "(1.0 - smoothstep(0.03, 0.1, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)))) * step(0.8, vPlace.y)" : `smoothstep(${pale.toFixed(2)}, ${(pale + 0.08).toFixed(2)}, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)))`};
        vec2 room = floor(vec2((uTravel - vPlace.z) / 1.7, vPlace.y / 1.6));
        float lit = step(0.5, hash2(room));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.028, 0.034), pale);` : "",
      plant
        ? `diffuseColor.rgb *= mix(0.5, 1.12, smoothstep(0.0, 0.75, vMapUv.y));` : "",
      blows
        ? `vec2 floor_ = vec2(vPlace.x, uTravel - vPlace.z);
           // Long threads, sliding across the road and curling as they go.
           vec2 flow = floor_ + vec2(-uClock * 7.0, uClock * 2.2) + cloudy(floor_ * 0.16 + uClock * 0.2) * 3.0;
           float thread = cloudy(vec2(flow.x * 0.28, flow.y * 1.5)) * 0.62 + cloudy(vec2(flow.x * 0.7, flow.y * 4.2)) * 0.38;
           float gusts = smoothstep(0.38, 0.72, cloudy(floor_ * 0.05 + vec2(-uClock * 0.5, 0.0)));
           diffuseColor.a *= smoothstep(0.47, 0.8, thread) * gusts * smoothstep(70.0, 25.0, -vPlace.z) * smoothstep(11.0, 5.0, abs(vPlace.x));` : "",
      shore
        ? `float off = vPlace.x - uAmounts.w;
           float down_ = uTravel - vPlace.z;
           float swell = off * 0.42 + uClock * 1.1 + sin(down_ * 0.105) * 1.4;
           float froth = cloudy(vec2(off * 1.3 + uClock * 0.5, down_ * 0.8)) * 0.6 + cloudy(vec2(off * 4.0, down_ * 3.0 + uClock)) * 0.4;
           float breaking = pow(0.5 + 0.5 * sin(swell + 0.5), 5.0) * smoothstep(26.0, 7.0, off) + smoothstep(3.0, 0.0, off) * 0.7;
           float white = smoothstep(0.5, 0.95, breaking * 0.75 + froth * 0.55);
           diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.10, 0.33, 0.32), smoothstep(16.0, 0.0, off) * 0.8), vec3(0.93), white);` : "",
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
        `#include <common>\n${NOISE}\nuniform float uTravel;\nuniform float uClock;\nuniform float uRider;\nuniform vec4 uAmounts;\nuniform vec3 uSunWay;\nuniform vec3 uSunHue;\nvarying vec3 vPlace;\nvarying float vUpward;\nvarying vec3 vSeen;\n${AIR}`,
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
      .replace("#include <map_fragment>", `${
        plant && !depth
          ? `// Every leaf stirs a little.
             vec2 leaf = vMapUv + vec2(sin(uClock * 2.6 + vMapUv.y * 46.0 + vPlace.x), cos(uClock * 3.1 + vMapUv.x * 52.0)) * 0.0016 * vMapUv.y;
             diffuseColor *= texture2D(map, leaf);`
          : "#include <map_fragment>"
      }\n${colour}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        ${panes ? (gloss ? `roughnessFactor = mix(mix(roughnessFactor, 0.7, window), ${panes === "night" ? "0.45" : "0.08"}, pale);` : "roughnessFactor = mix(roughnessFactor, 0.06, pale);") : ""}
        ${shore ? "roughnessFactor = mix(roughnessFactor, 0.9, white);" : ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
        ${panes && gloss ? "metalnessFactor *= 1.0 - window;" : ""}`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        ${panes && gloss ? `// Each window catches the sky a little differently, and never as a blank sheet of light.
          vec3 mirrored = reflectedLight.indirectSpecular + reflectedLight.directSpecular;
          float most = max(0.0001, max(mirrored.r, max(mirrored.g, mirrored.b)));
          float allowed = mix(most, min(most, 0.1 + 0.35 * hash2(floor(vec2((uTravel - vPlace.z) / 1.45, vPlace.y / 2.9)))), window);
          reflectedLight.indirectSpecular *= allowed / most;
          reflectedLight.directSpecular *= allowed / most;` : ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        ${plant && !depth ? "// Rounded, like the crown of a tree.\n normal = normalize(vec3((vMapUv.x - 0.5) * 2.1 * vUpward, (vMapUv.y - 0.32) * 1.5, 0.62));" : ""}`)
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        ${
          lamps
            ? `float lampAt = cos((uTravel - vPlace.z - 14.0) * ${((Math.PI * 2) / 30).toFixed(5)}) * 0.5 + 0.5;
               totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.46) * exp(-max(0.0, vPlace.y) * 0.17)
                 * (0.3 + 0.7 * lampAt * lampAt) * exp(-abs(abs(vPlace.x) - 5.0) * 0.05) * uAmounts.z;`
            : ""
        }
        ${panes === "night" && gloss ? "totalEmissiveRadiance += window * lit * diffuseColor.rgb * vec3(1.15, 0.68, 0.3);" : ""}
        ${panes === "night" && !gloss ? `totalEmissiveRadiance += pale * lit * mix(vec3(1.0, 0.5, 0.16), vec3(0.75, 0.82, 0.9), step(0.8, hash2(room + 7.0))) * (0.35 + 0.5 * hash2(room + 3.0));` : ""}
        ${
          plant && !depth
            ? `// Sunlight coming through the leaves from behind.
               totalEmissiveRadiance += diffuseColor.rgb * uSunHue * (0.05 + 0.5 * pow(max(0.0, dot(normalize(vSeen), uSunWay)), 5.0));`
            : ""
        }`,
      )
      .replace("#include <fog_fragment>", `
        #ifdef USE_FOG
          float hidden = smoothstep(fogNear, fogFar, vFogDepth);
          ${edge ? `hidden = max(hidden, smoothstep(${(edge * 0.35).toFixed(1)}, ${(edge * 0.95).toFixed(1)}, abs(vPlace.x)));` : ""}
          if (hidden > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, airAt(vSeen), hidden);
        #endif`);
  };
  material.customProgramCacheKey = () => `road ${shape} ${!!fades} ${snow > 0} ${patchy > 0} ${lamps > 0} ${edge} ${!!walks} ${!!rolls} ${!!flaps} ${panes} ${pale} ${!!dim} ${!!gloss} ${shore} ${!!blows} ${!!folk}`;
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
