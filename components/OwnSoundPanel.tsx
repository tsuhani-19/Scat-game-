import { useEffect, useRef, useState } from "react";
import { GoButton } from "@/components/GoButton";
import { Sheet } from "@/components/Panels";
import type { FlightVideo } from "@/components/useFlightVideo";
import type { OwnSound, SoundTrouble } from "@/components/useOwnSound";
import { SONG } from "@/game/flightSong";
import { clock, latest, SLOTS, type Slot } from "@/game/ownSound";

const TROUBLE: Record<SoundTrouble, string> = {
  big: "That file is too big. Choose one under 60 MB.",
  long: "That one is too long. Choose something under 12 minutes.",
  unreadable: "This browser can’t play that file. Try an MP3 or M4A.",
  unsaved: "It works for now, but this browser didn’t save it. You’ll need to choose it again next time.",
};

const MOMENTS: Record<Slot, { name: string; when: string }> = {
  fly: { name: "Jumping", when: "It plays every time you jump." },
  turn: { name: "Turning", when: "It plays when you slide round a corner." },
  crash: { name: "Crashing", when: "It plays when you crash, in place of ours." },
};

/** Where players bring their own music and meme sounds. */
export function OwnSoundPanel({ sounds, muted, video, onBack }: {
  sounds: Record<Slot, OwnSound>;
  muted: boolean;
  video: FlightVideo;
  onBack: () => void;
}) {
  const [slot, setSlot] = useState<Slot>("fly");
  return (
    <Sheet title="Your sounds" onClose={onBack}>
      <p className="advice">Play your own music or meme sounds when something happens. They stay on this device, so friends in a room won’t hear them.</p>
      <fieldset className="moments">
        <legend className="sr-only">When it plays</legend>
        {SLOTS.map((s) => (
          <label key={s}>
            <input type="radio" name="moment" checked={s === slot} onChange={() => setSlot(s)} />
            <span>{MOMENTS[s].name}</span>
          </label>
        ))}
      </fieldset>
      {slot === "fly" && !sounds.fly.song && <Video video={video} muted={muted} />}
      <Chosen key={slot} slot={slot} sound={sounds[slot]} muted={muted} />
      <GoButton onClick={onBack}>Done</GoButton>
    </Sheet>
  );
}

/** The song jumps play unless the player has chosen their own. */
function Video({ video: { on, from, shown, failed, listen, move, stop, toggle }, muted }: { video: FlightVideo; muted: boolean }) {
  useEffect(() => stop, [stop]);
  const status = muted
    ? "The game’s sound is off. Turn it on with the speaker button."
    : failed
      ? "YouTube can’t be reached, so jumps are silent for now."
      : "Every jump plays this line from the singer’s own YouTube video.";
  return (
    <div className="song">
      <button type="button" role="switch" aria-checked={on} className="switch" onClick={toggle}>
        {SONG.title}, {SONG.singer}
        <span aria-hidden="true">{on ? "On" : "Off"}</span>
      </button>
      {on && (
        <>
          <p className="goal" role="status">
            {status}
          </p>
          <div className="song-steps">
            <button type="button" className="small" onClick={() => move(-0.5)}>
              Earlier
            </button>
            <button type="button" className="small" onClick={shown ? stop : listen}>
              {shown ? "Stop" : "Listen"}
            </button>
            <button type="button" className="small" onClick={() => move(0.5)}>
              Later
            </button>
          </div>
          <p className="goal">Starts at {clock(from)}</p>
        </>
      )}
      <p>Or use a song of your own:</p>
    </div>
  );
}

function Chosen({ slot, sound, muted }: { slot: Slot; sound: OwnSound; muted: boolean }) {
  const { song, busy, trouble, choose, startAt, listen, hush, remove, close } = sound;
  const file = useRef<HTMLInputElement>(null);
  /** Where the slider is while it moves. The sound follows once it is let go. */
  const [sliding, setSliding] = useState<number | null>(null);
  useEffect(() => close, [close]);

  const id = `start-${slot}`;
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
  const status = busy ? "Reading the file…" : trouble ? TROUBLE[trouble] : song && muted ? "The game’s sound is off. Turn it on with the speaker button." : MOMENTS[slot].when;
  return (
    <div className="song">
      <input
        ref={file}
        type="file"
        hidden
        aria-label={`${MOMENTS[slot].name} sound file`}
        accept="audio/*,video/mp4,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac"
        onChange={(e) => {
          const [picked] = e.target.files ?? [];
          // So the same file can be chosen again.
          e.target.value = "";
          if (picked) choose(picked);
        }}
      />
      {song && <p className="song-name">{song.name}</p>}
      <p className="goal" role="status">
        {status}
      </p>
      {song && (
        <>
          {latest(song.seconds) > 0 && (
            <>
              <label htmlFor={id}>
                Starts at <output htmlFor={id}>{clock(from)}</output>
              </label>
              <input
                id={id}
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
            </>
          )}
          <div className="song-steps">
            {latest(song.seconds) > 0 && (
              <button type="button" className="small" onClick={() => startAt(song.from - 0.5)} disabled={song.from <= 0}>
                Earlier
              </button>
            )}
            <button type="button" className="small" onClick={listen}>
              Listen
            </button>
            {latest(song.seconds) > 0 && (
              <button type="button" className="small" onClick={() => startAt(song.from + 0.5)} disabled={song.from >= latest(song.seconds)}>
                Later
              </button>
            )}
          </div>
          <div className="others">
            <button type="button" className="plain" onClick={browse}>
              Choose another
            </button>
            <button type="button" className="plain" onClick={remove}>
              Remove
            </button>
          </div>
        </>
      )}
      {!song && (
        <button type="button" className="second" onClick={browse} disabled={busy}>
          Choose a sound
        </button>
      )}
    </div>
  );
}
