# Decisions

Product and engineering decisions for this repository, newest last. Older records are not edited. `D-nnn` are records of
[games-service](https://github.com/klaushofrichter/games-service/blob/main/docs/decisions.md), `E-nnn` of
[extra-games](https://github.com/klaushofrichter/extra-games/blob/main/docs/decisions.md).

- **M-001 · 2026-12-23 · Klaus** — **Three small games move here from extra-games:** Last Card, Liar's Dice and Mexican Train. Klaus: "they are not that great and may not be played very often". The games come unchanged, with their
  versions, tests, browser checks and tools; what was decided about them before stays in extra-games' log (E-005, E-020 to E-024, E-029, E-030, E-046, E-050, E-053 to E-055, E-069, E-093 and others), which the code goes on naming.
  Tables get this repository first, and only then do the games leave extra-games, so no table is without them; while both have a game, a table takes one of them.
- **M-002 · 2026-12-23 · Klaus** — **The same repository rules as extra-games.** Klaus: "should follow the repository rules … basically the same as we have for extra games". The setup is extra-games': `main` and `production`, the same checks and release workflow, games-service pinned to a production release and refreshed by a daily pull request. One browser-check job instead of four. That is the cluster repository's baseline: alerts and security
  updates on, `dependabot.yml` weekly, the audit in the required `test` job, head branches deleted on merge, release notes that summarise the commits, and `production` protected by `test`, `e2e` and `codeql`.
- **M-003 · 2026-12-23 · Claude** — The release notes also work for the very first release: extra-games' script compares with the commit before, which a new `production` branch doesn't have. Then every commit and
  every game is listed as new, and the comparison link is left out.
- **M-004 · 2026-12-26 · Claude** — **Last Card: the choice of a wild card's colour ends with the turn.** Until now the phone held back everything while the colour window was open: when the time ran out, it went on showing the old pile until someone tapped. Found in a code review.
- **M-005 · 2026-12-26 · Klaus** — **Coin Flip moves here from games-service**, where Four in a Row takes its place among the built-in games. Klaus: 'we should move the "coin-flip" to the minor-games, and "import" the four-in-a-row into the build-in games'. The game comes unchanged but for the SDK's import, with its rules test and a browser check of its own.
  While a table has both, it takes the built-in one, so this repository is released first and no table is without the game in between.
- **M-006 · 2026-12-29 · Klaus** — **Liar's Dice and Mexican Train call it Character, and say what each is like** (games-service D-524). Klaus: "if there are levels, give an explanation", and "character is better" than style. The option's key is `character` now, so what a table had chosen as the starting value is asked anew.
- **M-007 · 2026-12-31 · Klaus** — **Roulette moves here from games-service**, now that Casino, roulette at a large table for eight, is a built-in game there. Klaus: "now that we shipped Casino, we can move the original Roulette to minor-games". The game comes unchanged but for the SDK's import, with its lobby pictures, its rules tests and a browser check of its own.
  As with Coin Flip (M-005) this repository is released first. It has a new version here: a table that has both takes the newer one (games-service D-502), so no table that has this repository is without Roulette in between.
