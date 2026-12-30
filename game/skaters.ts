/** The people you can play as. No three.js here, so menus can import it. */
export type SkaterId = "asha" | "kabir" | "riya" | "arjun";

export interface Person {
  id: SkaterId;
  name: string;
}

export const SKATERS: Person[] = [
  { id: "asha", name: "Falani" },
  { id: "kabir", name: "Falana" },
  { id: "riya", name: "Dhimkani" },
  { id: "arjun", name: "Dhimkana" },
];

/** The women are modelled in finer detail, with every hair drawn. This is how each is coloured. */
export const LOOKS = {
  asha: { skin: "#e3b48f", lips: "#a83e4c", hair: "#1d100b", cloth: { toigo_fisherman_sweater: "#d6336c" } },
  riya: { skin: "#f3d3b8", lips: "#b4484a", hair: "#2e1a10", cloth: { toigo_fisherman_sweater: "#e0a11b" } },
} satisfies Partial<Record<SkaterId, { skin: string; lips: string; hair: string; cloth: Record<string, string> }>>;

export const skaterById = (id: string | null) => SKATERS.find((s) => s.id === id) ?? SKATERS[0];
