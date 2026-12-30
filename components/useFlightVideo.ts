import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { load, save } from "@/components/storage";
import type { Game } from "@/game/engine";
import { lineLeft, SONG, startFrom } from "@/game/flightSong";

const ON_KEY = "horn-ok-skate:pari";
const FROM_KEY = "horn-ok-skate:pari-from";
const PLAYING = 1;
/** YouTube's code for a player that broke, rather than a video that is not allowed. */
const BROKE = 5;

/** The part of YouTube's player that is used here. */
interface Player {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, load: boolean): void;
  mute(): void;
  unMute(): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  destroy(): void;
}
interface Api {
  Player: new (at: HTMLElement, options: Record<string, unknown>) => Player;
}
declare global {
  interface Window {
    YT?: Api;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<Api> | null = null;
function youtube() {
  api ??= new Promise<Api>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      api = null;
      reject(new Error("YouTube could not be reached"));
    };
    document.head.append(script);
  });
  return api;
}

/** The song for jumps, from its video. Everything here is quietly skipped if YouTube cannot be reached. */
export function useFlightVideo(gameRef: RefObject<Game | null>, muted: boolean) {
  // Only shown in a panel that opens later, so reading them now cannot upset the built page.
  const [on, setOn] = useState(() => load(ON_KEY) !== "0");
  const [from, setFrom] = useState(() => startFrom(load(FROM_KEY)));
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  /** An empty element React leaves alone. The player goes inside it. */
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const making = useRef(false);
  /** Warm it up as soon as it arrives. */
  const eager = useRef(false);
  /** `warming` plays a moment without sound, so the first jump does not have to wait. */
  const stage = useRef<"cold" | "warming" | "ready" | "singing">("cold");
  const timer = useRef(0);
  /** How often the player has been rebuilt after breaking. */
  const rebuilt = useRef(0);
  const [round, setRound] = useState(0);
  const live = useRef({ on, from, muted });
  useEffect(() => {
    live.current = { on, from, muted };
  }, [on, from, muted]);

  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
      player.current?.destroy();
      player.current = null;
      making.current = eager.current = false;
      stage.current = "cold";
    };
  }, []);

  /** Back to the start of the line, out of sight. */
  const rest = useCallback(() => {
    window.clearTimeout(timer.current);
    const wasSinging = stage.current === "singing";
    player.current?.pauseVideo();
    player.current?.seekTo(live.current.from, true);
    if (stage.current !== "cold") stage.current = "ready";
    setShown(false);
    if (wasSinging) gameRef.current?.flightSongOver();
  }, [gameRef]);

  const warm = useCallback(() => {
    const p = player.current;
    if (!p || !live.current.on || stage.current !== "cold") return;
    stage.current = "warming";
    setShown(true);
    p.mute();
    p.seekTo(live.current.from, true);
    p.playVideo();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(rest, 7000);
  }, [rest]);

  /** Fetches the player. Call it early: from the first menu, say. */
  const prepare = useCallback((thenWarm = false) => {
    eager.current ||= thenWarm;
    if (making.current || !box.current || !live.current.on) {
      if (thenWarm) warm();
      return;
    }
    making.current = true;
    const at = document.createElement("div");
    box.current.replaceChildren(at);
    youtube().then(({ Player }) => {
      if (!at.isConnected) return;
      const made = new Player(at, {
        host: "https://www.youtube-nocookie.com",
        videoId: SONG.id,
        width: "100%",
        height: "100%",
        playerVars: {
          start: Math.floor(live.current.from), playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3,
          origin: location.origin,
        },
        events: {
          onReady: () => {
            player.current = made;
            setFailed(false);
            if (eager.current) warm();
          },
          onStateChange: ({ data }: { data: number }) => {
            if (data !== PLAYING || stage.current !== "warming") return;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(rest, 900);
          },
          onError: ({ data }: { data: number }) => {
            rest();
            made.destroy();
            player.current = null;
            making.current = false;
            stage.current = "cold";
            if (data === BROKE && rebuilt.current++ < 3) setRound((n) => n + 1);
            else setFailed(true);
          },
        },
      });
    }).catch(() => {
      making.current = false;
      setFailed(true);
    });
  }, [rest, warm]);

  // A broken player is replaced once things have calmed down.
  useEffect(() => {
    if (!round) return;
    const again = window.setTimeout(() => prepare(true), 1500);
    return () => window.clearTimeout(again);
  }, [round, prepare]);

  const up = useCallback(() => {
    const p = player.current;
    if (!p || !live.current.on || live.current.muted) return false;
    window.clearTimeout(timer.current);
    if (stage.current === "singing") {
      // Jumping again as the line ends starts it over. Otherwise she just carries on.
      if (p.getCurrentTime() > live.current.from + SONG.line - 1.5) p.seekTo(live.current.from, true);
    } else {
      if (stage.current !== "ready") p.seekTo(live.current.from, true);
      stage.current = "singing";
      p.unMute();
      p.setVolume(100);
      p.playVideo();
      setShown(true);
    }
    return true;
  }, []);

  /** Back on the ground: she finishes the line first. */
  const down = useCallback(() => {
    if (stage.current !== "singing" || !player.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(rest, lineLeft(player.current.getCurrentTime(), live.current.from) * 1000);
  }, [rest]);

  const stop = useCallback(() => {
    if (stage.current === "singing" || stage.current === "warming") rest();
  }, [rest]);

  /** For the game: says whether there is a song for this jump. */
  const onFlight = useCallback((step: "up" | "down" | "stop") => {
    if (step === "up") return up();
    if (step === "down") down();
    else stop();
    return false;
  }, [up, down, stop]);

  const listen = useCallback(() => {
    if (!player.current) return prepare(true);
    stop();
    if (up()) down();
  }, [prepare, stop, up, down]);

  const move = useCallback((by: number) => {
    const next = Math.min(240, Math.max(0, Math.round((live.current.from + by) * 4) / 4));
    live.current.from = next;
    setFrom(next);
    save(FROM_KEY, String(next));
    stop();
    player.current?.seekTo(next, true);
    if (up()) down();
  }, [stop, up, down]);

  const toggle = useCallback(() => {
    const next = !live.current.on;
    live.current.on = next;
    setOn(next);
    save(ON_KEY, next ? "1" : "0");
    if (next) prepare();
    else stop();
  }, [prepare, stop]);

  return { box, on, from, shown, failed, prepare, onFlight, stop, listen, move, toggle };
}

export type FlightVideo = ReturnType<typeof useFlightVideo>;
