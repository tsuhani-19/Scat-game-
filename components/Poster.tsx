import { useEffect, useRef } from "react";
import { Cow } from "@/components/Cow";
import { LiveSkater } from "@/components/LiveSkater";
import { BASE } from "@/game/base";
import type { GameMap } from "@/game/maps";
import type { Person } from "@/game/skaters";

const file = (name: string) => `${BASE}/poster/${name}.webp`;

/**
 * The picture behind the menus: a real street from the game, whoever is skating
 * flying out of it in 3D, and a painted truck panel for the words.
 */
export function Poster({ map, person, quiet = false, cow = false, children }: {
  map: GameMap;
  person: Person;
  /** Only the paint, for screens with a lot on them. */
  quiet?: boolean;
  /** With the cow in the corner. */
  cow?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);

  // The layers shift a little against each other as the mouse moves.
  useEffect(() => {
    const poster = ref.current;
    if (!poster || !matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        poster.style.setProperty("--px", (e.clientX / innerWidth - 0.5).toFixed(3));
        poster.style.setProperty("--py", (e.clientY / innerHeight - 0.5).toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <section ref={ref} className={quiet ? "poster quiet" : "poster"} data-road={map.id}>
      {/* Already the right size and format, so there is nothing for next/image to improve. */}
      {/* eslint-disable @next/next/no-img-element */}
      {!quiet && (
        <div className="view" aria-hidden="true">
          <img key={map.id} className="street" src={file(map.id)} alt="" />
        </div>
      )}
      <div className="paint" aria-hidden="true" />
      {!quiet && (
        <>
          <div className="trim" aria-hidden="true" />
          <LiveSkater map={map} person={person} picture={file(`${map.id}-${person.id}`)} />
        </>
      )}
      {/* eslint-enable @next/next/no-img-element */}
      <div className="front">{children}</div>
      {cow && !quiet && <Cow />}
    </section>
  );
}
