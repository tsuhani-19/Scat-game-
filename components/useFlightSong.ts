import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { forgetSong, loadSong, saveSong, type SavedSong } from "@/components/songStore";
import type { Game } from "@/game/engine";
import { cut, latest, LONGEST, MOST } from "@/game/flight";

export type SongTrouble = "big" | "long" | "unreadable" | "unsaved";

/** Finds out how long a song is without unpacking it, which takes a lot of memory. */
function lengthOf(file: Blob) {
  return new Promise<number>((resolve, reject) => {
    const player = new Audio();
    const url = URL.createObjectURL(file);
    const done = (then: () => void) => () => {
      URL.revokeObjectURL(url);
      then();
    };
    player.preload = "metadata";
    player.onloadedmetadata = done(() => resolve(player.duration));
    player.onerror = done(() => reject(new Error("Not a song")));
    player.src = url;
  });
}

const unpack = async (file: Blob) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(await file.arrayBuffer());

/** The song that plays while the skater flies. It never leaves this device. */
export function useFlightSong(gameRef: RefObject<Game | null>, awake: boolean) {
  const [song, setSong] = useState<SavedSong | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<SongTrouble | null>(null);
  /** The whole song, while its screen is open. */
  const whole = useRef<AudioBuffer | null>(null);
  /** Goes up with each change, so a slow one cannot undo a later one. */
  const turn = useRef(0);

  useEffect(() => {
    if (!awake) return;
    const mine = turn.current;
    // Without storage there is simply no song yet.
    loadSong().then((saved) => {
      if (!saved || turn.current !== mine) return;
      setSong(saved);
      gameRef.current?.setSong(saved.clip);
    }, () => {});
  }, [awake, gameRef]);

  const use = useCallback((next: SavedSong) => {
    setSong(next);
    gameRef.current?.setSong(next.clip);
    gameRef.current?.tryFlight();
    const mine = turn.current;
    saveSong(next).catch(() => {
      if (turn.current === mine) setTrouble("unsaved");
    });
  }, [gameRef]);

  /** Runs a slow step, unless another one overtakes it. */
  const attempt = useCallback(async (work: (current: () => boolean) => Promise<void>) => {
    const mine = ++turn.current;
    const current = () => turn.current === mine;
    setBusy(true);
    setTrouble(null);
    try {
      await work(current);
    } catch {
      if (current()) setTrouble("unreadable");
    }
    if (current()) setBusy(false);
  }, []);

  const choose = useCallback((file: File) => {
    return attempt(async (current) => {
      if (file.size > MOST) return setTrouble("big");
      const seconds = await lengthOf(file);
      if (!current()) return;
      if (seconds > LONGEST) return setTrouble("long");
      const buffer = await unpack(file);
      if (!current()) return;
      whole.current = buffer;
      const name = file.name.replace(/\.[^.]+$/, "") || "Your song";
      use({ name, file, from: 0, seconds: buffer.duration, clip: cut(sidesOf(buffer), buffer.sampleRate, 0) });
    });
  }, [attempt, use]);

  const startAt = useCallback((from: number) => {
    if (!song) return;
    gameRef.current?.tryFlight(false);
    return attempt(async (current) => {
      const buffer = (whole.current ??= await unpack(song.file));
      if (!current()) return;
      const start = Math.min(Math.max(0, from), latest(buffer.duration));
      use({ ...song, from: start, clip: cut(sidesOf(buffer), buffer.sampleRate, start) });
    });
  }, [attempt, gameRef, song, use]);

  const remove = useCallback(() => {
    turn.current++;
    whole.current = null;
    setSong(null);
    setBusy(false);
    setTrouble(null);
    gameRef.current?.setSong(null);
    forgetSong().catch(() => {});
  }, [gameRef]);

  /** Lets go of the whole song, which is large, and stops it. */
  const close = useCallback(() => {
    whole.current = null;
    setTrouble(null);
    gameRef.current?.stopFlight();
  }, [gameRef]);

  const listen = useCallback(() => gameRef.current?.tryFlight(), [gameRef]);
  /** Phones only allow sound that a tap has asked for, so ask before the file picker opens. */
  const hush = useCallback(() => gameRef.current?.tryFlight(false), [gameRef]);

  return { song, busy, trouble, choose, startAt, listen, hush, remove, close };
}

export type FlightSong = ReturnType<typeof useFlightSong>;

const sidesOf = (buffer: AudioBuffer) => Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
