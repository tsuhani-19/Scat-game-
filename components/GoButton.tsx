import { useEffect, useRef } from "react";

/** The big yellow button. There is one on every menu, and Enter presses it. */
export function GoButton({ onClick, busy = false, children }: { onClick: () => void; busy?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      className="go"
      // Kept focusable while it waits, so the keyboard does not lose its place.
      aria-disabled={busy}
      // Ignore a jump that was still being pressed when the menu appeared.
      onClick={() => !busy && performance.now() - shownAt.current > 350 && onClick()}
    >
      {children}
    </button>
  );
}
