import * as THREE from "three";

/*
 * What makes a person look like one: light that softens as it passes through
 * skin, hair made of strands, and cloth that creases and flutters. The models
 * carry a map of what is skin (red) and what is hair (blue).
 *
 * Shapes here are in the model's own axes, in centimetres: x to its left, z up,
 * and the face towards -y.
 */

const clock = { value: 0 };
/** How hard the air rushes past, 0 at rest. */
const wind = { value: 0 };

export function blow(dt: number, strength: number) {
  wind.value += (strength - wind.value) * Math.min(1, dt * 3);
  clock.value += dt * (0.6 + wind.value);
}

const COMMON = `
uniform float uTime;
uniform float uWind;
uniform vec3 uHead;
uniform float uBrow;
uniform float uLayer;
uniform float uHair;
uniform vec2 uLoose;
varying vec3 vRest;
varying vec3 vDown;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// 0 over the face, where dark means eyes and brows, not hair.
float offFace(vec3 p) { return 1.0 - step(6.4, uHead.y - p.y) * step(p.z, uBrow + 1.4); }
`;

const VERTEX = `
#include <begin_vertex>
vRest = position;
{
  vec3 out3 = normalize(normal);
  // A tail of hair swings behind the head.
  float tail = smoothstep(9.0, 17.0, position.y - uHead.y) * step(uHead.z - 14.0, position.z) * uHair;
  float drop = clamp((uBrow - position.z) / 22.0, 0.0, 1.0);
  transformed.x += tail * drop * (sin(uTime * 5.2 + position.z * 0.07) * 2.2 + sin(uTime * 2.3) * 1.4) * (0.4 + uWind);
  transformed.y += tail * drop * uWind * (4.5 + sin(uTime * 6.7) * 1.2);
  transformed.z += tail * drop * uWind * 3.0;
  if (uLayer > 0.0) {
    // Each layer stands a little further out, and falls with the hair.
    transformed += (out3 * uLayer + vec3(0.0, 0.35 * uWind, -0.5) * uLayer * uLayer) * uHair;
  }
  #ifdef CLOTH
    // Only the place decides how cloth moves, so both sides of a seam go together.
    float cloth = smoothstep(uLoose.x, uLoose.x + 14.0, position.z) * (1.0 - smoothstep(uHead.z - 11.0, uHead.z - 4.0, position.z))
      * (1.0 - smoothstep(uLoose.y - 8.0, uLoose.y, abs(position.x)));
    vec3 there = vec3(position.xy * 0.11, position.z * 0.08 + uTime * 2.6);
    vec3 flap = vec3(noise3(there), noise3(there + 11.0), noise3(there + 23.0)) - 0.5;
    vec3 quick = vec3(position.xy * 0.24, position.z * 0.2 + uTime * 5.0);
    vec3 ripple = vec3(noise3(quick + 7.0), noise3(quick + 17.0), noise3(quick + 31.0)) - 0.5;
    transformed += cloth * (flap * 1.8 + ripple * 0.8) * (0.25 + uWind) * vec3(1.0, 1.0, 0.4);
    // The back of a loose top fills with air.
    transformed.y += cloth * uWind * 1.2 * smoothstep(3.0, 12.0, position.y - uHead.y + 6.0) * smoothstep(88.0, 104.0, position.z);
  #endif
}`;

const MARKS = `
#include <map_fragment>
vec4 marks = texture2D(uMarks, vMapUv);
float isSkin = marks.r;
float isHair = marks.b * max(ALL_HAIR, offFace(vRest)) * step(0.01, uHair);
float strand = 0.5;
vec3 around = vRest - vec3(uHead.xy, uHead.z + 9.0);
{
  // Thin around the head, long down it.
  float angle = atan(around.x, -around.y);
  float fine = noise3(vec3(angle * 62.0, around.z * 0.42, length(around.xy) * 0.5));
  float lock = noise3(vec3(angle * 15.0, around.z * 0.2, 3.0));
  strand = fine * 0.65 + lock * 0.35;
}
if (uLayer > 0.0) {
  if (isHair < 0.55 || strand < 0.3 + uLayer * 0.48) discard;
}
// Loose locks were cut out against grey, which would show as a pale edge.
diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb, vec3(0.03, 0.021, 0.015)), ALL_HAIR);
// Roots are dark, tips catch the light.
diffuseColor.rgb = mix(diffuseColor.rgb, (diffuseColor.rgb * 0.45 + vec3(0.011, 0.0075, 0.005)) * (0.35 + strand * 1.35) * (0.7 + uLayer * 0.6), isHair);
float isCloth = (1.0 - isSkin) * (1.0 - isHair) * CLOTH_HERE;
// Fibres never take dye evenly.
float yarn = noise3(vRest * vec3(3.4, 3.4, 6.4)) * 0.75 + noise3(vRest * 0.3) * 0.25;
diffuseColor.rgb *= 1.0 + (yarn - 0.5) * 0.16 * isCloth;
// Blood and freckles under the skin.
float mottle = noise3(vRest * 1.1) * 0.6 + noise3(vRest * 4.2) * 0.4;
diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0 + (mottle - 0.5) * 0.12, 1.0 + (mottle - 0.5) * 0.2, 1.0 + (mottle - 0.5) * 0.22), isSkin);
`;

const NORMAL = `
#include <normal_fragment_maps>
{
  // Creases gather where cloth is pulled, and shift as they ride.
  float fold = noise3(vec3(vRest.xy * 0.2, vRest.z * 0.34) + vec3(0.0, 0.0, uTime * 0.12));
  fold = fold * 0.7 + noise3(vRest * vec3(0.42, 0.42, 0.7) + 5.0) * 0.3;
  float relief = fold * 0.62 * isCloth + yarn * 0.03 * isCloth + mottle * 0.018 * isSkin;
  vec2 slope = vec2(dFdx(relief), dFdy(relief));
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  // Centimetres to metres.
  slope *= 0.012 * smoothstep(0.12, 0.45, abs(dot(normal, normalize(vViewPosition))));
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 tip = sign(det) * (slope.x * r1 + slope.y * r2) / max(abs(det), 1e-9);
  // Steps in the picture at an outline are not creases.
  normal = normalize(normal - tip * min(1.0, 0.55 / max(length(tip), 1e-5)));
}`;

const ROUGH = `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.82, isHair);
roughnessFactor = mix(roughnessFactor, max(0.78, roughnessFactor), isCloth);
roughnessFactor = mix(roughnessFactor, clamp(roughnessFactor * 0.86 + (mottle - 0.5) * 0.14, 0.38, 0.72), isSkin);`;

/** Light reaches round the edge of skin, reddest where it has gone furthest. */
const SOFT = `
  float turned = dot( geometryNormal, directLight.direction );
  float dotNL = saturate( turned );
  vec3 past = vec3( 0.34, 0.15, 0.09 );
  vec3 soft = saturate( ( vec3( turned ) + past ) / ( ( 1.0 + past ) * ( 1.0 + past ) ) );
  vec3 irradiance = mix( vec3( dotNL ), soft, skinHere ) * directLight.color;`;

const FINISH = `
{
  // Cloth does not glint, and skin only a little.
  vec3 glint = reflectedLight.directSpecular;
  outgoingLight -= glint - min(glint * (1.0 - isCloth), vec3(0.45));
  float facing = saturate(dot(normal, normalize(vViewPosition)));
  float edge = pow(1.0 - facing, 3.0);
  vec3 air = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.02));
  // Fuzz on cloth, down on skin.
  outgoingLight += air * diffuseColor.rgb * edge * (0.9 * isCloth + 0.35 * isSkin);
  #if NUM_DIR_LIGHTS > 0
    // Hair shines in a band across its strands, not in a spot.
    vec3 lightWay = directionalLights[0].direction;
    vec3 halfWay = normalize(lightWay + normalize(vViewPosition));
    vec3 along = normalize(vDown - normal * dot(vDown, normal) + normal * (strand - 0.5) * 0.55);
    float across = dot(along, halfWay);
    float band = pow(max(0.0, 1.0 - across * across), 46.0);
    float lit = saturate(dot(normal, lightWay) * 0.8 + 0.2);
    outgoingLight += directionalLights[0].color * isHair * lit * band * strand * strand * vec3(0.085, 0.066, 0.05);
  #endif
}
// The cards locks are drawn on would shine like cards.
if (ALL_HAIR > 0.5) outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
#include <opaque_fragment>`;

let hairOnly: THREE.DataTexture | null = null;
function allHair() {
  if (!hairOnly) {
    hairOnly = new THREE.DataTexture(new Uint8Array([0, 200, 255, 255]), 1, 1);
    hairOnly.needsUpdate = true;
  }
  return hairOnly;
}

export interface HeadPlace {
  /** The head joint, and the height of the brow, in the model's own axes. */
  head: THREE.Vector3;
  brow: number;
  /** How far loose hair stands off the head, in centimetres. 0 if it is under a cap. */
  hair: number;
  /** Where loose cloth starts above the ground, and how far out along the arms it goes. */
  loose: [number, number];
}

/** Turns a plain model material into skin, hair and cloth. */
export function humanise(material: THREE.MeshStandardMaterial, { head, brow, hair, loose }: HeadPlace, layer = 0) {
  // Loose locks are drawn on plain cards with no map of their own: they are all hair.
  const marks = material.roughnessMap ?? allHair();
  // Nobody is made of metal. That channel says where the hair is.
  material.metalnessMap = null;
  material.metalness = 0;
  const cloth = material.name === "body";
  const strands = material.name === "opacity";
  material.normalScale.setScalar(cloth ? 1.35 : 1.1);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: clock, uWind: wind, uMarks: { value: marks }, uHead: { value: head }, uBrow: { value: brow }, uLayer: { value: layer }, uHair: { value: hair }, uLoose: { value: new THREE.Vector2(...loose) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${cloth ? "#define CLOTH\n" : ""}${COMMON}`)
      .replace("#include <begin_vertex>", VERTEX)
      .replace("#include <skinnormal_vertex>", "#include <skinnormal_vertex>\nvDown = normalMatrix * (skinMatrix * vec4(0.0, 0.0, -1.0, 0.0)).xyz;");
    const lights = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      /float dotNL = saturate\( dot\( geometryNormal, directLight\.direction \) \);\s*vec3 irradiance = dotNL \* directLight\.color;/,
      SOFT,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n#define CLOTH_HERE ${cloth ? "1.0" : "0.0"}\n#define ALL_HAIR ${strands ? "1.0" : "0.0"}\nuniform sampler2D uMarks;\nfloat skinHere = 0.0;\n${COMMON}`)
      .replace("#include <lights_physical_pars_fragment>", lights)
      .replace("#include <map_fragment>", `${MARKS}\nskinHere = isSkin;`)
      .replace("#include <roughnessmap_fragment>", ROUGH)
      .replace("#include <normal_fragment_maps>", NORMAL)
      .replace("#include <opaque_fragment>", FINISH);
  };
  material.customProgramCacheKey = () => `human ${cloth} ${strands}`;
}

/** Layers of loose strands over the head, so its edge is hair and not a hard line. */
export function looseHair(head: THREE.SkinnedMesh, place: HeadPlace) {
  const layers = new THREE.Group();
  if (place.hair <= 0) return layers;
  const count = 9;
  for (let i = 1; i <= count; i++) {
    const material = (head.material as THREE.MeshStandardMaterial).clone();
    humanise(material, place, i / count);
    const mesh = new THREE.SkinnedMesh(head.geometry, material);
    mesh.bind(head.skeleton, head.bindMatrix);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    layers.add(mesh);
  }
  return layers;
}

/** Blinks, glances and effort, by moving the lids, eyes, brows and jaw. */
export class Face {
  private readonly parts = new Map<string, { bone: THREE.Object3D; at: THREE.Vector3; turn: THREE.Quaternion; into: THREE.Quaternion }>();
  private nextBlink = 1.5;
  private blink = -1;
  private nextGlance = 1;
  private readonly gaze = new THREE.Vector2();
  private readonly aim = new THREE.Vector2();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  /** Takes the model at rest. */
  constructor(scene: THREE.Object3D) {
    for (const name of ["LEye", "REye", "LEyeBlinkTop", "REyeBlinkTop", "LEyeBlinkBottom", "REyeBlinkBottom", "LInnerEyebrow", "RInnerEyebrow", "MJaw", "LMouthCorner", "RMouthCorner"]) {
      const bone = scene.getObjectByName(`Bip01_${name}`);
      if (!bone?.parent) continue;
      this.parts.set(name, { bone, at: bone.position.clone(), turn: bone.quaternion.clone(), into: bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert() });
    }
  }

  /** `effort` is 0 to 1; `side` is where they are heading, -1 to 1. */
  update(dt: number, effort: number, side: number) {
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blink = 0;
      this.nextBlink = 1.6 + Math.random() * 3.4;
    }
    let shut = 0;
    if (this.blink >= 0) {
      this.blink += dt / 0.17;
      shut = Math.sin(Math.min(1, this.blink) * Math.PI);
      if (this.blink >= 1) this.blink = -1;
    }
    this.nextGlance -= dt;
    if (this.nextGlance < 0) {
      this.nextGlance = 0.5 + Math.random() * 1.8;
      this.aim.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.6) * 0.12);
    }
    // Eyes jump from place to place; they do not drift.
    this.gaze.lerp(this.aim, Math.min(1, dt * 26));
    const squint = 0.12 + effort * 0.3;
    for (const s of ["L", "R"]) {
      this.turn(`${s}Eye`, this.gaze.y, this.gaze.x + side * 0.22);
      this.move(`${s}EyeBlinkTop`, 0, -1.05 * Math.max(shut, squint * 0.35), 0);
      this.move(`${s}EyeBlinkBottom`, 0, 0.3 * Math.max(shut, squint), 0);
      this.move(`${s}InnerEyebrow`, 0, -0.32 * effort, 0);
      this.move(`${s}MouthCorner`, (s === "L" ? 1 : -1) * (0.18 + effort * 0.24), 0.16, 0);
    }
    this.turn("MJaw", effort * 0.055, 0);
  }

  private move(name: string, x: number, y: number, z: number) {
    const part = this.parts.get(name);
    if (part) part.bone.position.copy(part.at).add(this.v.set(x, y, z).applyQuaternion(part.into));
  }

  private turn(name: string, x: number, y: number) {
    const part = this.parts.get(name);
    if (!part) return;
    this.q.setFromEuler(this.e.set(x, y, 0));
    part.bone.quaternion.copy(part.into).multiply(this.q).multiply(part.into.clone().invert()).multiply(part.turn);
  }
}
