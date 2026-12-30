import { useCallback, useEffect, useState, type RefObject } from "react";
import { load, save } from "@/components/storage";
import type { Game } from "@/game/engine";
import type { HouseSlot } from "@/game/soundBank";

const KEYS: Record<HouseSlot, string> = { fly: "horn-ok-skate:jump-tune", turn: "horn-ok-skate:drift-tune" };

/** Whether the game's own tunes play on jumps and drifts. */
export function useHouseSongs(gameRef: RefObject<Game | null>, awake: boolean) {
  // Only shown in a panel that opens later, so reading them now cannot upset the built page.
  const [on, setOn] = useState<Record<HouseSlot, boolean>>(() => ({ fly: load(KEYS.fly) !== "0", turn: load(KEYS.turn) !== "0" }));

  useEffect(() => {
    if (!awake) return;
    gameRef.current?.setHouseSong("fly", on.fly);
    gameRef.current?.setHouseSong("turn", on.turn);
  }, [awake, gameRef, on]);

  const toggle = useCallback((slot: HouseSlot) => {
    save(KEYS[slot], on[slot] ? "0" : "1");
    setOn({ ...on, [slot]: !on[slot] });
  }, [on]);
  const listen = useCallback((slot: HouseSlot) => gameRef.current?.trySong(slot), [gameRef]);
  const stop = useCallback(() => gameRef.current?.stopSong(), [gameRef]);

  return { on, toggle, listen, stop };
}

export type HouseSongs = ReturnType<typeof useHouseSongs>;
