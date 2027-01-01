# minor-games

[![PR checks](https://github.com/klaushofrichter/minor-games/actions/workflows/checks.yml/badge.svg)](https://github.com/klaushofrichter/minor-games/actions/workflows/checks.yml)
[![Weekly check against games-service main](https://github.com/klaushofrichter/minor-games/actions/workflows/checks.yml/badge.svg?event=schedule)](https://github.com/klaushofrichter/minor-games/actions/workflows/checks.yml?query=event%3Aschedule)
<!-- Static assertion: GitHub publishes no endpoint for alert status. -->
[![Dependabot](https://img.shields.io/badge/dependabot-enabled-025E8C?logo=dependabot&logoColor=white)](https://github.com/klaushofrichter/minor-games/security/dependabot)

Small games for [Game Table](https://github.com/klaushofrichter/games-service), written against its SDK, tested against it and
delivered to tables by its cloud service. Most were part of [extra-games](https://github.com/klaushofrichter/extra-games) until December 2026 (M-001);
that repository is also the fuller example for writing games of your own. The website shows what Game Table is:
[games.skylar.technology](https://games.skylar.technology).

Games here:

- **Liar's Dice** (2–6 players, hidden dice on every phone, bids and calls, wild ones, two AI styles).
- **Mexican Train** (2–8 players, dominoes with a double-twelve set, your tiles on your phone only, your own train
  plus the shared Mexican train, markers, doubles to cover, an optional opening run and a double blank worth 50, two AI
  styles). Its board is the most customised here: tiles that size themselves to the room, screensaver-style animated
  backgrounds, the platform's seat plates restyled as glass with turn animations, sound effects and music that
  composes itself, all within the platform (E-020).
- **Last Card** (2–8 players, the card game of colours and numbers: match the pile's colour, number or symbol, Skip,
  Reverse, Draw Two and wild cards, first to play their last card scores the others' hands). Cards are played by
  pushing them off the top of the phone onto the board, with games-service's sling (D-189), or by letting go above a
  line on the phone; a setting lets a tap play a card too; the board calls "Last
  card!" with a sound effect when someone is down to one card (E-023). AI players at three levels, Easy, Normal and
  Hard (E-093), with a simulation tool to compare them (`npm run sim:last-card`).

- **Coin Flip** (1–8 players, everyone guesses heads or tails, then the coin flips). The smallest complete game for Game
  Table, in about 400 lines, and the one to read or copy first when you write your own: simultaneous turns, timers,
  statistics, players joining during the game (M-005).
- **Roulette** (1–6 players, European roulette with a single zero). Everybody bets at once on the phone, then the wheel
  spins; points only. AI players with three characters, people may join during the game. A built-in game until Casino
  took its place, at a large table for eight (M-007).

## How a game gets onto a table

```
minor-games (this repo, branch production)
   │  the service fetches the games/ folder as one bundle (a private repository needs GAME_REPO_TOKEN)
   ▼
games.skylar.technology  — the game service; its console at games-console.skylar.technology:
   │  Game repositories, and per table a checkbox for each repository
   │  the table's heartbeat lists its bundles; the table downloads them over its own authenticated link
   ▼
table PC  — checks the hash, unpacks into its data folder, adds the games to the lobby between games
```

games-service lists `klaushofrichter/minor-games@production` from its deploy configuration
(`deploy/game-repos.json`, so it is there after every restart; the console marks it *deploy config*). Tick it for a table
in the console, either when approving its pairing code or later on its row. The service refetches every hour and on
*Refresh*; a failed fetch keeps the last good bundle. Details and the reasoning: games-service `docs/decisions.md`,
D-097 and D-098.

## Layout

| Path | What it is |
| --- | --- |
| `games/<id>/` | One folder per game: `manifest.json`, `rules.ts`, `board.js`, `deck.js`, styles, `how-to-play.md` (rules for players) and `assets/`. Only this folder goes to tables. |
| `games-service.ref` | The games-service commit (a production release) these games are tested against; a daily pull request from `games-service-pin.yml` moves it to a newer release |
| `scripts/games-service.sh` | Brings games-service into `.games-service/` (git-ignored) for the tests; `npm run setup` runs it |
| `tests/` | Vitest: each game's rules, Last Card's AI levels, seats changing hands in Liar's Dice, a real Table Host with fake phones, and the bundle path the console and tables take |
| `scripts/soak.ts` | Many AI-only games per player count and style, through the host's simulation loop |
| `scripts/last-card-sim.ts` | Last Card simulations (`npm run sim:last-card`): win rate per AI level, and any refused move, stuck game or replay mismatch |
| `scripts/train-lengths.ts` | Mexican Train: how long trains get by player count; the board's layout is sized from it |
| `scripts/e2e/` | Browser checks (Playwright) with a board and phones for every game |
| `docs/decisions.md` | Decisions for this repository |

## Testing

Requires Node.js 26, and Python 3 for the browser checks.

```sh
npm ci
npm run setup                         # GAMES_SERVICE_DIR=../games-service uses a local checkout
npm test                              # rules, host, bundle, rules for players
npm run typecheck
npm run soak -- 200                   # 200 AI-only games per game, player count and play style
npm run sim:last-card -- --players 2 --games 5000 --ai hard,normal
pip install -r scripts/e2e/requirements.txt && python -m playwright install chromium
scripts/e2e/run-all.sh out/           # board + phones in a real browser; screenshots in out/
```

A game's `version` is a calendar version, `YYYY.MM.DD.N`, that changes when, and only when, something in its folder changes;
`node .games-service/scripts/check-game-versions.ts --base origin/main --fix` sets it. Work goes through a pull request into
`main`; a release is a pull request from `main` into `production`, which is what tables get.
