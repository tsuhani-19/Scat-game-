"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CoinBoard } from "@/components/CoinBoard";
import { Coffee } from "@/components/Coffee";
import { FlightVideo } from "@/components/FlightVideo";
import { GoalsSheet } from "@/components/GoalsSheet";
import { GoButton } from "@/components/GoButton";
import { HelpSheet } from "@/components/HelpSheet";
import { Icon } from "@/components/Icon";
import { MemeSticker, stickerFile, type Slapped } from "@/components/MemeSticker";
import { OwnSoundPanel } from "@/components/OwnSoundPanel";
import { Card } from "@/components/Panels";
import { Poster } from "@/components/Poster";
import { RoadPicker } from "@/components/RoadPicker";
import { RoomAct, RoomLead } from "@/components/RoomPanel";
import { SkaterPicker } from "@/components/SkaterPicker";
import { load, save } from "@/components/storage";
import { useFlightVideo } from "@/components/useFlightVideo";
import { useOwnSound } from "@/components/useOwnSound";
import { usePlayer } from "@/components/usePlayer";
import { useRaceRoom } from "@/components/useRaceRoom";
import { BASE } from "@/game/base";
import type { CrashCause, Game, Hud, RaceHud, Result } from "@/game/engine";
import { rowId } from "@/game/coins";
import { GOALS } from "@/game/goals";
import { MAPS, mapById, type GameMap, type MapId } from "@/game/maps";
import { STICKERS } from "@/game/memes";
import { RACE_LENGTH, ordinal } from "@/game/race";
import { RaceRoom } from "@/game/room";
import { SKATERS, skaterById, type Person } from "@/game/skaters";

/** Sheets of paper that open on top of another screen. */
const SHEETS = ["help", "goals", "board", "song"] as const;
type SheetName = (typeof SHEETS)[number];
/** Screens a sheet can be opened from. */
type Under = "start" | "setup" | "paused" | "over";
/** `aside` is the menu during a race, which carries on behind it. */
type Screen = Under | SheetName | "loading" | "playing" | "room" | "aside" | "unsupported" | "offline";
const isSheet = (screen: Screen): screen is SheetName => (SHEETS as readonly string[]).includes(screen);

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
  /** The latest joke. */
  const [meme, setMeme] = useState<Slapped | null>(null);
  /** Share of the chosen road that has loaded, or null once it is ready. */
  const [loading, setLoading] = useState<number | null>(0);
  const [trouble, setTrouble] = useState(false);
  const { device, typed, names, rename, board, record, meet } = usePlayer();
  /** What the open sheet lies on. */
  const [from, setFrom] = useState<Under>("start");
  const [awake, setAwake] = useState(false);
  const flying = useOwnSound("fly", gameRef, awake);
  const turning = useOwnSound("turn", gameRef, awake);
  const crashing = useOwnSound("crash", gameRef, awake);
  const video = useFlightVideo(gameRef, muted);
  const { prepare, onFlight } = video;
  const flight = useRef(onFlight);
  useEffect(() => {
    flight.current = onFlight;
  }, [onFlight]);
  const raceEnd = useRef<(time: number, metres: number) => void>(() => {});
  const bank = useRef<(coins: number) => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let popId = 0;
    let memeId = 0;

    // The menus are ready long before the road is.
    const lastMap = mapById(load(MAP_KEY));
    setMap(lastMap);
    setPerson(skaterById(load(SKATER_KEY)));
    setGoalsDone(Math.min(GOALS.length, Number(load(GOAL_KEY)) || 0));
    setBest(loadBest(lastMap.id));
    setMuted(load(MUTE_KEY) === "1");
    setMemes(load(MEME_KEY) !== "0");
    setScreen("start");

    (async () => {
      const signFont = getComputedStyle(document.documentElement).getPropertyValue("--font-shop").trim() || "serif";
      // Signs are painted onto canvases, so the font has to be there first.
      const [{ Game }] = await Promise.all([
        import("@/game/engine"),
        document.fonts.load(`40px ${signFont}`).catch(() => null),
      ]);
      if (cancelled) return;

      let done = Math.min(GOALS.length, Number(load(GOAL_KEY)) || 0);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const game = new Game(
        canvas,
        signFont,
        mapById(load(MAP_KEY)),
        {
          onHud: (next) => {
            feed.current.latest = next;
            feed.current.show?.(next);
            const goal = GOALS[done];
            if (!goal || next.stats[goal.stat] < goal.target) return;
            done++;
            save(GOAL_KEY, String(done));
            setGoalsDone(done);
            setPop({ id: ++popId, text: "Goal done!", points: 0 });
          },
          onPop: (text, points) => setPop({ id: ++popId, text, points }),
          onMeme: (sticker, text, big) => setMeme({ id: ++memeId, sticker, text, big }),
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
          onFlight: (step) => flight.current(step),
          onRaceEnd: (time, metres, coins) => {
            setPop(null);
            bank.current(coins);
            raceEnd.current(time, metres);
          },
        },
        calm,
      );
      game.setMuted(load(MUTE_KEY) === "1");
      game.setMemes(load(MEME_KEY) !== "0");
      gameRef.current = game;
      try {
        await game.setSkater(skaterById(load(SKATER_KEY)));
      } catch (error) {
        console.error(error);
        if (!cancelled) setScreen("offline");
        return;
      }
      if (cancelled) return;
      if (process.env.NODE_ENV !== "production") Object.assign(window, { __game: game });
      setAwake(true);
      // Fetched now, so the first joke is not late.
      for (const s of STICKERS) new Image().src = stickerFile(s);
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
    setMeme(null);
    setScreen("playing");
  }, []);
  const pick = useCallback((next: GameMap) => {
    gameRef.current?.setMap(next);
    save(MAP_KEY, next.id);
    setMap(next);
    setBest(loadBest(next.id));
  }, []);
  const setFree = useCallback((across: number, down: number) => gameRef.current?.setFree(across, down), []);
  const pickSkater = useCallback((next: Person) => {
    setPerson(next);
    save(SKATER_KEY, next.id);
    gameRef.current?.setSkater(next).catch((error) => console.error(error));
  }, []);
  const toSetup = useCallback(() => {
    gameRef.current?.showDemo();
    setScreen("setup");
  }, []);
  const home = useCallback(() => {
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
        else if (isSheet(screen)) setScreen(from);
        else if (screen === "setup") home();
        else if (screen === "playing") pause();
        else if (screen === "paused") resume();
        return;
      }
      if ((screen === "start" || screen === "setup") && (e.code === "ArrowLeft" || e.code === "ArrowRight")) {
        // With a road or a skater focused, the browser already moves between them.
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
  }, [screen, map, pick, pause, resume, toggleMute, racing, stepAside, stepBack, from, home]);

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
  const visit = (next: SheetName, back: Under) => {
    setFrom(back);
    setScreen(next);
  };
  const close = () => setScreen(from);
  const playing = screen === "playing";
  const sheet = isSheet(screen);
  /** The screen itself, or the one the open sheet lies on. */
  const under = sheet ? from : screen;
  const covered = !(playing || under === "paused" || under === "over" || under === "aside");
  useEffect(() => gameRef.current?.cover(covered), [covered, awake]);

  // The song's video is fetched while the player chooses a road, and tried out as the run begins.
  const ownSong = flying.song !== null;
  useEffect(() => {
    if (ownSong) return;
    if (screen === "setup" || screen === "room" || screen === "song") prepare();
    else if (screen === "playing") prepare(true);
  }, [screen, ownSong, prepare]);

  const memeSwitch = (
    <button type="button" role="switch" aria-checked={memes} className="switch" onClick={toggleMemes}>
      Stickers
      <span aria-hidden="true">{memes ? "On" : "Off"}</span>
    </button>
  );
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

      {under === "loading" && (
        <Poster map={map} person={person} quiet>
          <div className="hero">
            <Title />
          </div>
        </Poster>
      )}

      {under === "start" && (
        <Poster map={map} person={person}>
          <div className="home" inert={sheet}>
            <nav className="bar">
              <button type="button" onClick={() => visit("goals", "start")}>
                <Icon name="goals" /> Goals
              </button>
              <button type="button" onClick={() => visit("help", "start")}>
                <Icon name="help" /> How to play
              </button>
              <button type="button" onClick={() => visit("board", "start")}>
                <Icon name="coins" /> Leaderboard
              </button>
              <button type="button" onClick={() => visit("song", "start")}>
                <Icon name="sounds" /> Your sounds
              </button>
            </nav>
            <div className="hero">
              <Title />
              <p className="tagline">Dodge the buses. Fly over the autos.</p>
              <div className="cta">
                <GoButton onClick={toSetup}>
                  <Icon name="skate" /> Let’s skate
                </GoButton>
                {RaceRoom.possible() && (
                  <button type="button" className="second friends" onClick={room.create} disabled={!awake}>
                    <Icon name="friends" /> Race friends
                  </button>
                )}
              </div>
            </div>
            <footer className="foot">
              <Coffee />
              <a className="credits" href={`${BASE}/credits.txt`} target="_blank" rel="noreferrer">
                Model, photo and sound credits
              </a>
            </footer>
          </div>
        </Poster>
      )}

      {under === "setup" && (
        <Poster map={map} person={person} quiet>
          <header className="top" inert={sheet}>
            <button type="button" className="back" onClick={home}>
              <Icon name="back" /> Back
            </button>
          </header>
          <div className="setup" inert={sheet}>
            <section className="who-panel">
              <h2>Who’s skating?</h2>
              {picker}
              <button type="button" className="goal-link" onClick={() => visit("goals", "setup")}>
                {goalLine}
              </button>
            </section>
            <section className="paper">
              <h2>Which road?</h2>
              <RoadPicker map={map} onPick={pick} />
              <div className="row">
                {memeSwitch}
                <p className="plate">{best > 0 ? `Best ${number.format(best)}` : "No score yet"}</p>
              </div>
              {trouble ? (
                <>
                  <p role="alert">This road didn’t download. Check your internet connection.</p>
                  <GoButton onClick={() => pick(map)}>Try again</GoButton>
                </>
              ) : (
                <GoButton onClick={start} busy={loading !== null || !awake}>
                  {loading === null && awake ? "Start skating" : `Loading road, ${Math.round((loading ?? 0) * 100)}%`}
                </GoButton>
              )}
            </section>
          </div>
        </Poster>
      )}

      {under === "room" && room.view && (
        <Poster map={map} person={person} quiet>
          <header className="top">
            <button type="button" className="back" onClick={room.leave}>
              <Icon name="back" /> Leave room
            </button>
          </header>
          <div className="setup">
            <RoomLead view={room.view} race={room.race} metres={metres} />
            <RoomAct view={room.view} race={room.race} map={map} onRoad={pick} picker={picker} loading={loading} onStart={room.start} />
          </div>
        </Poster>
      )}

      {under === "aside" && (
        <Card title="Still racing" onFree={setFree}>
          <p>The others can’t wait, so your skater keeps going.</p>
          <GoButton onClick={stepBack}>Keep skating</GoButton>
          <button type="button" className="second" onClick={room.leave}>
            Leave room
          </button>
        </Card>
      )}

      {screen === "paused" && (
        <Card title="Paused" onFree={setFree}>
          {goalLine}
          <GoButton onClick={resume}>Keep skating</GoButton>
          <div className="pair">
            <button type="button" className="second" onClick={start}>
              Start over
            </button>
            <button type="button" className="second" onClick={toSetup}>
              Change road
            </button>
          </div>
          <div className="row">
            {memeSwitch}
            <button type="button" className="plain" onClick={() => visit("song", "paused")}>
              Your sounds
            </button>
            <button type="button" className="plain" onClick={() => visit("help", "paused")}>
              How to play
            </button>
          </div>
        </Card>
      )}

      {screen === "over" && result && (
        <Card title={crashCopy(result.cause, map).title} onFree={setFree}>
          <p className="final">
            <strong>{number.format(result.score)}</strong>
            {result.record ? ` points, your best on ${map.name}` : ` points on ${map.name}`}
          </p>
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
          {result.stats.coins > 0 && (
            <p className="haul">
              <span className="coin-dot" aria-hidden="true" />
              {number.format(result.stats.coins)} {result.stats.coins === 1 ? "coin" : "coins"}
              {mine && result.stats.coins === mine.coins && `, your best. ${ordinal(board.indexOf(mine) + 1)} on the leaderboard`}
            </p>
          )}
          <p className="tip">{crashCopy(result.cause, map).tip}</p>
          {goalLine}
          <GoButton onClick={start}>Skate again</GoButton>
          <div className="pair">
            <button type="button" className="second" onClick={toSetup}>
              Change road
            </button>
            <button type="button" className="second" onClick={home}>
              Home
            </button>
          </div>
          <div className="row tight">
            <button type="button" className="plain" onClick={() => visit("board", "over")}>
              Leaderboard
            </button>
            <button type="button" className="plain" onClick={() => visit("song", "over")}>
              Your sounds
            </button>
            <Coffee />
          </div>
        </Card>
      )}

      {under === "offline" && (
        <Poster map={map} person={person}>
          <div className="hero">
            <Title />
            <p className="tagline">Your skater didn’t download. Check your internet connection, then try again.</p>
            <div className="cta">
              <GoButton onClick={() => location.reload()}>Try again</GoButton>
            </div>
          </div>
        </Poster>
      )}

      {under === "unsupported" && (
        <Poster map={map} person={person}>
          <div className="hero">
            <Title />
            <p className="tagline">
              This browser can’t draw 3D graphics. Turn on hardware acceleration in its settings, or open the game in
              another browser.
            </p>
          </div>
        </Poster>
      )}

      {screen === "goals" && <GoalsSheet done={goalsDone} onClose={close} />}
      {screen === "help" && <HelpSheet onClose={close} />}
      {screen === "board" && <CoinBoard board={board} player={player} onBack={close} />}
      {screen === "song" && <OwnSoundPanel sounds={{ fly: flying, turn: turning, crash: crashing }} muted={muted} video={video} onBack={close} />}
      <FlightVideo box={video.box} shown={video.shown} over={screen === "song"} />

      {meme && (playing || screen === "over" || screen === "room") && <MemeSticker key={meme.id} meme={meme} right={video.shown} />}

      {!playing && under !== "unsupported" && under !== "offline" && (
        <div className="tools corner">
          <MuteButton muted={muted} onClick={toggleMute} />
        </div>
      )}
    </main>
  );
}

/** The name, painted like the back of a truck. */
function Title() {
  return (
    <h1 className="title">
      <span>Horn OK</span> <span>Skate</span>
    </h1>
  );
}

interface Pop {
  id: number;
  text: string;
  points: number;
}
type Show = (hud: Hud) => void;

/** Three quarters of a circle, and the speed at the end of it in km/h. */
const DIAL = "M20.300 79.700a42 42 0 1 1 59.400 0";
const DIAL_TOP = 260;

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
          <Icon name={hud.race ? "menu" : "pause"} />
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
        aria-label={`${hud.speed} kilometres an hour. ${hud.turbo ? "Turbo on" : hud.fuel >= 1 ? "Use turbo" : `Turbo ${Math.floor(hud.fuel * 100)}% full`}`}
        tabIndex={-1}
      >
        <span className="disc">
          <span className="tank" style={{ transform: `scaleY(${hud.fuel})` }} />
        </span>
        <svg className="gauge" viewBox="0 0 100 100" aria-hidden="true">
          <path d={DIAL} pathLength={1} />
          <path d={DIAL} pathLength={1} className="now" style={{ strokeDashoffset: 1 - Math.min(1, hud.speed / DIAL_TOP) }} />
        </svg>
        <span className="speed">{hud.speed}</span>
        <small>km/h</small>
        <Icon name="bolt" />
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
