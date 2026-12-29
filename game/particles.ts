import * as THREE from "three";

const COUNT = 1000;

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  span: number;
  size: number;
  dust: boolean;
  floor: number;
}

/** Puffs of dust or snow that swell and fade, and small bright sparks that fall. */
export class Particles {
  readonly object: THREE.Points;
  private readonly bits: Bit[] = [];
  private next = 0;
  private readonly geometry = new THREE.BufferGeometry();

  constructor() {
    for (let i = 0; i < COUNT; i++) {
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, span: 1, size: 0, dust: true, floor: 0.01 });
    }
    for (const [name, size] of [["position", 3], ["color", 3], ["look", 3]] as const) {
      this.geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(COUNT * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uHeight: { value: 800 } },
      vertexShader: `
        attribute vec3 color;
        attribute vec3 look; // size in metres, opacity, 1 for dust
        uniform float uHeight;
        varying vec3 vColor;
        varying vec2 vLook;
        void main() {
          vColor = color;
          vLook = look.yz;
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * seen;
          gl_PointSize = look.x * projectionMatrix[1][1] * uHeight * 0.5 / max(0.1, -seen.z);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying vec2 vLook;
        void main() {
          float far = length(gl_PointCoord - 0.5) * 2.0;
          float soft = vLook.y > 0.5 ? pow(max(0.0, 1.0 - far), 1.6) : smoothstep(1.0, 0.4, far);
          if (soft * vLook.x < 0.004) discard;
          // Sparks are far brighter than anything lit by the sun.
          gl_FragColor = vec4(vColor * (vLook.y > 0.5 ? 1.0 : 7.0), soft * vLook.x);
          #include <colorspace_fragment>
        }`,
    });
    this.object = new THREE.Points(this.geometry, material);
    this.object.frustumCulled = false;
    this.object.onBeforeRender = (renderer) => {
      material.uniforms.uHeight.value = (renderer.getRenderTarget() ?? renderer.domElement).height;
    };
  }

  /**
   * `carried` moves them back with the road, metres a second; `big` swells them.
   * Throws up `count` bits. Dust hangs and is left behind; sparks fly and fall. `power` throws them further.
   */
  burst(at: THREE.Vector3, count: number, color: number, dust: boolean, power = 1, { carried = 0, big = 1 } = {}) {
    const c = new THREE.Color(color);
    const colors = this.geometry.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      const bit = this.bits[this.next];
      bit.p.copy(at);
      bit.dust = dust;
      if (dust) bit.v.set((Math.random() - 0.5) * 1.6, 0.2 + Math.random() * 0.9, 1.5 + Math.random() * 3);
      else bit.v.set((Math.random() - 0.5) * 5, 0.8 + Math.random() * 3.4, (Math.random() - 0.2) * 5);
      bit.v.multiplyScalar(power);
      bit.v.z += carried;
      bit.span = bit.life = dust ? (0.5 + Math.random() * 0.4) * Math.sqrt(big) : (0.25 + Math.random() * 0.3) * power;
      bit.size = dust ? (0.16 + Math.random() * 0.2) * big : 0.018 + Math.random() * 0.02;
      colors.setXYZ(this.next, c.r, c.g, c.b);
      this.next = (this.next + 1) % COUNT;
    }
    colors.needsUpdate = true;
  }

  update(dt: number) {
    const position = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const look = this.geometry.getAttribute("look") as THREE.BufferAttribute;
    this.bits.forEach((bit, i) => {
      if (bit.life <= 0) {
        look.setXYZ(i, 0, 0, 0);
        return;
      }
      bit.life -= dt;
      bit.v.y -= (bit.dust ? 0.5 : 12) * dt;
      bit.p.addScaledVector(bit.v, dt);
      // Sparks skip along the road.
      if (!bit.dust && bit.p.y < bit.floor && bit.v.y < 0) {
        bit.p.y = bit.floor;
        bit.v.y *= -0.45;
      }
      const left = Math.max(0, bit.life / bit.span);
      position.setXYZ(i, bit.p.x, Math.max(bit.floor, bit.p.y), bit.p.z);
      look.setXYZ(i, bit.dust ? bit.size * (1 + (1 - left) * 2.6) : bit.size, bit.dust ? left * 0.17 : left, bit.dust ? 1 : 0);
    });
    position.needsUpdate = look.needsUpdate = true;
  }
}
