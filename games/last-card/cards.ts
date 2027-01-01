// Last Card's cards: what the rules deal and the AI players count (M-009). No imports, so that both can use it.

export const COLORS = ["r", "y", "g", "b"] as const;
export type Color = (typeof COLORS)[number];
export type Kind = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "skip" | "rev" | "+2" | "wild" | "+4";
export interface Card {
  id: number;
  /** "w" for the wild cards. */
  c: Color | "w";
  k: Kind;
}

/** The 108 cards: per colour one 0, two of 1–9, Skip, Reverse and Draw Two; four Wilds and four Wild Draw Fours. */
export function fullDeck(): Card[] {
  const cards: Card[] = [];
  let id = 1;
  for (const c of COLORS) {
    cards.push({ id: id++, c, k: "0" });
    for (const k of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "skip", "rev", "+2"] as Kind[]) for (let n = 0; n < 2; n++) cards.push({ id: id++, c, k });
  }
  for (let n = 0; n < 4; n++) cards.push({ id: id++, c: "w", k: "wild" }, { id: id++, c: "w", k: "+4" });
  return cards;
}
