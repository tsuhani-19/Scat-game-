import * as THREE from "three";

/*
 * Skin, eyes, lips and cloth for the women, who are modelled in finer detail than
 * the others. Each part of the model has a material named after what it is.
 */

const NOISE = `
varying vec3 vRest;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/** Light sinks into skin and comes out redder a little way off, so shadows on it have soft, warm edges. */
const SKIN_LIGHT = `
#include <lights_physical_pars_fragment>
float lipsHere = 0.0;
void RE_Direct_Skin(const in IncidentLight light, const in vec3 position, const in vec3 normal, const in vec3 view, const in vec3 coat, const in PhysicalMaterial material, inout ReflectedLight reflected) {
  float d = dot(normal, light.direction);
  vec3 spread = vec3(0.42, 0.2, 0.13);
  vec3 soft = saturate((d + spread) / (1.0 + spread));
  soft = soft * soft * (3.0 - 2.0 * soft) * 0.55 + saturate(d) * 0.45;
  reflected.directDiffuse += light.color * soft * BRDF_Lambert(material.diffuseColor);
  // An oily shine over a duller one.
  vec3 lit = saturate(d) * light.color;
  PhysicalMaterial tight = material;
  tight.roughness = mix(0.36, 0.24, lipsHere);
  reflected.directSpecular += lit * (BRDF_GGX(light.direction, view, normal, material) * 0.75 + BRDF_GGX(light.direction, view, normal, tight) * mix(0.3, 0.9, lipsHere));
  // The glow round the edge of a lit cheek.
  float edge = pow(1.0 - saturate(dot(normal, view)), 4.0);
  reflected.directDiffuse += light.color * saturate(d + 0.35) * edge * vec3(0.05, 0.034, 0.028);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
`;

/** Tilts the normal by a bumpy height, given in the names above. */
const bumps = (height: string) => `
#include <normal_fragment_maps>
{
  vec3 dx = dFdx(-vViewPosition);
  vec3 dy = dFdy(-vViewPosition);
  // Heights are in centimetres on the model, which is drawn at another size.
  float relief = (${height}) * length(dx) / max(1e-5, length(dFdx(vRest)));
  vec3 r1 = cross(dy, normal);
  vec3 r2 = cross(normal, dx);
  float det = dot(dx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2));
}`;

export interface Look {
  /** Tint over the skin in the picture. */
  skin: THREE.ColorRepresentation;
  lips: THREE.ColorRepresentation;
  hair: THREE.ColorRepresentation;
  /** Colour of each piece of clothing, by name. */
  cloth: Record<string, THREE.ColorRepresentation>;
}

function skin(material: THREE.MeshStandardMaterial, look: Look, mouth: THREE.Vector3) {
  material.color.set(look.skin);
  material.roughness = 0.56;
  material.envMapIntensity = 0.9;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uLips: { value: new THREE.Color(look.lips) }, uMouth: { value: mouth }, uRoots: { value: new THREE.Color(look.hair) } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;\nattribute float _onscalp;\nvarying float vScalp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;\nvScalp = _onscalp;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\nuniform vec3 uLips;\nuniform vec3 uMouth;\nuniform vec3 uRoots;\nvarying float vScalp;`)
      .replace("#include <lights_physical_pars_fragment>", SKIN_LIGHT)
      .replace("#include <map_fragment>", `
        #include <map_fragment>
        // Lips are painted redder than the skin round them; only look near the mouth.
        vec3 toMouth = (vRest - uMouth) / vec3(3.4, 1.9, 4.0);
        float red = sampledDiffuseColor.r / max(0.02, sampledDiffuseColor.g);
        lipsHere = smoothstep(2.2, 2.9, red) * (1.0 - smoothstep(0.7, 1.0, length(toMouth)));
        diffuseColor.rgb = mix(diffuseColor.rgb, uLips * (0.55 + 0.9 * dot(diffuseColor.rgb, vec3(0.33))), lipsHere * 0.75);
        // A little blood in the cheeks and the tip of the nose.
        float cheek = exp(-pow2((abs(vRest.x) - 4.6) / 1.9) - pow2((vRest.y - uMouth.y - 3.3) / 1.7)) * step(uMouth.z - 6.0, vRest.z);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.04, 0.86, 0.84), cheek * 0.2);
        float mottle = noise3(vRest * 1.3) * 0.6 + noise3(vRest * 5.0) * 0.4;
        diffuseColor.rgb *= 1.0 + (mottle - 0.5) * vec3(0.05, 0.09, 0.1);
        // Dark under the hair, so no scalp shows between strands.
        diffuseColor.rgb = mix(diffuseColor.rgb, uRoots * 0.12, smoothstep(0.3, 0.75, vScalp) * 0.97);`)
      .replace("#include <roughnessmap_fragment>", `
        #include <roughnessmap_fragment>
        roughnessFactor += (mottle - 0.5) * 0.12 + 0.3 * smoothstep(0.35, 0.9, vScalp);`)
      .replace("#include <normal_fragment_maps>", bumps("(noise3(vRest * 17.0) * 0.6 + noise3(vRest * 31.0) * 0.4) * 0.011 * (1.0 - lipsHere) + noise3(vRest * vec3(21.0, 4.0, 6.0)) * 0.02 * lipsHere"));
  };
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <aomap_fragment>", `
      #include <aomap_fragment>
      float bare = 1.0 - smoothstep(0.25, 0.6, vScalp);
      reflectedLight.directSpecular *= bare;
      reflectedLight.indirectSpecular *= bare;`);
  };
  material.customProgramCacheKey = () => "woman skin";
}

function eyes(material: THREE.MeshStandardMaterial, centre: THREE.Vector3) {
  material.roughness = 0.07;
  material.envMapIntensity = 1.1;
  material.transparent = false;
  // The file marks them as see-through, which would let the inside of the head cover them.
  material.depthWrite = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uEye = { value: centre };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRest;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;\nuniform vec3 uEye;")
      .replace("#include <map_fragment>", `
        #include <map_fragment>
        // The clear shell over the eye has no colour of its own.
        if (diffuseColor.a < 0.5) discard;
        vec3 look = vRest - vec3(sign(vRest.x) * uEye.x, uEye.yz);
        // Deep brown, lighter at the bottom where the light comes through.
        float iris = smoothstep(1.35, 1.9, diffuseColor.r / max(0.004, diffuseColor.g));
        diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(0.5, 0.3, 0.2)) * vec3(2.3, 1.15, 0.5) * (1.0 - 0.9 * look.y), iris);
        // The lids and lashes shade the top and the corners. Whites are never pure white.
        float shade = 1.0 - 0.62 * smoothstep(-0.05, 0.75, look.y);
        shade *= 1.0 - 0.5 * smoothstep(0.75, 1.3, abs(look.x));
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.12)) * shade * vec3(0.93, 0.89, 0.87);
        diffuseColor.a = 1.0;`);
  };
  material.customProgramCacheKey = () => "woman eyes";
}

function cloth(material: THREE.MeshStandardMaterial, color: THREE.ColorRepresentation | undefined, time: THREE.IUniform<number>, wind: THREE.IUniform<number>) {
  material.roughness = 0.86;
  material.side = THREE.DoubleSide;
  if (color !== undefined) material.color.set(color);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: time, uWind: wind });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRest;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\nuniform float uTime;\nuniform float uWind;`)
      .replace("#include <map_fragment>", `
        #include <map_fragment>
        float yarn = noise3(vRest * vec3(9.0, 13.0, 9.0));
        diffuseColor.rgb *= 0.92 + yarn * 0.16;`)
      .replace("#include <normal_fragment_maps>", bumps("(noise3(vec3(vRest.xz * 0.24, vRest.y * 0.36 + uTime * uWind * 0.6)) * 0.62 + noise3(vRest * vec3(0.5, 0.8, 0.5) + 5.0) * 0.26) * 0.9 + yarn * 0.02"))
      // Fibres catch the light at the edges of cloth.
      .replace("#include <opaque_fragment>", `
        float fuzz = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.5);
        outgoingLight += diffuseColor.rgb * fuzz * 0.35 * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(vec3(0.02), diffuseColor.rgb);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "woman cloth";
}

export interface Dressed {
  time: THREE.IUniform<number>;
  wind: THREE.IUniform<number>;
}

/** Shades every part of the model. Positions are in the model's own centimetres: y up, the face towards z. */
export function dress(scene: THREE.Object3D, look: Look): Dressed {
  const shared: Dressed = { time: { value: 0 }, wind: { value: 0 } };
  const eye = new THREE.Vector3();
  const mouth = new THREE.Vector3();
  const box = new THREE.Box3();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const name = (o.material as THREE.Material).name;
    box.setFromBufferAttribute(o.geometry.getAttribute("position") as THREE.BufferAttribute);
    if (name === "eyes") eye.set(box.max.x - (box.max.y - box.min.y) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2);
    if (name === "teeth") mouth.set(0, box.getCenter(new THREE.Vector3()).y, box.max.z + 0.6);
  });
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    // Its bounds are for the resting pose, so it could vanish near the edges.
    o.frustumCulled = false;
    const material = (o.material = (o.material as THREE.MeshStandardMaterial).clone());
    material.metalness = 0;
    if (material.map) material.map.anisotropy = 8;
    if (material.name === "skin") skin(material, look, mouth);
    else if (material.name === "eyes") {
      eyes(material, eye);
      o.castShadow = false;
    } else if (material.name === "lashes" || material.name === "brows") {
      material.color.set(material.name === "lashes" ? 0x0c0807 : 0x4a3428);
      material.transparent = true;
      material.depthWrite = false;
      material.side = THREE.DoubleSide;
      material.roughness = 0.9;
      material.envMapIntensity = 0.3;
      o.castShadow = false;
      o.renderOrder = 1;
    } else if (material.name === "teeth" || material.name === "tongue") {
      material.color.setScalar(0.62);
      material.roughness = 0.3;
      material.envMapIntensity = 0.25;
      o.castShadow = false;
    } else cloth(material, look.cloth[material.name], shared.time, shared.wind);
  });
  return shared;
}

/** Blinks, smiles and effort, by blending in face shapes made for it. */
export class Expression {
  private readonly faces: THREE.Mesh[] = [];
  private readonly eyes: { bone: THREE.Object3D; rest: THREE.Quaternion; into: THREE.Quaternion }[] = [];
  private nextBlink = 1.2;
  private blink = -1;
  private nextGlance = 1;
  private effort = 0;
  private readonly gaze = new THREE.Vector2();
  private readonly aim = new THREE.Vector2();

  constructor(scene: THREE.Object3D) {
    scene.traverse((o) => { if (o instanceof THREE.Mesh && o.morphTargetDictionary) this.faces.push(o); });
    for (const side of ["L", "R"]) {
      const bone = scene.getObjectByName(`Bip01_${side}Eye`);
      if (bone?.parent) this.eyes.push({ bone, rest: bone.quaternion.clone(), into: bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert() });
    }
  }

  /** `effort` is 0 to 1; `side` is where she is heading, -1 to 1. */
  update(dt: number, effort: number, side: number) {
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blink = 0;
      this.nextBlink = 1.8 + Math.random() * 3.4;
    }
    let shut = 0;
    if (this.blink >= 0) {
      this.blink += dt / 0.18;
      shut = Math.sin(Math.min(1, this.blink) * Math.PI);
      if (this.blink >= 1) this.blink = -1;
    }
    this.nextGlance -= dt;
    if (this.nextGlance < 0) {
      this.nextGlance = 0.8 + Math.random() * 2;
      this.aim.set((Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.07);
    }
    this.gaze.lerp(this.aim, Math.min(1, dt * 26));
    this.effort += (Math.min(1, effort) - this.effort) * Math.min(1, dt * 5);
    // The harder it gets, the more she enjoys it.
    const smile = 0.38 + this.effort * 0.3;
    const shapes = {
      eyeBlink: shut, eyeSquint: 0.1 + this.effort * 0.12, mouthSmile: smile, cheekSquint: smile * 0.5,
      mouthUpperUp: this.effort * 0.16, browInnerUp: 0.08 + this.effort * 0.12, jawOpen: this.effort * 0.05,
    };
    for (const face of this.faces) {
      for (const [name, at] of Object.entries(face.morphTargetDictionary ?? {})) {
        const amount = shapes[name.replace(/Left$|Right$/, "") as keyof typeof shapes];
        if (amount !== undefined && face.morphTargetInfluences) face.morphTargetInfluences[at] = amount;
      }
    }
    for (const { bone, rest, into } of this.eyes) {
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.gaze.y, this.gaze.x + side * 0.18, 0));
      bone.quaternion.copy(into).multiply(turn).multiply(into.clone().invert()).multiply(rest);
    }
  }
}
