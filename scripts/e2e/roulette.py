"""Browser check for Roulette on a real games-service Table Host: the board and three phones (one 320 px wide) play two
spins against an AI player.

Checks on the way:
  - no browser console error or uncaught exception, on the board or a phone;
  - the phone layout rules of games-service (D-065) while betting, with the result and on the result page;
  - every chip on a cell of its own on the board, in its player's colour, also one chosen in the lobby (D-106);
  - the smallest bet allowed is a chip on the phone, lit at the start; a chip chosen lights up (M-008);
  - while the wheel turns, neither the board's plates nor the phones' points tell the result (M-008);
  - the chips, the spin and the number have sounds (D-150);
  - the game ends with its table of statistics.

  python3 scripts/e2e/roulette.py out/
"""
import os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(1, os.path.join(ROOT, ".games-service", "scripts", "e2e"))
from playwright.sync_api import sync_playwright  # noqa: E402
from common import errors, start_table, wait, watch  # noqa: E402
from game_check import CHECK, TableCheck, layout_check  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else "e2e-out"
os.makedirs(OUT, exist_ok=True)
PORT = int(os.environ.get("PORT", "8097"))
BASE = f"http://127.0.0.1:{PORT}"
KEY = "e2ekey"
T = TableCheck(BASE, KEY, OUT, "roulette", CHECK)


def main():
    proc = start_table(PORT, TABLE_KEY=KEY, GAMES_DIR=os.path.join(ROOT, "games"), AI_DELAY_MS="300", PUBLIC_URL=BASE)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            board = browser.new_page(viewport={"width": 1920, "height": 1080})
            watch(board, "board")
            board.goto(BASE + "/board/")
            board.wait_for_selector("button.tile")
            board.mouse.click(5, 5)  # a touch on the board lets it play sound
            decks = [T.phone(browser, "Klaus", 390, 844), T.phone(browser, "Mira", 320, 568), T.phone(browser, "Jonas", 390, 844)]
            T.a("POST", "/ai", {})
            mira = next(x for x in T.a("GET", "/state")["players"] if x["name"] == "Mira")
            T.a("POST", f"/players/{mira['id']}/color", {"color": "#9d6bf0"})
            T.start_game(board, "roulette", decks, {"rounds": 2, "minBet": 20, "bettingSeconds": 60, "resultSeconds": 8})
            bets = [("100", ["[data-type=red]", "[data-type=straight][data-target='17']"]), ("50", ["[data-type=dozen][data-target='2']", "[data-type=odd]"]), ("25", ["[data-type=straight][data-target='0']", "[data-type=column][data-target='3']"])]
            for d, (chip, spots) in zip(decks, bets):
                d.wait_for_selector("[data-chip]")
                assert d.locator("[data-chip]").first.inner_text() == "20" and d.locator("[data-chip].on").all_inner_texts() == ["20"], d.locator(".rd-chips").inner_html()
                d.click(f"[data-chip='{chip}']")
                assert d.locator("[data-chip].on").all_inner_texts() == [chip], d.locator(".rd-chips").inner_html()
                for s in spots:
                    d.click(s)
                T.check(d, f"{d.label} betting")
            faces = board.locator(".rl-chip circle.face")
            wait(lambda: faces.count() >= 6, 5, "six chips on the board")
            time.sleep(0.6)
            places = {(round(b["x"]), round(b["y"])) for b in (faces.nth(k).bounding_box() for k in range(faces.count()))}
            assert len(places) == faces.count(), f"chips on top of each other: {places}"
            colors = {x["name"]: x["color"] for x in T.a("GET", "/state")["players"]}
            assert colors["Mira"] == "#9d6bf0", colors
            for d, (chip, _) in zip(decks, bets):
                fill = board.locator(f".rl-chip:has(text:text-is('{chip}')) circle.face").first.get_attribute("fill")
                assert fill == colors[d.label], (d.label, fill, colors[d.label])
            T.shot(board, "board")
            T.shot(decks[1], "phone-small")
            for d in decks:
                d.click(".rd-done")
            wait(lambda: T.a("GET", "/game/board")["view"]["phase"] == "result", 10, "the wheel to spin")
            for d, (chip, _) in zip(decks, bets):
                d.wait_for_selector(".rd-spinning")
                points = d.inner_text(".rd-balance")
                plate = board.locator(f".kit-plate:has-text('{d.label}') .kit-extra").inner_text()
                assert d.locator(".rd-spinning").count(), "the wheel stopped before the check was done"
                left = 1000 - 2 * int(chip)
                assert points == f"{left} pts" and plate == f"{left} pts · {2 * int(chip)} on the table", (d.label, points, plate)
            sounds = {"roulette-bet", "roulette-spin", "roulette-reveal"}
            wait(lambda: sounds <= set(board.evaluate("() => window.gameTableSounds ?? []")), 10, "the sounds of chips, spin and number")
            T.shot(board, "result")
            for d in decks:
                T.check(d, f"{d.label} with the result")
            wait(lambda: (v := T.a("GET", "/game/board")["view"])["round"] == 2 and v["phase"] == "betting", 15, "the second spin")
            for d in decks:
                d.click(".rd-done")
            wait(lambda: T.a("GET", "/state")["phase"] == "finished", 30, "the game to end")
            summary = T.a("GET", "/state")["summary"]
            assert summary["table"], "no statistics"
            for d in decks:
                d.wait_for_selector(".summary-table")
                time.sleep(0.3)
                # Seven columns are wider than a small phone: the platform's table scrolls within its card.
                T.problems += [f"{d.label} on the result page: {x}" for x in d.evaluate(layout_check(cards=None))]
            browser.close()
    finally:
        proc.terminate()
    if errors or T.problems:
        print("\n".join(["BROWSER ERRORS:", *errors, "LAYOUT PROBLEMS:", *T.problems]))
        sys.exit(1)
    print(f"ok: Roulette played to the end ({summary['text']}); screenshots in {OUT}")


if __name__ == "__main__":
    main()
