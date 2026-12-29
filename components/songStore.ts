import type { Clip } from "@/game/flight";

/** A song as it is kept: the part that plays, and the file, so another part can be chosen later. */
export interface SavedSong {
  name: string;
  file: Blob;
  from: number;
  seconds: number;
  clip: Clip;
}

const KEY = "flight";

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

export const loadSong = () => withStore<SavedSong | undefined>("readonly", (store) => store.get(KEY));
export const saveSong = (song: SavedSong) => withStore("readwrite", (store) => store.put(song, KEY));
export const forgetSong = () => withStore("readwrite", (store) => store.delete(KEY));
