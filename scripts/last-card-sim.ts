// Last Card simulations (E-093): whole games of AI players on games-service's runtime, the one a table runs, through
// the real rules and each seat's own view (the runtime asks the game's ai() with view(seat) and the seat's AI options,
// as a table does). For comparing the AI levels, and for finding odd games. Follows Copper Pipes' tool (pipes-sim.ts).
//
//   npm run sim:last-card -- --players 4 --games 2000 [--ai hard,normal,easy] [--target 200] [--seed 1] [--json out.json]
//
// --ai lists the AI players around the table by level; the list repeats to fill the seats. Each game turns the list one
// seat further and seats the players in an order of its own, so every level plays from every seat and turn position,
// and next to every other level. The game with seed S is the same game whenever
// it is played with the same options.
//
// Prints, per level: seats played, win rate with a 95 % interval (a shared win counts as a share), the par (one in the
// number of players), rounds won per game and average points; and every problem: a move the rules refused, an AI with
// no move on its turn or one moving out of turn, a game that ran too long, a crash, or a game that does not replay to
// the same state. Exits 1 on any problem.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { seatEdges, type Manifest, type SeatLayout } from "../.games-service/packages/protocol/src/index.ts";
import { createRng, type GameDefinition, type SeatInfo } from "../.games-service/packages/sdk/src/index.ts";
import { GameRuntime, replay, VirtualClock } from "../.games-service/apps/table-host/src/runtime.ts";
import { settingsWithDefaults } from "../.games-service/apps/table-host/src/games.ts";
import { LEVEL_NAMES } from "../games/last-card/ai/agent.ts";

export interface SimOptions {
  players: number;
  games: number;
  /** AI levels around the table; repeated to fill the seats. */
  ai?: string[];
  target?: number;
  seed?: number;
}
export interface GameFacts {
  seed: number;
  agents: string[];
  share: number[];
  points: number[];
  outs: number[];
  rounds: number;
}
export interface SimResult {
  games: GameFacts[];
  problems: string[];
}

const NAMES = ["Ann", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hal"];
const EDGE_ORDER = ["south", "east", "north", "west"];
const tableOrder = (seats: SeatInfo[]) => [...seats].sort((a, b) => EDGE_ORDER.indexOf(a.edge ?? "south") - EDGE_ORDER.indexOf(b.edge ?? "south") || a.seat - b.seat).map((s) => s.seat);
function tableSeats(n: number): SeatInfo[] {
  const edges = seatEdges((n <= 2 ? 2 : n <= 4 ? 4 : n <= 6 ? 6 : 8) as SeatLayout);
  return Array.from({ length: n }, (_, i) => ({ seat: i, playerId: `p${i}`, name: NAMES[i], kind: "ai" as const, edge: edges[i] }));
}

export function parseLevel(s: string): string {
  const l = s.trim().toLowerCase();
  if (!(LEVEL_NAMES as readonly string[]).includes(l)) throw new Error(`unknown AI level "${s}": ${LEVEL_NAMES.join(", ")}`);
  return l;
}

export function playGame(game: { manifest: Manifest; def: GameDefinition<any> }, o: SimOptions, seed: number, rotate: number) {
  const seats = tableSeats(o.players);
  const order = tableOrder(seats);
  const lineup = (o.ai?.length ? o.ai : ["normal"]).map(parseLevel);
  const aiOptions: Record<number, Record<string, unknown>> = {};
  const agents: string[] = [];
  // The levels around the table: the list repeated to fill the seats, turned by `rotate`, then seated in an order of
  // the game's own (from its seed), so no level always follows the same other level.
  const levels = order.map((_, pos) => lineup[(pos + rotate) % lineup.length]);
  const mix = createRng((seed * 7907 + 3) >>> 0);
  for (let i = levels.length - 1; i > 0; i--) {
    const j = Math.floor(mix() * (i + 1));
    [levels[i], levels[j]] = [levels[j], levels[i]];
  }
  order.forEach((seat, pos) => {
    const level = levels[pos];
    aiOptions[seat] = { level };
    agents[seat] = level;
  });
  // The deals' seed setting, so a game's cards depend only on its seed; no turn timer (the AI always moves).
  const settings = settingsWithDefaults(game.manifest, { target: o.target ?? 200, turnSeconds: 0, roundSeconds: 2, seed: (seed % 999999) + 1 });
  const clock = new VirtualClock();
  const rt = new GameRuntime(game.manifest, game.def, seed, settings, seats, clock, { simulation: true, aiOptions });
  const aiRng = createRng((seed * 7919 + 1) >>> 0);
  const problems: string[] = [];
  let steps = 0;
  try {
    while (!rt.over) {
      if (++steps > 20000) {
        problems.push(`seed ${seed}: no end after ${steps} steps`);
        break;
      }
      const st = rt.state as { turn: number; phase: string };
      if (st.phase !== "playing") {
        clock.advance();
        continue;
      }
      for (const s of seats) if (s.seat !== st.turn && rt.aiIntent(s.seat, aiRng)) problems.push(`seed ${seed}: ${agents[s.seat]} moved out of turn`);
      const m = rt.aiIntent(st.turn, aiRng);
      if (!m) {
        problems.push(`seed ${seed}: ${agents[st.turn]} found no move on its turn`);
        break;
      }
      const r = rt.submit(st.turn, m, "ai");
      if (!r.ok) {
        problems.push(`seed ${seed}: ${agents[st.turn]}'s move was refused: ${r.reason} (${JSON.stringify(m)})`);
        break;
      }
    }
  } catch (e) {
    problems.push(`seed ${seed}: crashed: ${(e as Error).stack ?? e}`);
  }
  if (!rt.over) return { rt, problems: problems.length ? problems : [`seed ${seed}: did not end`] };
  const end = rt.log.at(-1) as { stateHash?: string };
  if (replay(game.manifest, game.def, rt.log) !== end.stateHash) problems.push(`seed ${seed}: the log does not replay to the same state`);
  const s = rt.state as { winners: number[]; results: { out: number; scores: Record<number, number> }[] };
  const facts: GameFacts = {
    seed,
    agents,
    share: seats.map((x) => (s.winners.includes(x.seat) ? 1 / s.winners.length : 0)),
    points: seats.map((x) => s.results.reduce((n, r) => n + r.scores[x.seat], 0)),
    outs: seats.map((x) => s.results.filter((r) => r.out === x.seat).length),
    rounds: s.results.length,
  };
  return { rt, facts, problems };
}

export function simulate(game: { manifest: Manifest; def: GameDefinition<any> }, o: SimOptions): SimResult {
  const out: SimResult = { games: [], problems: [] };
  for (let k = 0; k < o.games; k++) {
    const r = playGame(game, o, (o.seed ?? 1) + k, k);
    out.problems.push(...r.problems);
    if (r.facts) out.games.push(r.facts);
  }
  return out;
}

export interface LevelRow {
  agent: string;
  seats: number;
  wins: number;
  rate: number;
  low: number;
  high: number;
  points: number;
  outs: number;
}
/** Per level: seats played, wins (shares), win rate with a 95 % Wilson interval, average points and rounds won. */
export function summarise(r: SimResult): LevelRow[] {
  const by = new Map<string, { n: number; w: number; points: number; outs: number }>();
  for (const g of r.games)
    g.agents.forEach((a, seat) => {
      const e = by.get(a) ?? { n: 0, w: 0, points: 0, outs: 0 };
      e.n++;
      e.w += g.share[seat];
      e.points += g.points[seat];
      e.outs += g.outs[seat];
      by.set(a, e);
    });
  return [...by.entries()]
    .map(([agent, e]) => {
      const p = e.w / e.n;
      const z = 1.96,
        d = 1 + (z * z) / e.n;
      const mid = (p + (z * z) / (2 * e.n)) / d;
      const half = (z * Math.sqrt((p * (1 - p)) / e.n + (z * z) / (4 * e.n * e.n))) / d;
      return { agent, seats: e.n, wins: e.w, rate: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half), points: e.points / e.n, outs: e.outs / e.n };
    })
    .sort((a, b) => b.rate - a.rate);
}

export function report(o: SimOptions, r: SimResult, ms: number): string {
  const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
  const g = r.games;
  const lines = [
    `${g.length} games, ${o.players} players, AI ${(o.ai ?? ["normal"]).join(",")}, to ${o.target ?? 200} points, seeds ${o.seed ?? 1}–${(o.seed ?? 1) + o.games - 1}, ${(ms / 1000).toFixed(1)} s`,
    `par (one win in ${o.players}): ${pct(1 / o.players)}`,
    "",
    `${"level".padEnd(8)}${"seats".padStart(7)}${"win rate".padStart(10)}${"95 % interval".padStart(17)}${"points".padStart(8)}${"rounds won".padStart(12)}`,
  ];
  for (const row of summarise(r)) lines.push(`${row.agent.padEnd(8)}${String(row.seats).padStart(7)}${pct(row.rate).padStart(10)}${`${pct(row.low)}–${pct(row.high)}`.padStart(17)}${row.points.toFixed(1).padStart(8)}${row.outs.toFixed(2).padStart(12)}`);
  if (g.length) lines.push("", `rounds per game: average ${(g.reduce((n, x) => n + x.rounds, 0) / g.length).toFixed(1)}`);
  lines.push(r.problems.length ? `\n${r.problems.length} problems:\n${r.problems.slice(0, 20).map((p) => `  ${p}`).join("\n")}` : "no problems: every move legal, every game ended and replayed exactly");
  return lines.join("\n");
}

function arg(args: string[], k: string) {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const { loadGames } = await import("../.games-service/apps/table-host/src/games.ts");
  const game = (await loadGames(join(import.meta.dirname, "..", "games"))).get("last-card")!;
  const o: SimOptions = {
    players: Number(arg(args, "--players") ?? 4),
    games: Number(arg(args, "--games") ?? 500),
    ai: (arg(args, "--ai") ?? "hard,normal,easy").split(","),
    target: Number(arg(args, "--target") ?? 200),
    seed: Number(arg(args, "--seed") ?? 1),
  };
  const t0 = Date.now();
  const r = simulate(game, o);
  console.log(report(o, r, Date.now() - t0));
  const json = arg(args, "--json");
  if (json) writeFileSync(json, JSON.stringify({ options: o, ...r }, null, 1));
  process.exit(r.problems.length ? 1 : 0);
}
