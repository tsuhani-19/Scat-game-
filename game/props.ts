import * as THREE from "three";
import type { Part } from "./assets.ts";
import { canvasTexture, merge, onRoad, scatter, type Look } from "./build.ts";
import type { GameMap } from "./maps.ts";
import { SLOT_WIDTH } from "./planner.ts";
import type { Kit } from "./street.ts";

export type PropKind = "pothole" | "breaker" | "coin" | "helmet" | "magnet" | "ramp" | "turbo";

const ROAD = SLOT_WIDTH * 6.6;
export const RAMP_LENGTH = 2.7;
export const RAMP_RISE = 0.85;

const solid = (settings: THREE.MeshStandardMaterialParameters, look: Look = {}) =>
  onRoad(new THREE.MeshStandardMaterial(settings), { fades: true, ...look });
/** Lies on the road, following every slope and bend, so no part of it sinks in. */
const flat = (settings: THREE.MeshStandardMaterialParameters) => solid(settings, { shape: "ground" });

/** Red and white bands that shine back a little, as road markers do. */
function bands(bright: number) {
  const map = canvasTexture(16, 128, (ctx) => {
    ["#d8371c", "#f4f1ea", "#d8371c", "#f4f1ea", "#d8371c"].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, (i * 128) / 5, 16, 26);
    });
  });
  return solid({ map, roughness: 0.55, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: bright });
}

/** A traffic cone, 70 cm tall. */
function cone(x: number, z: number, bright: number): Part[] {
  return [
    { geometry: new THREE.CylinderGeometry(0.035, 0.17, 0.66, 24, 1, true).translate(x, 0.37, z), material: bands(bright) },
    { geometry: new THREE.BoxGeometry(0.44, 0.05, 0.44).translate(x, 0.025, z), material: solid({ color: 0x24242a, roughness: 0.8 }) },
  ];
}

/** Marker stakes, pushed in where the road is blocked. */
function stakes(spots: [x: number, z: number, lean: number][], bright: number): Part {
  return {
    geometry: merge(spots.map(([x, z, lean]) => new THREE.CylinderGeometry(0.05, 0.05, 1.05, 12).translate(0, 0.5, 0).rotateZ(lean).translate(x, 0, z))),
    material: bands(bright),
  };
}
/** One in the middle of each lane and each gap, so whichever you are in, you see one coming. */
const ACROSS = [-2, -1, 0, 1, 2].map((slot, i): [number, number, number] => [slot * SLOT_WIDTH, 0, (scatter(i + 4) - 0.5) * 0.24]);

/** A broken hole in the tar, with crumbled edges and muddy water in the bottom. */
function pothole(kit: Kit, bright: number): Part[] {
  const map = canvasTexture(512, 512, (ctx) => {
    const outline = (r: number, seed: number) => {
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const far = r * (0.86 + 0.2 * scatter((i % 40) + seed) + 0.1 * Math.sin(a * 3 + seed));
        ctx.lineTo(256 + Math.cos(a) * far, 256 + Math.sin(a) * far);
      }
      ctx.closePath();
    };
    // Loose grit thrown out around it.
    for (let i = 0; i < 1500; i++) {
      const a = scatter(i) * 6.28;
      const r = 150 + scatter(i + 0.5) ** 1.8 * 104;
      ctx.fillStyle = `rgba(${150 + scatter(i + 0.2) * 50},${138 + scatter(i + 0.2) * 44},${120 + scatter(i + 0.2) * 40},${0.8 * (1 - (r - 150) / 110)})`;
      const size = 1 + scatter(i + 0.7) * 6;
      ctx.fillRect(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, size, size);
    }
    outline(196, 3);
    ctx.fillStyle = "#c9bda9";
    ctx.fill();
    // Somebody has sprayed a ring round it.
    outline(222, 3);
    ctx.strokeStyle = "rgba(255,206,40,.92)";
    ctx.lineWidth = 20;
    ctx.stroke();
    ctx.save();
    outline(170, 8);
    ctx.clip();
    const deep = ctx.createLinearGradient(0, 80, 0, 430);
    deep.addColorStop(0, "#15120f");
    deep.addColorStop(0.35, "#2a241e");
    deep.addColorStop(1, "#6b5e4e");
    ctx.fillStyle = deep;
    ctx.fillRect(0, 0, 512, 512);
    ctx.globalAlpha = 0.35;
    ctx.globalCompositeOperation = "overlay";
    ctx.drawImage(kit.picture("tex/asphalt_02_diff").image as CanvasImageSource, 60, 60, 400, 400);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    outline(104, 14);
    const water = ctx.createLinearGradient(0, 160, 0, 350);
    water.addColorStop(0, "#2c2a26");
    water.addColorStop(1, "#8b98a0");
    ctx.fillStyle = water;
    ctx.fill();
    ctx.restore();
  });
  const stones = merge(Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * 6.28 + scatter(i);
    const r = 0.05 + scatter(i + 3) * 0.06;
    return new THREE.IcosahedronGeometry(r, 1).scale(1.3, 0.8, 1).rotateY(i).translate(Math.cos(a) * 0.82, r * 0.5, Math.sin(a) * 0.8);
  }));
  return [
    {
      geometry: new THREE.PlaneGeometry(2.2, 2.1, 6, 6).rotateX(-Math.PI / 2).translate(0, 0.02, 0),
      material: flat({ map, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    },
    { geometry: stones, material: solid({ color: 0x8f8778, roughness: 0.95 }) },
    ...cone(0.12, -0.1, bright),
  ];
}

/** A tarred hump with worn yellow stripes. */
function speedBreaker(kit: Kit, bright: number): Part[] {
  const map = canvasTexture(2048, 256, (ctx) => {
    for (let i = 0; i < 12; i++) ctx.drawImage(kit.picture("tex/asphalt_04_diff").image as CanvasImageSource, (i * 2048) / 12, 0, 2048 / 12, 256);
    ctx.fillStyle = "rgba(20,20,22,.55)";
    ctx.fillRect(0, 0, 2048, 256);
    ctx.fillStyle = "#dfa91c";
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      for (const [x, y] of [[0, 0], [85, 0], [125, 256], [40, 256]]) ctx.lineTo(i * 171 + x, y);
      ctx.fill();
    }
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = `rgba(64,62,60,${0.25 + scatter(i) * 0.6})`;
      const size = 1 + scatter(i + 0.4) ** 5 * 26;
      ctx.fillRect(scatter(i + 0.2) * 2048, scatter(i + 0.8) * 256, size, size * 0.7);
    }
  });
  const hump = new THREE.PlaneGeometry(ROAD, 1, 24, 12).rotateX(-Math.PI / 2);
  const p = hump.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, 0.005 + 0.2 * Math.cos(p.getZ(i) * Math.PI) ** 2 * (Math.abs(p.getZ(i)) > 0.499 ? 0 : 1));
  hump.computeVertexNormals();
  return [
    { geometry: hump, material: flat({ map, roughness: 0.85, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: bright * 0.5 }) },
    stakes([[-ROAD / 2, 0, 0], [ROAD / 2, 0, 0]], bright),
  ];
}

/** A low mound of something that has blown or slid onto the road. */
function mound(kit: Kit, texture: string, wide: number, deep: number, tall: number, tint: number): Part[] {
  const g = new THREE.PlaneGeometry(wide, deep, Math.round(wide * 8), 14).rotateX(-Math.PI / 2);
  const p = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const edge = (v: number, half: number) => THREE.MathUtils.smoothstep(half - Math.abs(v), 0, half * (half > 2 ? 0.12 : 0.85));
    const lump = 0.72 + 0.2 * Math.sin(x * 2.3 + z) + 0.14 * Math.sin(x * 5.1 + 2) + 0.08 * Math.sin(z * 9 + x * 7);
    p.setY(i, tall * edge(x, wide / 2) * edge(z, deep / 2) * lump - 0.01);
    uv.setXY(i, x / 2.2, z / 2.2);
  }
  g.computeVertexNormals();
  return [{
    geometry: g,
    material: flat({
      map: kit.picture(`tex/${texture}_diff`), normalMap: kit.picture(`tex/${texture}_nor`), roughness: 0.9, color: tint,
    }),
  }];
}

function rocks(kit: Kit): Part[] {
  const { geometry, material } = kit.model("boulder").parts[0];
  const spots = [[-0.32, 0.02, 0.56, 0.4], [0.38, 0.12, 0.48, 2.1], [0.08, -0.42, 0.26, 4], [0.02, 0.5, 0.2, 1.2], [0.62, -0.3, 0.13, 5], [-0.66, 0.42, 0.12, 3]];
  return [{
    geometry: merge(spots.map(([x, z, size, turn]) => geometry.clone().rotateY(turn).scale(size, size, size).translate(x, 0, z))),
    material: onRoad(material.clone(), { fades: true }),
  }];
}

function fallenTree(kit: Kit): Part[] {
  return kit.model("log").parts.map(({ geometry, material }) => ({
    geometry: geometry.clone().scale(ROAD / 11, 0.52, 0.62),
    material: onRoad(material.clone(), { fades: true }),
  }));
}

function coconuts(): Part[] {
  const map = canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = "#7a5a3a";
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      ctx.strokeStyle = i % 2 ? "rgba(40,24,12,.45)" : "rgba(190,150,104,.4)";
      const x = scatter(i) * 128;
      const y = scatter(i + 0.5) * 128;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (scatter(i + 0.2) - 0.5) * 8, y + 10 + scatter(i + 0.7) * 16);
      ctx.stroke();
    }
  });
  const nut = (x: number, z: number, r: number, turn: number) =>
    new THREE.SphereGeometry(r * 1.3, 18, 14).scale(1, 1.16, 1).rotateX(turn).rotateY(turn * 2).translate(x * 1.1, r * 1.27, z);
  return [
    { geometry: merge([nut(-0.36, 0.05, 0.17, 0.5), nut(0.1, -0.3, 0.16, 2), nut(0.5, 0.3, 0.17, 1.2)]), material: solid({ map, roughness: 0.95 }) },
    { geometry: merge([nut(0.3, 0.02, 0.2, 1.4), nut(-0.1, 0.4, 0.19, 0.9), nut(-0.62, -0.25, 0.19, 2.4)]), material: solid({ color: 0x6d8a35, roughness: 0.55 }) },
  ];
}

/** The two things you jump over, which look different on every map. */
export function buildHazards(map: GameMap, kit: Kit): Record<"pothole" | "breaker", Part[]> {
  // Markers catch the light at night.
  const bright = map.night ? 0.85 : 0.12;
  switch (map.id) {
    case "pahadi":
      return { pothole: rocks(kit), breaker: [...fallenTree(kit), stakes(ACROSS.map(([x, , lean]) => [x, 0.35, lean]), bright)] };
    case "barf":
      return {
        // Ploughed up with grit from the road, so it stands out from clean snow.
        pothole: [...mound(kit, "snow_02", 2, 1.6, 0.58, 0x8d8378), stakes([[-0.35, 0.1, 0.12], [0.4, -0.05, -0.1]], bright)],
        breaker: [...mound(kit, "snow_02", ROAD, 1.6, 0.5, 0x8d8378), stakes(ACROSS, bright)],
      };
    case "registan":
      return { pothole: mound(kit, "aerial_sand", 1.9, 1.5, 0.46, 0xf5d394), breaker: [...mound(kit, "aerial_sand", ROAD, 1.5, 0.42, 0xf5d394), stakes(ACROSS, bright)] };
    case "samundar":
      return { pothole: coconuts(), breaker: speedBreaker(kit, bright) };
    default:
      return { pothole: pothole(kit, bright), breaker: speedBreaker(kit, bright) };
  }
}

export function buildPickups(): Record<Exclude<PropKind, "pothole" | "breaker">, Part[]> {
  const gold = solid({ color: 0xffb52e, metalness: 1, roughness: 0.2, emissive: 0x8a4a00, emissiveIntensity: 0.18 });
  const coin = merge([
    new THREE.CylinderGeometry(0.3, 0.3, 0.05, 28).rotateX(Math.PI / 2),
    new THREE.TorusGeometry(0.3, 0.035, 6, 28),
    // A rupee sign, raised on both faces.
    ...[1, -1].flatMap((side) => [
      new THREE.BoxGeometry(0.24, 0.028, 0.02).translate(0, 0.13, side * 0.03),
      new THREE.BoxGeometry(0.24, 0.028, 0.02).translate(0, 0.055, side * 0.03),
      new THREE.BoxGeometry(0.03, 0.2, 0.02).rotateZ(0.7).translate(-0.01, -0.09, side * 0.03),
      new THREE.TorusGeometry(0.062, 0.014, 4, 8, Math.PI).rotateZ(-Math.PI / 2).translate(0.01, 0.07, side * 0.03),
    ]),
  ]).scale(0.84, 0.84, 0.84);

  const shell = new THREE.SphereGeometry(0.42, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.92, 1, 1.12);
  const vents = merge([-0.16, 0, 0.16].map((x) => new THREE.CapsuleGeometry(0.03, 0.3, 4, 8).rotateX(Math.PI / 2).translate(x, 0.41 - Math.abs(x) * 0.25, 0)));
  const rim = new THREE.TorusGeometry(0.41, 0.03, 8, 40).rotateX(Math.PI / 2).scale(0.92, 1, 1.12).translate(0, -0.06, 0);

  const steel = solid({ color: 0xd4d6da, metalness: 1, roughness: 0.22 });
  const arch = merge([
    new THREE.TorusGeometry(0.3, 0.11, 14, 28, Math.PI).rotateZ(Math.PI),
    ...[-0.3, 0.3].map((x) => new THREE.CylinderGeometry(0.11, 0.11, 0.22, 18).translate(x, 0.11, 0)),
  ]);
  const tips = merge([-0.3, 0.3].map((x) => new THREE.CylinderGeometry(0.112, 0.112, 0.14, 18).translate(x, 0.29, 0)));

  // Lightning bolt inside a steel ring.
  const outline = new THREE.Shape();
  [[0.12, 0.5], [-0.27, -0.05], [-0.02, -0.05], [-0.13, -0.5], [0.27, 0.09], [0.03, 0.09], [0.22, 0.5]].forEach(([x, y], i) =>
    i ? outline.lineTo(x, y) : outline.moveTo(x, y),
  );
  const bolt = new THREE.ExtrudeGeometry(outline, { depth: 0.09, bevelSize: 0.02, bevelThickness: 0.02 }).translate(0, 0, -0.045);

  return {
    coin: [{ geometry: coin, material: gold }],
    helmet: [
      { geometry: shell, material: solid({ color: 0xd2571a, roughness: 0.2 }) },
      { geometry: merge([vents, rim]), material: solid({ color: 0x1b1b1f, roughness: 0.6 }) },
    ],
    magnet: [
      { geometry: arch, material: solid({ color: 0xb5121b, roughness: 0.3 }) },
      { geometry: tips, material: steel },
    ],
    turbo: [
      { geometry: bolt, material: solid({ color: 0xffd21f, roughness: 0.3, emissive: 0xffb300, emissiveIntensity: 1.1 }) },
      { geometry: new THREE.TorusGeometry(0.58, 0.035, 12, 48), material: steel },
    ],
    ramp: ramp(),
  };
}

/** A plywood kicker. The high end is at z = 0 and it slopes down towards the skater. */
function ramp(): Part[] {
  const wood = (lines: boolean) => canvasTexture(512, 768, (ctx) => {
    ctx.fillStyle = "#b98a56";
    ctx.fillRect(0, 0, 512, 768);
    for (let i = 0; i < 520; i++) {
      ctx.strokeStyle = i % 3 ? `rgba(92,56,26,${0.06 + scatter(i) * 0.16})` : "rgba(232,196,146,.14)";
      ctx.lineWidth = 0.6 + scatter(i + 0.3) * 2.4;
      const x = scatter(i + 0.6) * 512;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (scatter(i + 0.1) - 0.5) * 40, 256, x + (scatter(i + 0.2) - 0.5) * 40, 512, x + (scatter(i + 0.4) - 0.5) * 24, 768);
      ctx.stroke();
    }
    if (!lines) return;
    // Spray-painted arrows, scuffed by wheels.
    ctx.strokeStyle = "rgba(214,84,28,.9)";
    ctx.lineWidth = 34;
    for (const y of [190, 400, 610]) {
      ctx.beginPath();
      ctx.moveTo(130, y + 80);
      ctx.lineTo(256, y - 20);
      ctx.lineTo(382, y + 80);
      ctx.stroke();
    }
    for (let i = 0; i < 300; i++) {
      ctx.fillStyle = i % 2 ? "rgba(40,34,30,.12)" : "rgba(190,146,96,.3)";
      ctx.fillRect(scatter(i) * 512, scatter(i + 0.5) * 768, 2 + scatter(i + 0.2) * 5, 20 + scatter(i + 0.8) * 90);
    }
    ctx.fillStyle = "rgba(60,58,56,.9)";
    for (const y of [24, 744]) for (const x of [40, 256, 472]) ctx.fillRect(x, y, 9, 9);
  });
  const half = 0.84;
  const wedge = new THREE.Shape([[0, 0], [RAMP_LENGTH, 0], [0, RAMP_RISE]].map(([x, y]) => new THREE.Vector2(x, y)));
  const sides = new THREE.ExtrudeGeometry(wedge, { depth: half * 2 - 0.08, bevelEnabled: false })
    .translate(0, 0, -half + 0.04).rotateY(-Math.PI / 2);
  const slope = Math.atan2(RAMP_RISE, RAMP_LENGTH);
  const top = new THREE.BoxGeometry(half * 2, 0.035, Math.hypot(RAMP_LENGTH, RAMP_RISE))
    .rotateX(slope).translate(0, RAMP_RISE / 2 + 0.012, RAMP_LENGTH / 2);
  const lip = new THREE.CylinderGeometry(0.03, 0.03, half * 2 + 0.03, 12).rotateZ(Math.PI / 2).translate(0, RAMP_RISE + 0.012, 0);
  return [
    { geometry: sides, material: solid({ map: wood(false), roughness: 0.85, color: 0xb9a48c }) },
    { geometry: top, material: solid({ map: wood(true), roughness: 0.7 }) },
    { geometry: lip, material: solid({ color: 0xc4c6ca, metalness: 1, roughness: 0.3 }) },
  ];
}
