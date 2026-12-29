import * as THREE from "three";

/*
 * Turns the plain picture into one that looks filmed. The road is drawn with
 * its full range of brightness, then given: soft shade where things touch,
 * reflections in wet tar, a blur along whatever is moving, a glow round bright
 * lights, and the slight grain and dark corners of a lens.
 */

const LEVELS = 4;
/** Full range of brightness in half the memory, by leaving out alpha. */
const LIGHT = { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } as const;

/** Undoes the tone curve, for colours that are already as they should look on screen. */
export const UNTONE = `
vec3 untone(vec3 c, float exposure) {
  const mat3 toScreen = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  const mat3 toFilm = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  vec3 y = clamp(inverse(toScreen) * c, 0.0, 0.9);
  vec3 a = 1.0 - 0.983729 * y;
  vec3 b = 0.0245786 - 0.4329510 * y;
  vec3 v = (-b + sqrt(b * b + 4.0 * a * (0.000090537 + 0.238081 * y))) / (2.0 * a);
  return max(vec3(0.0), inverse(toFilm) * v) * 0.6 / exposure;
}`;

/** The same sum for one colour. Takes and gives linear light. */
export function untone(color: THREE.Color, exposure: number) {
  const toScreen = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
  const toFilm = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
  const v = new THREE.Vector3(color.r, color.g, color.b).applyMatrix3(toScreen);
  for (const axis of ["x", "y", "z"] as const) {
    const y = THREE.MathUtils.clamp(v[axis], 0, 0.9);
    const a = 1 - 0.983729 * y;
    const b = 0.0245786 - 0.432951 * y;
    v[axis] = (-b + Math.sqrt(b * b + 4 * a * (0.000090537 + 0.238081 * y))) / (2 * a);
  }
  v.applyMatrix3(toFilm).multiplyScalar(0.6 / exposure);
  return new THREE.Color(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z));
}

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Where a dot is, from its depth. Reads whole dots, or flat ground comes out in steps. */
const SEEN = `
uniform highp sampler2D uDepth;
uniform vec2 uDots;
uniform vec4 uLens;
uniform vec2 uRange;
float farAt(vec2 uv) { return uRange.y / (texelFetch(uDepth, ivec2(clamp(uv, 0.0, 0.9999) * uDots), 0).x * 2.0 - 1.0 + uRange.x); }
vec3 seenAt(vec2 uv) {
  vec2 dot_ = floor(clamp(uv, 0.0, 0.9999) * uDots);
  float far = uRange.y / (texelFetch(uDepth, ivec2(dot_), 0).x * 2.0 - 1.0 + uRange.x);
  return vec3(((dot_ + 0.5) / uDots * uLens.xy + uLens.zw) * far, -far);
}
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Contact shade in alpha, wet reflections in rgb. Half size. */
const SHADE = `
varying vec2 vUv;
uniform sampler2D uShot;
uniform mat4 uProject;
uniform vec3 uUp;
uniform vec2 uTexel;
uniform float uWet;
uniform float uTime;
${SEEN}
void main() {
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 p = seenAt(vUv);
  float far = -p.z;
  if (far > 60.0) return;
  // Which way the surface faces, from its neighbours on the same surface.
  vec3 l = p - seenAt(vUv - vec2(uTexel.x, 0.0)), r = seenAt(vUv + vec2(uTexel.x, 0.0)) - p;
  vec3 d = p - seenAt(vUv - vec2(0.0, uTexel.y)), u = seenAt(vUv + vec2(0.0, uTexel.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
  float grain = dither(gl_FragCoord.xy);

  float shut = 0.0;
  float reach = 0.6;
  vec2 size = vec2(uProject[0][0], uProject[1][1]) * 0.5 * reach / far;
  size *= min(1.0, 0.12 / max(size.x, size.y));
  for (int i = 0; i < 6; i++) {
    float t = (float(i) + 0.5) / 6.0;
    float a = (grain + float(i) * 0.618034) * 6.28318;
    vec3 v = seenAt(vUv + vec2(cos(a), sin(a)) * t * size) - p;
    float gap = dot(v, v);
    shut += max(0.0, dot(v, n) - 0.012 - far * 0.0016) / (gap + 0.03) * smoothstep(reach * reach * 1.6, 0.0, gap);
  }
  gl_FragColor.a = mix(max(0.0, 1.0 - shut * 0.165), 1.0, smoothstep(30.0, 60.0, far));

  if (uWet <= 0.0) return;
  float flatness = smoothstep(0.93, 0.985, dot(n, uUp));
  if (flatness <= 0.0) return;
  vec3 look = normalize(p);
  // Drops keep the water moving a little.
  vec3 ripple = vec3(sin(p.x * 31.0 + uTime * 9.0), 0.0, sin(p.z * 27.0 - uTime * 8.0)) * 0.006;
  vec3 way = reflect(look, normalize(uUp + ripple));
  float stride = 0.35 + far * 0.03;
  vec3 at = p + way * stride * (0.3 + grain);
  for (int i = 0; i < 12; i++) {
    vec4 q = uProject * vec4(at, 1.0);
    vec2 spot = q.xy / q.w * 0.5 + 0.5;
    if (q.w <= 0.0 || spot.x < 0.0 || spot.x > 1.0 || spot.y > 1.0 || spot.y < 0.0) break;
    float behind = -farAt(spot) - at.z;
    if (behind > 0.0 && behind < stride * 1.6 + 0.4) {
      float edge = smoothstep(0.0, 0.12, min(min(spot.x, 1.0 - spot.x), 1.0 - spot.y));
      float glance = 0.06 + 0.94 * pow(1.0 - max(0.0, dot(-look, uUp)), 4.0);
      gl_FragColor.rgb = min(texture2D(uShot, spot).rgb, vec3(5.0)) * edge * glance * flatness * uWet;
      break;
    }
    stride *= 1.33;
    at += way * stride;
  }
}`;

/** Four taps, each between four dots, so sixteen are averaged. */
const SMOOTH = `
varying vec2 vUv;
uniform sampler2D uShade;
uniform vec2 uTexel;
uniform float uWet;
${SEEN}
void main() {
  float here = farAt(vUv);
  float sum = 0.0;
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0) * uTexel;
    float w = 1.0 / (0.02 + abs(farAt(uv) - here) / max(1.0, here * 0.05));
    sum += texture2D(uShade, uv).a * w;
    total += w;
  }
  // Reflections smear upright, as they do in wet tar.
  vec3 streak = vec3(0.0);
  if (uWet > 0.0) for (int i = 0; i < 5; i++) streak += texture2D(uShade, vUv + vec2(i % 2 == 0 ? -0.6 : 0.6, (float(i) - 2.0) * 3.0) * uTexel).rgb * 0.2;
  gl_FragColor = vec4(streak, sum / total);
}`;

/** Keeps only what is bright enough to glow. A quarter the size, which also stops lone dots flickering. */
const BRIGHT = `
varying vec2 vUv;
uniform sampler2D uShot;
uniform vec2 uTexel;
uniform float uFloor;
${SEEN}
vec4 part(vec2 uv) {
  vec3 c = min(texture2D(uShot, uv).rgb, vec3(24.0));
  if (farAt(uv) > 400.0) c *= 0.3;
  float level = max(c.r, max(c.g, c.b));
  c *= max(0.0, level - uFloor) / max(level, 1e-4);
  return vec4(c, 1.0) / (1.0 + level);
}
void main() {
  vec4 s = part(vUv + uTexel * vec2(-1.0, -1.0)) + part(vUv + uTexel * vec2(1.0, -1.0)) + part(vUv + uTexel * vec2(-1.0, 1.0)) + part(vUv + uTexel);
  gl_FragColor = vec4(s.rgb / s.a, 1.0);
}`;

const DOWN = `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(uFrom, vUv).rgb * 4.0;
  c += texture2D(uFrom, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(uFrom, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(uFrom, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(uFrom, vUv + uTexel).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const RISE = `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(uFrom, vUv + uTexel * vec2(-0.75, -0.75)).rgb + texture2D(uFrom, vUv + uTexel * vec2(0.75, -0.75)).rgb;
  c += texture2D(uFrom, vUv + uTexel * vec2(-0.75, 0.75)).rgb + texture2D(uFrom, vUv + uTexel * 0.75).rgb;
  gl_FragColor = vec4(c / 4.0, 0.8);
}`;

/** How much open sky lies between each dot and the sun: light shafts, wherever something stands in the way. */
const RAYS = `
varying vec2 vUv;
uniform vec2 uSunAt;
uniform float uWide;
${SEEN}
void main() {
  vec2 way = (uSunAt - vUv) * 0.88;
  float t = dither(gl_FragCoord.xy) / 14.0;
  float light = 0.0;
  for (int i = 0; i < 14; i++) {
    vec2 uv = vUv + way * t;
    vec2 off = (uv - uSunAt) * vec2(uWide, 1.0);
    if (farAt(uv) > 400.0) light += exp(-dot(off, off) * 7.0);
    t += 1.0 / 14.0;
  }
  vec2 off = (vUv - uSunAt) * vec2(uWide, 1.0);
  gl_FragColor = vec4(vec3(light / 14.0 * exp(-dot(off, off) * 0.9)), 1.0);
}`;

const FINISH = `
varying vec2 vUv;
uniform sampler2D uShot;
uniform sampler2D uShade;
uniform sampler2D uGlow;
uniform mat4 uWorld;
uniform mat4 uBefore;
uniform vec4 uRider; // middle, and how much space round them stays sharp
uniform float uTravel;
uniform float uShutter;
uniform float uGlowing;
uniform float uDeep;
uniform float uPunch;
uniform float uTime;
uniform float uGrain;
uniform float toneMappingExposure;
uniform sampler2D uRays;
uniform vec2 uSunAt;
uniform vec3 uSunHue;
uniform float uWide;
${SEEN}
#define saturate(a) clamp(a, 0.0, 1.0)
vec3 fit(vec3 v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
vec3 tone(vec3 c) {
  const mat3 toFilm = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 toScreen = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  return saturate(toScreen * fit(toFilm * (c * toneMappingExposure / 0.6)));
}
void main() {
  vec3 seen = seenAt(vUv);
  vec3 c = texture2D(uShot, vUv).rgb;
  bool still = true;

  if (uShutter > 0.0) {
    vec3 place = (uWorld * vec4(seen, 1.0)).xyz;
    // Where this was a moment ago, by how far the road and the camera have moved.
    vec4 was = uBefore * vec4(place - vec3(0.0, 0.0, uTravel), 1.0);
    vec2 moved = (vUv - (was.xy / was.w * 0.5 + 0.5)) * uShutter;
    // The camera follows the rider, so they stay sharp.
    moved *= smoothstep(0.75, 1.35, distance(place, uRider.xyz) / uRider.w);
    if (was.w <= 0.0) moved = vec2(0.0);
    moved *= min(1.0, 0.035 / max(1e-5, length(moved)));
    if (length(moved * uDots) > 1.5) {
      still = false;
      float total = 1.0;
      float grain = dither(gl_FragCoord.xy) - 0.5;
      float near = -seen.z * 0.8 - 0.3;
      for (int i = 0; i < 5; i++) {
        vec2 uv = vUv + moved * ((float(i) + 0.5 + grain) / 5.0 - 0.5);
        // Something nearer must not smear over what is behind it.
        float w = step(near, farAt(uv));
        c += texture2D(uShot, uv).rgb * w;
        total += w;
      }
      c /= total;
    }
  }
  if (still) {
    // Whatever is not moving is made a touch crisper.
    vec2 one = 1.0 / uDots;
    vec3 round_ = min(vec3(4.0), texture2D(uShot, vUv + vec2(one.x, 0.0)).rgb) + min(vec3(4.0), texture2D(uShot, vUv - vec2(one.x, 0.0)).rgb)
      + min(vec3(4.0), texture2D(uShot, vUv + vec2(0.0, one.y)).rgb) + min(vec3(4.0), texture2D(uShot, vUv - vec2(0.0, one.y)).rgb);
    vec3 crisp = (c - round_ * 0.25) * 0.55;
    c = max(c * 0.6, min(c * 1.5, c + crisp));
  }
  vec2 mid = vUv - 0.5;
  if (uPunch > 0.0) {
    // Colours pull apart towards the edges at the start of a turbo.
    vec2 split = mid * dot(mid, mid) * uPunch * 0.07;
    c.r = mix(c.r, texture2D(uShot, vUv - split).r, 0.8);
    c.b = mix(c.b, texture2D(uShot, vUv + split).b, 0.8);
  }
  if (uDeep > 0.0) {
    vec4 shade = texture2D(uShade, vUv);
    c = c * mix(1.0, shade.a, 0.85) + shade.rgb;
  }
  c += texture2D(uGlow, vUv).rgb * uGlowing;
  if (uSunHue.r > 0.0) {
    c += uSunHue * texture2D(uRays, vUv).r;
    // Light bouncing about inside the lens, on the far side of the middle from the sun.
    float open = texture2D(uRays, clamp(uSunAt, 0.01, 0.99)).r * smoothstep(0.75, 0.45, max(abs(uSunAt.x - 0.5), abs(uSunAt.y - 0.5)));
    if (open > 0.02) {
      vec2 wide = vec2(uWide, 1.0);
      vec2 axis = 0.5 - uSunAt;
      float a = length((vUv - uSunAt - axis * 1.45) * wide);
      float b = length((vUv - uSunAt - axis * 1.95) * wide);
      float d = length((vUv - uSunAt - axis * 0.62) * wide);
      vec3 ghosts = vec3(0.35, 0.8, 0.55) * smoothstep(0.055, 0.045, a) * 0.05 + vec3(0.9, 0.5, 0.3) * smoothstep(0.12, 0.1, b) * (0.3 + 6.0 * b) * 0.04
        + vec3(0.5, 0.6, 1.0) * smoothstep(0.03, 0.022, d) * 0.07;
      c += uSunHue * ghosts * open;
    }
  }
  c *= 1.0 - smoothstep(0.12, 0.75, dot(mid, mid) * 1.5) * 0.32;
  c = tone(c);
  // Graded like a film print: cool in the shadows, warm in the light, and a little more contrast.
  float level = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(vec3(0.95, 1.0, 1.07), vec3(1.04, 1.0, 0.95), smoothstep(0.02, 0.5, level));
  c = max(vec3(0.0), mix(vec3(level), c, 1.12));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float noise = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  // Never less than the last step of a screen, which also hides banding in the sky.
  gl_FragColor = vec4(c + noise * (uGrain * (1.0 - dot(c, vec3(0.3))) + 0.004), 1.0);
}`;

export interface Take {
  /** Metres the road has moved since the last picture. */
  travel: number;
  /** Middle of the rider, who stays sharp. */
  rider: THREE.Vector3;
  /** 0 to 1: a jolt that pulls the colours apart. */
  punch: number;
  time: number;
  /** Which way the sun is, and the light it throws into the lens. Black for none. */
  sun: { way: THREE.Vector3; hue: THREE.Color };
}

export interface FilmLook {
  exposure: number;
  /** How bright a thing must be before it glows. */
  floor: number;
  glow: number;
  /** How well the road mirrors things, 0 to 1. */
  wet: number;
}

type Uniforms = Record<string, THREE.IUniform>;

export class Film {
  /** Whether this device can hold the full range of brightness. Without it the picture is drawn plainly. */
  readonly works: boolean;
  /** 2 is everything, 1 leaves out shade and reflections, 0 leaves out the blur as well. */
  quality = 2;
  private readonly shot = new THREE.WebGLRenderTarget(4, 4, {
    ...LIGHT, samples: 4, depthTexture: new THREE.DepthTexture(4, 4),
  });
  private readonly shade = this.sheet();
  private readonly smooth = this.sheet();
  private readonly rays = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  private readonly spot = new THREE.Vector3();
  private readonly glow = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, { ...LIGHT, depthBuffer: false }));
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly before = new THREE.Matrix4();
  private fresh = true;
  private tiny: THREE.WebGLRenderTarget | null = null;
  private wet = 0;
  /** What every pass needs to work out where a dot is. */
  private readonly seen: { uDepth: THREE.IUniform; uDots: THREE.IUniform<THREE.Vector2>; uLens: THREE.IUniform<THREE.Vector4>; uRange: THREE.IUniform<THREE.Vector2> };
  private readonly passes: Record<"shade" | "smooth" | "bright" | "down" | "rise" | "rays" | "finish", THREE.ShaderMaterial>;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly calm: boolean) {
    this.works = renderer.extensions.has("EXT_color_buffer_float");
    this.quad.frustumCulled = false;
    const seen = this.seen = {
      uDepth: { value: this.shot.depthTexture }, uDots: { value: new THREE.Vector2(4, 4) },
      uLens: { value: new THREE.Vector4() }, uRange: { value: new THREE.Vector2() },
    };
    const shot = { uShot: { value: this.shot.texture } };
    const pass = (fragmentShader: string, uniforms: Uniforms) =>
      new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    const texel = () => ({ uTexel: { value: new THREE.Vector2() } });
    this.passes = {
      shade: pass(SHADE, {
        ...seen, ...shot, ...texel(), uProject: { value: new THREE.Matrix4() }, uUp: { value: new THREE.Vector3() }, uWet: { value: 0 }, uTime: { value: 0 },
      }),
      smooth: pass(SMOOTH, { ...seen, ...texel(), uShade: { value: this.shade.texture }, uWet: { value: 0 } }),
      bright: pass(BRIGHT, { ...seen, ...shot, ...texel(), uFloor: { value: 1 } }),
      down: pass(DOWN, { ...texel(), uFrom: { value: null } }),
      rise: pass(RISE, { ...texel(), uFrom: { value: null } }),
      rays: pass(RAYS, { ...seen, ...texel(), uSunAt: { value: new THREE.Vector2() }, uWide: { value: 1 } }),
      finish: pass(FINISH, {
        uRays: { value: this.rays.texture }, uSunAt: { value: new THREE.Vector2() }, uSunHue: { value: new THREE.Color(0) }, uWide: { value: 1 },
        ...seen, ...shot, uShade: { value: this.smooth.texture }, uGlow: { value: this.glow[0].texture },
        uWorld: { value: new THREE.Matrix4() }, uBefore: { value: this.before }, uRider: { value: new THREE.Vector4() },
        uTravel: { value: 0 }, uShutter: { value: 0 }, uGlowing: { value: 0 }, uDeep: { value: 0 }, uPunch: { value: 0 },
        uTime: { value: 0 }, uGrain: { value: calm ? 0 : 0.035 }, toneMappingExposure: { value: 1 },
      }),
    };
    Object.assign(this.passes.rise, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor });
  }

  private sheet() {
    return new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  resize() {
    const { x, y } = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.shot.setSize(x, y);
    const half = (n: number, by: number) => Math.max(2, Math.floor(n / by));
    for (const sheet of [this.shade, this.smooth]) sheet.setSize(half(x, 2), half(y, 2));
    this.glow.forEach((sheet, i) => sheet.setSize(half(x, 2 ** (i + 2)), half(y, 2 ** (i + 2))));
    this.rays.setSize(half(x, 4), half(y, 4));
    this.seen.uDots.value.set(x, y);
    this.fresh = true;
  }

  look({ exposure, floor, glow, wet }: FilmLook) {
    this.wet = wet;
    this.passes.bright.uniforms.uFloor.value = floor;
    this.passes.finish.uniforms.toneMappingExposure.value = exposure;
    this.passes.finish.uniforms.uGlowing.value = glow;
    this.fresh = true;
  }

  /** Gets a scene ready for the kind of picture it will be drawn to. */
  compile(scene: THREE.Scene, camera: THREE.Camera) {
    if (this.works) this.renderer.setRenderTarget(this.shot);
    const ready = this.renderer.compileAsync(scene, camera);
    this.renderer.setRenderTarget(null);
    return ready;
  }

  /**
   * Draws a scene once at a tiny size. A graphics card only finishes getting
   * something ready when it is first drawn, and that must not happen mid-run.
   */
  prime(scene: THREE.Scene, camera: THREE.Camera) {
    this.tiny ??= new THREE.WebGLRenderTarget(16, 16, { ...LIGHT, samples: 4, depthTexture: new THREE.DepthTexture(16, 16) });
    this.renderer.setRenderTarget(this.works ? this.tiny : null);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
  }

  /** Milliseconds the graphics card needs for one whole picture. */
  time(scene: THREE.Scene, camera: THREE.PerspectiveCamera, take: Take) {
    const gl = this.renderer.getContext();
    const dot = new Uint8Array(4);
    // Asking for a dot back makes it finish everything first.
    const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot);
    for (let i = 0; i < 3; i++) this.render(scene, camera, take);
    wait();
    // Other programs can only make it look slower, so the quickest try is the honest one.
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const from = performance.now();
      for (let j = 0; j < 2; j++) this.render(scene, camera, take);
      wait();
      best = Math.min(best, (performance.now() - from) / 2);
    }
    return best;
  }

  private pass(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null, from?: THREE.WebGLRenderTarget) {
    if (from) {
      if (material.uniforms.uFrom) material.uniforms.uFrom.value = from.texture;
      material.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
    }
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.eye);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, take: Take) {
    const { renderer, passes, glow } = this;
    renderer.setRenderTarget(this.works ? this.shot : null);
    renderer.render(scene, camera);
    if (!this.works) return;
    // The passes after this have nothing to cast shadows.
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;

    const auto = renderer.autoClear;
    renderer.autoClear = false;
    const deep = this.quality > 1;
    const e = camera.projectionMatrix.elements;
    this.seen.uLens.value.set(2 / e[0], 2 / e[5], (e[8] - 1) / e[0], (e[9] - 1) / e[5]);
    this.seen.uRange.value.set(e[10], e[14]);
    if (deep) {
      const { uProject, uUp, uWet, uTime } = passes.shade.uniforms;
      uProject.value.copy(camera.projectionMatrix);
      uUp.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      uWet.value = passes.smooth.uniforms.uWet.value = this.wet;
      uTime.value = take.time;
      this.pass(passes.shade, this.shade, this.shade);
      this.pass(passes.smooth, this.smooth, this.shade);
    }
    this.pass(passes.bright, glow[0], this.shot);
    for (let i = 1; i < LEVELS; i++) this.pass(passes.down, glow[i], glow[i - 1]);
    for (let i = LEVELS - 1; i > 0; i--) this.pass(passes.rise, glow[i - 1], glow[i]);

    const u = passes.finish.uniforms;
    // Where the sun is in the picture. It fades out as it leaves, and there is none behind the camera.
    const { spot } = this;
    spot.copy(take.sun.way).transformDirection(camera.matrixWorldInverse);
    const ahead = -spot.z;
    spot.applyMatrix4(camera.projectionMatrix);
    const [x, y] = [spot.x / 2 + 0.5, spot.y / 2 + 0.5];
    const near = ahead > 0.1 ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(spot.x), Math.abs(spot.y)), 1, 2.1) : 0;
    u.uSunHue.value.copy(take.sun.hue).multiplyScalar(near);
    u.uWide.value = passes.rays.uniforms.uWide.value = this.shot.width / this.shot.height;
    if (u.uSunHue.value.r > 0) {
      u.uSunAt.value.set(x, y);
      passes.rays.uniforms.uSunAt.value.set(x, y);
      this.pass(passes.rays, this.rays, this.rays);
    }
    u.uWorld.value.copy(camera.matrixWorld);
    u.uRider.value.set(take.rider.x, take.rider.y, take.rider.z, 1.15);
    u.uTravel.value = take.travel;
    u.uShutter.value = this.fresh || this.calm || this.quality < 1 ? 0 : 0.42;
    u.uDeep.value = deep ? 1 : 0;
    u.uPunch.value = this.calm ? 0 : take.punch;
    u.uTime.value = take.time;
    this.pass(passes.finish, null);
    renderer.autoClear = auto;
    renderer.shadowMap.autoUpdate = shadows;
    this.before.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.fresh = false;
  }

  dispose() {
    this.shot.depthTexture?.dispose();
    this.tiny?.depthTexture?.dispose();
    this.tiny?.dispose();
    for (const sheet of [this.shot, this.shade, this.smooth, this.rays, ...this.glow]) sheet.dispose();
    for (const material of Object.values(this.passes)) material.dispose();
    this.quad.geometry.dispose();
  }
}
