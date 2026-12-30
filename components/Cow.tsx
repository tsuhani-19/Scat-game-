import { useEffect, useState } from "react";
import { stickerFile } from "@/components/MemeSticker";

/** The owner of the road, on the first screen. She says so now and then, and when tapped. */
export function Cow() {
  const [said, setSaid] = useState(0);

  useEffect(() => {
    const again = window.setTimeout(() => setSaid((n) => n + 1), 6500);
    return () => window.clearTimeout(again);
  }, [said]);

  return (
    <div className="gang" aria-hidden="true">
      <div className="pal" onPointerDown={() => setSaid((n) => n + 1)}>
        <p key={`says-${said}`}>Road mera, rules mere.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={said} src={stickerFile("cow")} alt="" draggable={false} />
      </div>
    </div>
  );
}
