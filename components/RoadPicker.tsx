import { BASE } from "@/game/base";
import { MAPS, type GameMap } from "@/game/maps";

/** A photo of each road. */
export function RoadPicker({ map, onPick }: { map: GameMap; onPick: (map: GameMap) => void }) {
  return (
    <fieldset className="roads">
      <legend className="sr-only">Choose your road</legend>
      <div className="road-cards">
        {MAPS.map((m) => (
          <label key={m.id} className="road-card" data-road={m.id}>
            <input type="radio" name="road" value={m.id} checked={m.id === map.id} onChange={() => onPick(m)} />
            <span className="photo" style={{ backgroundImage: `url(${BASE}/poster/thumb-${m.id}.webp)` }}>
              <span className="label">{m.name}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="road-note" aria-live="polite">{map.note}</p>
    </fieldset>
  );
}
