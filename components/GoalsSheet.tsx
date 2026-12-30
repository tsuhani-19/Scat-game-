import { GoButton } from "@/components/GoButton";
import { Icon } from "@/components/Icon";
import { Sheet } from "@/components/Panels";
import { GOALS } from "@/game/goals";

export function GoalsSheet({ done, onClose }: { done: number; onClose: () => void }) {
  return (
    <Sheet title="Goals" onClose={onClose}>
      <p className="advice">{done < GOALS.length ? `${done} of ${GOALS.length} done. Finish each one in a single run.` : `All ${GOALS.length} done!`}</p>
      <ol className="goals">
        {GOALS.map((g, i) => (
          <li key={g.text} className={i < done ? "done" : i === done ? "next" : undefined}>
            <span className="mark">{i < done ? <Icon name="tick" /> : i + 1}</span>
            {g.text}
            {i < done && <span className="sr-only">, done</span>}
          </li>
        ))}
      </ol>
      <GoButton onClick={onClose}>Back</GoButton>
    </Sheet>
  );
}
