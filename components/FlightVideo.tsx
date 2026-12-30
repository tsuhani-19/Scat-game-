import type { RefObject } from "react";

/** Where the song's video shows during a jump. It stays in the page, so the video is only fetched once. */
export function FlightVideo({ box, shown, over }: {
  box: RefObject<HTMLDivElement | null>;
  shown: boolean;
  /** On top of an open sheet, where it can also be tapped. */
  over: boolean;
}) {
  return (
    <div className={over ? "flight-video over" : "flight-video"} data-shown={shown || undefined} aria-hidden={!shown}>
      <div ref={box} />
    </div>
  );
}
