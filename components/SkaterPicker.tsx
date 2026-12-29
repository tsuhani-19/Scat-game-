import { BASE } from "@/game/base";
import { SKATERS, type Person } from "@/game/skaters";

export function SkaterPicker({ person, onPick }: { person: Person; onPick: (person: Person) => void }) {
  return (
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
          {p.name}
        </label>
      ))}
    </fieldset>
  );
}
