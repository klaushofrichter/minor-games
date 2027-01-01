// Last Card's AI levels (E-093): the option in the manifest reaches the agent, the agents read only the seat's view,
// Normal plays exactly as the AI did before levels, what the table has seen (`seen`) is right, and a short simulation
// plays whole games with every level (no refused move, no stall, no crash, every game replays) and keeps the levels in
// order by a clear margin.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createRng } from "../.games-service/packages/sdk/src/index.ts";
import { chooseFor, chooseMove, easyMove, hardMove, LEVEL_NAMES, type SeatView } from "../games/last-card/ai/agent.ts";
import type { Card, Color, Discard, State } from "../games/last-card/rules.ts";
import { simulate, summarise, type SimOptions } from "../scripts/last-card-sim.ts";
import { loadGame, start, type Game } from "./harness.ts";

let game: Game;
beforeAll(async () => {
  game = await loadGame("last-card");
});

const quiet = { turnSeconds: 0, roundSeconds: 2 };
let nextId = 2000;
const card = (c: Card["c"], k: Card["k"]): Card => ({ id: nextId++, c, k });
const onPile = (c: Card, color?: Color): Discard => ({ ...c, color: color ?? (c.c as Color), angle: 0, dx: 0, dy: 0, seat: null });

/** Every AI move of a game played by the table's own AI calls, in order. */
function aiGame(n: number, seed: number, aiOptions: Record<number, Record<string, unknown>> = {}) {
  const { rt, clock, state }: any = start(game, n, { ...quiet, seed }, seed, { aiOptions });
  const rng = createRng(seed);
  const moves: unknown[] = [];
  for (let i = 0; i < 20000 && !rt.over; i++) {
    const st = state() as State;
    if (st.phase !== "playing") {
      clock.advance();
      continue;
    }
    const m = rt.aiIntent(st.turn, rng);
    moves.push(m);
    expect(rt.submit(st.turn, m, "ai")).toMatchObject({ ok: true });
  }
  return { rt, moves, state: state() as State };
}

describe("the option", () => {
  it("offers Easy, Normal and Hard, Normal by default", () => {
    const opt = (game.manifest.ai as any).options.find((o: any) => o.key === "level");
    expect(opt.values).toEqual([...LEVEL_NAMES]);
    expect(opt.default).toBe("normal");
    expect(Object.keys(opt.labels)).toEqual([...LEVEL_NAMES]);
    expect(Object.keys(opt.hints)).toEqual([...LEVEL_NAMES]);
  });

  it("reaches the agent: each seat plays its own level", () => {
    const { rt, state }: any = start(game, 3, quiet, 5, { aiOptions: { 0: { level: "easy" }, 1: { level: "hard" }, 2: { level: "normal" } } });
    // A position where the levels choose differently: Easy at random, Normal its rules, Hard what it has seen.
    for (let k = 0; k < 20; k++) {
      const st = state() as State;
      const view = rt.view(st.turn) as SeatView;
      const level = ["easy", "hard", "normal"][st.turn];
      const seed = 100 + k;
      expect(rt.aiIntent(st.turn, createRng(seed))).toEqual(chooseFor(level, view, { random: createRng(seed) }));
      rt.submit(st.turn, rt.aiIntent(st.turn, createRng(seed)), "ai");
    }
    // The game's ai() picks by the option.
    const view = rt.view(state().turn) as SeatView;
    expect(game.def.ai!(view, view.seat, { random: createRng(1) } as any, { level: "hard" })).toEqual(hardMove(view, { random: createRng(1) }));
    expect(game.def.ai!(view, view.seat, { random: createRng(1) } as any, { level: "easy" })).toEqual(easyMove(view, { random: createRng(1) }));
    expect(game.def.ai!(view, view.seat, { random: createRng(1) } as any, {})).toEqual(chooseMove(view));
  });

  it("Normal plays exactly as the AI did before levels (the same moves and scores for fixed seeds)", () => {
    // Recorded with the game before E-093 (version 2026.12.02.1): the moves' hash and the rounds' scores.
    const before: Record<number, { seed: number; moves: number; hash: string; scores: string }> = {
      2: { seed: 42, moves: 224, hash: "3f3bf0b6a516b502", scores: '[{"0":18,"1":0},{"0":0,"1":17},{"0":67,"1":0},{"0":3,"1":0},{"0":30,"1":0},{"0":0,"1":12},{"0":128,"1":0}]' },
      4: { seed: 43, moves: 96, hash: "b50fa92866416376", scores: '[{"0":0,"1":0,"2":92,"3":0},{"0":0,"1":0,"2":0,"3":101},{"0":0,"1":0,"2":144,"3":0}]' },
      8: { seed: 44, moves: 109, hash: "fbd37225ee35edff", scores: '[{"0":0,"1":0,"2":0,"3":0,"4":0,"5":0,"6":209,"7":0}]' },
    };
    for (const [n, b] of Object.entries(before)) {
      for (const options of [{}, Object.fromEntries(Array.from({ length: Number(n) }, (_, i) => [i, { level: "normal" }]))]) {
        const { moves, state } = aiGame(Number(n), b.seed, options);
        expect(moves.length).toBe(b.moves);
        expect(createHash("sha256").update(JSON.stringify(moves)).digest("hex").slice(0, 16)).toBe(b.hash);
        expect(JSON.stringify(state.results.map((r) => r.scores))).toBe(b.scores);
      }
    }
  });
});

describe("the agents read only the seat's view", () => {
  it("choose the same whatever the hidden cards are (others' hands and the draw pile)", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { rt, clock, state }: any = start(game, 2 + (seed % 3), quiet, seed);
      // Play a little first, so the pile and what was seen have something in them.
      for (let i = 0; i < 2 * seed && state().phase === "playing"; i++) rt.submit(state().turn, chooseMove(rt.view(state().turn)), "ai");
      if (state().phase !== "playing") clock.advance();
      const st = state() as State;
      const me = st.turn;
      const view = rt.view(me);
      // Deal the hidden cards out again: the others' hands and the draw pile, shuffled together.
      const hidden = [...st.drawPile, ...st.order.filter((x) => x !== me).flatMap((x) => st.players[x].hand)];
      const r = createRng(seed * 31);
      for (let i = hidden.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [hidden[i], hidden[j]] = [hidden[j], hidden[i]];
      }
      const players = { ...st.players };
      for (const x of st.order) if (x !== me) players[x] = { ...players[x], hand: hidden.splice(0, st.players[x].hand.length) };
      rt.state = { ...st, players, drawPile: hidden };
      const again = rt.view(me);
      expect(again).toEqual(view);
      for (const level of LEVEL_NAMES) expect(chooseFor(level, again, { random: createRng(seed) }), level).toEqual(chooseFor(level, view, { random: createRng(seed) }));
    }
  });

  it("the view shows no other hand: only counts, the pile and what everyone saw", () => {
    const { rt, state }: any = start(game, 4, quiet, 9);
    const st = state() as State;
    const v = rt.view(st.order[0]) as SeatView;
    const theirs = new Set(st.order.slice(1).flatMap((x) => st.players[x].hand.map((c) => c.id)));
    const ids = JSON.stringify(v).match(/"id":\d+/g) ?? [];
    for (const id of ids) expect(theirs.has(Number(id.slice(5)))).toBe(false);
    expect(Object.keys(v.seen!)).toEqual(["pile", "lacks"]);
  });
});

describe("what the table has seen", () => {
  it("remembers a colour drawn on, counts cards taken since, and forgets it when that colour is played or a card kept", () => {
    const { rt, state }: any = start(game, 3, quiet, 3);
    const [a, b] = state().order;
    const red7 = card("r", "7"), blue1 = card("b", "1"), green2 = card("g", "2"), red3 = card("r", "3");
    const p = state() as State;
    rt.state = {
      ...p,
      players: { ...p.players, [a]: { ...p.players[a], hand: [blue1, card("y", "4")] }, [b]: { ...p.players[b], hand: [card("y", "5"), red3, card("y", "6")] } },
      discard: [onPile(red7)],
      color: "r",
      turn: a,
      drewId: null,
      drawPile: [card("r", "9"), card("y", "+2"), green2],
    };
    // a draws on red and gets a green 2, which doesn't fit: no red and no wild, and the 2 is neither.
    rt.submit(a, { name: "draw", payload: null }, "human");
    expect((rt.view(b) as SeatView).seen!.lacks[a]).toEqual({ r: 0, w: 0 });
    // b plays red 3; c ... then a takes two cards from a Draw Two: either could be red or wild.
    rt.submit(b, { name: "play", payload: { id: red3.id } }, "human");
    const s2 = state() as State;
    const two = card("r", "+2");
    rt.state = { ...s2, players: { ...s2.players, [s2.turn]: { ...s2.players[s2.turn], hand: [two, card("g", "8")] } }, drewId: null };
    expect(step(s2, s2.turn)).toBe(a);
    rt.submit(s2.turn, { name: "play", payload: { id: two.id } }, "human");
    expect((rt.view(b) as SeatView).seen!.lacks[a]).toEqual({ r: 2, w: 2 });
    // a plays a red card: red is forgotten, the wild stays.
    const s3 = state() as State;
    const red5 = card("r", "5");
    rt.state = { ...s3, players: { ...s3.players, [a]: { ...s3.players[a], hand: [red5, card("b", "9")] } }, turn: a, drewId: null };
    rt.submit(a, { name: "play", payload: { id: red5.id } }, "human");
    expect((rt.view(b) as SeatView).seen!.lacks[a]).toEqual({ w: 2 });
    // The pile seen: every card on the discard pile.
    expect((rt.view(b) as SeatView).seen!.pile).toMatchObject({ r7: 1, r3: 1, "r+2": 1, r5: 1 });
  });

  it("forgets what a player lacked when their time runs out with a drawn card that fits, as when they keep it (M-008)", () => {
    for (const how of ["keep", "time"]) {
      const { rt, state, clock }: any = start(game, 3, { ...quiet, turnSeconds: 10 }, 3);
      const [a, b] = state().order;
      const p = state() as State;
      rt.state = { ...p, players: { ...p.players, [a]: { ...p.players[a], hand: [card("b", "1"), card("y", "4")] } }, discard: [onPile(card("r", "7"))], color: "r", turn: a, drewId: null, drawPile: [card("g", "2"), card("r", "9")] };
      rt.submit(a, { name: "draw", payload: null }, "human");
      expect((rt.view(b) as SeatView).seen!.lacks[a], how).toEqual({ r: 1, w: 1 });
      if (how === "keep") rt.submit(a, { name: "keep", payload: null }, "human");
      else clock.advance();
      expect(state().turn, how).toBe(b);
      expect((rt.view(b) as SeatView).seen!.lacks[a], how).toEqual({});
    }
  });
});

const step = (s: State, from: number) => s.order[(s.order.indexOf(from) + s.dir + s.order.length) % s.order.length];

describe("simulated games (scripts/last-card-sim.ts)", () => {
  const rate = (o: SimOptions) => {
    const r = simulate(game as any, o);
    expect(r.problems).toEqual([]);
    expect(r.games).toHaveLength(o.games);
    return Object.fromEntries(summarise(r).map((x) => [x.agent, x.rate]));
  };

  it("Hard beats Normal and Normal beats Easy, head to head with two players", () => {
    const hn = rate({ players: 2, games: 2000, ai: ["hard", "normal"], seed: 1 });
    expect(hn.hard - hn.normal).toBeGreaterThan(0.06);
    const ne = rate({ players: 2, games: 300, ai: ["normal", "easy"], seed: 1 });
    expect(ne.normal - ne.easy).toBeGreaterThan(0.5);
    // 2,300 whole games: about 12 s alone, 21 s on CI's runner beside the other test files, over the suite's 20 s.
  }, 60000);

  it("all three at one table, with 3, 4 and 8 players: every game legal and ended, Easy far behind", () => {
    for (const players of [3, 4, 8]) {
      const r = rate({ players, games: 400, ai: ["hard", "normal", "easy"], seed: 7 });
      expect(Math.min(r.hard, r.normal) - r.easy, `${players} players`).toBeGreaterThan(0.05);
    }
  });
});
