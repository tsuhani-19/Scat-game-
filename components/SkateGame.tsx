"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CoinBoard } from "@/components/CoinBoard";
import { Coffee } from "@/components/Coffee";
import { FlightSongPanel } from "@/components/FlightSongPanel";
import { GoButton } from "@/components/GoButton";
import { RoadPicker } from "@/components/RoadPicker";
import { RoomAct, RoomLead } from "@/components/RoomPanel";
import { SkaterPicker } from "@/components/SkaterPicker";
import { load, save } from "@/components/storage";
import { usePlayer } from "@/components/usePlayer";
import { useFlightSong } from "@/components/useFlightSong";
import { useRaceRoom } from "@/components/useRaceRoom";
import { BASE } from "@/game/base";
import type { CrashCause, Game, Hud, RaceHud, Result } from "@/game/engine";
import { rowId } from "@/game/coins";
import { GOALS } from "@/game/goals";
import { MAPS, mapById, type GameMap, type MapId } from "@/game/maps";
import { RACE_LENGTH, ordinal } from "@/game/race";
import { RaceRoom } from "@/game/room";
import { SKATERS, skaterById, type Person } from "@/game/skaters";

/** `aside` is the menu during a race, which carries on behind it. */
type Screen = "loading" | "start" | "playing" | "paused" | "over" | "room" | "aside" | "board" | "song" | "unsupported" | "offline";

const BEST_KEY = "horn-ok-skate:best";
const MAP_KEY = "horn-ok-skate:road";
const SKATER_KEY = "horn-ok-skate:skater";
const GOAL_KEY = "horn-ok-skate:goals-done";
const MEME_KEY = "horn-ok-skate:memes";
const MUTE_KEY = "horn-ok-skate:muted";
const EMPTY_HUD: Hud = {
  score: 0,
  coins: 0,
  multiplier: 1,
  comboLeft: 0,
  magnetLeft: 0,
  helmet: false,
  fuel: 0,
  turbo: false,
  speed: 0,
  pace: 0,
  turn: null,
  stats: { distance: 0, coins: 0, squeezes: 0, tricks: 0, ramps: 0, turbos: 0, shoves: 0, turns: 0, flights: 0, topSpeed: 0 },
  race: null,
};

const HORN_TIP = "If you hear a horn, something is coming at you.";
const CRASH: Record<Exclude<CrashCause, "pothole" | "breaker">, { title: string; tip: string }> = {
  bus: { title: "A bus got you", tip: "Buses leave a gap on each side. Skate through it." },
  truck: { title: "A truck got you", tip: "Trucks fill the lane but never the gap beside it." },
  car: { title: "A car got you", tip: HORN_TIP },
  taxi: { title: "A taxi got you", tip: HORN_TIP },
  jeep: { title: "A jeep got you", tip: HORN_TIP },
  tractor: { title: "A tractor got you", tip: "Its trolley is long. Wait for it to pass before you cut across." },
  camel: { title: "A camel got you", tip: "Listen for its bell, then move to a gap." },
  auto: { title: "An auto got you", tip: "Look past the first vehicle to pick your next gap." },
  scooter: { title: "A scooter got you", tip: "Scooters ride in the gaps. Check before you squeeze in." },
};

/** Potholes and speed breakers are something else on other roads, so the map names them. */
function crashCopy(cause: CrashCause, map: GameMap) {
  if (cause === "pothole") return map.low;
  if (cause === "breaker") return map.wide;
  return CRASH[cause];
}

const number = new Intl.NumberFormat("en-IN");

// The city was the only road at first, so its best score has the plain name.
const bestKey = (id: MapId) => (id === "sheher" ? BEST_KEY : `${BEST_KEY}:${id}`);
const loadBest = (id: MapId) => Number(load(bestKey(id))) || 0;

export function SkateGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [screen, setScreen] = useState<Screen>("loading");
  /** The score display redraws itself, so the rest of the page can keep still. */
  const feed = useRef<{ latest: Hud; show: Show | null }>({ latest: EMPTY_HUD, show: null });
  const watch = useCallback((show: Show) => {
    feed.current.show = show;
    show(feed.current.latest);
    return () => {
      feed.current.show = null;
    };
  }, []);
  const [pop, setPop] = useState<Pop | null>(null);
  const [result, setResult] = useState<(Result & { record: boolean }) | null>(null);
  const [map, setMap] = useState<GameMap>(MAPS[0]);
  const [person, setPerson] = useState<Person>(SKATERS[0]);
  const [goalsDone, setGoalsDone] = useState(0);
  const [best, setBest] = useState(0);
  const [muted, setMuted] = useState(false);
  const [memes, setMemes] = useState(true);
  /** What the skater just said. */
  const [line, setLine] = useState<{ id: number; text: string } | null>(null);
  /** Share of the chosen road that has loaded, or null once it is ready. */
  const [loading, setLoading] = useState<number | null>(0);
  const [trouble, setTrouble] = useState(false);
  const { device, typed, names, rename, board, record, meet } = usePlayer();
  /** Where the leaderboard or the song screen was opened from. */
  const [from, setFrom] = useState<"start" | "paused" | "over">("start");
  const [awake, setAwake] = useState(false);
  const flight = useFlightSong(gameRef, awake);
  const raceEnd = useRef<(time: number, metres: number) => void>(() => {});
  const bank = useRef<(coins: number) => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let popId = 0;
    let lineId = 0;

    (async () => {
      const signFont = getComputedStyle(document.documentElement).getPropertyValue("--font-sign").trim() || "serif";
      // Signs are painted onto canvases, so the font has to be there first.
      const [{ Game }] = await Promise.all([
        import("@/game/engine"),
        document.fonts.load(`40px ${signFont}`).catch(() => null),
      ]);
      if (cancelled) return;

      const savedMap = mapById(load(MAP_KEY));
      const savedPerson = skaterById(load(SKATER_KEY));
      let done = Math.min(GOALS.length, Number(load(GOAL_KEY)) || 0);
      const savedMute = load(MUTE_KEY) === "1";
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const game = new Game(
        canvas,
        signFont,
        savedMap,
        {
          onHud: (next) => {
            feed.current.latest = next;
            feed.current.show?.(next);
            const goal = GOALS[done];
            if (!goal || next.stats[goal.stat] < goal.target) return;
            done++;
            save(GOAL_KEY, String(done));
            setGoalsDone(done);
            game.cheer();
            setPop({ id: ++popId, text: "Goal done!", points: 0 });
          },
          onPop: (text, points) => setPop({ id: ++popId, text, points }),
          onLine: (text) => setLine({ id: ++lineId, text }),
          onOver: (r) => {
            const previous = loadBest(r.map);
            const record = r.score > previous;
            if (record) save(bestKey(r.map), String(r.score));
            setBest(Math.max(previous, r.score));
            setResult({ ...r, record });
            bank.current(r.stats.coins);
            setPop(null);
            setScreen("over");
          },
          onLoad: (share) => {
            setLoading(share);
            setTrouble(false);
          },
          onTrouble: () => setTrouble(true),
          onRaceEnd: (time, metres, coins) => {
            setPop(null);
            bank.current(coins);
            raceEnd.current(time, metres);
          },
        },
        calm,
      );
      game.setMuted(savedMute);
      const savedMemes = load(MEME_KEY) !== "0";
      game.setMemes(savedMemes);
      gameRef.current = game;
      try {
        await game.setSkater(savedPerson);
      } catch (error) {
        console.error(error);
        if (!cancelled) setScreen("offline");
        return;
      }
      if (cancelled) return;
      if (process.env.NODE_ENV !== "production") Object.assign(window, { __game: game });
      setMap(savedMap);
      setPerson(savedPerson);
      setGoalsDone(done);
      setBest(loadBest(savedMap.id));
      setMuted(savedMute);
      setMemes(savedMemes);
      setScreen("start");
      setAwake(true);
    })().catch((error) => {
      console.error(error);
      if (!cancelled) setScreen("unsupported");
    });

    return () => {
      cancelled = true;
      gameRef.current?.dispose();
      gameRef.current = null;
    };
  }, []);

  const start = useCallback(() => {
    if (!gameRef.current?.start()) return;
    setPop(null);
    setLine(null);
    setScreen("playing");
  }, []);
  const pick = useCallback((next: GameMap) => {
    gameRef.current?.setMap(next);
    save(MAP_KEY, next.id);
    setMap(next);
    setBest(loadBest(next.id));
  }, []);
  const setMenuTop = useCallback((share: number) => gameRef.current?.setMenuTop(share), []);
  const pickSkater = useCallback((next: Person) => {
    setPerson(next);
    save(SKATER_KEY, next.id);
    gameRef.current?.setSkater(next).catch((error) => console.error(error));
  }, []);
  const chooseRoad = useCallback(() => {
    gameRef.current?.showDemo();
    setScreen("start");
  }, []);
  const pause = useCallback(() => {
    if (gameRef.current?.pause()) setScreen("paused");
  }, []);
  const resume = useCallback(() => {
    gameRef.current?.resume();
    setScreen("playing");
  }, []);

  // Racing with friends ----------------------------------------------------

  const follow = useCallback((road: MapId) => {
    const next = mapById(road);
    gameRef.current?.setMap(next);
    setMap(next);
    setBest(loadBest(next.id));
  }, []);
  const show = useCallback((next: "room" | "playing" | "start") => {
    setPop(null);
    setScreen(next);
  }, []);
  const player = rowId(device, person.id);
  const mine = board.find((r) => r.id === player);
  useEffect(() => {
    bank.current = (coins) => record(person.id, coins);
  }, [record, person]);
  const room = useRaceRoom({
    gameRef, awake, map, person, name: names[person.id] || person.name, player, coins: mine?.coins ?? 0, meet, loaded: loading === null && !trouble, follow, show,
  });
  const { racing, finish } = room;
  useEffect(() => {
    raceEnd.current = finish;
  }, [finish]);
  const metres = useCallback((id: string) => gameRef.current?.rivalMetres(id) ?? 0, []);
  const stepAside = useCallback(() => {
    gameRef.current?.hold("push", false);
    gameRef.current?.hold("brake", false);
    setScreen("aside");
  }, []);
  const stepBack = useCallback(() => setScreen("playing"), []);

  const toggleMute = useCallback(() => {
    setMuted((was) => {
      gameRef.current?.setMuted(!was);
      save(MUTE_KEY, was ? "0" : "1");
      return !was;
    });
  }, []);

  const toggleMemes = () => {
    gameRef.current?.setMemes(!memes);
    save(MEME_KEY, memes ? "0" : "1");
    setMemes(!memes);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Typing a name must not work the game.
      if (e.target instanceof HTMLInputElement && e.target.type === "text") return;
      const game = gameRef.current;
      if (e.code === "KeyM" && !e.repeat) return toggleMute();
      if ((e.code === "KeyP" || e.code === "Escape") && !e.repeat) {
        if (screen === "playing" && racing) stepAside();
        else if (screen === "aside") stepBack();
        else if (screen === "board" || screen === "song") setScreen(from);
        else if (screen === "playing") pause();
        else if (screen === "paused") resume();
        return;
      }
      if (screen === "start" && (e.code === "ArrowLeft" || e.code === "ArrowRight")) {
        // With a disc focused, the browser already moves between them.
        if (e.target instanceof HTMLInputElement) return;
        const step = e.code === "ArrowLeft" ? -1 : 1;
        pick(MAPS[(MAPS.indexOf(map) + step + MAPS.length) % MAPS.length]);
        e.preventDefault();
        return;
      }
      if (screen !== "playing" || !game) return;
      switch (e.code) {
        case "ArrowLeft":
        case "KeyA":
          if (!e.repeat) game.move(-1);
          break;
        case "ArrowRight":
        case "KeyD":
          if (!e.repeat) game.move(1);
          break;
        case "ArrowUp":
        case "KeyW":
          if (!e.repeat) {
            game.push();
            game.hold("push", true);
          }
          break;
        case "ArrowDown":
        case "KeyS":
          game.hold("brake", true);
          break;
        case "Space":
          if (!e.repeat) game.jump();
          break;
        case "ShiftLeft":
        case "ShiftRight":
          if (!e.repeat) game.turbo();
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "ArrowUp" || e.code === "KeyW") gameRef.current?.hold("push", false);
      if (e.code === "ArrowDown" || e.code === "KeyS") gameRef.current?.hold("brake", false);
    };
    const onHide = () => {
      if (document.hidden) pause();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [screen, map, pick, pause, resume, toggleMute, racing, stepAside, stepBack, from]);

  const turbo = () => gameRef.current?.turbo();

  // Swipes act as soon as they pass the threshold, and a long swipe keeps going.
  const touch = useRef<{ id: number; x: number; y: number; jumped: boolean } | null>(null);
  const swiped = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (screen !== "playing") return;
    swiped.current = false;
    touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY, jumped: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const t = touch.current;
    if (!t || t.id !== e.pointerId || screen !== "playing") return;
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy)) {
      gameRef.current?.move(dx > 0 ? 1 : -1);
      swiped.current = true;
      t.x = e.clientX;
      t.y = e.clientY;
    } else if (Math.abs(dy) > 34 && !t.jumped) {
      if (dy < 0) gameRef.current?.jump();
      else gameRef.current?.hold("brake", true);
      swiped.current = true;
      t.jumped = true;
      t.x = e.clientX;
      t.y = e.clientY;
    }
  };
  const onPointerEnd = () => {
    touch.current = null;
    gameRef.current?.hold("brake", false);
  };

  const onTap = () => {
    // A tap pushes, or does a trick in the air. The end of a swipe is not a tap.
    if (screen === "playing" && !swiped.current) gameRef.current?.tap();
  };

  const goal = GOALS[goalsDone];
  const goalLine = goal ? (
    <p className="goal">
      Goal {goalsDone + 1} of {GOALS.length}: <strong>{goal.text}</strong>
    </p>
  ) : (
    <p className="goal">All {GOALS.length} goals done.</p>
  );
  const picker = <SkaterPicker person={person} onPick={pickSkater} names={typed} onRename={rename} />;
  const visit = (next: "board" | "song", back: typeof from) => {
    setFrom(back);
    setScreen(next);
  };
  const playing = screen === "playing";
  return (
    <main className="game">
      <canvas
        ref={canvasRef}
        className="road"
        aria-label="A street seen from behind a skateboarder, with traffic coming towards them"
        role="img"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClick={onTap}
      />

      {playing && (
        <ScoreBoard watch={watch} pop={pop} muted={muted} onMute={toggleMute} onPause={racing ? stepAside : pause} onTurbo={turbo} />
      )}

      {line && (playing || screen === "over") && (
        <p key={line.id} className="line" role="status">
          {line.text}
        </p>
      )}

      {!playing && (
        <div className="tools corner">
          {screen !== "loading" && screen !== "unsupported" && screen !== "offline" && <MuteButton muted={muted} onClick={toggleMute} />}
        </div>
      )}

      {screen === "start" && (
        <Tailgate key="start" best={best} onTop={setMenuTop}>
          <div className="lead">
            <h1>Horn OK Skate</h1>
            <RoadPicker map={map} onPick={pick} />
          </div>
          <div className="act">
            {picker}
            {trouble ? (
              <>
                <p role="alert">This road didn’t download. Check your internet connection.</p>
                <GoButton onClick={() => pick(map)}>Try again</GoButton>
              </>
            ) : (
              <GoButton onClick={start} busy={loading !== null}>
                {loading === null ? "Start skating" : `Loading road, ${Math.round(loading * 100)}%`}
              </GoButton>
            )}
            <div className="others">
              {RaceRoom.possible() && (
                <button type="button" className="friends" onClick={room.create}>
                  Play with friends
                </button>
              )}
              <button type="button" className="plain" onClick={() => visit("board", "start")}>
                Coin leaderboard
              </button>
              <button type="button" className="plain" onClick={() => visit("song", "start")}>
                Flying music
              </button>
              <Coffee />
            </div>
            {goalLine}
            <Controls />
            <a className="credits" href={`${BASE}/credits.txt`} target="_blank" rel="noreferrer">
              Model and photo credits
            </a>
          </div>
        </Tailgate>
      )}

      {screen === "room" && room.view && (
        <Tailgate key="room" best={best} onTop={setMenuTop}>
          <RoomLead view={room.view} race={room.race} map={map} onRoad={pick} metres={metres} />
          <RoomAct
            view={room.view}
            race={room.race}
            picker={picker}
            loading={loading}
            onStart={room.start}
            onLeave={room.leave}
          />
        </Tailgate>
      )}

      {screen === "aside" && (
        <Tailgate key="aside" best={best} onTop={setMenuTop}>
          <div className="lead">
            <h2>Still racing</h2>
            <p>The others can’t wait, so your skater keeps going.</p>
          </div>
          <div className="act">
            <GoButton onClick={stepBack}>Keep skating</GoButton>
            <button type="button" className="plain" onClick={room.leave}>
              Leave room
            </button>
          </div>
        </Tailgate>
      )}

      {screen === "board" && (
        <Tailgate key="board" best={best} onTop={setMenuTop}>
          <CoinBoard board={board} player={player} onBack={() => setScreen(from)} />
        </Tailgate>
      )}

      {screen === "song" && (
        <Tailgate key="song" best={best} onTop={setMenuTop}>
          <FlightSongPanel flight={flight} muted={muted} onBack={() => setScreen(from)} />
        </Tailgate>
      )}

      {screen === "paused" && (
        <Tailgate key="paused" best={best} onTop={setMenuTop}>
          <div className="lead">
            <h2>Paused</h2>
            {goalLine}
            <Controls />
          </div>
          <div className="act">
            <GoButton onClick={resume}>Keep skating</GoButton>
            <div className="others">
              <button type="button" className="plain" onClick={start}>
                Start over
              </button>
              <button type="button" className="plain" onClick={chooseRoad}>
                Change road
              </button>
              <button type="button" className="plain" onClick={toggleMemes}>
                Meme sounds: {memes ? "on" : "off"}
              </button>
              <button type="button" className="plain" onClick={() => visit("song", "paused")}>
                Flying music
              </button>
            </div>
          </div>
        </Tailgate>
      )}

      {screen === "over" && result && (
        <Tailgate key="over" best={best} onTop={setMenuTop}>
          <div className="lead">
            <h2>{crashCopy(result.cause, map).title}</h2>
            <p>{crashCopy(result.cause, map).tip}</p>
            {goalLine}
          </div>
          <div className="act">
            <p className="final">
              <strong>{number.format(result.score)}</strong>
              {result.record ? ` points, your best on ${map.name}` : ` points on ${map.name}`}
            </p>
            {result.stats.coins > 0 && (
              <p className="haul">
                <span className="coin-dot" aria-hidden="true" />
                {number.format(result.stats.coins)} {result.stats.coins === 1 ? "coin" : "coins"}
                {mine && result.stats.coins === mine.coins && `, your best. ${ordinal(board.indexOf(mine) + 1)} on the leaderboard`}
              </p>
            )}
            <dl className="stats">
              <div>
                <dt>Distance</dt>
                <dd>{number.format(result.stats.distance)} m</dd>
              </div>
              <div>
                <dt>Top speed</dt>
                <dd>{result.stats.topSpeed} km/h</dd>
              </div>
              <div>
                <dt>Corners</dt>
                <dd>{result.stats.turns}</dd>
              </div>
              <div>
                <dt>Tricks</dt>
                <dd>{result.stats.tricks}</dd>
              </div>
            </dl>
            <GoButton onClick={start}>Skate again</GoButton>
            <div className="others">
              <button type="button" className="plain" onClick={chooseRoad}>
                Change road
              </button>
              <button type="button" className="plain" onClick={() => visit("board", "over")}>
                Coin leaderboard
              </button>
              <button type="button" className="plain" onClick={() => visit("song", "over")}>
                Flying music
              </button>
              <Coffee />
            </div>
          </div>
        </Tailgate>
      )}

      {screen === "offline" && (
        <Tailgate key="offline" best={0}>
          <div className="lead">
            <h1>Horn OK Skate</h1>
            <p>Your skater didn’t download. Check your internet connection, then try again.</p>
          </div>
          <div className="act">
            <GoButton onClick={() => location.reload()}>Try again</GoButton>
          </div>
        </Tailgate>
      )}

      {screen === "unsupported" && (
        <Tailgate key="unsupported" best={0}>
          <div className="lead">
            <h1>Horn OK Skate</h1>
            <p>
              This browser can’t draw 3D graphics. Turn on hardware acceleration in its settings, or open the game in
              another browser.
            </p>
          </div>
        </Tailgate>
      )}
    </main>
  );
}

interface Pop {
  id: number;
  text: string;
  points: number;
}
type Show = (hud: Hud) => void;

/** Everything shown over the road during a run. */
function ScoreBoard({ watch, pop, muted, onMute, onPause, onTurbo }: {
  /** Starts sending the score here, and returns a way to stop. */
  watch: (show: Show) => () => void;
  pop: Pop | null;
  muted: boolean;
  onMute: () => void;
  onPause: () => void;
  onTurbo: () => void;
}) {
  const [hud, setHud] = useState(EMPTY_HUD);
  useEffect(() => watch(setHud), [watch]);
  return (
    <div className="hud">
      <div className="tally">
        {hud.race ? (
          <>
            <p className="score">
              {ordinal(hud.race.place)}
              <small> of {hud.race.of}</small>
            </p>
            <p className="perk togo">
              {number.format(hud.race.left)} m to go
              <span className="meter" style={{ transform: `scaleX(${1 - hud.race.left / RACE_LENGTH})` }} />
            </p>
            {hud.race.lastCall !== null && <p className="perk last" role="status">Race ends in {hud.race.lastCall} s</p>}
          </>
        ) : (
          <p className="score" aria-label={`Score ${hud.score}`}>
            {number.format(hud.score)}
          </p>
        )}
        <p className="coins" aria-label={`${hud.coins} coins`}>
          <span className="coin-dot" aria-hidden="true" />
          {hud.coins}
        </p>
        <p className="perk speed" aria-label={`${hud.speed} kilometres an hour`}>
          {hud.speed} km/h
          <span className="meter" style={{ transform: `scaleX(${hud.pace})` }} />
        </p>
        {hud.multiplier > 1 && (
          <p className="combo" aria-label={`Points times ${hud.multiplier}`}>
            ×{hud.multiplier}
            <span className="meter" style={{ transform: `scaleX(${hud.comboLeft})` }} />
          </p>
        )}
        {hud.helmet && <p className="perk helmet">Helmet</p>}
        {hud.magnetLeft > 0 && (
          <p className="perk magnet">
            Magnet
            <span className="meter" style={{ transform: `scaleX(${hud.magnetLeft})` }} />
          </p>
        )}
      </div>
      <div className="tools">
        <MuteButton muted={muted} onClick={onMute} />
        <button type="button" className="tool" onClick={onPause} aria-label={hud.race ? "Race menu" : "Pause"}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={hud.race ? "M5 6h14v2.600H5zM5 10.700h14v2.600H5zM5 15.400h14V18H5z" : "M7 5h4v14H7zM13 5h4v14h-4z"} fill="currentColor" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        className={`turbo${hud.turbo ? " burning" : hud.fuel >= 1 ? " ready" : ""}`}
        // Reacts on touch-down, and never takes the focus away from the keys.
        onPointerDown={(e) => {
          e.preventDefault();
          onTurbo();
        }}
        aria-label={hud.turbo ? "Turbo on" : hud.fuel >= 1 ? "Use turbo" : `Turbo ${Math.floor(hud.fuel * 100)}% full`}
        tabIndex={-1}
      >
        <span className="tank" style={{ transform: `scaleY(${hud.fuel})` }} />
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M13.500 2 5 13.500h5.500L9.500 22 19 9.800h-6z" fill="currentColor" />
        </svg>
        <kbd>Shift</kbd>
      </button>
      {hud.turn && (
        <p className={`turn-sign ${hud.turn}`} role="status">
          <svg viewBox="0 0 100 60" aria-hidden="true">
            <path d="M4 6h18l22 24-22 24H4l22-24zM50 6h18l22 24-22 24H50l22-24z" fill="currentColor" />
          </svg>
          Turn {hud.turn}
        </p>
      )}
      {hud.race && <Off race={hud.race} />}
      {pop && !hud.turn && !hud.race?.countdown && (
        <p key={pop.id} className="pop" role="status">
          {pop.text}
          {pop.points > 0 && <span> +{number.format(pop.points)}</span>}
        </p>
      )}
    </div>
  );
}

/** Counts down to the start of a race. */
function Off({ race }: { race: RaceHud }) {
  if (race.countdown === 0 && race.left < RACE_LENGTH - 12) return null;
  const text = race.countdown > 0 ? race.countdown : "Go!";
  return <p key={text} className="off" role="status">{text}</p>;
}

/** Every menu is painted on the back of a truck. */
function Tailgate({
  best,
  onTop,
  children,
}: {
  best: number;
  /** Reports where the panel starts, as a share of the screen height. */
  onTop?: (share: number) => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const panel = ref.current;
    if (!panel || !onTop) return;
    const report = () => onTop(1 - panel.offsetHeight / window.innerHeight);
    const observer = new ResizeObserver(report);
    observer.observe(panel);
    window.addEventListener("resize", report);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", report);
    };
  }, [onTop]);
  return (
    <section ref={ref} className="tailgate">
      <div className="petals" aria-hidden="true" />
      <div className="panel">{children}</div>
      <div className="bumper">
        <span className="lamp" aria-hidden="true" />
        <p className="plate">{best > 0 ? `Best ${number.format(best)}` : "No best score here yet"}</p>
        <span className="lamp" aria-hidden="true" />
      </div>
    </section>
  );
}

function MuteButton({ muted, onClick }: { muted: boolean; onClick: () => void }) {
  return (
    <button type="button" className="tool" onClick={onClick} aria-label="Sound" aria-pressed={!muted}>
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M4 9.5v5h3.5L12 18.5v-13L7.500 9.5z" fill="currentColor" stroke="none" />
        {muted ? <path d="m16 9.500 5 5m0-5-5 5" /> : <path d="M15.500 9.200a4 4 0 0 1 0 5.600M18 6.500a8 8 0 0 1 0 11" />}
      </svg>
    </button>
  );
}

function Controls() {
  return (
    <>
      <ul className="controls keys">
        <li>
          <kbd>←</kbd> <kbd>→</kbd> move and turn
        </li>
        <li>
          <kbd>↑</kbd> push <kbd>↓</kbd> sit low and brake
        </li>
        <li>
          <kbd>Space</kbd> jump, again in the air for a trick
        </li>
        <li>
          <kbd>Shift</kbd> turbo
        </li>
      </ul>
      <p className="controls swipes">Swipe to move and turn, up to jump, down to sit and brake. Tap to push, or to do a trick in the air.</p>
    </>
  );
}
