import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Game } from "@/game/engine";
import type { GameMap, MapId } from "@/game/maps";
import { COUNTDOWN, LAST_CALL, RACE_LENGTH, canRace, codeFrom, makeCode, type Rider, type Start } from "@/game/race";
import { RaceRoom, type RoomView } from "@/game/room";
import { skaterById, type Person } from "@/game/skaters";

/** Remembers which rooms this tab made, so a reload does not hand the room to someone else. */
const HOST_KEY = "horn-ok-skate:hosting";

interface Options {
  gameRef: RefObject<Game | null>;
  /** The game has loaded and a link can be followed. */
  awake: boolean;
  map: GameMap;
  person: Person;
  /** What this player's skater is called. */
  name: string;
  /** Their row on the coin leaderboard, and what it says. */
  player: string;
  coins: number;
  /** Hears about everyone in the room. */
  meet: (riders: Iterable<Rider>) => void;
  /** The chosen road can be skated. */
  loaded: boolean;
  /** Shows the road the host has picked. */
  follow: (road: MapId) => void;
  /** Moves to the room's screen, the race, or back to the start. */
  show: (screen: "room" | "playing" | "start") => void;
}

/** Joins this player's game to a room of friends. */
export function useRaceRoom({ gameRef, awake, map, person, name, player, coins, meet, loaded, follow, show }: Options) {
  const [view, setView] = useState<RoomView | null>(null);
  const [racing, setRacing] = useState(false);
  /** The last race this player was in, in this room. */
  const [race, setRace] = useState("");
  /** Who lined up for it. Anyone who turns up later waits for the next one. */
  const [field, setField] = useState<readonly string[]>([]);
  const room = useRef<RaceRoom | null>(null);
  const me = useRef<Pick<Rider, "name" | "skater" | "road" | "phase" | "player" | "coins">>({ name, skater: person.id, road: map.id, phase: "loading", player, coins });

  const phase = racing ? "racing" : loaded ? "ready" : "loading";
  useEffect(() => {
    me.current = { name, skater: person.id, road: map.id, phase, player, coins };
    room.current?.update(me.current);
  }, [name, person, map, phase, player, coins]);

  const begin = useCallback((start: Start, id: string) => {
    const game = gameRef.current;
    const lane = start.who.indexOf(id);
    // Anyone still loading, or already busy, sits this one out.
    if (!game || lane < 0 || me.current.phase !== "ready" || me.current.road !== start.road) return;
    if (!game.startRace({ seed: start.seed, length: RACE_LENGTH, countdown: COUNTDOWN, lane })) return;
    room.current?.update({ phase: "racing", race: start.id, time: 0, metres: 0 });
    setRace(start.id);
    setField(start.who);
    setRacing(true);
    show("playing");
  }, [gameRef, show]);

  const enter = useCallback((code: string, host: boolean) => {
    void room.current?.leave();
    let mine = "";
    const next = new RaceRoom(code, { ...me.current, host, since: Date.now(), race: "", time: 0, metres: 0 }, {
      onChange: (now) => {
        if (room.current !== next) return;
        mine = now.me;
        setView(now);
        meet(now.riders.values());
      },
      onStart: (start) => room.current === next && begin(start, mine),
      onMove: (id, move) => gameRef.current?.moveRival(id, move),
    });
    room.current = next;
    setRace("");
    setRacing(false);
    setView({ code, status: "searching", me: "", leader: null, riders: new Map(), blocked: false });
    history.replaceState(null, "", `#room=${code}`);
    show("room");
    void next.join();
  }, [begin, gameRef, meet, show]);

  const create = useCallback(() => {
    const code = makeCode();
    try {
      sessionStorage.setItem(HOST_KEY, code);
    } catch {}
    enter(code, true);
  }, [enter]);

  const leave = useCallback(() => {
    void room.current?.leave();
    room.current = null;
    history.replaceState(null, "", location.pathname + location.search);
    gameRef.current?.setRivals([]);
    gameRef.current?.showDemo();
    setView(null);
    setRace("");
    setRacing(false);
    show("start");
  }, [gameRef, show]);

  /** Follows the room in the address, if there is one. */
  useEffect(() => {
    if (!awake) return;
    const visit = () => {
      const code = codeFrom(location.hash);
      if (!code || room.current?.code === code) return;
      let host = false;
      try {
        host = sessionStorage.getItem(HOST_KEY) === code;
      } catch {}
      enter(code, host);
    };
    visit();
    window.addEventListener("hashchange", visit);
    const bye = () => void room.current?.leave();
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("hashchange", visit);
      window.removeEventListener("pagehide", bye);
    };
  }, [awake, enter]);
  useEffect(() => () => {
    void room.current?.leave();
    room.current = null;
  }, []);

  // Everyone else's rider, and the host's choice of road.
  useEffect(() => {
    if (!view) return;
    const others = [...view.riders].filter(([id]) => id !== view.me && (!racing || field.includes(id)));
    gameRef.current?.setRivals(others.map(([id, r]) => ({ id, name: r.name, person: skaterById(r.skater) })));
    if (racing) {
      if (others.some(([, r]) => r.race === race && r.time > 0)) gameRef.current?.lastCall(LAST_CALL);
      return;
    }
    const leader = view.leader && view.leader !== view.me ? view.riders.get(view.leader) : null;
    if (leader && leader.road !== map.id) follow(leader.road);
  }, [view, racing, race, field, map, follow, gameRef]);

  // Tells the others where this player is.
  const inRoom = view !== null;
  useEffect(() => {
    if (!inRoom) return;
    const timer = setInterval(() => {
      const move = gameRef.current?.report();
      if (move) room.current?.move(move);
    }, 70);
    return () => clearInterval(timer);
  }, [inRoom, gameRef]);

  const start = useCallback(() => {
    if (!view || view.leader !== view.me) return;
    const who = [...view.riders].filter(([, r]) => canRace(r, map.id)).map(([id]) => id);
    const [seed, id] = crypto.getRandomValues(new Uint32Array(2));
    if (who.length > 1) room.current?.start({ id: id.toString(36), seed, road: map.id, who });
  }, [view, map]);

  /** This player is over the line, or out of time. */
  const finish = useCallback((time: number, metres: number) => {
    room.current?.update({ phase: "ready", time, metres });
    setRacing(false);
    show("room");
  }, [show]);

  return { view, race, racing, create, leave, start, finish };
}
