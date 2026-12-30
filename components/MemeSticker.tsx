import { BASE } from "@/game/base";
import type { Sticker } from "@/game/memes";

export interface Slapped {
  id: number;
  sticker: Sticker;
  /** Empty when the player's own sound does the talking. */
  text: string;
  big: boolean;
}

/** The magnet is only in the help, never in a joke. */
export const stickerFile = (sticker: Sticker | "magnet") => `${BASE}/stickers/${sticker}.webp`;

/** A sticker over the road. They take turns on the left and the right, out of the skater's way. */
export function MemeSticker({ meme: { id, sticker, text, big }, right }: {
  meme: Slapped;
  /** Something else is on the left. */
  right: boolean;
}) {
  return (
    <div className={big ? "meme big" : id % 2 && !right ? "meme" : "meme right"} role="status">
      {/* Already small, and shown for two seconds, so there is nothing for next/image to improve. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={stickerFile(sticker)} alt="" width={256} height={256} />
      {text && <p className={text.length > 14 ? "wordy" : undefined}>{text}</p>}
    </div>
  );
}
