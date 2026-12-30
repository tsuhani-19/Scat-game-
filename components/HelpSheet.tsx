import { GoButton } from "@/components/GoButton";
import { stickerFile } from "@/components/MemeSticker";
import { Sheet } from "@/components/Panels";
import type { Sticker } from "@/game/memes";

const MOVES: [keys: string[], swipe: string, what: string][] = [
  [["←", "→"], "Swipe left or right", "Change lane, and turn at corners"],
  [["↑"], "Tap", "Push to go faster"],
  [["↓"], "Swipe down and hold", "Sit low and brake"],
  [["Space"], "Swipe up", "Jump over potholes"],
  [["Space"], "Tap in the air", "Do a trick. Off a ramp, do two"],
  [["Shift"], "Tap the speed dial", "Turbo, once the dial is full"],
];

const FINDS: [Sticker | "magnet", string, string][] = [
  ["bolt", "Lightning", "Fills your turbo. With turbo on you knock traffic away."],
  ["helmet", "Helmet", "Saves you from one crash."],
  ["magnet", "Magnet", "Pulls coins towards you."],
  ["plane", "Ramp", "Flies you over everything, buses too."],
];

export function HelpSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="How to play" onClose={onClose}>
      <p className="advice">Skate into the traffic and slip through the gaps. If you hear a horn, something is coming straight at you.</p>
      <div className="help">
        <ul className="moves">
          {MOVES.map(([keys, swipe, what]) => (
            <li key={what}>
              <span className="keys">{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
              <span className="swipe">{swipe}</span>
              <span>{what}</span>
            </li>
          ))}
        </ul>
        <ul className="finds">
          {FINDS.map(([sticker, name, what]) => (
            <li key={name}>
              {/* A small sticker, already the right size. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={stickerFile(sticker)} alt="" width={64} height={64} />
              <span><strong>{name}</strong> {what}</span>
            </li>
          ))}
        </ul>
      </div>
      <GoButton onClick={onClose}>Got it</GoButton>
    </Sheet>
  );
}
