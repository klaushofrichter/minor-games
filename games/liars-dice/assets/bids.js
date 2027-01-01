// Bids in Liar's Dice: which dice count, which bids may follow, and a bid in words. Shared by the rules, the board and
// the phones (M-009); the types are in bids.d.ts.

/** Does a die count toward a bid on `face`? Wild ones count for every face but one itself. */
export const counts = (d, face, onesWild) => d === face || (onesWild && face !== 1 && d === 1);

/** How many dice count toward a bid on `face`. */
export const matches = (dice, face, onesWild) => dice.filter((d) => counts(d, face, onesWild)).length;

/** Faces a bid may name: with wild ones, ones can't be bid on (they are already in every count). */
export const biddableFaces = (onesWild) => (onesWild ? [2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6]);

/** Is `q × face` a legal next bid after `prev`? A raise is more dice, or as many of a higher face. */
export function isRaise(prev, quantity, face) {
  if (!prev) return quantity >= 1;
  return quantity > prev.quantity || (quantity === prev.quantity && face > prev.face);
}

/** The smallest legal bid on `face` after `prev`. */
export function minimumFor(prev, face) {
  if (!prev) return 1;
  return face > prev.face ? prev.quantity : prev.quantity + 1;
}

const FACE_WORDS = ["", "one", "two", "three", "four", "five", "six"];
const FACE_PLURAL = ["", "ones", "twos", "threes", "fours", "fives", "sixes"];
/** "four fives", "one six": a bid in words. */
export const bidText = (b) => `${b.quantity < 7 ? FACE_WORDS[b.quantity] : b.quantity} ${b.quantity === 1 ? FACE_WORDS[b.face] : FACE_PLURAL[b.face]}`;
