import { useEffect, useRef, useState } from "react";
import { GoButton } from "@/components/GoButton";
import { RoadPicker } from "@/components/RoadPicker";
import { SkaterPicker } from "@/components/SkaterPicker";
import { BASE } from "@/game/base";
import type { GameMap } from "@/game/maps";
import { MAX_PLAYERS, NAME_LENGTH, RACE_LENGTH, canRace, clockTime, ordinal, standings, type Place, type Rider } from "@/game/race";
import type { RoomView } from "@/game/room";
import type { Person } from "@/game/skaters";

const number = new Intl.NumberFormat("en-IN");

/** The left half: who won, or how to invite people. */
export function RoomLead({ view, race, map, onRoad, metres }: {
  view: RoomView;
  /** The last race this player was in, or "" before the first. */
  race: string;
  map: GameMap;
  onRoad: (map: GameMap) => void;
  /** How far another player has come in the race that is still on. */
  metres: (id: string) => number;
}) {
  const leads = view.leader === view.me && view.me !== "";
  const results = useStandings(view, race, metres);
  const mine = results.find((r) => r.id === view.me);
  return (
    <div className="lead room">
      {mine ? (
        <>
          <h2>{mine.state !== "finished" ? "Out of time" : mine.place === 1 ? "You won" : `You came ${ordinal(mine.place)}`}</h2>
          <ol className="results">
            {results.map((r) => (
              <li key={r.id} className={r.id === view.me ? "me" : undefined}>
                <Face rider={r.rider} />
                <span className="who">{r.rider.name}</span>
                <span className="took">
                  {r.state === "finished" ? clockTime(r.rider.time) : r.state === "racing" ? `Racing, ${number.format(Math.floor(r.rider.metres))} m` : `${number.format(Math.floor(r.rider.metres))} m`}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <h2>Race your friends</h2>
          <p>Send them this link. First to {number.format(RACE_LENGTH)} m wins, and a crash only costs you time.</p>
        </>
      )}
      <Invite code={view.code} />
      {leads ? <RoadPicker map={map} onPick={onRoad} /> : view.leader && (
        <p className="road-note">
          {view.riders.get(view.leader)?.name} picks the road: <strong>{map.name}</strong>
        </p>
      )}
    </div>
  );
}

/** The right half: who is here, who you are, and the start. */
export function RoomAct({ view, race, person, onPerson, name, onName, loading, onStart, onLeave }: {
  view: RoomView;
  race: string;
  person: Person;
  onPerson: (person: Person) => void;
  name: string;
  onName: (name: string) => void;
  /** Share of the road that has loaded, or null once it is ready. */
  loading: number | null;
  onStart: () => void;
  onLeave: () => void;
}) {
  const leads = view.leader === view.me && view.me !== "";
  const riders = [...view.riders];
  const road = view.leader ? view.riders.get(view.leader)?.road : undefined;
  const ready = riders.filter(([, r]) => road && canRace(r, road)).length;
  const away = riders.some(([, r]) => r.phase === "racing");
  const leader = view.leader ? view.riders.get(view.leader)?.name : "";
  return (
    <div className="act room">
      <ul className="riders" aria-label={`${riders.length} of ${MAX_PLAYERS} players`}>
        {riders.map(([id, r]) => (
          <li key={id}>
            <Face rider={r} />
            <span className="who">{r.name}</span>
            <span className="took">{id === view.me ? "You" : r.phase === "racing" ? "Racing" : road && canRace(r, road) ? "Ready" : "Loading"}</span>
          </li>
        ))}
      </ul>
      <Trouble view={view} />
      <div className="you">
        <SkaterPicker person={person} onPick={onPerson} />
        <label className="name">
          Your name
          <input type="text" value={name} placeholder={person.name} maxLength={NAME_LENGTH} autoComplete="nickname" enterKeyHint="done"
            onChange={(e) => onName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        </label>
      </div>
      {leads && (
        <GoButton onClick={onStart} busy={ready < 2 || loading !== null}>
          {loading !== null ? `Loading road, ${Math.round(loading * 100)}%` : race ? "Race again" : "Start race"}
        </GoButton>
      )}
      {riders.length > 1 && (!leads || ready < 2) && (
        <p className="goal" role="status">
          {away ? "Waiting for the others to finish." : leads ? "Waiting for the others to load." : `Waiting for ${leader} to start the race.`}
        </p>
      )}
      <button type="button" className="plain" onClick={onLeave}>
        Leave room
      </button>
    </div>
  );
}

function Face({ rider }: { rider: Rider }) {
  return <span className="face" style={{ backgroundImage: `url(${BASE}/skaters/${rider.skater}.webp)` }} aria-hidden="true" />;
}

/** The race so far. Those still racing move, so it is looked at again twice a second. */
function useStandings(view: RoomView, race: string, metres: (id: string) => number): Place[] {
  const [far, setFar] = useState<ReadonlyMap<string, number>>(new Map());
  const racing = [...view.riders].some(([, r]) => r.race === race && r.phase === "racing");
  useEffect(() => {
    if (!racing) return;
    const timer = setInterval(() => setFar(new Map([...view.riders.keys()].map((id) => [id, metres(id)]))), 500);
    return () => clearInterval(timer);
  }, [racing, view, metres]);
  return standings(view.riders, race, (id) => far.get(id) ?? 0);
}

function Invite({ code }: { code: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}${location.pathname}#room=${code}`;
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const canShare = typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const send = async () => {
    if (canShare) {
      // Closing the share sheet is not a fault.
      await navigator.share({ title: "Horn OK Skate", text: "Race me on Horn OK Skate", url: link }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      field.current?.select();
    }
  };
  return (
    <div className="invite">
      <input ref={field} type="text" readOnly value={link} aria-label="Link to this room" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={send}>{canShare ? "Share link" : copied ? "Copied" : "Copy link"}</button>
      {local && <p>This copy of the game is only on your computer, so the link only opens here. To try it, open it in a second window.</p>}
    </div>
  );
}

/** Says why nobody else is here, when there is something to say. */
function Trouble({ view }: { view: RoomView }) {
  const [quiet, setQuiet] = useState("");
  const alone = view.riders.size < 2;
  const hosting = view.riders.get(view.me)?.host ?? false;
  useEffect(() => {
    if (!alone) return;
    const timer = setTimeout(() => setQuiet(view.code), 20_000);
    return () => clearTimeout(timer);
  }, [alone, view.code]);
  if (!alone) return null;
  const text =
    view.status === "full" ? `This room is full. ${MAX_PLAYERS} can race at once.`
    : view.blocked ? "Found a player but could not connect to them. Some Wi-Fi and mobile networks block this, so one of you should try another connection."
    : view.status === "failed" ? "Could not go online to find players. Check your internet connection, then open the link again."
    : hosting ? "Waiting for someone to open your link. Keep this page open."
    : quiet === view.code ? "Nobody is answering. A room closes once everyone leaves, so ask your friend to keep theirs open."
    : "Looking for your friends. This can take a few seconds.";
  return <p className="goal" role="status">{text}</p>;
}
