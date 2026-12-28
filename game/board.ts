import * as THREE from "three";
import { loadModel } from "./assets.ts";

/** Height of the top of the deck, in metres. */
export const DECK = 0.105;

/** A longboard pointing along -z, standing on y = 0. The first child tilts on the trucks. */
export async function buildBoard() {
  const { parts, box } = await loadModel("longboard");
  const board = new THREE.Group();
  const top = new THREE.Group();
  board.add(top);
  for (const { geometry, material } of parts) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(DECK / box.max.y);
    mesh.castShadow = mesh.receiveShadow = true;
    top.add(mesh);
  }
  return board;
}
