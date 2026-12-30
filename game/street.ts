import * as THREE from "three";
import { loadModel, loadPerson, loadTexture, type Model, type Person } from "./assets.ts";
import { canvasTexture, clock, merge, onRoad, scatter, signTexture, type Look } from "./build.ts";
import type { GameMap, MapId } from "./maps.ts";
import { meet, stroll, type Who } from "./people.ts";
import { dropScraps } from "./pieces.ts";
import { SLOT_WIDTH, type Corner } from "./planner.ts";
import { Batch, LOOP, cardSkin, land, lumps, pieces, skins, type Skin, type Spot } from "./scenery.ts";

export const EDGE = SLOT_WIDTH * 3.4;
/** The painted road repeats after this many metres. */
const ROAD_TILE = 20;

/** Blue, white, red, green, yellow: the order used on Himalayan prayer flags. */
const PRAYER_FLAGS = ["#2f5fa8", "#ece8dc", "#b03030", "#33804f", "#d9ab2c"];

type Sign = [text: string, background: string, ink: string];
const SIGNS: Record<MapId, Sign[]> = {
  sheher: [
    ["Sharma Sweets", "#a8174f", "#fff6e0"],
    ["Gupta Kirana Store", "#0b6470", "#fff6e0"],
    ["Raju Cycle Works", "#1f1e46", "#f2bb2c"],
    ["Lucky Tailors", "#a31c25", "#fff6e0"],
    ["Mobile Repair", "#efe6d0", "#0b5a66"],
    ["Anand Book Depot", "#22733f", "#fff6e0"],
  ],
  raat: [],
  pahadi: [
    ["Mountains wait. You can too.", "#e8b21c", "#1b1a2b"],
    ["Bend ahead. Bend your knees.", "#e8b21c", "#1b1a2b"],
    ["Slow is also a speed.", "#e8b21c", "#1b1a2b"],
  ],
  barf: [["Hot Chai", "#a31c25", "#fff6e0"], ["Maggi Point", "#e0ac1c", "#1b1a2b"], ["Woollen Shawls", "#0b6470", "#fff6e0"]],
  registan: [["Rajwada Dhaba", "#a8174f", "#fff6e0"], ["Cold Lassi", "#efe6d0", "#0b6470"], ["Puncture Repair", "#1f1e46", "#f2bb2c"]],
  samundar: [["Fish Thali", "#0b6470", "#fff6e0"], ["Coconut Water", "#22733f", "#fff6e0"], ["Surf Hire", "#e0ac1c", "#1b1a2b"], ["Sunset Shack", "#a8174f", "#fff6e0"]],
};
SIGNS.raat = SIGNS.sheher;

/** Width and height in metres of each photographed plant. */
const PLANTS = {
  neem: [6.4, 6.8], banyan: [8.2, 8.6], fir0: [5.3, 8.8], fir1: [4.3, 7.8], fir2: [4.3, 5.9],
  scrub0: [4.6, 3], scrub1: [4.2, 2.4], rooibos0: [1.3, 0.84], shrub0: [1.3, 1.3], shrub2: [1.8, 1.05],
  grass1: [0.8, 0.5], palm: [6.9, 9.1],
} as const;
type Plant = keyof typeof PLANTS;

/** Which way each building's front faces in its own model, in degrees. */
const FRONTS: Record<string, number> = {
  b_flats: 90, b_old: 90, b_fronts: 90, b_asian: 180, b_mansion: 90,
};

interface Needs {
  models: string[];
  people: Who[];
  plants: Plant[];
  ground: string[];
}
const CITY: Needs = {
  models: ["b_flats", "b_old", "b_shop", "b_shutter", "b_asian", "b_shanty", "b_fronts", "pole", "cart", "vespa", "vespawhite"],
  people: ["kurta", "shirt", "tunic", "cardigan"],
  plants: ["neem", "banyan"],
  ground: ["concrete_pavers_03"],
};
const NEEDS: Record<MapId, Needs> = {
  sheher: CITY,
  raat: CITY,
  pahadi: { models: ["cliff", "barrier", "boulder", "b_shanty"], people: ["kurta", "shirt"], plants: ["fir0", "fir1", "fir2", "shrub0", "shrub2", "grass1"], ground: ["grass_path_2", "aerial_grass_rock"] },
  barf: { people: ["cardigan", "shirt"], models: ["b_cabin", "b_house", "boulder", "pole"], plants: ["fir0", "fir1", "fir2"], ground: ["snow_02"] },
  registan: { models: ["b_desert", "b_desert2", "b_hut2", "b_fort", "crag", "boulder", "pole"], people: ["kurta", "tunic"], plants: ["scrub0", "scrub1", "rooibos0", "shrub2"], ground: ["gravelly_sand", "aerial_sand"] },
  samundar: { models: ["b_shanty", "b_hut", "b_hut2", "b_house", "b_old", "cart", "vespa"], people: ["shirt", "tunic", "cardigan"], plants: ["palm", "shrub2"], ground: ["coast_sand_01", "damp_beach_sand", "concrete_pavers_03"] },
};
/** What the hazards on each road are made of. */
const HAZARDS: Partial<Record<MapId, string>> = { pahadi: "log" };

/** Height of the roofs over the road. The highest flight and its camera pass under. */
const ROOF = 8.6;

/** Lays a picture on something built at its true size, whichever way each side faces. */
function metres(shape: THREE.BufferGeometry) {
  const g = shape.index ? shape.toNonIndexed() : shape;
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    uv[i * 2] = x > y && x > z ? p.getZ(i) : p.getX(i);
    uv[i * 2 + 1] = y > x && y > z ? p.getZ(i) : p.getY(i);
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Everything a road needs, already loaded. */
export interface Kit {
  model(name: string): Model;
  picture(path: string): THREE.Texture;
  person(who: Who): Person;
}

/** Fetches everything a road needs. `progress` runs from 0 to 1. */
export async function loadKit(map: GameMap, extra: string[], progress: (share: number) => void): Promise<Kit> {
  const { models, people, plants, ground } = NEEDS[map.id];
  const names = [...new Set([...models, ...extra, "boulder", ...(HAZARDS[map.id] ? [HAZARDS[map.id] as string] : [])])];
  const pictures = [
    "tex/asphalt_04_diff", "tex/asphalt_02_diff", "tex/aerial_asphalt_01_diff", "tex/asphalt_04_nor", "tex/painted_plaster_wall_diff",
    ...plants.map((p) => `trees/${p}`),
    ...ground.flatMap((g) => [`tex/${g}_diff`, `tex/${g}_nor`]),
  ];
  let done = 0;
  const count = <T>(loading: Promise<T>) =>
    loading.then((value) => {
      progress(++done / (names.length + pictures.length + people.length));
      return value;
    });
  const [met, loaded, seen] = await Promise.all([
    Promise.all(people.map((who) => count(loadPerson(who)))),
    Promise.all(names.map((n) => count(loadModel(n)))),
    Promise.all(pictures.map((p) => count(loadTexture(p, p.endsWith("_nor"))))),
  ]);
  const byName = new Map(names.map((n, i) => [n, loaded[i]]));
  const byPath = new Map(pictures.map((p, i) => [p, seen[i]]));
  const need = <T>(value: T | undefined, what: string) => {
    if (!value) throw new Error(`${what} was not loaded for ${map.id}`);
    return value;
  };
  return {
    model: (name) => need(byName.get(name), name),
    picture: (path) => need(byPath.get(path), path),
    person: (who) => need(met[people.indexOf(who)], who),
  };
}

/** The road and everything around it on one map. Scrolls past as the skater moves. */
export class Street {
  readonly root = new THREE.Group();
  private readonly batches: Batch[] = [];
  /** Arrow boards round the outside of the next corner. */
  private readonly boards: { left: THREE.Object3D[]; right: THREE.Object3D[] };
  private readonly moving: ((s: number) => void)[] = [];
  /** Made here, so thrown away here. Loaded things are kept for next time. */
  private readonly owned: { dispose(): void }[] = [];
  private readonly lamps: number;

  constructor(
    private readonly map: GameMap,
    private readonly font: string,
    private readonly kit: Kit,
  ) {
    this.lamps = map.night ? 0.34 : 0;
    const build: Record<MapId, () => void> = {
      sheher: () => this.city(),
      raat: () => this.city(),
      pahadi: () => this.mountains(),
      barf: () => this.snow(),
      registan: () => this.desert(),
      samundar: () => this.beach(),
    };
    build[map.id]();
    this.boards = { left: this.arrowBoards(-1), right: this.arrowBoards(1) };
    this.update(0);
  }

  update(s: number) {
    for (const batch of this.batches) batch.update(s);
    for (const move of this.moving) move(s);
  }

  /** Stands the arrows round the outside of a corner. */
  setCorner(corner: Corner, s: number) {
    for (const [side, boards] of [[-1, this.boards.left], [1, this.boards.right]] as const) {
      boards.forEach((board, i) => {
        const z = s - (corner.s + corner.length * (0.16 + (i / (boards.length - 1)) * 0.8));
        board.visible = side === corner.side && z < 12;
        board.position.z = z;
      });
    }
  }

  dispose() {
    this.root.removeFromParent();
    for (const thing of this.owned) thing.dispose();
  }

  // Building blocks ----------------------------------------------------------

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing);
    return thing;
  }

  private add(list: Skin[], spots: Spot[], options?: ConstructorParameters<typeof Batch>[2]) {
    const batch = new Batch(list, spots, options);
    this.batches.push(batch);
    this.root.add(batch.root);
    return batch;
  }

  /** Copies of a loaded model. */
  private stand(name: string, spots: Spot[], options: ConstructorParameters<typeof Batch>[2] = {}, look: Look = {}) {
    const night = this.map.night === true;
    const panes: Look = name === "b_fronts" ? { panes: night ? "night" : "day" } : name === "b_flats" ? { panes: night ? "night" : "day", gloss: true } : night && name === "b_old" ? { panes: "night", dim: true } : {};
    this.add(skins(this.kit.model(name), { lamps: this.lamps, ...panes, ...look }), spots, { shadow: true, ...options });
  }

  /** People by the road. `strolling` ones walk along it, `waiting` ones stand and look about. */
  private crowd(who: Who, strolling: Spot[], waiting: Spot[], reach = 120) {
    const { walking, standing, made } = meet(who, this.kit.person(who), this.lamps);
    this.owned.push(...made);
    if (strolling.length) this.add([walking], strolling, { shadow: true, reach });
    if (waiting.length) this.add([standing], waiting, { shadow: true, reach });
  }

  /** Sand or snow sliding low across the road in the wind. */
  private blowing(color: number, opacity: number) {
    const material = this.own(onRoad(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), { shape: "ground", blows: true }));
    const geometry = this.own(land([[-EDGE - 6, 0.34], [-EDGE, 0.07], [EDGE, 0.07], [EDGE + 6, 0.34]], 6, { columns: 4 }));
    this.add([{ geometry, material }], pieces(), { reach: 130, receive: false });
  }

  private plant(name: Plant, spots: Spot[], look: Look = {}, shadow = true) {
    const [w, h] = PLANTS[name];
    const skin = cardSkin(this.kit.picture(`trees/${name}`), { lamps: this.lamps * 0.35, ...look }, name.startsWith("scrub") || name === "rooibos0" ? 1.9 : 1.15);
    this.own(skin.material);
    if (skin.shadow) this.own(skin.shadow);
    this.add([skin], spots.map((spot, i) => {
      const size = typeof spot.size === "number" ? spot.size : 1;
      // Every other one is mirrored, so they do not all look the same.
      return { ...spot, size: [w * size * (i % 2 ? -1 : 1), h * size, 1] as [number, number, number] };
    }), { shadow, receive: false });
  }

  /** A strip of ground along the whole road. */
  private ground(
    texture: string,
    profile: [number, number][],
    tile: number,
    { rough, tint = 0xffffff, relief = 1, patchy = 0.45, columns, rows, shine = 0.95, edge }: {
      rough?: (x: number, z: number) => number;
      tint?: number;
      relief?: number;
      patchy?: number;
      columns?: number;
      rows?: number;
      shine?: number;
      edge?: number;
    } = {},
  ) {
    const material = onRoad(
      new THREE.MeshStandardMaterial({
        map: this.kit.picture(`tex/${texture}_diff`),
        normalMap: this.kit.picture(`tex/${texture}_nor`),
        normalScale: new THREE.Vector2(relief, relief),
        color: tint,
        roughness: shine,
      }),
      { shape: "ground", patchy, lamps: this.lamps, edge },
    );
    this.own(material);
    const geometry = this.own(land(profile, tile, { rough, columns, rows }));
    this.add([{ geometry, material }], pieces(), { reach: 320 });
  }

  /** Paints a road surface out of photographed tar, worn lines and whatever has blown onto it. */
  private road({ shade = 1, line = "#e9e4d6", wear = 0.5, wet = false, over }: {
    shade?: number;
    line?: string;
    wear?: number;
    wet?: boolean;
    over?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  }) {
    const width = EDGE * 2;
    const W = 1536;
    const H = 2560;
    const px = W / width;
    const at = (x: number) => (x + EDGE) * px;
    const picture = (path: string) => this.kit.picture(path).image as CanvasImageSource;
    const tiles = (ctx: CanvasRenderingContext2D, path: string, across: number, along: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      for (let x = 0; x < across; x++) {
        for (let y = 0; y < along; y++) ctx.drawImage(picture(path), (x * W) / across, (y * H) / along, W / across, H / along);
      }
      ctx.globalAlpha = 1;
    };
    const map = canvasTexture(W, H, (ctx) => {
      tiles(ctx, "tex/asphalt_04_diff", 3, 5, 1);
      ctx.globalCompositeOperation = "multiply";
      tiles(ctx, "tex/aerial_asphalt_01_diff", 1, 2, 0.6);
      tiles(ctx, "tex/asphalt_02_diff", 2, 3, 0.55);
      // Two darker, smoother tracks in every lane.
      for (const lane of [-1, 0, 1]) {
        for (const side of [-0.78, 0.78]) {
          const x = at(lane * SLOT_WIDTH * 2 + side);
          const g = ctx.createLinearGradient(x - 60, 0, x + 60, 0);
          g.addColorStop(0, "rgba(90,88,86,0)");
          g.addColorStop(0.5, "rgba(90,88,86,.4)");
          g.addColorStop(1, "rgba(90,88,86,0)");
          ctx.fillStyle = g;
          ctx.fillRect(x - 60, 0, 120, H);
        }
      }
      // Old repairs in fresh tar, and drips of oil.
      for (const [x, y, w, h] of [[0.12, 0.2, 0.12, 0.05], [0.62, 0.66, 0.16, 0.035], [0.4, 0.44, 0.07, 0.08]]) {
        // Laid by hand, so no edge is straight.
        ctx.fillStyle = "rgba(96,93,92,.34)";
        ctx.beginPath();
        for (let i = 0; i < 40; i++) {
          const side = Math.floor(i / 10);
          const t = (i % 10) / 10;
          const px = [t, 1, 1 - t, 0][side] + (scatter(i + x * 90) - 0.5) * 0.08;
          const py = [0, t, 1, 1 - t][side] + (scatter(i + y * 70) - 0.5) * 0.1;
          ctx.lineTo((x + px * w) * W, (y + py * h) * H);
        }
        ctx.fill();
      }
      for (let i = 0; i < 46; i++) {
        const r = 6 + scatter(i) * 34;
        const x = at((Math.floor(scatter(i + 50) * 3) - 1) * SLOT_WIDTH * 2) + (scatter(i + 90) - 0.5) * 60;
        const y = scatter(i + 130) * H;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(40,38,38,${0.15 + scatter(i + 170) * 0.3})`);
        g.addColorStop(1, "rgba(40,38,38,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = "source-over";

      // Lines go on a sheet of their own, so they can be worn away in flecks.
      const lines = document.createElement("canvas");
      lines.width = W;
      lines.height = H;
      const l = lines.getContext("2d");
      if (l) {
        l.fillStyle = line;
        for (const side of [-1, 1]) {
          for (let i = 0; i < 4; i++) l.fillRect(at(side * SLOT_WIDTH) - 0.055 * px, (i / 4) * H + 60, 0.11 * px, H * 0.12);
          l.fillRect(at(side * SLOT_WIDTH * 3.12) - 0.06 * px, 0, 0.12 * px, H);
        }
        l.globalCompositeOperation = "destination-out";
        for (let i = 0; i < 9000 * wear; i++) {
          const side = scatter(i) < 0.5 ? -1 : 1;
          const x = at(side * SLOT_WIDTH * (scatter(i + 0.3) < 0.5 ? 1 : 3.12)) + (scatter(i + 0.6) - 0.5) * 0.16 * px;
          const size = 1 + scatter(i + 0.9) ** 4 * 14;
          l.globalAlpha = 0.35 + scatter(i + 0.2) * 0.65;
          l.beginPath();
          l.ellipse(x, scatter(i + 0.8) * H, size * 0.55, size * (0.3 + scatter(i + 0.4) * 0.9), scatter(i + 0.1) * 3, 0, Math.PI * 2);
          l.fill();
        }
        ctx.globalAlpha = 0.82;
        ctx.drawImage(lines, 0, 0);
        ctx.globalAlpha = 1;
      }

      // Grit gathers along both edges.
      for (const [from, to] of [[0, 1], [W, -1]]) {
        const g = ctx.createLinearGradient(from, 0, from + to * 150, 0);
        g.addColorStop(0, "rgba(120,104,84,.55)");
        g.addColorStop(1, "rgba(120,104,84,0)");
        ctx.fillStyle = g;
        ctx.fillRect(to > 0 ? 0 : W - 150, 0, 150, H);
      }
      over?.(ctx, W, H);
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 16;
    const normalMap = this.own(this.kit.picture("tex/asphalt_04_nor").clone());
    normalMap.repeat.set(5, 8);
    const material = new THREE.MeshStandardMaterial({
      map: this.own(map), normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.93, color: new THREE.Color(shade, shade, shade),
    });
    if (wet) {
      // Puddles shine; the rest of the tar is only damp.
      const shine = canvasTexture(256, 512, (ctx) => {
        ctx.fillStyle = "rgb(0,196,0)";
        ctx.fillRect(0, 0, 256, 512);
        // Water lies in the wheel tracks and the dips, in ragged, stretched shapes.
        for (let i = 0; i < 34; i++) {
          const track = (Math.floor(scatter(i) * 6) + 0.5) / 6;
          const [cx, cy] = [track * 256 + (scatter(i + 7) - 0.5) * 26, 50 + scatter(i + 30) * 410];
          for (let j = 0; j < 26; j++) {
            const x = cx + (scatter(i * 31 + j) - 0.5) * 30;
            const y = cy + (scatter(i * 17 + j + 0.5) - 0.5) * 78;
            const r = 3 + scatter(i * 13 + j) * 11;
            const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r);
            g.addColorStop(0, "rgba(0,60,0,.34)");
            g.addColorStop(1, "rgba(0,34,0,0)");
            ctx.fillStyle = g;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
          }
        }
      });
      shine.colorSpace = THREE.NoColorSpace;
      shine.wrapS = shine.wrapT = THREE.RepeatWrapping;
      material.roughnessMap = this.own(shine);
      material.roughness = 1;
      material.normalScale.set(0.25, 0.25);
    }
    onRoad(material, { shape: "ground", patchy: 0.3, lamps: this.lamps * 1.3 });
    const geometry = land([[-EDGE, 0], [EDGE, 0]], ROAD_TILE, { across: true, columns: 8 });
    this.add([{ geometry: this.own(geometry), material: this.own(material) }], pieces(), { reach: 320 });
  }

  /** Raised kerb, painted in worn blocks. */
  private kerb(side: number, dark: string, light: string) {
    const map = canvasTexture(64, 1024, (ctx) => {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 ? dark : light;
        ctx.fillRect(0, i * 128, 64, 128);
      }
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(this.kit.picture("tex/painted_plaster_wall_diff").image as CanvasImageSource, 0, 0, 64, 1024);
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(116,110,102,${0.3 + scatter(i) * 0.6})`;
        const size = 1 + scatter(i + 0.5) ** 5 * 20;
        ctx.fillRect(scatter(i + 0.25) * 64, scatter(i + 0.75) * 1024, size, size * 1.4);
      }
      const g = ctx.createLinearGradient(0, 0, 30, 0);
      g.addColorStop(0, "rgba(40,34,28,.75)");
      g.addColorStop(1, "rgba(40,34,28,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 30, 1024);
    });
    map.wrapT = THREE.RepeatWrapping;
    const material = this.own(onRoad(new THREE.MeshStandardMaterial({ map: this.own(map), roughness: 0.85 }), { shape: "ground", lamps: this.lamps }));
    const geometry = this.own(land([[side * EDGE, 0], [side * (EDGE + 0.02), 0.17], [side * (EDGE + 0.3), 0.19]], 6, { across: true }));
    this.add([{ geometry, material }], pieces(), { reach: 320 });
  }

  /** Fills one side of the road with buildings, shoulder to shoulder, facing it. */
  private terrace(names: string[], side: -1 | 1, setback: number, gap: number, look: Look = {}, start = 0) {
    const spots = new Map<string, Spot[]>();
    const signs: Spot[] = [];
    let z = start;
    for (let i = 0; z < LOOP + start - 4; i++) {
      const name = names[i % names.length];
      const { box } = this.kit.model(name);
      const yaw = (side < 0 ? 90 : -90) - (FRONTS[name] ?? 0);
      const turned = box.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(yaw)));
      const size = turned.getSize(new THREE.Vector3());
      if (z + size.z > LOOP + start) {
        // Try to fill the last bit with something narrower.
        const last = names.find((n) => {
          const s = this.kit.model(n).box.getSize(new THREE.Vector3());
          return (Math.abs(FRONTS[n] ?? 0) === 90 ? s.z : s.x) < LOOP + start - z;
        });
        if (!last || last === name) break;
        names = [last];
        continue;
      }
      const face = EDGE + setback + scatter(i + side * 7) * 0.7;
      const x = side < 0 ? -face - turned.max.x : face - turned.min.x;
      const middle = z + size.z / 2;
      const list = spots.get(name) ?? [];
      // Its near end is at `z`, whatever its own middle is.
      list.push({ at: middle + (turned.min.z + turned.max.z) / 2, x, yaw: THREE.MathUtils.degToRad(yaw) });
      spots.set(name, list);
      if (["b_shutter", "b_shop", "b_old", "b_asian", "b_shanty"].includes(name)) {
        signs.push({ at: middle, x: side * (face - 0.14), y: 3.05 + scatter(i) * 0.25, yaw: (side < 0 ? 1 : -1) * (Math.PI / 2) });
      }
      z += size.z + gap;
    }
    for (const [name, list] of spots) {
      // Long ones follow the road, or their ends would stick out into it on a bend.
      const long = name === "b_fronts" || name === "b_flats";
      this.stand(name, list, {}, long ? { ...look, shape: "ground" } : look);
    }
    this.signs(signs, 4.6, 0.8);
  }

  private signs(spots: Spot[], w: number, h: number, posts = false) {
    const list = SIGNS[this.map.id];
    const plane = this.own(new THREE.BoxGeometry(w, h, 0.07));
    list.forEach(([text, bg, ink], i) => {
      const mine = spots.filter((_, n) => n % list.length === i);
      if (!mine.length) return;
      const map = this.own(signTexture(text, bg, ink, this.font, 768, Math.round((768 * h) / w)));
      const night = this.map.night === true;
      const material = this.own(onRoad(new THREE.MeshStandardMaterial({
        map, roughness: 0.6, ...(night ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.85 } : {}),
      })));
      this.add([{ geometry: plane, material }], mine, { reach: 150 });
    });
    if (posts) {
      const pair = this.own(merge([-1, 1].map((s) => new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8).translate(s * w * 0.36, -1.1, -0.08))));
      this.add([{ geometry: pair, material: this.steel() }], spots, { shadow: true });
    }
  }

  private steel(color = 0x8b8d8f) {
    return this.own(onRoad(new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.55 }), { lamps: this.lamps }));
  }

  private arrowBoards(side: -1 | 1) {
    const map = canvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = "#16151c";
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = "#eeb411";
      for (const x of [72, 264]) {
        ctx.beginPath();
        for (const [px, py] of [[0, 28], [80, 28], [176, 128], [80, 228], [0, 228], [96, 128]]) {
          ctx.lineTo(side > 0 ? x + px : 512 - x - px, py);
        }
        ctx.fill();
      }
      ctx.fillStyle = "rgba(90,70,50,.18)";
      for (let i = 0; i < 60; i++) ctx.fillRect(scatter(i) * 512, scatter(i + 9) * 256, 2, 20 + scatter(i + 5) * 60);
    });
    const face = this.own(onRoad(new THREE.MeshStandardMaterial({
      map: this.own(map), roughness: 0.45, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: this.map.night ? 0.6 : 0.12,
    })));
    const plate = this.own(new THREE.BoxGeometry(2.3, 1.15, 0.05).translate(0, 1.45, 0));
    const legs = this.own(merge([-0.8, 0.8].map((x) => new THREE.CylinderGeometry(0.035, 0.035, 2, 8).translate(x, 1, -0.05))));
    const steel = this.steel();
    return Array.from({ length: 7 }, () => {
      const board = new THREE.Group();
      for (const [geometry, material] of [[plate, face], [legs, steel]] as const) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        board.add(mesh);
      }
      board.position.x = -side * (EDGE + 0.75);
      board.rotation.y = side * 0.5;
      this.root.add(board);
      return board;
    });
  }

  // Landmarks ------------------------------------------------------------------

  /** Plaster or rock for something built, coloured to suit. */
  private masonry(color: number, tile = 4, snow = 0, shape: Look["shape"] = "ground") {
    const map = this.own(this.kit.picture("tex/painted_plaster_wall_diff").clone());
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1 / tile, 1 / tile);
    return this.own(onRoad(new THREE.MeshStandardMaterial({ map, color, roughness: 0.92, side: THREE.DoubleSide }), { shape, lamps: this.lamps, snow }));
  }

  /** A roof over the road, on pillars at its open side. `shut` closes the other side too. */
  private gallery(at: number[], long: number, color: number, { shut = true, snow = 0 }: { shut?: boolean; snow?: number } = {}) {
    const rows = Math.ceil(long / 2);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, cuts = 1) =>
      metres(new THREE.BoxGeometry(w, h, d, 6, 1, cuts).translate(x, y, z));
    const wide = EDGE + 1.9;
    const parts = [
      box(wide * 2 + 1.6, 0.9, long, 0, ROOF + 0.45, 0, rows),
      // The lip that hangs down over the valley.
      box(0.5, 1.5, long, wide + 0.6, ROOF - 0.5, 0, rows),
    ];
    for (let z = -long / 2 + 1; z <= long / 2 - 1; z += 5) {
      parts.push(box(0.9, ROOF, 0.9, wide + 0.2, ROOF / 2, z));
      if (!shut) parts.push(box(0.9, ROOF, 0.9, -wide - 0.2, ROOF / 2, z));
      // Beams under the roof, which flick past overhead.
      parts.push(box(wide * 2, 0.6, 0.6, 0, ROOF - 0.25, z));
    }
    if (shut) parts.push(box(0.8, ROOF, long, -wide - 0.3, ROOF / 2, 0, rows));
    this.add([{ geometry: this.own(merge(parts)), material: this.masonry(color, 5, snow) }], at.map((a) => ({ at: a, x: 0 })), { shadow: true });
  }

  /** Another road crossing overhead, with its railings and a painted sign. */
  private flyover(at: number[], color: number) {
    const half = EDGE + 26;
    const parts = [new THREE.BoxGeometry(half * 2, 1.5, 9).translate(0, ROOF + 1, 0)];
    for (const z of [-4.4, 4.4]) parts.push(new THREE.BoxGeometry(half * 2, 0.95, 0.25).translate(0, ROOF + 2.1, z));
    for (const side of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(1.5, ROOF + 0.4, 5).translate(side * (EDGE + 1.6), ROOF / 2, 0));
      parts.push(new THREE.BoxGeometry(3.4, 1, 8).translate(side * (EDGE + 1.6), ROOF - 0.1, 0));
    }
    const spots = at.map((a) => ({ at: a, x: 0 }));
    // It crosses the road, so it turns as one piece.
    const material = this.masonry(color, 5, 0, "solid");
    this.add([{ geometry: this.own(merge(parts.map(metres))), material }], spots, { shadow: true });
    this.signs(at.flatMap((a, i) => [{ at: a - 4.6, x: i % 2 ? 3 : -3, y: ROOF + 1.5 }]), 7, 1.3);
  }

  /** A wall across the road with an arch to skate through. */
  private gateway(at: number[], color: number, trim: number) {
    const half = EDGE + 4.5;
    const open = EDGE + 0.7;
    const wall = new THREE.Shape();
    wall.moveTo(-half, 0);
    wall.lineTo(-half, 11.5);
    // Battlements.
    const teeth = 13;
    for (let i = 0; i < teeth; i++) {
      const x = -half + (i / teeth) * half * 2;
      const w = (half * 2) / teeth;
      wall.lineTo(x, 12.6);
      wall.lineTo(x + w * 0.6, 12.6);
      wall.lineTo(x + w * 0.6, 11.5);
      wall.lineTo(x + w, 11.5);
    }
    wall.lineTo(half, 0);
    wall.lineTo(open, 0);
    wall.lineTo(open, 5.4);
    wall.quadraticCurveTo(open * 0.86, 8.6, 0, 10.2);
    wall.quadraticCurveTo(-open * 0.86, 8.6, -open, 5.4);
    wall.lineTo(-open, 0);
    const spots = at.map((a) => ({ at: a, x: 0 }));
    const body = metres(new THREE.ExtrudeGeometry(wall, { depth: 3, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -1.5));
    this.add([{ geometry: this.own(body), material: this.masonry(color) }], spots, { shadow: true });
    const extra = [-1, 1].flatMap((side) => [
      new THREE.CylinderGeometry(1.9, 2.2, 13, 14).translate(side * (half + 0.6), 6.5, 0),
      new THREE.SphereGeometry(2.1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(side * (half + 0.6), 13, 0),
      new THREE.ConeGeometry(0.18, 1.8, 8).translate(side * (half + 0.6), 15.8, 0),
    ]).map(metres);
    extra.push(metres(new THREE.BoxGeometry(half * 2, 0.5, 3.5).translate(0, 11.1, 0)));
    this.add([{ geometry: this.own(merge(extra)), material: this.masonry(trim) }], spots, { shadow: true });
  }

  /** Water falling down the rock face, with spray at its foot. */
  private waterfalls(spots: Spot[], high: number, wide: number) {
    const streaks = this.own(canvasTexture(128, 512, (ctx) => {
      for (let i = 0; i < 420; i++) {
        const x = 64 + (scatter(i) + scatter(i + 0.5) - 1) * 58;
        const long = 40 + scatter(i + 3) * 160;
        const y = scatter(i + 7) * 512;
        ctx.fillStyle = `rgba(244,250,255,${0.06 + scatter(i + 9) * 0.24})`;
        // Drawn twice, so the picture joins up with itself.
        for (const top of [y, y - 512]) ctx.fillRect(x, top, 1 + scatter(i + 11) * 4, long);
      }
    }));
    streaks.wrapT = THREE.RepeatWrapping;
    const water = this.own(onRoad(new THREE.MeshStandardMaterial({ map: streaks, color: 0x9fb2bd, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 })));
    const sheet = new THREE.PlaneGeometry(wide, high, 6, 10);
    const p = sheet.getAttribute("position");
    // Leaps out from the top and widens as it drops.
    for (let i = 0; i < p.count; i++) {
      const down = 0.5 - p.getY(i) / high;
      p.setX(i, p.getX(i) * (0.65 + down * 0.5));
      p.setZ(i, Math.sqrt(down) * 1.1 + Math.sin(p.getX(i) * 4) * 0.12);
    }
    sheet.computeVertexNormals();
    sheet.translate(0, high / 2, 0);
    this.add([{ geometry: this.own(sheet), material: water }], spots, { receive: false });
    this.moving.push(() => { streaks.offset.y = clock.value * 0.75; });
    const spray = this.own(onRoad(new THREE.MeshBasicMaterial({ map: this.puff(), transparent: true, color: 0xc4d0d6, opacity: 0.34, depthWrite: false }), { shape: "card" }));
    const square = this.own(new THREE.PlaneGeometry(1, 1).translate(0, 0.4, 0));
    this.add([{ geometry: square, material: spray }], spots.flatMap((spot) => [0, 1, 2].map((i) => ({
      at: spot.at + (i - 1) * 1.6, x: spot.x + 2.6 + i * 0.3, y: -0.6, size: 3.6 + i * 0.7,
    }))), { receive: false });
  }

  /** A soft round cloud. */
  private puff() {
    return this.own(canvasTexture(256, 256, (ctx) => {
      for (let i = 0; i < 60; i++) {
        const a = scatter(i) * 6.28;
        const far = scatter(i + 20) * 66;
        const r = 26 + scatter(i + 40) * 34;
        const [x, y] = [128 + Math.cos(a) * far * 1.1, 128 + Math.sin(a) * far * 0.7];
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(255,255,255,.16)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }));
  }

  /** Banks of cloud lying below the road, for the feeling of being high up. */
  private cloudsBelow(color: number, spots: Spot[]) {
    const material = this.own(onRoad(new THREE.MeshBasicMaterial({ map: this.puff(), color, transparent: true, opacity: 0.85, depthWrite: false }), { shape: "card" }));
    const square = this.own(new THREE.PlaneGeometry(1, 1));
    this.add([{ geometry: square, material }], spots, { receive: false, reach: 260 });
  }

  /** Prayer flags on posts of their own. */
  private prayerFlags() {
    const span = EDGE + 4.2;
    this.flags(6.4, span, 75, 4, PRAYER_FLAGS, 0.5, true);
    const post = this.own(new THREE.CylinderGeometry(0.06, 0.08, 8.2, 8).translate(0, 4.1, 0));
    this.add([{ geometry: post, material: this.steel(0x6d5a48) }], Array.from({ length: 8 }, (_, i) => ({ at: Math.floor(i / 2) * 75 + 48, x: (i % 2 ? 1 : -1) * span })), { shadow: true });
  }

  /** Lines of cloth across the road, sagging in the middle and flapping. No colours means little lamps instead. */
  private flags(height: number, span: number, every: number, lines: number, colors: string[] | null, drop: number, square = false) {
    const count = square ? 30 : 44;
    const spots = Array.from({ length: lines }, (_, i) => ({ at: i * every + 48, x: 0 }));
    const rise = (t: number) => height + t * t * 1.7;
    const line = this.own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => {
      const t = i / 6 - 1;
      return new THREE.Vector3(t * span, rise(t) + 0.02, 0);
    })), 24, 0.012, 4));
    this.add([{ geometry: line, material: this.steel(0x2a2622) }], spots, { receive: false });
    if (!colors) {
      const bulb = this.own(merge(Array.from({ length: count }, (_, i) => {
        const t = ((i + 0.5) / count) * 2 - 1;
        return new THREE.IcosahedronGeometry(0.055, 0).translate(t * span, rise(t) - 0.06, 0);
      })));
      this.add([{ geometry: bulb, material: this.own(onRoad(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.6, 0.6) }))) }], spots, { receive: false });
      return;
    }
    const map = this.own(canvasTexture(colors.length * 64, 64, (ctx) => {
      colors.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(i * 64, 0, 64, 64);
        ctx.fillStyle = "rgba(20,20,30,.35)";
        if (square) for (let y = 12; y < 54; y += 6) ctx.fillRect(i * 64 + 10, y, 30 + scatter(i * 9 + y) * 14, 2);
      });
    }));
    const cloth = merge(Array.from({ length: count }, (_, i) => {
      const t = ((i + 0.5) / count) * 2 - 1;
      const w = (span * 2) / count;
      const g = new THREE.PlaneGeometry(w * 0.9, drop, 2, 3);
      const p = g.getAttribute("position");
      const uv = g.getAttribute("uv");
      for (let v = 0; v < uv.count; v++) {
        // Festival bunting comes to a point.
        if (!square) p.setX(v, p.getX(v) * uv.getY(v));
        uv.setX(v, ((i % colors.length) + 0.1 + uv.getX(v) * 0.8) / colors.length);
      }
      return g.rotateZ(t * 0.12).translate(t * span, rise(t) - drop / 2, 0);
    }));
    cloth.computeVertexNormals();
    const material = this.own(onRoad(new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.9 }), { flaps: true }));
    this.add([{ geometry: this.own(cloth), material }], spots, { shadow: true });
  }

  /** Cables that sag from pole to pole, a pole every 30 metres. */
  private cables(x: number, heights: [dx: number, y: number][]) {
    const wires = heights.map(([dx, y]) => {
      const g = new THREE.BoxGeometry(0.03, 0.03, 30, 1, 1, 10).translate(0, 0, 15);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + x + dx, p.getY(i) + y - Math.sin((p.getZ(i) / 30) * Math.PI) * 0.7, p.getZ(i));
      return g;
    });
    const material = this.own(onRoad(new THREE.MeshStandardMaterial({ color: 0x17161a, roughness: 0.8 }), { shape: "ground" }));
    this.add([{ geometry: this.own(merge(wires)), material }], Array.from({ length: 10 }, (_, i) => ({ at: i * 30 + 14, x: 0 })), { reach: 170 });
  }

  // City, by day and by night --------------------------------------------------

  private city() {
    const night = this.map.night === true;
    this.road({ shade: night ? 0.95 : 1.3, wet: night });
    for (const side of [-1, 1] as const) {
      this.ground("concrete_pavers_03", [[side * (EDGE + 0.3), 0.19], [side * (EDGE + 5), 0.2], [side * (EDGE + 60), 0.2]], 3, { tint: 0xcfc6bc, patchy: 0.5, edge: EDGE + 60 });
      this.kerb(side, "#1f1e22", "#d8a51e");
      const names = side < 0
        ? ["b_shop", "b_old", "b_shutter", "b_flats", "b_asian", "b_shanty", "b_shutter", "b_fronts"]
        : ["b_asian", "b_shutter", "b_fronts", "b_old", "b_shop", "b_flats", "b_shanty", "b_old"];
      this.terrace(names, side, 4.6, 0.25, {}, side > 0 ? 7 : 0);
    }

    const along = (n: number, every: number, shift: number, x: (i: number) => number): Spot[] =>
      Array.from({ length: n }, (_, i) => ({ at: i * every + shift + scatter(i + shift) * 4, x: x(i), y: 0.19, size: 0.85 + scatter(i + 5) * 0.35 }));
    this.plant("neem", [...along(7, 42, 24, () => -(EDGE + 1.5)), ...along(7, 42, 6, () => EDGE + 1.6)]);
    this.plant("banyan", [...along(3, 100, 62, () => -(EDGE + 2.2)), ...along(3, 100, 34, () => EDGE + 2.3)]);

    if (night) this.streetLamps();
    else this.stand("pole", Array.from({ length: 10 }, (_, i) => ({ at: i * 30 + 14, x: EDGE + 0.95, y: 0.1, yaw: Math.PI / 2 })), { reach: 170 });
    this.cables(EDGE + 0.95, [[-0.5, 8.7], [0.05, 8.9], [0.55, 8.6], [0.1, 7.6]]);

    NEEDS.sheher.people.forEach((who, n) => {
      const spot = (i: number) => ({ at: i * 37.5 + n * 9.4 + scatter(i * 3 + n) * 8, side: (i + n) % 2 ? 1 : -1, out: EDGE + 1.6 + scatter(i + n * 17) * 2.3, size: 0.95 + scatter(i + n) * 0.09 });
      this.crowd(
        who,
        Array.from({ length: 8 }, (_, i) => {
          const { at, side, out, size } = spot(i);
          return stroll(who, at, side * out, 0.2, scatter(i * 7 + n) < 0.5 ? 1 : -1, size);
        }),
        // Outside the shops, watching the road.
        Array.from({ length: 4 }, (_, i) => {
          const { side, out, size } = spot(i + 20);
          return { at: i * 75 + n * 17 + 8, x: side * (out + 0.7), y: 0.2, yaw: (-side * Math.PI) / 2 + (scatter(i + n * 5) - 0.5) * 1.6, size };
        }),
      );
    });
    this.flyover([134, 280], night ? 0x8d8f98 : 0xc3bbb0);
    this.flags(8.4, EDGE + 4.4, 58, 5, night ? null : ["#e08a1e", "#d9551e", "#efc02c", "#c22f4a", "#f3e7cf"], 0.42);
    this.stand("cart", Array.from({ length: 4 }, (_, i) => ({ at: i * 75 + 22, x: (i % 2 ? 1 : -1) * (EDGE + 2.6), y: 0.2, yaw: (i % 2 ? -1 : 1) * (Math.PI / 2) })), { reach: 150 });
    this.stand("vespa", Array.from({ length: 5 }, (_, i) => ({ at: i * 60 + 40, x: (i % 2 ? -1 : 1) * (EDGE + 1.2), y: 0.2, yaw: (i % 2 ? 1 : -1) * 0.9 })), { reach: 110 });
    this.stand("vespawhite", Array.from({ length: 5 }, (_, i) => ({ at: i * 60 + 42, x: (i % 2 ? -1 : 1) * (EDGE + 1.3), y: 0.2, yaw: (i % 2 ? 1 : -1) * 0.8 })), { reach: 110 });
  }

  /** Tall lamps along one side, the glow round each, and the light they throw on the wet road. */
  private streetLamps() {
    const spots = [1, -1].flatMap((side) => Array.from({ length: 10 }, (_, i) => ({ at: i * 30 + 14, x: side * (EDGE + 0.8), yaw: side > 0 ? 0 : Math.PI })));
    const arm = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 6.2, 0), new THREE.Vector3(-0.4, 7.4, 0), new THREE.Vector3(-2.3, 7.9, 0)]),
      24, 0.07, 8,
    );
    this.add([{ geometry: this.own(arm), material: this.steel(0x55575c) }], spots, { reach: 190 });
    const head = this.own(new THREE.BoxGeometry(0.8, 0.09, 0.3).translate(-2.5, 7.83, 0));
    this.add([{ geometry: head, material: this.own(onRoad(new THREE.MeshBasicMaterial({ color: 0xffd9a0 }))) }], spots);

    const glow = (inner: string, size: number) => this.own(canvasTexture(size, size, (ctx) => {
      const r = size / 2;
      const g = ctx.createRadialGradient(r, r, 0, r, r, r);
      g.addColorStop(0, inner);
      g.addColorStop(0.25, "rgba(255,170,80,.22)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }));
    const add = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false } as const;
    const halo = this.own(new THREE.PlaneGeometry(1, 1));
    this.add(
      [{ geometry: halo, material: this.own(onRoad(new THREE.MeshBasicMaterial({ map: glow("rgba(255,230,180,.9)", 128), ...add }), { shape: "card" })) }],
      spots.map(({ at, x }) => ({ at, x: x - Math.sign(x) * 2.5, y: 7.8, size: 3.6 })), { receive: false },
    );
    const pool = this.own(new THREE.PlaneGeometry(1, 1, 4, 8).rotateX(-Math.PI / 2));
    this.add(
      [{ geometry: pool, material: this.own(onRoad(new THREE.MeshBasicMaterial({ map: glow("rgba(255,190,120,.4)", 128), ...add }), { shape: "ground" })) }],
      spots.map(({ at, x }) => ({ at, x: x - Math.sign(x) * 2.6, y: 0.03, size: [9, 1, 17] as [number, number, number] })), { receive: false },
    );
  }

  // Pahadi Rasta: rock wall on the left, a drop into the valley on the right ---

  private mountains() {
    this.road({ shade: 1.25, wear: 0.9 });
    this.ground("grass_path_2", [[-EDGE + 0.15, 0.02], [-EDGE - 0.6, 0.05], [-EDGE - 6, 0.5]], 4, { tint: 0xd8d4c4 });
    this.ground("grass_path_2", [[EDGE - 0.15, 0.02], [EDGE + 0.6, 0.05], [EDGE + 2.6, -0.05]], 4, { tint: 0xd8d4c4 });
    this.ground("aerial_grass_rock", [[EDGE + 2.5, -0.05], [EDGE + 4.5, -2.4], [EDGE + 13, -10], [EDGE + 40, -34], [EDGE + 90, -58], [EDGE + 230, -66]], 12, {
      columns: 4, rough: (x, z) => lumps(1.1, 3)(x, z) * THREE.MathUtils.clamp((x - EDGE - 3) / 7, 0, 1), tint: 0xb9c49c, relief: 1.3, patchy: 0.8,
    });
    // Hillside above and behind the rock face.
    this.ground("aerial_grass_rock", [[-EDGE - 9, 7.4], [-EDGE - 16, 10.5], [-EDGE - 34, 28], [-EDGE - 80, 60]], 12, {
      columns: 3, rough: lumps(1.3, 1), tint: 0xb9c49c, relief: 1.3, patchy: 0.8,
    });

    // A single long face, bent along the road so there are no gaps.
    const face: Look = { shape: "ground" };
    this.stand("cliff", Array.from({ length: 8 }, (_, i) => ({
      at: i * 37.5 + 10, x: -(EDGE + 7.6 + scatter(i) * 0.8), y: -0.6, yaw: Math.PI / 2, size: [1, 0.92 + scatter(i + 4) * 0.3, 1.05] as [number, number, number],
    })), { reach: 260 }, face);
    this.stand("boulder", Array.from({ length: 26 }, (_, i) => ({
      at: i * 11.5, x: -(EDGE + 1.3 + scatter(i) * 2.6), y: 0, yaw: scatter(i + 3) * 6, size: 0.35 + scatter(i + 6) * 0.8,
    })), { reach: 170 });
    this.stand("barrier", Array.from({ length: 150 }, (_, i) => ({ at: i * 2, x: EDGE + 1.15, yaw: Math.PI / 2 })), { reach: 120 });

    const slope = (x: number) => (x < 4.5 ? -((x - 2.5) / 2) * 2.4 : x < 13 ? -2.4 - ((x - 4.5) / 8.5) * 7.6 : -10 - ((x - 13) / 27) * 24);
    (["fir0", "fir1", "fir2"] as const).forEach((tree, n) => {
      this.plant(tree, [
        ...Array.from({ length: 26 }, (_, i) => {
          const out = 5 + scatter(i + n * 40) ** 1.4 * 34;
          return { at: scatter(i * 3 + n * 11) * LOOP, x: EDGE + out, y: slope(out) - 0.4, size: 1 + scatter(i + n * 7) * 0.7 };
        }),
        ...Array.from({ length: 16 }, (_, i) => {
          const out = 10 + scatter(i + n * 23) * 26;
          return { at: scatter(i * 5 + n * 17) * LOOP, x: -(EDGE + out), y: 7.4 + (out < 16 ? (out - 9) * 0.44 : 3.1 + (out - 16) * 0.97) - 0.5, size: 0.9 + scatter(i + n * 3) * 0.7 };
        }),
      ]);
    });
    this.plant("shrub0", Array.from({ length: 34 }, (_, i) => ({ at: i * 8.8, x: i % 2 ? -(EDGE + 2 + scatter(i) * 3) : EDGE + 1.9 + scatter(i) * 0.6, size: 0.6 + scatter(i + 2) * 0.6 })), {}, false);
    this.plant("grass1", Array.from({ length: 80 }, (_, i) => ({ at: i * 3.75, x: (i % 2 ? -1 : 1) * (EDGE + 0.4 + scatter(i) * 1.2), size: 0.6 + scatter(i + 2) * 0.7 })), {}, false);
    this.signs(Array.from({ length: 3 }, (_, i) => ({ at: i * 100 + 55, x: EDGE + 2, y: 2, yaw: -0.25 })), 3.4, 0.75, true);
    this.crowd("kurta", [stroll("kurta", 120, -(EDGE + 1.5), 0.05, 1), stroll("kurta", 262, -(EDGE + 1.2), 0.05, -1)], [{ at: 70, x: -(EDGE + 1.4), y: 0.05, yaw: 1.4 }]);
    this.crowd("shirt", [stroll("shirt", 30, -(EDGE + 1.3), 0.05, -1), stroll("shirt", 200, -(EDGE + 1.6), 0.05, 1)], [{ at: 212, x: -(EDGE + 1.5), y: 0.05, yaw: 1.2 }]);
    this.waterfalls([{ at: 92, x: -(EDGE + 5.4), y: 0, yaw: Math.PI / 2, size: [1, 0.8, 1] }, { at: 268, x: -(EDGE + 5.4), y: 0, yaw: Math.PI / 2, size: [1.3, 0.84, 1] }], 13, 6.5);
    this.gallery([177], 34, 0xb9ab98);
    this.cloudsBelow(0xcfdae4, Array.from({ length: 46 }, (_, i) => {
      const out = 20 + scatter(i + 2) * 74;
      const size = 24 + scatter(i + 5) * 34;
      return { at: i * 6.5, x: EDGE + out, y: -11 - out * 0.24 - scatter(i + 8) * 6, size: [size, size * 0.42, 1] as [number, number, number], pace: 0.6 + scatter(i) };
    }));
    this.prayerFlags();
  }

  // Barf: snowfields, firs and cottages ----------------------------------------

  private snow() {
    const snow = this.kit.picture("tex/snow_02_diff").image as CanvasImageSource;
    this.road({
      shade: 1.35, line: "#d8dde2", wear: 1.4,
      over: (ctx, W, H) => {
        // Grey slush where tyres run, packed snow everywhere else.
        ctx.fillStyle = "rgba(140,146,155,.6)";
        ctx.fillRect(0, 0, W, H);
        const sheet = document.createElement("canvas");
        sheet.width = W;
        sheet.height = H;
        const c = sheet.getContext("2d");
        if (!c) return;
        for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) c.drawImage(snow, (x * W) / 3, (y * H) / 5, W / 3, H / 5);
        c.globalCompositeOperation = "destination-out";
        for (const lane of [-1, 0, 1]) {
          for (const side of [-0.78, 0.78]) {
            const middle = W / 2 + ((lane * SLOT_WIDTH * 2 + side) / (EDGE * 2)) * W;
            for (let i = 0; i < 1500; i++) {
              const r = 5 + scatter(i + lane * 31 + side) ** 2 * 30;
              const x = middle + (scatter(i + 0.4 + side * 3 + lane) - 0.5) * 74;
              const y = (i / 1500) * H;
              const g = c.createRadialGradient(x, y, 0, x, y, r);
              g.addColorStop(0, "rgba(0,0,0,.3)");
              g.addColorStop(1, "rgba(0,0,0,0)");
              c.fillStyle = g;
              c.fillRect(x - r, y - r, r * 2, r * 2);
            }
          }
        }
        ctx.globalAlpha = 0.93;
        ctx.drawImage(sheet, 0, 0);
        ctx.globalAlpha = 1;
      },
    });
    for (const side of [-1, 1] as const) {
      this.ground("snow_02", [[side * (EDGE - 0.35), 0], [side * (EDGE + 0.4), 0.3], [side * (EDGE + 1.3), 0.52], [side * (EDGE + 2.6), 0.36], [side * (EDGE + 9), 0.4], [side * (EDGE + 130), 1.5]], 5, {
        columns: 5, rows: 40, rough: (x, z) => lumps(0.3, side)(x, z) * THREE.MathUtils.clamp((Math.abs(x) - EDGE) / 1.2, 0, 1), relief: 0.9, patchy: 0.16, shine: 0.7,
      });
    }
    (["fir0", "fir1", "fir2"] as const).forEach((tree, n) => {
      this.plant(tree, Array.from({ length: 46 }, (_, i) => {
        const side = i % 2 ? 1 : -1;
        return { at: scatter(i * 3 + n * 29) * LOOP, x: side * (EDGE + 3.4 + scatter(i + n * 13) ** 1.6 * 42), y: 0.25, size: 0.8 + scatter(i + n * 5) * 0.75 };
      }), { snow: 0.38 });
    });
    const yaw = (side: number) => (side < 0 ? Math.PI / 2 : -Math.PI / 2);
    const homes = (n: number, every: number, shift: number, out: number): Spot[] =>
      Array.from({ length: n }, (_, i) => {
        const side = i % 2 ? 1 : -1;
        return { at: i * every + shift, x: side * (EDGE + out), y: 0.2, yaw: yaw(side) };
      });
    this.stand("b_cabin", homes(6, 50, 20, 5.6), {}, { snow: 0.95 });
    this.stand("b_house", homes(4, 75, 52, 7), {}, { snow: 0.95 });
    this.signs(homes(6, 50, 20, 5.2).map((s) => ({ ...s, y: 3.05 })), 3, 0.6);
    this.stand("boulder", Array.from({ length: 16 }, (_, i) => ({ at: i * 19, x: (i % 2 ? 1 : -1) * (EDGE + 2.4 + scatter(i) * 5), y: 0.1, yaw: i, size: 0.6 + scatter(i + 4) })), { reach: 170 }, { snow: 1 });
    this.stand("pole", Array.from({ length: 10 }, (_, i) => ({ at: i * 30 + 14, x: EDGE + 2.2, y: 0.1, yaw: Math.PI / 2 })), { reach: 170 }, { snow: 1 });
    this.cables(EDGE + 2.2, [[-0.5, 8.7], [0.05, 8.9], [0.55, 8.6]]);
    this.crowd("cardigan", [0, 1, 2].map((i) => stroll("cardigan", i * 100 + 40, (i % 2 ? 1 : -1) * (EDGE + 1.9), 0.42, i % 2 ? 1 : -1)), [{ at: 24, x: -(EDGE + 3.4), y: 0.36, yaw: 1.4 }, { at: 174, x: EDGE + 3.4, y: 0.36, yaw: -1.4 }]);
    this.crowd("shirt", [0, 1].map((i) => stroll("shirt", i * 150 + 95, (i % 2 ? -1 : 1) * (EDGE + 2), 0.42, i % 2 ? -1 : 1)), []);
    this.blowing(0xf3f7ff, 0.6);
    this.gallery([228], 26, 0xdfe6ee, { shut: false, snow: 0.95 });
    this.prayerFlags();
  }

  // Registan: dunes, mud houses and an old fort ----------------------------------

  private desert() {
    const sand = this.kit.picture("tex/gravelly_sand_diff").image as CanvasImageSource;
    this.road({
      shade: 1.35, wear: 1,
      over: (ctx, W, H) => {
        // Sand creeping over the edges, thicker in some places.
        const sheet = document.createElement("canvas");
        sheet.width = W;
        sheet.height = H;
        const c = sheet.getContext("2d");
        if (!c) return;
        for (let i = 0; i < 900; i++) {
          const y = (i / 900) * H;
          const wave = 0.5 + 0.5 * Math.sin((y / H) * Math.PI * 6);
          for (const side of [0, 1]) {
            const reach = 40 + wave * 130 * scatter(i + side * 0.5) + scatter(i) * 40;
            const g = c.createLinearGradient(side ? W : 0, 0, side ? W - reach : reach, 0);
            g.addColorStop(0, "rgba(0,0,0,.95)");
            g.addColorStop(1, "rgba(0,0,0,0)");
            c.fillStyle = g;
            c.fillRect(side ? W - reach : 0, y, reach, 5);
          }
        }
        c.globalCompositeOperation = "source-in";
        for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) c.drawImage(sand, (x * W) / 3, (y * H) / 5, W / 3, H / 5);
        ctx.drawImage(sheet, 0, 0);
        ctx.fillStyle = "rgba(196,150,98,.12)";
        ctx.fillRect(0, 0, W, H);
      },
    });
    for (const side of [-1, 1] as const) {
      this.ground("gravelly_sand", [[side * (EDGE - 0.2), 0.005], [side * (EDGE + 1), 0.05], [side * (EDGE + 9), 0.1]], 4, { tint: 0xf6e0a8, columns: 2 });
      this.ground("aerial_sand", [[side * (EDGE + 8.5), 0.08], [side * (EDGE + 20), 1], [side * (EDGE + 45), 3.4], [side * (EDGE + 150), 7]], 10, {
        columns: 8, rows: 30, rough: (x, z) => lumps(4.6, side * 2)(x * 0.45, z) * THREE.MathUtils.clamp((Math.abs(x) - EDGE - 10) / 26, 0, 1), tint: 0xf5d394, relief: 1.2,
      });
      this.terraceSparse(side);
    }
    this.gateway([196], 0xe0a566, 0xc9743f);
    this.plant("scrub0", Array.from({ length: 14 }, (_, i) => ({ at: i * 21 + 4, x: (i % 2 ? 1 : -1) * (EDGE + 3.4 + scatter(i) * 9), size: 0.7 + scatter(i + 2) * 0.6 })));
    this.plant("scrub1", Array.from({ length: 14 }, (_, i) => ({ at: i * 21 + 13, x: (i % 2 ? -1 : 1) * (EDGE + 3 + scatter(i + 7) * 12), size: 0.6 + scatter(i + 9) * 0.6 })));
    this.plant("rooibos0", Array.from({ length: 44 }, (_, i) => ({ at: i * 6.8, x: (i % 2 ? -1 : 1) * (EDGE + 0.9 + scatter(i + 3) * 8), size: 0.6 + scatter(i + 5) * 0.8 })), {}, false);
    this.stand("boulder", Array.from({ length: 24 }, (_, i) => ({ at: i * 12.5 + 3, x: (i % 2 ? 1 : -1) * (EDGE + 1.6 + scatter(i + 4) * 9), yaw: i * 2, size: 0.3 + scatter(i + 8) * 1.1 })), { reach: 180 });
    this.stand("crag", [{ at: 105, x: -(EDGE + 20), y: -0.4, yaw: 1.4, size: 1.1 }, { at: 255, x: EDGE + 24, y: -0.4, yaw: -1.7, size: 1.3 }]);
    this.crowd("kurta", [0, 1, 2].map((i) => stroll("kurta", i * 100 + 34, (i % 2 ? 1 : -1) * (EDGE + 1.9), 0.06, i % 2 ? 1 : -1)), [0, 1].map((i) => ({ at: i * 150 + 74, x: (i % 2 ? 1 : -1) * (EDGE + 2.4), y: 0.06, yaw: (i % 2 ? -1 : 1) * 1.3 })));
    this.crowd("tunic", [0, 1, 2].map((i) => stroll("tunic", i * 100 + 80, (i % 2 ? -1 : 1) * (EDGE + 2.1), 0.06, i % 2 ? -1 : 1)), []);
    this.blowing(0xe8bd84, 0.75);
    this.stand("pole", Array.from({ length: 10 }, (_, i) => ({ at: i * 30 + 14, x: EDGE + 2.6, yaw: Math.PI / 2 })), { reach: 170 });
    this.cables(EDGE + 2.6, [[-0.5, 8.7], [0.05, 8.9], [0.55, 8.6]]);
  }

  /** Mud houses, huts and one side of a fort, with plenty of sand between them. */
  private terraceSparse(side: -1 | 1) {
    const yaw = (side < 0 ? Math.PI : -Math.PI) / 2;
    const near = (at: number, out: number): Spot => ({ at: at + (side > 0 ? 26 : 0), x: side * (EDGE + out), yaw });
    this.stand("b_desert", [near(20, 6.5), near(170, 7.5)]);
    this.stand("b_desert2", [near(62, 6), near(228, 6.5)], {}, { tint: [1.5, 1.08, 1.25] });
    this.stand("b_hut2", [near(98, 5), near(112, 8), near(262, 5.5)]);
    // Bits of the scan that were left hanging in the air.
    for (const { geometry } of this.kit.model("b_fort").parts) dropScraps(geometry, 6, 6);
    if (side < 0) this.stand("b_fort", [{ at: 140, x: -(EDGE + 62), y: 1.5, yaw: Math.PI / 2 }], { shadow: false });
    this.signs([near(62, 5.7), near(228, 6.2)].map((s) => ({ ...s, y: 3.1 })), 3.6, 0.7);
  }

  // Samundar: shacks on the left, sand and sea on the right -----------------------

  private beach() {
    this.road({ shade: 1.25, wear: 0.7 });
    this.kerb(-1, "#1f1e22", "#e4dfd2");
    this.kerb(1, "#1f1e22", "#e4dfd2");
    this.ground("concrete_pavers_03", [[-(EDGE + 0.3), 0.19], [-(EDGE + 3), 0.2]], 3, { tint: 0xd8d0c4 });
    this.ground("coast_sand_01", [[-(EDGE + 2.9), 0.2], [-(EDGE + 14), 0.4], [-(EDGE + 90), 2]], 5, { tint: 0xf4e4c4, columns: 3, rough: lumps(0.14, 2) });
    this.ground("coast_sand_01", [[EDGE + 0.3, 0.19], [EDGE + 6, 0.12], [EDGE + 15, -0.55]], 5, { tint: 0xf8e8cc, columns: 6, rough: (x, z) => lumps(0.2, 1)(x, z) * THREE.MathUtils.smoothstep(x, EDGE + 0.3, EDGE + 2) });
    this.ground("damp_beach_sand", [[EDGE + 14.6, -0.6], [EDGE + 24, -1.15], [EDGE + 40, -2]], 6, { tint: 0xe6d3b4, columns: 2, shine: 0.32 });
    this.sea();

    this.terrace(["b_shanty", "b_hut2", "b_house", "b_hut", "b_old", "b_shanty", "b_hut2"], -1, 4.4, 4.5);
    this.plant("palm", [
      ...Array.from({ length: 13 }, (_, i) => ({ at: i * 23 + scatter(i) * 8, x: EDGE + 1.6 + scatter(i + 4) * 6, y: 0.1, size: 0.85 + scatter(i + 8) * 0.4 })),
      ...Array.from({ length: 11 }, (_, i) => ({ at: i * 27 + 9 + scatter(i + 2) * 8, x: -(EDGE + 2.2 + scatter(i + 6) * 2), y: 0.2, size: 0.85 + scatter(i + 3) * 0.4 })),
      ...Array.from({ length: 12 }, (_, i) => ({ at: i * 25, x: -(EDGE + 17 + scatter(i + 9) * 22), y: 0.4, size: 1 + scatter(i + 5) * 0.4 })),
    ]);
    this.plant("shrub2", Array.from({ length: 24 }, (_, i) => ({ at: i * 12.5, x: i % 2 ? EDGE + 0.9 + scatter(i) * 2 : -(EDGE + 3.6 + scatter(i)), y: 0.15, size: 0.6 + scatter(i + 2) * 0.6 })), {}, false);
    this.stand("cart", Array.from({ length: 4 }, (_, i) => ({ at: i * 75 + 40, x: EDGE + 2.4, y: 0.15, yaw: -Math.PI / 2 })), { reach: 150 });
    this.stand("vespa", Array.from({ length: 5 }, (_, i) => ({ at: i * 60 + 15, x: -(EDGE + 1.3), y: 0.2, yaw: 0.9 })), { reach: 110 });
    NEEDS.samundar.people.forEach((who, n) => {
      this.crowd(
        who,
        Array.from({ length: 6 }, (_, i) => stroll(who, i * 50 + n * 17, i % 2 ? EDGE + 3 + scatter(i + n) * 9 : -(EDGE + 1.4 + scatter(i + n) * 1.2), i % 2 ? 0.02 : 0.2, scatter(i * 5 + n) < 0.5 ? 1 : -1)),
        // Down by the water, looking out to sea.
        Array.from({ length: 4 }, (_, i) => ({ at: i * 75 + n * 26, x: EDGE + 9 + scatter(i * 3 + n) * 5, y: -0.25, yaw: Math.PI / 2 + (scatter(i + n * 4) - 0.5) })),
      );
    });
  }

  private sea() {
    // Ripples, as a relief map that repeats on both sides.
    const size = 256;
    const relief = canvasTexture(size, size, (ctx) => {
      const image = ctx.createImageData(size, size);
      const a = (Math.PI * 2) / size;
      const waves = Array.from({ length: 22 }, (_, i) => {
        const kx = Math.round((scatter(i) - 0.5) * 18);
        const ky = Math.round((scatter(i + 30) - 0.5) * 18) || 3;
        return [kx, ky, scatter(i + 60) * 6.28, 0.55 / Math.hypot(kx, ky)];
      });
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          let dx = 0;
          let dy = 0;
          for (const [kx, ky, p, h] of waves) {
            const c = Math.cos((kx * x + ky * y) * a + p) * h;
            dx += kx * c;
            dy += ky * c;
          }
          image.data.set([128 - dx * 26, 128 + dy * 26, 235, 255], (y * size + x) * 4);
        }
      }
      ctx.putImageData(image, 0, 0);
    });
    relief.colorSpace = THREE.NoColorSpace;
    relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
    const water = this.own(onRoad(new THREE.MeshStandardMaterial({
      color: 0x0c3d4c, roughness: 0.16, metalness: 0.05, normalMap: this.own(relief), normalScale: new THREE.Vector2(0.5, 0.5), transparent: true, opacity: 0.93,
    }), { shape: "ground", shore: EDGE + 17 }));
    const surface = this.own(land([[EDGE + 17, 0], [EDGE + 40, 0], [EDGE + 90, 0], [EDGE + 280, 0]], 6, { columns: 12, rows: 24 }));
    const sea = this.add([{ geometry: surface, material: water }], pieces(), { reach: 320 });

    const foam = this.own(canvasTexture(256, 1024, (ctx) => {
      for (let i = 0; i < 5200; i++) {
        const y = scatter(i) * 1024;
        const front = 34 + Math.sin((y / 1024) * Math.PI * 4) * 16 + Math.sin((y / 1024) * Math.PI * 14) * 7;
        const back = scatter(i + 0.3) ** 2.2 * 210;
        ctx.fillStyle = `rgba(250,252,250,${0.75 * (1 - back / 220) * scatter(i + 0.6)})`;
        const r = 1 + scatter(i + 0.9) * 5;
        ctx.beginPath();
        ctx.ellipse(front + back, y, r * 1.2, r * 2.2, 0, 0, 7);
        ctx.fill();
      }
    }));
    foam.wrapT = THREE.RepeatWrapping;
    const lace = this.own(onRoad(new THREE.MeshStandardMaterial({ map: foam, transparent: true, roughness: 0.8, depthWrite: false }), { shape: "ground" }));
    const edge = this.own(land([[EDGE + 16, 0], [EDGE + 24, 0]], 20, { across: true, columns: 3 }));
    const surf = this.add([{ geometry: edge, material: lace }], pieces(), { reach: 320 });
    this.moving.push(() => {
      const t = clock.value;
      const wash = Math.sin(t * 0.55) * 0.5 + 0.5;
      relief.offset.set(t * 0.012, t * 0.02);
      sea.root.position.y = -0.86 + wash * 0.1;
      surf.root.position.x = -wash * 1.6;
      surf.root.position.y = -0.8 + wash * 0.12;
    });
  }
}
