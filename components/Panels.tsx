import { useEffect, useRef } from "react";
import { Icon } from "@/components/Icon";

/** A paper sheet over whatever was there before: the leaderboard, the goals and so on. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <header>
          <h2 id="sheet-title">{title}</h2>
          <button type="button" className="shut" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  );
}

/** A card beside the skater, with the street still in view. */
export function Card({ title, onFree, children }: {
  title: string;
  /** Reports what the card leaves free, as shares of the screen from the left and the top. */
  onFree: (across: number, down: number) => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    const report = () => {
      const across = card.offsetLeft / innerWidth;
      if (across > 0.4) onFree(across, 1);
      else onFree(1, card.offsetTop / innerHeight);
    };
    const observer = new ResizeObserver(report);
    observer.observe(card);
    window.addEventListener("resize", report);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", report);
    };
  }, [onFree]);
  return (
    <section ref={ref} className="card">
      <h2>{title}</h2>
      <div className="card-body">{children}</div>
    </section>
  );
}
