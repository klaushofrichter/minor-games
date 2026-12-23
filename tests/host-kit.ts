// Shared by the tests that run the games on a real games-service Table Host (host.test.ts): a fresh host for each test, a game started from the lobby, and a log that replays exactly.
import { afterEach, beforeEach, expect } from "vitest";
import { testHost, until, type Deck } from "../.games-service/tests/helpers.ts";
import { LogStore } from "../.games-service/apps/table-host/src/logs.ts";
import { replay } from "../.games-service/apps/table-host/src/runtime.ts";
import { GAMES_DIR, loadGame } from "./harness.ts";

export type Host = Awaited<ReturnType<typeof testHost>>;

/** A Table Host with these games for each test (quick AI players), handed to `set`, closed after the test. */
export function useHost(set: (t: Host) => void) {
  let t: Host;
  beforeEach(async () => {
    t = await testHost({ gamesDir: GAMES_DIR, aiDelayMs: 1 });
    set(t);
  });
  afterEach(async () => {
    await t.close();
  });
}

/** From the lobby: add `ai` AI players, choose the game with `settings`, every phone in `decks` ready, start. */
export async function begin(t: Host, gameId: string, decks: Deck[], settings: Record<string, unknown>, ai = 0) {
  for (let k = 0; k < ai; k++) await t.ok("POST", "/ai", {});
  await t.ok("POST", "/game/select", { gameId, settings });
  for (const d of decks) await d.request("lobby", "ready", { ready: true });
  await t.ok("POST", "/game/start");
}

/**
 * Every game in a log replays to the state hash it recorded: the log `logId` (a simulation's), or else the first one
 * the host lists for the game. Returns the log's meta and games for further checks.
 */
export async function expectLogReplays(t: Host, gameId: string, logId?: string) {
  const game = await loadGame(gameId);
  const id = logId ?? (await until(async () => ((await t.ok("GET", "/logs")) as { id: string }[]).find((l) => l.id.includes(gameId)), 10000)).id;
  const { meta, games } = await LogStore.unzip((await t.api("GET", `/logs/${id}.zip`)).body as Buffer);
  expect(games.length).toBeGreaterThan(0);
  for (const log of games) expect(replay(game.manifest, game.def, log)).toBe((log.at(-1) as any).stateHash);
  return { game, meta, games };
}
