import { useEffect, useRef, useState } from "react";
import type { Heroine } from "@/game/heroine";
import type { GameMap } from "@/game/maps";
import type { Person } from "@/game/skaters";

/** One canvas for as long as the page is open, so coming back to the first screen is instant. */
let stage: Promise<{ canvas: HTMLCanvasElement; heroine: Heroine }> | null = null;
function openStage() {
  // The picture of the skater leaps in first. Setting up 3D meanwhile would make it stutter.
  const leapt = new Promise((done) => setTimeout(done, 900));
  stage ??= Promise.all([import("@/game/heroine"), leapt]).then(([{ Heroine }]) => {
    const canvas = document.createElement("canvas");
    return { canvas, heroine: new Heroine(canvas, matchMedia("(prefers-reduced-motion: reduce)").matches) };
  });
  return stage;
}

/** The skater on the poster, in 3D. The picture stays until it is ready, or for good where 3D does not work. */
export function LiveSkater({ map, person, picture }: { map: GameMap; person: Person; picture: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const holder = box.current;
    if (!holder) return;
    let here = true;
    let leave = () => {};
    openStage().then(async ({ canvas, heroine }) => {
      if (!here) return;
      holder.append(canvas);
      const onMove = (e: PointerEvent) => heroine.point((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      const onHide = () => (document.hidden ? heroine.stop() : heroine.play());
      window.addEventListener("pointermove", onMove);
      leave = () => {
        window.removeEventListener("pointermove", onMove);
        document.removeEventListener("visibilitychange", onHide);
        heroine.stop();
        canvas.remove();
      };
      if (!(await heroine.show(person, map.id)) || !here) return;
      document.addEventListener("visibilitychange", onHide);
      heroine.play();
      setLive(true);
    }).catch((error) => {
      console.warn("The skater is shown as a picture", error);
      if (here) setLive(false);
    });
    return () => {
      here = false;
      leave();
    };
  }, [map.id, person]);

  return (
    <div className="flyer" data-live={live || undefined} aria-hidden="true">
      {/* Already the right size and format, so there is nothing for next/image to improve. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={map.id + person.id} src={picture} alt="" />
      <div ref={box} className="live" />
    </div>
  );
}
