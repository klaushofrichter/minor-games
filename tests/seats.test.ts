// Seats changing hands in Liar's Dice (games-service D-159): the board exchanges who plays a seat at any moment,
// for a person or an AI, and the game only hears onSeatChanged. These tests exchange seats at the awkward moments (in
// the middle of a turn or a bid; during a reveal; right before
// the end; back and forth), at every player count, with the longest names the table gives, and check that the AI
// that takes a seat moves at once, names follow the new player into views and summaries, secrets stay secret, the
// Game Viewer can describe every step, and the whole game replays exactly.
import { beforeAll, describe, expect, it } from "vitest";
import { buildMoves } from "../.games-service/apps/table-host/src/moves.ts";
import { bidOf, isOut, type State as LdState } from "../games/liars-dice/rules.ts";
import { loadGame, replaysExactly, seats, start, type Game, type GameRuntime, type SeatInfo, type VirtualClock } from "./harness.ts";

let ld: Game;
beforeAll(async () => {
  ld = await loadGame("liars-dice");
});

/** A seeded source for the AI's own random numbers. */
function rng(seed: number) {
  let x = seed;
  return () => ((x = (x * 48271) % 2147483647) / 2147483647);
}

/** Exchange a seat as the board does: another player, a person or an AI, plays it from now on. */
function exchange(rt: GameRuntime, seat: number, name: string, kind: "human" | "ai", aiOptions?: Record<string, unknown>) {
  const now = rt.seats.find((s) => s.seat === seat)!;
  const info: SeatInfo = { seat, playerId: `${kind}-${seat}-${name}`, name, kind, edge: now.edge };
  rt.seatChanged(info, aiOptions);
}

/**
 * Plays on: every AI seat is asked for a move after every step, as the table does; when none moves, the next timer
 * fires (a person who sits still is moved on by the game's turn timer). `each` runs before every step.
 */
function playOn(rt: GameRuntime, clock: VirtualClock, random: () => number, max: number, each?: (k: number) => void) {
  for (let k = 0; k < max && !rt.over; k++) {
    each?.(k);
    if (rt.over) break;
    let moved = false;
    for (const s of rt.seats) {
      if (s.kind !== "ai") continue;
      const intent = rt.aiIntent(s.seat, random);
      if (!intent) continue;
      expect(rt.submit(s.seat, intent, "ai"), `${s.name}: ${JSON.stringify(intent)}`).toEqual({ ok: true });
      moved = true;
      break;
    }
    if (!moved && !clock.advance()) throw new Error("the game is stuck: no AI move and no timer");
  }
}

/** The Game Viewer reads the whole log with the game's describe, with no step it could not describe. */
function viewerReads(game: Game, rt: GameRuntime) {
  const list = buildMoves(rt.log, game as never);
  expect(list.note).toBeUndefined();
  expect(list.described).toBe(true);
  for (const row of list.rows) {
    expect(row.flags, `line ${row.line}`).not.toContain("error");
    expect(row.details?.["describe failed"], `line ${row.line}`).toBeUndefined();
  }
  return list;
}

/** Every name in the summary's table is the seat's player now (the platform marks seats that changed hands). */
function namesAreCurrent(rt: GameRuntime) {
  const names = rt.seats.map((s) => s.name);
  for (const row of rt.summary!.table!.rows) expect(names).toContain(row[0]);
}

// The table cuts names to twelve characters, and an AI taking over a long name becomes "Alexand (AI)" (D-148, D-171).
const LONG = "Alexandra Ma";
const LONG_AI = "Alexand (AI)";

describe("Liar's Dice: seats exchanged at any moment", () => {
  /** Every seat's view is the board's view plus its own cup, nothing more; no cup is public while bidding. */
  function private_(rt: GameRuntime) {
    const st = rt.state as LdState;
    const board = rt.boardView() as Record<string, unknown>;
    if (st.phase === "bidding") expect(board.reveal).toBeNull();
    for (const s of rt.seats) {
      const { seat, myDice, out, myTurn, ...pub } = rt.view(s.seat) as Record<string, unknown>;
      expect(seat).toBe(s.seat);
      expect(pub).toEqual(board);
      expect(myDice).toEqual(isOut(st.players[s.seat]) ? [] : st.players[s.seat].dice);
      expect(out).toBe(isOut(st.players[s.seat]));
      expect(myTurn).toBe(st.phase === "bidding" && st.turn === s.seat);
    }
  }

  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} players: every seat goes to an AI at a different moment, one goes back to a person and to an AI again; cups stay private, the game ends and replays`, () => {
      const { rt, clock } = start(ld, n, { startDice: 5, turnSeconds: 20, revealSeconds: 3 }, 100 + n);
      const random = rng(n);
      let reveals = 0;
      playOn(rt, clock, random, 20000, (k) => {
        private_(rt);
        const st = rt.state as LdState;
        // Seat i goes to an AI at step 2i+1, whatever is going on then: a bid, a reveal, someone else's turn.
        for (let i = 0; i < n; i++) if (k === 2 * i + 1) exchange(rt, i, i === 0 ? LONG : `Robo ${i} (AI)`, i === 0 ? "human" : "ai", { character: i % 2 ? "bold" : "cautious" });
        // Seat 0 changes hands twice more: to an AI, then (after a person's interlude) to another AI with a long name.
        if (k === 2 * n + 1) exchange(rt, 0, LONG_AI, "ai");
        if (k === 2 * n + 4) exchange(rt, 0, "Zed", "human");
        if (k === 2 * n + 9) exchange(rt, 0, LONG_AI, "ai", { character: "bold" });
        if (st.phase === "reveal") reveals++;
      });
      expect(rt.over).toBe(true);
      expect(reveals).toBeGreaterThan(0);
      private_(rt);
      const st = rt.state as LdState;
      expect(st.players[0].name).toBe(LONG_AI);
      expect(rt.summary!.text.startsWith(st.players[st.winner!].name)).toBe(true);
      namesAreCurrent(rt);
      expect(replaysExactly(ld, rt)).toBe(true);
      viewerReads(ld, rt);
    });
  }

  it("the player on turn, a bid in front of them, goes to an AI: it answers at once and the bid stands", () => {
    const { rt } = start(ld, 3, { turnSeconds: 0 }, 5);
    const first = (rt.state as LdState).turn;
    expect(rt.submit(first, { name: "bid", payload: { quantity: 2, face: 3 } }, "human")).toEqual({ ok: true });
    const next = (rt.state as LdState).turn;
    const dice = [...(rt.state as LdState).players[next].dice];
    exchange(rt, next, "Mia (AI)", "ai");
    const st = rt.state as LdState;
    expect(bidOf(st)).toEqual({ seat: first, quantity: 2, face: 3 });
    expect(st.players[next]).toMatchObject({ name: "Mia (AI)", dice });
    expect((rt.boardView() as { players: { seat: number; name: string }[] }).players.find((p) => p.seat === next)!.name).toBe("Mia (AI)");
    const intent = rt.aiIntent(next, rng(1));
    expect(intent).not.toBeNull();
    expect(rt.submit(next, intent!, "ai")).toEqual({ ok: true });
    // And back to a person: nothing is owed, the game just goes on.
    exchange(rt, next, "Ben", "human");
    expect((rt.state as LdState).players[next].name).toBe("Ben");
  });

  it("the loser of a call goes to an AI during the reveal; it opens the next round at once", () => {
    const { rt, clock } = start(ld, 2, { turnSeconds: 0, revealSeconds: 4 }, 9);
    const first = (rt.state as LdState).turn;
    expect(rt.submit(first, { name: "bid", payload: { quantity: 10, face: 6 } }, "human")).toEqual({ ok: true }); // all ten sixes: a lie
    const other = (rt.state as LdState).turn;
    expect(rt.submit(other, { name: "liar" }, "human")).toEqual({ ok: true });
    expect((rt.state as LdState).reveal!.loser).toBe(first);
    exchange(rt, first, "Finn (AI)", "ai");
    expect(rt.aiIntent(first, rng(2))).toBeNull(); // the cups are up: nothing to do yet
    clock.advance();
    expect(rt.state).toMatchObject({ phase: "bidding", round: 2, turn: first });
    expect(rt.aiIntent(first, rng(2))).toMatchObject({ name: "bid" });
  });

  it("seats exchanged right before the last call: the summary names the new players; after the end nothing changes", () => {
    const { rt, clock } = start(ld, 2, { startDice: 2, turnSeconds: 10, revealSeconds: 2 }, 21, { seats: seats(2, "ai") });
    const random = rng(3);
    let swapped = 0;
    playOn(rt, clock, random, 5000, () => {
      const st = rt.state as LdState;
      // One die each: whatever happens next ends the game. Both seats change hands now, the one on turn twice.
      const bid = bidOf(st);
      if (st.phase === "bidding" && bid && Object.values(st.players).every((p) => p.dice.length === 1) && !swapped) {
        exchange(rt, st.turn, "Lastminute", "human");
        exchange(rt, st.turn, LONG_AI, "ai");
        exchange(rt, bid.seat, LONG, "human");
        swapped++;
      }
    });
    expect(swapped).toBe(1);
    expect(rt.over).toBe(true);
    namesAreCurrent(rt);
    expect([LONG, LONG_AI].some((n) => rt.summary!.text.startsWith(`${n} wins`))).toBe(true);
    const end = JSON.stringify(rt.state);
    exchange(rt, 0, "Too late", "human");
    expect(JSON.stringify(rt.state)).toBe(end);
    expect(replaysExactly(ld, rt)).toBe(true);
    viewerReads(ld, rt);
  });

  it("the Game Viewer says what each step meant: bids, calls, rounds and the table acting for a slow player", () => {
    const { rt, clock } = start(ld, 3, { startDice: 2, turnSeconds: 5, revealSeconds: 2 }, 4);
    const random = rng(4);
    playOn(rt, clock, random, 5000, (k) => {
      if (k === 6) exchange(rt, 1, "Robo (AI)", "ai");
      if (k === 9) exchange(rt, 2, "Robo 2 (AI)", "ai");
    });
    const texts = viewerReads(ld, rt).rows.map((r) => r.text);
    expect(texts.some((t) => /^Out of time: the table (bids|calls Liar!)/.test(t))).toBe(true);
    expect(texts.some((t) => /^bids (one|two|three|four|five|six|\d+) \w+$/.test(t))).toBe(true);
    expect(texts.some((t) => /calls Liar! on .+ loses a die/.test(t))).toBe(true);
    expect(texts.some((t) => /^Round 2: everyone rolls; .+ opens\.$/.test(t))).toBe(true);
    expect(texts.some((t) => / wins\.$/.test(t))).toBe(true);
  });
});
