/** The people you can play as. No three.js here, so menus can import it. */
export type SkaterId = "asha" | "kabir" | "riya" | "arjun";

export interface Person {
  id: SkaterId;
  name: string;
}

export const SKATERS: Person[] = [
  { id: "asha", name: "Asha" },
  { id: "kabir", name: "Kabir" },
  { id: "riya", name: "Riya" },
  { id: "arjun", name: "Arjun" },
];

export const skaterById = (id: string | null) => SKATERS.find((s) => s.id === id) ?? SKATERS[0];
