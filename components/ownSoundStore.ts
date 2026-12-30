import type { Clip, Slot } from "@/game/ownSound";

/** A song or sound as it is kept: the part that plays, and the file, so another part can be chosen later. */
export interface SavedSound {
  name: string;
  file: Blob;
  from: number;
  seconds: number;
  clip: Clip;
}

const KEYS: Record<Slot, string> = { fly: "flight", turn: "turn", crash: "crash" };

function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const opening = indexedDB.open("horn-ok-skate", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("songs");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const deal = db.transaction("songs", mode);
      const asked = work(deal.objectStore("songs"));
      deal.oncomplete = () => {
        db.close();
        resolve(asked.result);
      };
      deal.onabort = deal.onerror = () => {
        db.close();
        reject(deal.error);
      };
    };
  });
}

export const loadSound = (slot: Slot) => withStore<SavedSound | undefined>("readonly", (store) => store.get(KEYS[slot]));
export const saveSound = (slot: Slot, sound: SavedSound) => withStore("readwrite", (store) => store.put(sound, KEYS[slot]));
export const forgetSound = (slot: Slot) => withStore("readwrite", (store) => store.delete(KEYS[slot]));
