import * as THREE from "three";

/*
 * Long hair, drawn hair by hair. A file holds where every hair starts and a few
 * hundred guides, each twice: hanging still, and streaming in a strong wind. The
 * hairs in between follow the nearest guides, and the wind mixes the two.
 */

/** Points along each guide in the file, and along each hair as drawn. */
export interface Hairdo {
  roots: Float32Array;
  hang: Float32Array;
  blown: Float32Array;
  guides: number;
  steps: number;
}

export async function loadHairdo(url: string): Promise<Hairdo> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} did not download`);
  const file = await response.arrayBuffer();
  const [hairs, guides, steps] = new Uint32Array(file, 0, 4);
  // Hundredths of a centimetre.
  const cm = (from: number, count: number) => Float32Array.from(new Int16Array(file, from, count), (n) => n / 100);
  const guide = guides * steps * 3;
  return { roots: cm(16, hairs * 3), hang: cm(16 + hairs * 6, guide), blown: cm(16 + hairs * 6 + guide * 2, guide), guides, steps };
}

/** The same numbers every time, so hair never changes between visits. */
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lays out every hair, twice, as two pictures with a row for each hair. */
function comb({ roots, hang, blown, guides, steps }: Hairdo, count: number, points: number) {
  const random = dice(11);
  const still = new Float32Array(count * points * 4);
  const windy = new Float32Array(count * points * 4);
  const near = [0, 0, 0];
  const far = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [roots[i * 3], roots[i * 3 + 1], roots[i * 3 + 2]];
    far.fill(Infinity);
    for (let g = 0; g < guides; g++) {
      const at = g * steps * 3;
      const d = (hang[at] - x) ** 2 + (hang[at + 1] - y) ** 2 + (hang[at + 2] - z) ** 2;
      if (d >= far[2]) continue;
      const slot = d < far[0] ? 0 : d < far[1] ? 1 : 2;
      far.splice(slot, 0, d);
      near.splice(slot, 0, g);
      far.length = near.length = 3;
    }
    const pull = far.map((d) => 1 / (d + 0.02));
    const sum = pull[0] + pull[1] + pull[2];
    const length = 0.72 + 0.28 * Math.sqrt(random());
    // A few hairs never stay with the rest.
    const stray = random() < 0.06 ? 2.6 : 1;
    const away = [random() - 0.5, random() - 0.5, random() - 0.5].map((n) => n * 2.1 * stray);
    const tight = 0.5 + random() * 0.45;
    const [phase, curl] = [random() * 6.28, 14 + random() * 26];
    for (const [paths, out] of [[hang, still], [blown, windy]] as const) {
      const first = near[0] * steps * 3;
      for (let j = 0; j < points; j++) {
        const t = j / (points - 1);
        const s = t * length * (steps - 1);
        const [k, f] = [Math.min(steps - 2, Math.floor(s)), s - Math.min(steps - 2, Math.floor(s))];
        const clump = tight * Math.min(1, t * 2.2);
        for (let c = 0; c < 3; c++) {
          let soft = 0;
          let own = 0;
          for (let n = 0; n < 3; n++) {
            const at = near[n] * steps * 3 + c;
            const moved = paths[at + k * 3] * (1 - f) + paths[at + (k + 1) * 3] * f - paths[at];
            soft += (moved * pull[n]) / sum;
            if (n === 0) own = moved;
          }
          const root = c === 0 ? x : c === 1 ? y : z;
          const drift = (root - paths[first + c]) * clump * 0.7;
          const frizz = Math.sin(t * curl + phase + c * 2.1) * 0.09 * Math.min(1, t * 5);
          out[(i * points + j) * 4 + c] = root + soft * (1 - clump) + own * clump - drift + away[c] * t ** 1.4 + frizz;
        }
        out[(i * points + j) * 4 + 3] = t;
      }
    }
  }
  return [still, windy].map((data) => {
    const picture = new THREE.DataTexture(data, points, count, THREE.RGBAFormat, THREE.FloatType);
    picture.needsUpdate = true;
    return picture;
  });
}

const MOVE = `
uniform sampler2D uStill;
uniform sampler2D uWindy;
uniform float uTime;
uniform float uWind;
uniform float uThick;
uniform float uPixel;
uniform vec3 uCentre;
uniform float uCover;
uniform vec4 uSkull;
attribute vec2 along;
varying vec3 vStrand;
varying float vT;
varying float vRandom;
varying float vDeep;
varying float vHigh;
vec3 hairAt(int j) {
  int row = gl_InstanceID;
  vec4 still = texelFetch(uStill, ivec2(j, row), 0);
  vec3 windy = texelFetch(uWindy, ivec2(j, row), 0).xyz;
  float t = still.w;
  // Gusts roll through the hair, so neighbours move together but not at once.
  vec3 root = texelFetch(uStill, ivec2(0, row), 0).xyz;
  float place = dot(root, vec3(0.21, 0.13, 0.17));
  float gust = sin(uTime * 2.1 + place - t * 3.0) * 0.5 + sin(uTime * 3.7 + place * 2.3 - t * 5.0) * 0.3;
  float blow = clamp(uWind * (0.92 + 0.16 * gust), 0.0, 1.15) * (uCover < 1e5 ? 0.5 : 1.0);
  // Hair hangs towards the ground, whichever way the head is tipped, and lies on the skull rather than in it.
  vec3 down = normalize(-vec3(modelMatrix[0].y, modelMatrix[1].y, modelMatrix[2].y));
  vec3 axis = cross(vec3(0.0, -1.0, 0.0), down);
  float same = max(-0.9, -down.y);
  vec3 hung = still.xyz - root;
  hung = hung * same + cross(axis, hung) + axis * dot(axis, hung) / (1.0 + same);
  vec3 rest = root + hung;
  vec3 out_ = rest - uCentre;
  float inside = max(0.0, length(root - uCentre) - length(out_));
  rest += normalize(out_ + vec3(0.001)) * inside;
  rest = mix(still.xyz, rest, smoothstep(0.0, 0.2, t) * smoothstep(0.03, 0.3, length(axis) + step(0.0, down.y)));
  vec3 p = mix(rest, windy, blow * smoothstep(0.0, 0.35, t));
  float free = t * t;
  p += free * vec3(gust * 2.0, sin(uTime * 4.3 + place * 1.7 - t * 6.0) * 1.7, cos(uTime * 2.9 + place * 1.3 - t * 4.0) * 1.2) * (0.25 + uWind);
  if (uCover < 1e5) {
    // A helmet holds the hair against the head, and it only spreads again below the rim.
    vec2 from = p.xz - uSkull.xy;
    float reach = length(from / uSkull.zw);
    float back = 0.5 - 0.5 * from.y / max(0.01, length(from));
    float room = 1.16 + 0.09 * max(0.0, uCover - 5.4 * back - p.y);
    p.xz = uSkull.xy + from * min(1.0, room / max(0.01, reach));
  }
  return p;
}`;

/** Kajiya and Kay's hair: light runs along a strand, so it shines in a band across the head. */
const SHINE = `
#include <lights_physical_pars_fragment>
varying vec3 vStrand;
varying float vT;
varying float vRandom;
varying float vDeep;
varying float vHigh;
uniform float uCover;
float band(vec3 T, vec3 V, vec3 L, float power) {
  float th = dot(T, normalize(L + V));
  return smoothstep(-1.0, 0.0, th) * pow(sqrt(max(0.0, 1.0 - th * th)), power);
}
void RE_Direct_Hair(const in IncidentLight light, const in vec3 position, const in vec3 normal, const in vec3 view, const in vec3 coat, const in PhysicalMaterial material, inout ReflectedLight reflected) {
  vec3 T = normalize(vStrand);
  float facing = dot(normal, light.direction);
  float round = saturate(facing * 0.55 + 0.45);
  float across = sqrt(max(0.0, 1.0 - pow2(dot(T, light.direction))));
  vec3 lit = light.color * vDeep;
  float jitter = (vRandom - 0.5) * 0.16;
  reflected.directDiffuse += lit * material.diffuseColor * (0.32 * across * round * round);
  // One shine off the surface, and a warmer one that has been through the hair.
  float near = band(normalize(T + normal * (0.07 + jitter)), view, light.direction, 190.0);
  float through = band(normalize(T - normal * (0.13 - jitter)), view, light.direction, 28.0);
  reflected.directSpecular += lit * round * (vec3(0.05) * near + material.diffuseColor * 0.9 * through);
  // Low sun behind thin hair lights it up.
  float behind = pow(saturate(dot(view, -light.direction)), 5.0) * smoothstep(0.1, 0.9, vT);
  reflected.directSpecular += lit * sqrt(material.diffuseColor) * vec3(1.0, 0.62, 0.36) * 0.22 * behind;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair
`;

export interface Hair {
  mesh: THREE.Mesh;
  /** 0 still, 1 a strong wind. */
  update(time: number, wind: number): void;
  /** Hides whatever is above this height, under a helmet. */
  coverFrom(height: number, skull?: { x: number; z: number; wide: number; deep: number }): void;
  dispose(): void;
}

/**
 * Hair for a head whose middle is at `centre`, in centimetres. More strands look
 * finer; fewer are drawn thicker, so the head is always covered.
 */
export function growHair(style: Hairdo, centre: THREE.Vector3, { strands, points, color }: { strands: number; points: number; color: THREE.ColorRepresentation }): Hair {
  const count = Math.min(strands, style.roots.length / 3);
  const [still, windy] = comb(style, count, points);
  const uniforms = {
    uStill: { value: still }, uWindy: { value: windy }, uTime: { value: 0 }, uWind: { value: 0 }, uPixel: { value: 0.1 },
    uThick: { value: 0.052 * Math.sqrt(14000 / count) }, uCentre: { value: centre }, uCover: { value: 1e6 }, uSkull: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  const ribbon = new THREE.InstancedBufferGeometry();
  const along = new Float32Array(points * 4);
  const index: number[] = [];
  for (let j = 0; j < points; j++) {
    along.set([j, -1, j, 1], j * 4);
    if (j) index.push(j * 2 - 2, j * 2 - 1, j * 2, j * 2, j * 2 - 1, j * 2 + 1);
  }
  ribbon.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points * 6), 3));
  ribbon.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(points * 6).fill(1), 3));
  ribbon.setAttribute("along", new THREE.BufferAttribute(along, 2));
  ribbon.setIndex(index);
  ribbon.instanceCount = count;

  const place = (shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, least = "uPixel * -seen.z") => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n#define POINTS ${points}\n${MOVE}`)
      .replace("#include <begin_vertex>", `
        int j = int(along.x);
        vec3 here = hairAt(j);
        vec3 strand = normalize(hairAt(min(j + 1, POINTS - 1)) - hairAt(max(j - 1, 0)));
        vHigh = here.y;
        vT = along.x / float(POINTS - 1);
        vRandom = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
        vec3 out3 = here - uCentre;
        // Hair near the scalp sits in the shade of the hair above it.
        vDeep = mix(0.42, 1.0, smoothstep(8.0, 12.5, length(out3 * vec3(1.0, 0.86, 0.94)) + vRandom * 1.4));
        if (uCover < 1e5) vDeep = max(vDeep, 0.55 + 0.45 * vRandom);
        vStrand = normalize(normalMatrix * strand);
        vec4 seen = modelViewMatrix * vec4(here, 1.0);
        vec3 sideways = normalize(cross(vStrand, normalize(seen.xyz)));
        float size = length(modelViewMatrix[0].xyz);
        // Never thinner than about a pixel, or it would sparkle.
        float wide = max(uThick * size * (0.7 + 0.6 * vRandom), ${least}) * (1.0 - 0.75 * smoothstep(0.6, 1.0, vT)) * mix(0.5, 1.0, smoothstep(0.0, 0.12, vT));
        vec3 transformed = here;`)
      .replace("#include <project_vertex>", `
        vec4 mvPosition = seen + vec4(sideways * along.y * 0.5 * wide, 0.0);
        gl_Position = projectionMatrix * mvPosition;`);
  };
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.4 });
  material.onBeforeCompile = (shader) => {
    place(shader);
    shader.vertexShader = shader.vertexShader.replace("#include <defaultnormal_vertex>", `
      #include <defaultnormal_vertex>
      transformedNormal = normalMatrix * normalize(hairAt(int(along.x)) - uCentre + vec3(0.0, 1.0, 0.0));`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", SHINE)
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;")
      .replace("#include <color_fragment>", `
        #include <color_fragment>
        if (vHigh > uCover) discard;
        diffuseColor.rgb *= (0.62 + vRandom * 0.76) * mix(0.75, 1.35, vT);`)
      .replace("#include <aomap_fragment>", `
        #include <aomap_fragment>
        reflectedLight.indirectDiffuse *= vDeep * vDeep;
        reflectedLight.indirectSpecular *= vDeep * 0.35;`);
  };
  material.customProgramCacheKey = () => `strands ${points}`;

  const mesh = new THREE.Mesh(ribbon, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const buffer = new THREE.Vector2();
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    if (camera instanceof THREE.PerspectiveCamera) uniforms.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / renderer.getDrawingBufferSize(buffer).y;
  };
  const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  shadow.onBeforeCompile = (shader) => place(shader, "uThick * size * 2.0");
  shadow.customProgramCacheKey = () => `strand shadows ${points}`;
  mesh.customDepthMaterial = shadow;
  return {
    mesh,
    update(time, wind) {
      uniforms.uTime.value = time;
      uniforms.uWind.value = wind;
    },
    coverFrom(height, skull) {
      if (skull) uniforms.uSkull.value.set(skull.x, skull.z, skull.wide, skull.deep);
      uniforms.uCover.value = height;
    },
    dispose() {
      for (const thing of [still, windy, ribbon, material, shadow]) thing.dispose();
    },
  };
}
