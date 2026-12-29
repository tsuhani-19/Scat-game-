import * as THREE from "three";

/** One separate piece of a shape: its corners, and the box round it. */
export interface Piece {
  points: number[];
  box: THREE.Box3;
}

/** Finds the separate pieces of a shape. Corners in the same place count as joined, even across a seam. */
export function piecesOf(geometry: THREE.BufferGeometry): Piece[] {
  const position = geometry.getAttribute("position");
  const parent = Int32Array.from({ length: position.count }, (_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const seen = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 500)} ${Math.round(position.getY(i) * 500)} ${Math.round(position.getZ(i) * 500)}`;
    const twin = seen.get(key);
    if (twin === undefined) seen.set(key, i);
    else parent[find(i)] = find(twin);
  }
  const { index } = geometry;
  const corners = index ? index.count : position.count;
  const corner = (i: number) => (index ? index.getX(i) : i);
  for (let i = 0; i < corners; i += 3) {
    const a = find(corner(i));
    parent[find(corner(i + 1))] = a;
    parent[find(corner(i + 2))] = a;
  }
  const pieces = new Map<number, Piece>();
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const root = find(i);
    let piece = pieces.get(root);
    if (!piece) pieces.set(root, (piece = { points: [], box: new THREE.Box3() }));
    piece.points.push(i);
    piece.box.expandByPoint(v.fromBufferAttribute(position, i));
  }
  return [...pieces.values()];
}

/**
 * Finds a vehicle's wheels: round from the side, narrow, and standing on the
 * ground. Marks every point of them with the middle and radius it turns round.
 * Shapes face +z. Returns how many wheels there are.
 */
export function findWheels(parts: THREE.BufferGeometry[]) {
  const all = parts.flatMap((geometry) => piecesOf(geometry).map((piece) => ({ geometry, ...piece, size: piece.box.getSize(new THREE.Vector3()), middle: piece.box.getCenter(new THREE.Vector3()) })));
  const tyres = all.filter(({ box, size }) =>
    box.min.y < 0.14 && size.y > 0.3 && size.y < 1.7 && Math.abs(size.y / size.z - 1) < 0.16 && size.x < size.y * 0.75);
  const wheels: { y: number; z: number; r: number; x: number; wide: number }[] = [];
  for (const { size, middle } of tyres.sort((a, b) => b.size.y - a.size.y)) {
    // The rim and hub inside a tyre belong to it.
    if (wheels.some((w) => Math.hypot(w.y - middle.y, w.z - middle.z) < w.r * 0.4 && Math.abs(w.x - middle.x) < 0.5)) continue;
    wheels.push({ y: middle.y, z: middle.z, r: (size.y + size.z) / 4, x: middle.x, wide: size.x });
  }
  for (const geometry of parts) {
    geometry.setAttribute("axle", new THREE.BufferAttribute(new Float32Array(geometry.getAttribute("position").count * 3), 3));
  }
  for (const { geometry, points, size, middle } of all) {
    const wheel = wheels.find((w) =>
      Math.hypot(w.y - middle.y, w.z - middle.z) < w.r * 0.3 && Math.max(size.y, size.z) < w.r * 2.1 && Math.abs(w.x - middle.x) < w.wide / 2 + 0.2);
    if (!wheel) continue;
    const axle = geometry.getAttribute("axle") as THREE.BufferAttribute;
    for (const i of points) axle.setXYZ(i, wheel.y, wheel.z, wheel.r);
  }
  return wheels.length;
}

/** Takes away scraps that hang in the air, left over from a scan. `size` is the largest that counts as a scrap. */
export function dropScraps(geometry: THREE.BufferGeometry, above: number, size: number) {
  const { index } = geometry;
  if (!index) return geometry;
  const gone = new Set(piecesOf(geometry).filter(({ box }) => box.min.y > above && box.getSize(new THREE.Vector3()).length() < size).flatMap(({ points }) => points));
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) if (!gone.has(index.getX(i))) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  geometry.setIndex(kept);
  return geometry;
}
