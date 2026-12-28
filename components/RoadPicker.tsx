import { MAPS, type GameMap, type MapId } from "@/game/maps";

/** One painted disc per road, like the medallions on a truck's tailboard. */
const ART: Record<MapId, { sky: string; art: React.ReactNode }> = {
  sheher: {
    sky: "#3fb4cf",
    art: (
      <>
        <path d="M6 40V18h12v22zM30 40V12h12v28z" fill="#f2a7a0" />
        <path d="M18 40V24h12v16z" fill="#ffc21a" />
        <path d="M10 22h4v4h-4zM34 17h4v4h-4zM34 25h4v4h-4zM22 28h4v4h-4z" fill="#1b1a4b" />
        <path d="M0 38h48v10H0z" fill="#625e70" />
      </>
    ),
  },
  pahadi: {
    sky: "#a8dcec",
    art: (
      <>
        <path d="M-4 40 15 10l12 19 7-9 18 20z" fill="#357a4f" />
        <path d="m15 10-6 10 6-2 5 1z" fill="#fff" />
        <path d="M20 48c2-7 14-6 13-11s-9-3-8-8l3 0c0 3 11 3 11 8s-9 5-9 11z" fill="#1b1a4b" />
      </>
    ),
  },
  barf: {
    sky: "#6f9fd0",
    art: (
      <path
        d="M24 7v34M9.300 15.500l29.400 17M38.700 15.500l-29.400 17M19 11l5 5 5-5M19 37l5-5 5 5M9 22l7-2-2-7M39 26l-7 2 2 7M39 22l-7-2 2-7M9 26l7 2-2 7"
        fill="none"
        stroke="#fff"
        strokeWidth="3.200"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  registan: {
    sky: "#ffc21a",
    art: (
      <>
        <circle cx="33" cy="17" r="7" fill="#fff6e0" />
        <path d="M0 36q14-12 26-3t22-3v20H0z" fill="#d9883f" />
        <path d="M15 38V17M15 30H9v-6M15 27h6v-6" fill="none" stroke="#2f7a48" strokeWidth="4" strokeLinecap="round" />
      </>
    ),
  },
  samundar: {
    sky: "#bdeef0",
    art: (
      <>
        <path d="M0 31q6-4 12 0t12 0 12 0 12 0v17H0z" fill="#0b7a86" />
        <path d="M0 48q18-14 34 0z" fill="#f3d79b" />
        <path d="M17 42q3-14 9-24" fill="none" stroke="#7a5238" strokeWidth="3.500" />
        <path d="M26 18q-9-8-15 1 8-4 15-1zm0 0Q26 7 36 8q-7 3-10 10zm0 0q11-4 14 6-7-6-14-6zm0 0q-9 2-9 11 3-8 9-11z" fill="#2f9e55" />
      </>
    ),
  },
  raat: {
    sky: "#1b1a4b",
    art: (
      <>
        <path d="M31 8a13 13 0 1 0 9 21A15 15 0 0 1 31 8z" fill="#ffe9a8" />
        <path d="M10 8l-3 8M15 22l-3 8M40 34l-3 8M24 37l-2 6" stroke="#8fa8ff" strokeWidth="2.600" strokeLinecap="round" />
      </>
    ),
  },
};

export function RoadPicker({ map, onPick }: { map: GameMap; onPick: (map: GameMap) => void }) {
  return (
    <fieldset className="roads">
      <legend className="sr-only">Choose your road</legend>
      <div className="discs">
        {MAPS.map((m) => (
          <label key={m.id} className="disc" title={m.name}>
            <input
              type="radio"
              name="road"
              value={m.id}
              aria-label={m.name}
              checked={m.id === map.id}
              onChange={() => onPick(m)}
            />
            <svg viewBox="0 0 48 48" aria-hidden="true" style={{ background: ART[m.id].sky }}>
              {ART[m.id].art}
            </svg>
          </label>
        ))}
      </div>
      <p className="road-name" aria-live="polite">
        <strong>{map.name}</strong>
        <span>{map.note}</span>
      </p>
    </fieldset>
  );
}
