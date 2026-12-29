import { GoButton } from "@/components/GoButton";
import { Face } from "@/components/RoomPanel";
import type { Board } from "@/components/usePlayer";

const number = new Intl.NumberFormat("en-IN");
const SHOWN = 8;

/** Who has collected the most coins in one run. */
export function CoinBoard({ board, player, onBack }: {
  board: Board;
  /** The row of the skater being played now. */
  player: string;
  onBack: () => void;
}) {
  const rows = board.map((row, i) => ({ ...row, place: i + 1 }));
  const own = rows.find((r) => r.id === player);
  // Someone further down still sees where they are.
  const shown = own && own.place > SHOWN ? [...rows.slice(0, SHOWN - 1), own] : rows.slice(0, SHOWN);
  return (
    <>
      <div className="lead">
        <h2>Coin leaderboard</h2>
        <p>The most coins in one run, on any road. Friends show up here once you have met in a room.</p>
      </div>
      <div className="act">
        {shown.length ? (
          <ol className="results coins-won">
            {shown.map((r) => (
              <li key={r.id} className={r.id === player ? "me" : undefined}>
                <span className="place">{r.place}</span>
                <Face rider={r} />
                <span className="who">{r.name}</span>
                <span className="took">
                  <span className="coin-dot" aria-hidden="true" />
                  {number.format(r.coins)}
                  <span className="sr-only"> coins</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="goal">Nobody has any coins yet. Collect some, and your best run goes here.</p>
        )}
        <GoButton onClick={onBack}>Back</GoButton>
      </div>
    </>
  );
}
