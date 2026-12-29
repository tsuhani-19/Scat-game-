import { useCallback, useEffect, useMemo, useState } from "react";
import { load, save } from "@/components/storage";
import { isFrom, putRow, readBoard, rowId, type Row } from "@/game/coins";
import { cleanName, type Rider } from "@/game/race";
import { SKATERS, skaterById, type SkaterId } from "@/game/skaters";

const NAMES_KEY = "horn-ok-skate:names";
/** There was one name for all four skaters at first. */
const OLD_NAME_KEY = "horn-ok-skate:name";
const SKATER_KEY = "horn-ok-skate:skater";
const DEVICE_KEY = "horn-ok-skate:device";
const BOARD_KEY = "horn-ok-skate:coins";

export type Names = Readonly<Record<SkaterId, string>>;

const tidy = (names: Partial<Record<SkaterId, unknown>>): Names =>
  Object.fromEntries(SKATERS.map(({ id }) => [id, cleanName(typeof names[id] === "string" ? names[id] : "")])) as unknown as Names;

function loadNames(): Names {
  const old = load(OLD_NAME_KEY);
  try {
    const saved: unknown = JSON.parse(load(NAMES_KEY) ?? "null");
    if (typeof saved === "object" && saved) return tidy(saved);
  } catch {}
  return tidy(old ? { [skaterById(load(SKATER_KEY)).id]: old } : {});
}

function loadDevice() {
  const saved = load(DEVICE_KEY);
  if (saved && /^[a-z0-9]{8}$/.test(saved)) return saved;
  const made = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("");
  save(DEVICE_KEY, made);
  return made;
}

/** What this device calls its skaters, and the coin leaderboard. */
export function usePlayer() {
  const [device] = useState(loadDevice);
  /** As typed, and as everyone else sees it once the typing stops. */
  const [typed, setTyped] = useState(loadNames);
  const [settled, setSettled] = useState(typed);
  const [stored, setStored] = useState(() => readBoard(load(BOARD_KEY)));

  useEffect(() => {
    const timer = setTimeout(() => {
      const names = tidy(typed);
      setSettled(names);
      save(NAMES_KEY, JSON.stringify(names));
    }, 500);
    return () => clearTimeout(timer);
  }, [typed]);

  const rename = useCallback((skater: SkaterId, name: string) => setTyped((was) => ({ ...was, [skater]: name })), []);

  // Another tab may have added to it, so it is read again each time.
  const put = useCallback((rows: Row[]) => {
    const before = load(BOARD_KEY);
    const next = rows.reduce(putRow, readBoard(before));
    const text = JSON.stringify(next);
    if (text === before) return;
    save(BOARD_KEY, text);
    setStored(next);
  }, []);

  /** Adds a run by one of this device's skaters. */
  const record = useCallback((skater: SkaterId, coins: number) => {
    put([{ id: rowId(device, skater), name: skaterById(skater).name, skater, coins }]);
  }, [device, put]);

  /** Adds the friends in a room. */
  const meet = useCallback((riders: Iterable<Rider>) => {
    const rows = [...riders].map((r) => ({ id: r.player, name: r.name, skater: r.skater, coins: r.coins }));
    put(rows.filter((r) => r.id && !isFrom(r, device)));
  }, [device, put]);

  /** This device's rows go by whatever its skaters are called now. */
  const board = useMemo(
    () => stored.map((r) => (isFrom(r, device) ? { ...r, name: settled[r.skater] || skaterById(r.skater).name, mine: true } : { ...r, mine: false })),
    [stored, device, settled],
  );
  return { device, typed, names: settled, rename, board, record, meet };
}

export type Board = ReturnType<typeof usePlayer>["board"];
