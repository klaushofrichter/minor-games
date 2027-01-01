"""Browser check for Coin Flip on a real games-service Table Host: the board and two phones (one 320 px wide) play three
rounds against an AI player.

Checks on the way:
  - no browser console error or uncaught exception, on the board or a phone;
  - the phone layout rules of games-service (D-065) while guessing and on the result page;
  - the countdown shows on the phone and the board, and the board names the picks only with the flip;
  - the game ends with its table of statistics.

  python3 scripts/e2e/coin_flip.py out/
"""
import os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(1, os.path.join(ROOT, ".games-service", "scripts", "e2e"))
from common import wait  # noqa: E402
from game_check import TableCheck  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else "e2e-out"
os.makedirs(OUT, exist_ok=True)
PORT = int(os.environ.get("PORT", "8096"))
BASE = f"http://127.0.0.1:{PORT}"
KEY = "e2ekey"
T = TableCheck(BASE, KEY, OUT, "coin-flip")


def main():
    with T.table(PORT, 300) as (browser, board):
        decks = [T.phone(browser, "Klaus", 390, 844), T.phone(browser, "Mira", 320, 568)]
        T.a("POST", "/ai", {})
        T.start_game(board, "coin-flip", decks, {"rounds": 3, "roundSeconds": 30})
        decks[0].wait_for_selector(".cf-clock >> text=Time to pick")
        board.wait_for_selector(".cf-clock >> text=seconds to pick")
        for rnd in range(3):
            for d in decks:
                d.wait_for_selector("[data-guess=heads]:not([disabled])")
                if rnd == 0:
                    T.check(d, f"{d.label} guessing")
            decks[0].click("[data-guess=heads]")
            assert board.locator(".cf-picks >> text=Klaus · heads").count() == 0 or rnd, "the board shows a pick before the flip"
            decks[1].click("[data-guess=tails]")
            if rnd == 0:
                board.wait_for_selector(".cf-picks >> text=Klaus · heads")
                board.wait_for_selector(".cf-picks >> text=Mira · tails")
                T.shot(board, "board")
        wait(lambda: T.a("GET", "/state")["phase"] == "finished", 30, "the game to end")
        summary = T.a("GET", "/state")["summary"]
        assert summary["table"], "no statistics"
        for d in decks:
            d.wait_for_selector(".summary-table")
            time.sleep(0.3)
            T.check(d, f"{d.label} on the result page")
        T.shot(decks[1], "result-small")
    T.finish(f"Coin Flip played to the end ({summary['text']})")


if __name__ == "__main__":
    main()
