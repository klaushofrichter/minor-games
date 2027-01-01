// Last Card (E-023): the shedding card game of colours and numbers, for 2 to 8 players, built on games-service's sling
// (D-189): players push a card off the top of their phone and it flies onto the pile. Match the top card's colour or
// its number or symbol; Skip, Reverse and Draw Two hit the next player, a Wild picks the colour, a Wild Draw Four does
// both. Whoever plays their last card first wins the round and scores what the others still hold; the first to the
// target wins the game. When a player is down to one card, the board calls it for them: "Last card!".
import { count, createRng, defineGame, leastAward, list, mostAward, type GameAward, type GameContext, type SeatInfo, type StepInfo } from "@game-table/sdk";
import { shuffle } from "@game-table/sdk/cards";
import { chooseFor, chooseMove, type SeatView, type Seen } from "./ai/agent.ts";

export const COLORS = ["r", "y", "g", "b"] as const;
export type Color = (typeof COLORS)[number];
export type Kind = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "skip" | "rev" | "+2" | "wild" | "+4";
export interface Card {
  id: number;
  /** "w" for the wild cards. */
  c: Color | "w";
  k: Kind;
}
/** A card on the discard pile, with the colour it set and how it lies (picked when it landed, so the pile looks thrown). */
export interface Discard extends Card {
  color: Color;
  angle: number;
  dx: number;
  dy: number;
  seat: number | null;
}

export interface Player {
  seat: number;
  name: string;
  hand: Card[];
  played: number;
  actions: number;
  wilds: number;
  drawn: number;
  forced: number;
  lastCalls: number;
  /** Times this player changed the colour to play (another colour by number or symbol, or a wild calling a new one). */
  changes: number;
  /** The most points won in one round. */
  bestRound: number;
  /** The most cards held during a round this player went on to win. */
  comeback: number;
  /** The most cards held at once. */
  maxHand: number;
}
export type Lacks = Partial<Record<Color | "w", number>>;
export interface RoundResult {
  round: number;
  out: number;
  scores: Record<number, number>;
}
export interface State {
  target: number;
  turnMs: number;
  roundMs: number;
  order: number[];
  players: Record<number, Player>;
  round: number;
  phase: "playing" | "roundOver" | "over";
  turn: number;
  dir: 1 | -1;
  color: Color;
  drawPile: Card[];
  discard: Discard[];
  /** The player on turn drew a card this turn: they may play only that card, or keep it. */
  drewId: number | null;
  results: RoundResult[];
  winners: number[];
  /** The most cards each seat has held in this round (for Comeback). */
  roundMax: Record<number, number>;
  /** The deals' seed (a setting, E-080): the same seed deals the same cards and turns the pile over the same way,
   * round after round, whatever is played. Absent (0): the table's random numbers, and the state as before. */
  seed?: number;
  /** With a seed: how often the pile was turned over in this round (each turn-over its own stream). */
  turnOvers?: number;
  /**
   * What each player was seen to lack (public, for the AI players' view; E-093), cleared each round: a player who drew
   * instead of playing held no card of the colour to play and no wild then. Per colour (and "w" for wilds): how many
   * cards they have taken since that could be one. Gone once they play that colour (or a wild), or keep a drawn card.
   */
  lacks?: Record<number, Lacks>;
}

/** A seat's points so far, from the rounds' results. */
export const totalOf = (s: Pick<State, "results">, seat: number) => s.results.reduce((n, r) => n + r.scores[seat], 0);
/** Rounds a seat won by playing its last card first. */
export const outsOf = (s: Pick<State, "results">, seat: number) => s.results.filter((r) => r.out === seat).length;
const totals = (s: State) => Object.fromEntries(s.order.map((x) => [x, totalOf(s, x)]));

const HAND = 7;
const PILE_SHOWN = 8;
const NAMES: Record<Color, string> = { r: "red", y: "yellow", g: "green", b: "blue" };
const KIND_NAMES: Partial<Record<Kind, string>> = { skip: "Skip", rev: "Reverse", "+2": "Draw Two", wild: "Wild", "+4": "Wild Draw Four" };

/** A card in words: "red 7", "blue Skip", "Wild". */
export const cardName = (c: Pick<Card, "c" | "k">) => (c.c === "w" ? KIND_NAMES[c.k]! : `${NAMES[c.c]} ${KIND_NAMES[c.k] ?? c.k}`);
export const colorName = (c: Color) => NAMES[c];

/** What a card left in a hand scores for the winner of the round: its number, 20 for an action, 50 for a wild. */
export const points = (c: Pick<Card, "k">) => (c.k === "wild" || c.k === "+4" ? 50 : c.k === "skip" || c.k === "rev" || c.k === "+2" ? 20 : Number(c.k));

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

/** May `card` go on a pile whose top is `top` and whose colour is `color`? */
export const fits = (card: Pick<Card, "c" | "k">, top: Pick<Card, "k"> | null, color: Color) => card.c === "w" || card.c === color || (!!top && top.k === card.k && top.k !== "wild" && top.k !== "+4");

const EDGE_ORDER = ["south", "east", "north", "west"] as const;
/** Seats in playing order around the table (the same order as Mexican Train's). */
export function tableOrder(seats: SeatInfo[]): number[] {
  const rank = (s: SeatInfo) => (s.edge ? EDGE_ORDER.indexOf(s.edge) : 0);
  return [...seats].sort((a, b) => rank(a) - rank(b) || a.seat - b.seat).map((s) => s.seat);
}

const step = (s: State, from: number, n = 1) => {
  const i = s.order.indexOf(from);
  const len = s.order.length;
  return s.order[(((i + s.dir * n) % len) + len) % len];
};
const top = (s: State) => s.discard.at(-1) ?? null;

/** The cards the player on turn may play now (ids). */
export function playable(s: Pick<State, "turn" | "players" | "discard" | "color" | "drewId" | "phase">, seat: number): number[] {
  if (s.phase !== "playing" || s.turn !== seat) return [];
  const t = s.discard.at(-1) ?? null;
  return s.players[seat].hand.filter((c) => (s.drewId === null || c.id === s.drewId) && fits(c, t, s.color)).map((c) => c.id);
}

type Events = { name: string; data?: unknown }[];

/** After a hand grew: the most cards held, in the game and in this round. */
function held(s: State, seat: number) {
  const n = s.players[seat].hand.length;
  if (n > s.players[seat].maxHand) s.players[seat] = { ...s.players[seat], maxHand: n };
  if (n > (s.roundMax[seat] ?? 0)) s.roundMax = { ...s.roundMax, [seat]: n };
}

function armTurn(s: State, ctx: GameContext) {
  ctx.clearTimer("turn");
  if (s.turnMs > 0 && s.phase === "playing") ctx.setTimer("turn", s.turnMs);
}

/**
 * The random numbers for one shuffle: with a seed, a stream of its own for the round and the turn-over (`n`, 0 for the
 * deal), so the same seed gives the same cards whatever was played; without one, the table's (`ctx.random`).
 */
export function shuffleRandom(s: Pick<State, "seed">, round: number, n: number, ctx: Pick<GameContext, "random">): () => number {
  return s.seed ? createRng((s.seed * 1009 + round * 101 + n) >>> 0) : ctx.random;
}

/** Take n cards from the draw pile, turning the discards (all but the top card) over into it when it runs out. */
function take(s: State, n: number, ctx: GameContext, events: Events): Card[] {
  const got: Card[] = [];
  for (let i = 0; i < n; i++) {
    if (!s.drawPile.length && s.discard.length > 1) {
      const keep = s.discard.at(-1)!;
      const back = s.discard.slice(0, -1).map(({ id, c, k }) => ({ id, c, k }));
      if (s.seed) s.turnOvers = (s.turnOvers ?? 0) + 1;
      s.drawPile = shuffle(back, shuffleRandom(s, s.round, s.turnOvers ?? 0, ctx));
      s.discard = [keep];
      events.push({ name: "reshuffled", data: { cards: s.drawPile.length } });
    }
    const card = s.drawPile.pop();
    if (!card) break;
    got.push(card);
  }
  return got;
}

function deal(s0: State, round: number, ctx: GameContext): State {
  const s: State = { ...s0, round, phase: "playing", dir: 1, drewId: null, ...(s0.seed ? { turnOvers: 0 } : {}), players: { ...s0.players } };
  const random = shuffleRandom(s, round, 0, ctx);
  s.drawPile = shuffle(fullDeck(), random);
  for (const seat of s.order) s.players[seat] = { ...s.players[seat], hand: s.drawPile.splice(-HAND) };
  // The first card of the pile is a number: action cards and wilds go back into the pile.
  let first = s.drawPile.pop()!;
  while (first.c === "w" || !/^\d$/.test(first.k)) {
    s.drawPile.splice(s.seed ? Math.floor(random() * (s.drawPile.length + 1)) : ctx.randomInt(0, s.drawPile.length), 0, first);
    first = s.drawPile.pop()!;
  }
  s.discard = [{ ...first, color: first.c as Color, angle: ctx.randomInt(-12, 12), dx: 0, dy: 0, seat: null }];
  s.color = first.c as Color;
  s.turn = s.order[(round - 1) % s.order.length];
  s.roundMax = Object.fromEntries(s.order.map((x) => [x, HAND]));
  s.lacks = {};
  for (const x of s.order) held(s, x);
  return s;
}

function endRound(s: State, out: number, ctx: GameContext, events: Events): State {
  ctx.clearTimer("turn");
  const scores: Record<number, number> = {};
  let won = 0;
  for (const seat of s.order) {
    scores[seat] = 0;
    if (seat !== out) won += s.players[seat].hand.reduce((n, c) => n + points(c), 0);
  }
  scores[out] = won;
  const p = s.players[out];
  const players = {
    ...s.players,
    [out]: { ...p, bestRound: Math.max(p.bestRound, won), comeback: Math.max(p.comeback, s.roundMax[out] ?? 0) },
  };
  const results = [...s.results, { round: s.round, out, scores }];
  const next: State = { ...s, players, results, drewId: null };
  const best = Math.max(...s.order.map((seat) => totalOf(next, seat)));
  if (best >= s.target) {
    const winners = s.order.filter((seat) => totalOf(next, seat) === best);
    events.push({ name: "roundOver", data: { round: s.round, out, scores } }, { name: "won", data: { winners } });
    return { ...next, phase: "over", winners };
  }
  events.push({ name: "roundOver", data: { round: s.round, out, scores } });
  ctx.setTimer("next", Math.max(1000, s.roundMs));
  return { ...next, phase: "roundOver" };
}

/** The turn moves on: to the next player, or past them (`skip`). */
function advance(s: State, ctx: GameContext, skip = false): State {
  const next = { ...s, turn: step(s, s.turn, skip ? 2 : 1), drewId: null };
  armTurn(next, ctx);
  return next;
}

function play(s0: State, seat: number, id: number, chosen: unknown, ctx: GameContext, auto = false): { state: State; events: Events } | { reject: string } {
  if (s0.phase !== "playing") return { reject: "The round is over" };
  if (s0.turn !== seat) return { reject: "Wait for your turn" };
  const p = s0.players[seat];
  const card = p.hand.find((c) => c.id === id);
  if (!card) return { reject: "That card is not in your hand" };
  if (s0.drewId !== null && id !== s0.drewId) return { reject: "Play the card you drew, or keep it" };
  if (!fits(card, top(s0), s0.color)) return { reject: `That card doesn't match: play ${colorName(s0.color)} or ${top(s0)?.k ?? "a wild card"}` };
  let color = card.c as Color;
  if (card.c === "w") {
    if (!COLORS.includes(chosen as Color)) return { reject: "Pick a colour for the wild card" };
    color = chosen as Color;
  }
  const s: State = { ...s0, players: { ...s0.players }, drawPile: [...s0.drawPile], discard: [...s0.discard] };
  const hand = p.hand.filter((c) => c.id !== id);
  const action = card.k === "skip" || card.k === "rev" || card.k === "+2" || card.k === "+4";
  const changed = color !== s0.color;
  s.players[seat] = { ...p, hand, played: p.played + 1, actions: p.actions + (action ? 1 : 0), wilds: p.wilds + (card.c === "w" ? 1 : 0), lastCalls: p.lastCalls + (hand.length === 1 ? 1 : 0), changes: p.changes + (changed ? 1 : 0) };
  const landed: Discard = { ...card, color, angle: ctx.randomInt(-28, 28), dx: ctx.randomInt(-22, 22), dy: ctx.randomInt(-22, 22), seat };
  s.discard = [...s.discard, landed]; // every card stays for reshuffling; only the view caps the pile (PILE_SHOWN)
  s.color = color;
  s.drewId = null;
  s.lacks = forget(s, seat, card.c === "w" ? [color, "w"] : [color]);
  const events: Events = [{ name: "played", data: { seat, card: landed, auto } }];
  if (hand.length === 1) events.push({ name: "lastCard", data: { seat } });

  // What the card does to the next player.
  let skip = false;
  if (card.k === "rev") {
    s.dir = (s.dir * -1) as 1 | -1;
    events.push({ name: "reversed", data: { dir: s.dir } });
    if (s.order.length === 2) skip = true;
  } else if (card.k === "skip") {
    skip = true;
    events.push({ name: "skipped", data: { seat: step(s, seat) } });
  } else if (card.k === "+2" || card.k === "+4") {
    const victim = step(s, seat);
    const n = card.k === "+2" ? 2 : 4;
    const got = take(s, n, ctx, events);
    const v = s.players[victim];
    s.players[victim] = { ...v, hand: [...v.hand, ...got], drawn: v.drawn + got.length, forced: v.forced + got.length };
    s.lacks = taken(s, victim, got.length);
    held(s, victim);
    events.push({ name: "drew", data: { seat: victim, n: got.length, forced: true } });
    skip = true;
  }
  if (!hand.length) return { state: endRound(s, seat, ctx, events), events };
  return { state: advance(s, ctx, skip), events };
}

function draw(s0: State, seat: number, ctx: GameContext, auto = false): { state: State; events: Events } | { reject: string } {
  if (s0.phase !== "playing") return { reject: "The round is over" };
  if (s0.turn !== seat) return { reject: "Wait for your turn" };
  if (s0.drewId !== null) return { reject: "You drew already: play that card or keep it" };
  const s: State = { ...s0, players: { ...s0.players }, drawPile: [...s0.drawPile], discard: [...s0.discard] };
  const events: Events = [];
  const [card] = take(s, 1, ctx, events);
  const p = s.players[seat];
  if (!card) {
    events.push({ name: "passed", data: { seat, empty: true } });
    return { state: advance(s, ctx), events };
  }
  s.players[seat] = { ...p, hand: [...p.hand, card], drawn: p.drawn + 1 };
  held(s, seat);
  s.lacks = drewOn(s, seat, fits(card, top(s), s.color));
  events.push({ name: "drew", data: { seat, n: 1, auto } });
  // A card that can't be played ends the turn at once; one that can waits for Play or Keep.
  if (!fits(card, top(s), s.color)) {
    events.push({ name: "passed", data: { seat } });
    return { state: advance(s, ctx), events };
  }
  s.drewId = card.id;
  armTurn(s, ctx);
  return { state: s, events };
}

// ---------- AI ----------

// The AI players' moves live in ai/agent.ts (E-093); the Normal level is the AI as it was, and the turn timer uses it.
export { chooseMove, type SeatView } from "./ai/agent.ts";

/** What the whole table has seen, for the AI players (public: every card on the pile landed in front of everyone). */
function seenOf(s: State): Seen {
  const pile: Record<string, number> = {};
  for (const d of s.discard) pile[d.c + d.k] = (pile[d.c + d.k] ?? 0) + 1;
  return { pile, lacks: s.lacks ?? {} };
}

/** A player's lacks, less `keys` (they played that colour, called it with a wild, played a wild or kept a card). */
function forget(s: State, seat: number, keys: (Color | "w")[]): State["lacks"] {
  const now = s.lacks?.[seat];
  if (!now || !keys.some((k) => k in now)) return s.lacks;
  const next = { ...now };
  for (const k of keys) delete next[k];
  return { ...s.lacks, [seat]: next };
}

/** The player on turn keeps the card they drew, which fits: they no longer lack the colour to play, or a wild. */
const keep = (s: State, seat: number, ctx: GameContext): State => advance({ ...s, lacks: forget(s, seat, [s.color, "w"]) }, ctx);

/** A player took n unseen cards: each could be what they lacked. */
function taken(s: State, seat: number, n: number): State["lacks"] {
  const now = s.lacks?.[seat];
  if (!now || !n) return s.lacks;
  return { ...s.lacks, [seat]: Object.fromEntries(Object.entries(now).map(([k, m]) => [k, m + n])) };
}

/** A player drew instead of playing: they had none of the colour to play and no wild; the card drawn is one more,
 * though one that doesn't fit is neither. */
function drewOn(s: State, seat: number, fit: boolean): State["lacks"] {
  const now: Lacks = { ...(s.lacks?.[seat] ?? {}), [s.color]: 0, w: 0 };
  for (const k of Object.keys(now) as (Color | "w")[]) if (fit || (k !== s.color && k !== "w")) now[k] = now[k]! + 1;
  return { ...s.lacks, [seat]: now };
}

function viewFor(s: State, seat: number): SeatView & Record<string, unknown> {
  const me = s.players[seat];
  const myTurn = s.phase === "playing" && s.turn === seat;
  return {
    seat,
    hand: me?.hand ?? [],
    playable: me ? playable(s, seat) : [],
    canDraw: myTurn && s.drewId === null,
    canKeep: myTurn && s.drewId !== null,
    drewId: myTurn ? s.drewId : null,
    color: s.color,
    top: top(s),
    next: step(s, s.turn),
    dir: s.dir,
    turn: s.turn,
    counts: Object.fromEntries(s.order.map((x) => [x, s.players[x].hand.length])),
    totals: totals(s),
    names: Object.fromEntries(s.order.map((x) => [x, s.players[x].name])),
    order: s.order,
    round: s.round,
    target: s.target,
    phase: s.phase,
    last: s.results.at(-1) ?? null,
    winners: s.winners,
    myTurn,
    seen: seenOf(s),
  };
}

function publicView(s: State) {
  return {
    order: s.order,
    turn: s.turn,
    dir: s.dir,
    color: s.color,
    pile: s.discard.slice(-PILE_SHOWN),
    drawPile: s.drawPile.length,
    counts: Object.fromEntries(s.order.map((x) => [x, s.players[x].hand.length])),
    totals: totals(s),
    names: Object.fromEntries(s.order.map((x) => [x, s.players[x].name])),
    round: s.round,
    target: s.target,
    phase: s.phase,
    last: s.results.at(-1) ?? null,
    winners: s.winners,
    drew: s.drewId !== null,
    /** The pause after a round, for the board's countdown bar. */
    roundMs: Math.max(1000, s.roundMs),
  };
}

export default defineGame<State>({
  setup(ctx, settings) {
    const order = tableOrder(ctx.seats);
    const players: Record<number, Player> = {};
    for (const x of ctx.seats) players[x.seat] = { seat: x.seat, name: x.name, hand: [], played: 0, actions: 0, wilds: 0, drawn: 0, forced: 0, lastCalls: 0, changes: 0, bestRound: 0, comeback: 0, maxHand: 0 };
    const base: State = {
      target: Number(settings.target ?? 200),
      turnMs: Number(settings.turnSeconds ?? 30) * 1000,
      roundMs: Number(settings.roundSeconds ?? 12) * 1000,
      order,
      players,
      round: 0,
      phase: "playing",
      turn: order[0],
      dir: 1,
      color: "r",
      drawPile: [],
      discard: [],
      drewId: null,
      results: [],
      winners: [],
      roundMax: {},
    };
    const seed = Math.max(0, Math.floor(Number(settings.seed ?? 0))) || 0;
    if (seed) base.seed = seed;
    const s = deal(base, 1, ctx);
    armTurn(s, ctx);
    return s;
  },

  onIntent(s, seat, intent, ctx) {
    if (s.phase === "over") return { reject: "The game is over" };
    const p = (intent.payload ?? {}) as { id?: unknown; color?: unknown };
    if (intent.name === "play") return play(s, seat, Number(p.id), p.color, ctx);
    if (intent.name === "draw") return draw(s, seat, ctx);
    if (intent.name === "keep") {
      if (s.phase !== "playing" || s.turn !== seat) return { reject: "Wait for your turn" };
      if (s.drewId === null) return { reject: "Draw a card first" };
      const events: Events = [{ name: "passed", data: { seat, kept: true } }];
      return { state: keep(s, seat, ctx), events };
    }
    return { reject: `unknown move ${intent.name}` };
  },

  onTimer(s, id, ctx) {
    if (id === "turn" && s.phase === "playing") {
      // Out of time: the table plays what the AI would, or draws (and keeps).
      const seat = s.turn;
      if (s.drewId !== null) return { state: keep(s, seat, ctx), events: [{ name: "passed", data: { seat, kept: true, auto: true } }] };
      const m = chooseMove(viewFor(s, seat));
      if (m?.name === "play") {
        const r = play(s, seat, (m.payload as { id: number }).id, (m.payload as { color?: Color }).color, ctx, true);
        if ("state" in r) return r;
      }
      const r = draw(s, seat, ctx, true);
      if (!("state" in r)) return { state: s };
      if (r.state.drewId !== null) return { state: keep(r.state, seat, ctx), events: [...r.events, { name: "passed", data: { seat, kept: true, auto: true } }] };
      return r;
    }
    if (id === "next" && s.phase === "roundOver") {
      const next = deal(s, s.round + 1, ctx);
      armTurn(next, ctx);
      return { state: next, events: [{ name: "round", data: { round: next.round, starter: next.turn } }] };
    }
    return { state: s };
  },

  // Another player took over the seat (games-service D-159): the hand and score stay, the name changes.
  onSeatChanged(s, seat) {
    const p = s.players[seat.seat];
    return p ? { state: { ...s, players: { ...s.players, [seat.seat]: { ...p, name: seat.name } } } } : { state: s };
  },

  view: (s, seat) => viewFor(s, seat),
  boardView: (s) => publicView(s),

  isOver(s) {
    if (s.phase !== "over") return null;
    const total = (seat: number) => totalOf(s, seat);
    const ranking = [...s.order].sort((a, b) => total(b) - total(a));
    const names = s.winners.map((x) => s.players[x].name);
    const best = total(ranking[0]);
    const scores = (f: (p: Player, seat: number) => number) => s.order.map((seat) => ({ seat, score: f(s.players[seat], seat) }));
    const awards = [
      mostAward({ id: "out-first", icon: "🏁", title: "Out First", blurb: "Played their last card first the most rounds." }, scores((_, seat) => outsOf(s, seat)), (n) => count(n, "round")),
      mostAward({ id: "troublemaker", icon: "😈", title: "Troublemaker", blurb: "Played the most Skips, Reverses and Draw cards." }, scores((p) => p.actions), (n) => count(n, "action card")),
      mostAward({ id: "wild-one", icon: "🌈", title: "Wild One", blurb: "Played the most wild cards." }, scores((p) => p.wilds), (n) => count(n, "wild card")),
      mostAward({ id: "piled-on", icon: "📚", title: "Piled On", blurb: "Was made to draw the most cards by others." }, scores((p) => p.forced), (n) => count(n, "card")),
      mostAward({ id: "last-card", icon: "☝️", title: "Last Card!", blurb: "Got down to one card the most often." }, scores((p) => p.lastCalls), (n) => count(n, "time")),
      mostAward({ id: "chameleon", icon: "🦎", title: "Chameleon", blurb: "Changed the colour to play most often." }, scores((p) => p.changes), (n) => count(n, "time")),
      mostAward({ id: "big-haul", icon: "💰", title: "Big Haul", blurb: "Scored the most points in a single round." }, scores((p) => p.bestRound), (n) => count(n, "point")),
      mostAward({ id: "comeback", icon: "🔄", title: "Comeback", blurb: "Won a round after holding the most cards in it." }, scores((p) => p.comeback), (n) => `from ${count(n, "card")}`),
      mostAward({ id: "hoarder", icon: "🗃️", title: "Hoarder", blurb: "Held the most cards at once." }, scores((p) => p.maxHand), (n) => count(n, "card")),
      leastAward({ id: "light-fingers", icon: "🪶", title: "Light Fingers", blurb: "Drew the fewest cards." }, scores((p) => p.drawn), (n) => count(n, "card")),
    ].filter((a): a is GameAward => a !== null);
    return {
      text: `${list(names)} ${names.length === 1 ? "wins" : "win"} with ${count(best, "point")} after ${count(s.results.length, "round")}.`,
      highlights: { winners: names, rounds: s.results.length, ...(s.seed ? { seed: s.seed } : {}), totals: Object.fromEntries(s.order.map((x) => [s.players[x].name, total(x)])) },
      table: {
        columns: ["Player", "Points", "Rounds won", "Cards played", "Action cards", "Cards drawn"],
        rows: ranking.map((x) => {
          const p = s.players[x];
          return [p.name, total(x), outsOf(s, x), p.played, p.actions, p.drawn];
        }),
      },
      awards,
    };
  },

  ai(view, _seat, ctx, options) {
    return chooseFor((options ?? {}).level, view as unknown as SeatView, ctx);
  },

  aiFallback(view) {
    return chooseMove(view as unknown as SeatView);
  },

  // The Game Viewer's line for a step.
  describe(step: StepInfo<State>) {
    const a = step.after;
    const columns = { round: a.round, top: a.discard.at(-1) ? cardName(a.discard.at(-1)!) : "" };
    if (step.kind === "intent" && !step.accepted) return { text: `${step.intent?.name} refused: ${step.reason ?? "?"}`, columns };
    if (step.kind === "intent" && step.intent?.name === "play") return { text: `plays ${columns.top}${a.discard.at(-1)?.c === "w" ? ` and picks ${colorName(a.color)}` : ""}`, columns };
    if (step.kind === "intent" && step.intent?.name === "draw") return { text: "draws a card", columns };
    if (step.kind === "intent" && step.intent?.name === "keep") return { text: "keeps the card", columns };
    if (step.kind === "timer") return { text: step.timer === "next" ? `Round ${a.round} is dealt` : "Out of time: the table moves for them", columns };
    return null;
  },
});
