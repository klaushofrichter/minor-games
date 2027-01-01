export type Face = 1 | 2 | 3 | 4 | 5 | 6;
/** How many dice of which face. */
export interface Call {
  quantity: number;
  face: Face;
}
export const counts: (die: Face, face: Face, onesWild: boolean) => boolean;
export const matches: (dice: readonly Face[], face: Face, onesWild: boolean) => number;
export const biddableFaces: (onesWild: boolean) => Face[];
export function isRaise(prev: Call | null, quantity: number, face: number): boolean;
export function minimumFor(prev: Call | null, face: Face): number;
export const bidText: (bid: Call) => string;
