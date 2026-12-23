// Last Card's AI players (E-093). Each reads only its seat's view (SeatView): its own hand, the pile, how many cards
// everyone holds, and what the whole table has seen (`seen`: the cards on the discard pile since it was last turned
// over, and what each player was seen to lack: they drew instead of playing, so they held no card of the colour to
// play and no wild then; with how many cards they have taken since). Never the game's state. The level sets how it
// plays:
//
// - Easy: a card that fits, picked at random, and now and then a draw although a card fits; a wild picks a colour it
//   holds, or any. It keeps nothing for later and never sets anyone up.
// - Normal: the AI as it was before levels (unchanged): hit a nearly finished next player hard, keep wilds for later,
//   play the colour it holds most of.
// - Hard: Normal's rules of thumb, sharpened. It counts the cards it has not seen (the deck less its hand and the
//   pile) and, with what each player was seen to lack, judges how likely the next player can follow each colour and
//   card; it leaves one they likely can't (with two players always, at a larger table when that player is about to
//   go out), and a wild calls such a colour. With two players it values Skip, Reverse and Draw Two as an extra turn,
//   most with a card to follow; at a larger table a Reverse turns play away from a player about to go out. It plays
//   the first of two cards of the same number or symbol later, keeping a way to change colour, and keeps a drawn wild
//   for later while nobody is close to going out.
//
// Simulations (scripts/last-card-sim.ts, E-093): with two players Hard wins about 54 % against Normal, Normal about
// 89 % against Easy. At four and eight players the cards decide most games: Hard is about even with Normal there (a
// test player that saw the next player's hand won only 27.7 % at four, par 25 %), and Easy far behind.
//
// Randomness comes only from the AI's own stream (ctx.random), so a simulation with a seed plays the same game again.
import type { Card, Color, Discard, Kind } from "../rules.ts";

const COLORS: Color[] = ["r", "y", "g", "b"];

export interface Intent {
  name: string;
  payload: unknown;
}
/** What an agent may use besides the view: the AI's own random numbers (from the table, deterministic). */
export interface AgentContext {
  random(): number;
}

/** What the whole table has seen (rules.ts, seenOf): public facts only. */
export interface Seen {
  /** Cards on the discard pile since it was last turned over, as "colour+kind" ("r7", "w+4") → how many. */
  pile: Record<string, number>;
  /** What each player was seen to lack: colour (or "w" for wilds) → cards they have taken since that could be one. */
  lacks: Record<number, Partial<Record<Color | "w", number>>>;
}
/** A seat's view (rules.ts, viewFor): public, plus its own hand. */
export interface SeatView {
  seat: number;
  hand: Card[];
  playable: number[];
  canDraw: boolean;
  canKeep: boolean;
  drewId?: number | null;
  color: Color;
  top: Discard | null;
  next: number;
  dir?: 1 | -1;
  turn?: number;
  order?: number[];
  counts: Record<number, number>;
  totals?: Record<number, number>;
  target?: number;
  phase: "playing" | "roundOver" | "over";
  myTurn: boolean;
  seen?: Seen;
}

export const LEVEL_NAMES = ["easy", "normal", "hard"] as const;
export type Level = (typeof LEVEL_NAMES)[number];

const isNumber = (k: Kind) => /^\d$/.test(k);
const isWild = (c: Pick<Card, "c">) => c.c === "w";
const points = (c: Pick<Card, "k">) => (c.k === "wild" || c.k === "+4" ? 50 : c.k === "skip" || c.k === "rev" || c.k === "+2" ? 20 : Number(c.k));
const play = (c: Card, color?: Color): Intent => ({ name: "play", payload: { id: c.id, ...(c.c === "w" ? { color } : {}) } });
const DRAW: Intent = { name: "draw", payload: null };
const KEEP: Intent = { name: "keep", payload: null };

// ---------- Normal: the AI as it was before levels ----------

/** The Normal AI's move: hit a nearly finished next player hard, keep wilds for later, play the colour it holds most of. */
export function chooseMove(v: SeatView): Intent | null {
  if (!v.myTurn || v.phase !== "playing") return null;
  const cards = v.hand.filter((c) => v.playable.includes(c.id));
  if (!cards.length) return v.canKeep ? KEEP : v.canDraw ? DRAW : null;
  const held = (c: Color) => v.hand.filter((x) => x.c === c).length;
  const best = [...COLORS].sort((a, b) => held(b) - held(a))[0];
  const danger = (v.counts[v.next] ?? 7) <= 2;
  const score = (c: Card) => {
    let n = 0;
    if (c.c === "w") n -= 30; // keep wilds
    if (danger && (c.k === "+2" || c.k === "+4" || c.k === "skip")) n += 60;
    if (c.k === "+4") n -= danger ? 0 : 20;
    if (c.c !== "w") n += held(c.c) * 3;
    if (/^\d$/.test(c.k)) n += Number(c.k) * 0.5; // shed high numbers
    else n += 4;
    return n;
  };
  const pick = cards.reduce((a, b) => (score(b) > score(a) ? b : a));
  return { name: "play", payload: { id: pick.id, ...(pick.c === "w" ? { color: best } : {}) } };
}

// ---------- Easy ----------

/** Easy's chance to draw although a card fits. */
export const E = { draw: 0.1 };
/** Easy: any card that fits, at random; one time in ten it draws although a card fits. */
export function easyMove(v: SeatView, ctx: AgentContext): Intent | null {
  if (!v.myTurn || v.phase !== "playing") return null;
  const cards = v.hand.filter((c) => v.playable.includes(c.id));
  if (!cards.length) return v.canKeep ? KEEP : v.canDraw ? DRAW : null;
  if (v.canDraw && ctx.random() < E.draw) return DRAW;
  const pick = cards[Math.floor(ctx.random() * cards.length)];
  if (!isWild(pick)) return play(pick);
  const mine = [...new Set(v.hand.filter((c) => c.id !== pick.id && !isWild(c)).map((c) => c.c as Color))];
  const from = mine.length ? mine : COLORS;
  return play(pick, from[Math.floor(ctx.random() * from.length)]);
}

// ---------- Hard ----------

const DECK: Record<string, number> = (() => {
  const d: Record<string, number> = {};
  for (const c of COLORS) {
    d[`${c}0`] = 1;
    for (const k of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "skip", "rev", "+2"]) d[c + k] = 2;
  }
  d["wwild"] = 4;
  d["w+4"] = 4;
  return d;
})();

/** The cards this seat has not seen: the deck less its own hand and the discard pile since the last turn-over. */
export function unseen(v: SeatView): Record<string, number> {
  const u = { ...DECK };
  for (const c of v.hand) u[c.c + c.k] = Math.max(0, (u[c.c + c.k] ?? 0) - 1);
  for (const [key, n] of Object.entries(v.seen?.pile ?? {})) u[key] = Math.max(0, (u[key] ?? 0) - n);
  return u;
}

interface Odds {
  total: number;
  color: Record<Color, number>;
  kind: (k: Kind, notColor: Color) => number;
  wild: number;
}
export function oddsOf(u: Record<string, number>): Odds {
  const color = { r: 0, y: 0, g: 0, b: 0 } as Record<Color, number>;
  let total = 0;
  for (const [key, n] of Object.entries(u)) {
    total += n;
    if (key[0] !== "w") color[key[0] as Color] += n;
  }
  return {
    total: Math.max(1, total),
    color,
    kind: (k, notColor) => COLORS.filter((c) => c !== notColor).reduce((n, c) => n + (u[c + k] ?? 0), 0),
    wild: (u["wwild"] ?? 0) + (u["w+4"] ?? 0),
  };
}

/** The chance that a player with n unknown cards holds none of `good` cards out of the unseen pool. */
export const noneOf = (good: number, total: number, n: number) => Math.pow(Math.max(0, 1 - good / total), n);

/** Seats in playing order from `from`, going `dir`. */
function stepFrom(v: SeatView, from: number, dir: 1 | -1, n = 1): number {
  const order = v.order ?? Object.keys(v.counts).map(Number);
  const i = order.indexOf(from);
  const len = order.length;
  return order[(((i + dir * n) % len) + len) % len];
}

/**
 * Hard's weights (tuned with scripts/last-card-sim.ts). `wild`, `plus4`, `shed`, `danger` and the 60 for a hit are
 * Normal's; `starve` (two players) and `starveNear` (larger tables, against a player about to go out) value the chance
 * the next player can't follow beyond `sure`; `chain` an extra turn with a card to follow; `rev` turning play away;
 * `action`/`actionMany` an action card by itself (two players / more); `twin` playing one of a pair of the same number.
 */
export const H = { sure: 0.3, starve: 40, starveNear: 40, chain: 10, keepWild: 1, rev: 40, danger: 2, plus4: 20, wild: 30, shed: 0.5, action: 12, actionMany: 4, twin: -4 };

/** Hard: the Normal AI's rules of thumb, sharpened by what it has seen; see the file's head. */
export function hardMove(v: SeatView, _ctx: AgentContext): Intent | null {
  if (!v.myTurn || v.phase !== "playing") return null;
  const cards = v.hand.filter((c) => v.playable.includes(c.id));
  if (!cards.length) return v.canKeep ? KEEP : v.canDraw ? DRAW : null;
  const order = v.order ?? Object.keys(v.counts).map(Number);
  const two = order.length === 2;
  const dir = v.dir ?? 1;
  const lacks = v.seen?.lacks ?? {};
  const odds = oddsOf(unseen(v));
  const count = (seat: number) => v.counts[seat] ?? 7;
  const step = (from: number, d: 1 | -1, n = 1) => stepFrom(v, from, d, n);
  const held = (c: Color, hand = v.hand) => hand.filter((x) => x.c === c).length;
  const nextSeat = step(v.seat, dir);
  const prevSeat = step(v.seat, dir === 1 ? -1 : 1);
  const danger = (seat: number) => seat !== v.seat && count(seat) <= H.danger;
  /** The chance `seat` can follow colour `col` on kind `k`: from the cards unseen, and what it was seen to lack. */
  const canFollow = (seat: number, col: Color, k: Kind) => {
    const n = count(seat);
    const unknown = (key: Color | "w") => Math.min(n, lacks[seat]?.[key] ?? n);
    const noColour = noneOf(odds.color[col], odds.total, unknown(col));
    const noWild = noneOf(odds.wild, odds.total, unknown("w"));
    const noKind = k === "wild" || k === "+4" ? 1 : noneOf(odds.kind(k, col), odds.total, n);
    return 1 - noColour * noWild * noKind;
  };
  const score = (c: Card, col: Color): number => {
    const after = v.hand.filter((x) => x.id !== c.id);
    if (!after.length) return 1e6;
    let d = dir;
    if (c.k === "rev") d = (d * -1) as 1 | -1;
    const hits = c.k === "skip" || c.k === "+2" || c.k === "+4" || (c.k === "rev" && two);
    const victim = hits ? step(v.seat, d) : null;
    const mover = hits ? step(v.seat, d, 2) : step(v.seat, d);
    let n = 0;
    // The Normal AI's rules of thumb.
    if (isWild(c)) n -= H.wild;
    if (victim !== null && danger(victim) && c.k !== "rev") n += 60;
    if (c.k === "+4") n -= victim !== null && danger(victim) ? 0 : H.plus4;
    n += held(col, isWild(c) ? after : v.hand) * 3;
    n += isNumber(c.k) ? Number(c.k) * H.shed : two ? H.action : H.actionMany;
    // Reverse in a larger game turns the play away from a player about to go out.
    if (c.k === "rev" && !two) n += ((danger(nextSeat) ? 1 : 0) - (danger(prevSeat) ? 1 : 0)) * H.rev;
    // Two players: Skip, Reverse and Draw Two give another turn; worth more with a card to follow.
    if (two && hits && after.some((x) => isWild(x) || x.c === col || x.k === c.k)) n += H.chain;
    // Keep a card of the same number or symbol in another colour less: play the pair's first card.
    if (!isWild(c) && after.some((x) => x.k === c.k && x.c !== c.c)) n += H.twin;
    // Leave the next player a colour and a card they likely can't follow.
    // (With two players always; in a larger game only against a player about to go out, as play moves on anyway.)
    const starve = two ? H.starve : danger(mover) ? H.starveNear : 0;
    if (mover !== v.seat && starve) n += Math.max(0, 1 - canFollow(mover, col, c.k) - H.sure) * starve;
    return n;
  };
  let best: { c: Card; n: number; col: Color } | null = null;
  for (const c of cards)
    for (const col of isWild(c) ? COLORS : [c.c as Color]) {
      const n = score(c, col);
      if (!best || n > best.n) best = { c, n, col };
    }
  const pick = best!;
  // A drawn wild is kept for later when nobody is close to going out.
  if (H.keepWild && v.canKeep && isWild(pick.c) && v.hand.length > 3 && !order.some(danger)) return KEEP;
  return play(pick.c, pick.col);
}

/** The move for a seat at a level (unknown levels play Normal). */
export function chooseFor(level: unknown, v: SeatView, ctx: AgentContext): Intent | null {
  if (level === "easy") return easyMove(v, ctx);
  if (level === "hard") return hardMove(v, ctx);
  return chooseMove(v);
}
