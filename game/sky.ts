import * as THREE from "three";
import { loadLight, loadTexture } from "./assets.ts";
import { UNTONE, untone } from "./film.ts";
import type { GameMap } from "./maps.ts";

/**
 * City lights in the night photograph are strongly yellow, and as the road
 * turns they would flood it with glare. Evens them out to a cool, soft light.
 */
function moonlit(light: THREE.DataTexture) {
  const data = light.image.data as Uint16Array | null;
  if (!data || light.type !== THREE.HalfFloatType || light.userData.moonlit) return;
  light.userData.moonlit = true;
  const { fromHalfFloat: read, toHalfFloat: write } = THREE.DataUtils;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [read(data[i]), read(data[i + 1]), read(data[i + 2])];
    // Very bright spots are held back, the rest is left as it is.
    const level = r * 0.3 + g * 0.59 + b * 0.11;
    const soft = (level * 1.15) / (1 + level * 0.8);
    const keep = 0.18 * (soft / Math.max(level, 1e-4));
    data[i] = write(soft * 0.72 + r * keep);
    data[i + 1] = write(soft * 0.78 + g * keep);
    data[i + 2] = write(soft * 0.96 + b * keep);
  }
  light.needsUpdate = true;
}

/** A photographed sky, the light it gives, and the haze along its horizon. */
export class Sky {
  readonly root: THREE.Mesh;
  private readonly offset: number;
  private readonly uniforms = { uHaze: { value: new THREE.Vector3() }, uDust: { value: 0 }, uFlash: { value: 0 } };

  /** `filmed` when the picture goes through the film look, which sets its own tone. */
  static async load(map: GameMap, filmed: boolean) {
    const [picture, light] = await Promise.all([loadTexture(`sky/${map.id}`), loadLight(map.id)]);
    if (map.night) moonlit(light);
    return new Sky(map, picture, light, filmed);
  }

  private constructor(
    private readonly map: GameMap,
    picture: THREE.Texture,
    readonly light: THREE.DataTexture,
    filmed: boolean,
  ) {
    // The photograph stops a little below the horizon.
    const dome = new THREE.SphereGeometry(520, 64, 32, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const uv = dome.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    picture.wrapT = THREE.ClampToEdgeWrapping;
    const { exposure } = map.light;
    const haze = filmed
      ? untone(new THREE.Color(map.haze.color), exposure)
      : new THREE.Color(map.haze.color).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    this.uniforms.uHaze.value.set(haze.r, haze.g, haze.b);
    const material = new THREE.MeshBasicMaterial({
      map: picture, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vUp;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUp = normalize(position).y;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vUp;\nuniform vec3 uHaze;\nuniform float uDust;\nuniform float uFlash;" + UNTONE)
        .replace(
          "#include <colorspace_fragment>",
          `#include <colorspace_fragment>
          ${filmed ? `gl_FragColor.rgb = untone(gl_FragColor.rgb, ${exposure.toFixed(3)});` : ""}
          // Clouds lit from inside by lightning.
          gl_FragColor.rgb *= 1.0 + uFlash * (2.0 + gl_FragColor.b * 6.0);
          float thick = max(smoothstep(0.13, 0.0, vUp) * 0.94, uDust * smoothstep(1.2, 0.0, vUp));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, thick);`,
        );
    };
    material.customProgramCacheKey = () => `sky ${filmed} ${exposure}`;
    this.root = new THREE.Mesh(dome, material);
    this.root.renderOrder = -1;
    this.root.frustumCulled = false;
    this.offset = (map.sky.ahead - 0.5) * Math.PI * 2 + Math.PI / 2;
  }

  /** Turns the sky, its light and the sun as the road turns. */
  turn(heading: number, scene: THREE.Scene, sun: THREE.Vector3) {
    this.root.rotation.y = this.offset + heading;
    scene.environmentRotation.set(0, this.offset + heading, 0);
    const { ahead, sunAcross, sunUp } = this.map.sky;
    const across = (sunAcross - ahead) * Math.PI * 2 - heading;
    const up = THREE.MathUtils.degToRad(sunUp);
    sun.set(Math.sin(across) * Math.cos(up), Math.sin(up), -Math.cos(across) * Math.cos(up));
  }

  setFlash(amount: number) {
    this.uniforms.uFlash.value = amount;
  }

  setDust(amount: number) {
    this.uniforms.uDust.value = amount;
  }

  dispose() {
    this.root.removeFromParent();
    this.root.geometry.dispose();
    (this.root.material as THREE.Material).dispose();
  }
}
