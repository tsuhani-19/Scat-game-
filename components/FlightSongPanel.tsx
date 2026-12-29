import { useEffect, useRef, useState } from "react";
import { GoButton } from "@/components/GoButton";
import type { FlightSong, SongTrouble } from "@/components/useFlightSong";
import { clock, latest } from "@/game/flight";

const TROUBLE: Record<SongTrouble, string> = {
  big: "That file is too big. Choose one under 60 MB.",
  long: "That one is too long. Choose a song under 12 minutes.",
  unreadable: "This browser can’t play that file. Try an MP3 or M4A.",
  unsaved: "The song works for now, but this browser didn’t save it. You’ll need to choose it again next time.",
};

/** Where players choose the song they fly to. */
export function FlightSongPanel({ flight, muted, onBack }: { flight: FlightSong; muted: boolean; onBack: () => void }) {
  const { song, busy, trouble, choose, startAt, listen, hush, remove, close } = flight;
  const file = useRef<HTMLInputElement>(null);
  /** Where the slider is while it moves. The song follows once it is let go. */
  const [sliding, setSliding] = useState<number | null>(null);
  useEffect(() => close, [close]);

  const from = sliding ?? song?.from ?? 0;
  const settle = () => {
    if (sliding === null) return;
    startAt(sliding);
    setSliding(null);
  };
  const browse = () => {
    hush();
    file.current?.click();
  };
  return (
    <>
      <div className="lead">
        <h2>Flying music</h2>
        <p>Choose a song from this device. It plays whenever you fly off a ramp.</p>
        <p className="goal">It stays on this device, so friends in a room won’t hear it.</p>
      </div>
      <div className="act">
        <input
          ref={file}
          type="file"
          hidden
          aria-label="Song file"
          accept="audio/*,video/mp4,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac"
          onChange={(e) => {
            const [picked] = e.target.files ?? [];
            // So the same file can be chosen again.
            e.target.value = "";
            if (picked) choose(picked);
          }}
        />
        {song && (
          <div className="song">
            <p className="song-name">{song.name}</p>
            <label htmlFor="song-from">
              Starts at <output htmlFor="song-from">{clock(from)}</output>
            </label>
            <input
              id="song-from"
              type="range"
              min={0}
              max={latest(song.seconds)}
              step={0.5}
              value={from}
              aria-valuetext={clock(from)}
              onChange={(e) => setSliding(Number(e.target.value))}
              onPointerUp={settle}
              onKeyUp={settle}
              onBlur={settle}
            />
            <div className="song-steps">
              <button type="button" className="friends" onClick={() => startAt(song.from - 0.5)} disabled={song.from <= 0}>
                Earlier
              </button>
              <button type="button" className="friends" onClick={listen}>
                Listen
              </button>
              <button type="button" className="friends" onClick={() => startAt(song.from + 0.5)} disabled={song.from >= latest(song.seconds)}>
                Later
              </button>
            </div>
          </div>
        )}
        <p className="goal" role="status">
          {busy ? "Reading the song…" : trouble ? TROUBLE[trouble] : song && muted ? "The game’s sound is off. Turn it on with the speaker button." : ""}
        </p>
        {song ? <GoButton key="done" onClick={onBack}>Done</GoButton> : <GoButton key="choose" onClick={browse} busy={busy}>Choose a song</GoButton>}
        <div className="others">
          {song ? (
            <>
              <button type="button" className="plain" onClick={browse}>
                Choose another song
              </button>
              <button type="button" className="plain" onClick={remove}>
                Remove song
              </button>
            </>
          ) : (
            <button type="button" className="plain" onClick={onBack}>
              Back
            </button>
          )}
        </div>
      </div>
    </>
  );
}
