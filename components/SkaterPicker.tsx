import { BASE } from "@/game/base";
import type { Names } from "@/components/usePlayer";
import { NAME_LENGTH } from "@/game/race";
import { SKATERS, type Person, type SkaterId } from "@/game/skaters";

/** Who to play as, and what to call them. */
export function SkaterPicker({ person, onPick, names, onRename }: {
  person: Person;
  onPick: (person: Person) => void;
  names: Names;
  onRename: (skater: SkaterId, name: string) => void;
}) {
  return (
    <div className="you">
      <fieldset className="skaters">
        <legend className="sr-only">Choose your skater</legend>
        {SKATERS.map((p) => (
          <label key={p.id} className="skater">
            <span className="disc">
              <input
                type="radio"
                name="skater"
                value={p.id}
                checked={p.id === person.id}
                onChange={() => onPick(p)}
              />
              <span className="face" style={{ backgroundImage: `url(${BASE}/skaters/${p.id}.webp)` }} />
            </span>
            <span className="called">{names[p.id].trim() || p.name}</span>
          </label>
        ))}
      </fieldset>
      <label className="name">
        Skater’s name
        <input type="text" value={names[person.id]} placeholder={person.name} maxLength={NAME_LENGTH} autoComplete="off" enterKeyHint="done"
          onChange={(e) => onRename(person.id, e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </label>
    </div>
  );
}
