"""Browser check for Liar's Dice on a real games-service Table Host: the board page and three phones (one at the
smallest supported size, 320 x 568) play a whole game by tapping, against an AI player.

Checks on the way:
  - no browser console error or uncaught exception, on the board or any phone;
  - while bidding, the board shows no cup and each phone shows only its own five dice;
  - after a call, the board shows every cup, and each phone its own as it was at the call;
  - the phone layout rules of games-service (D-065): no sideways scrolling, nothing sticking out of its card,
    buttons at least 40 px high, and on your turn the Bid and Liar! buttons on screen without scrolling;
  - the game ends with a summary on the board.

Starts its own Table Host from .games-service with GAMES_DIR pointing at this repo's games/.
  python3 scripts/e2e/liars_dice.py out/
"""
import os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(1, os.path.join(ROOT, ".games-service", "scripts", "e2e"))
from playwright.sync_api import sync_playwright  # noqa: E402
from common import errors, start_table, watch  # noqa: E402
from game_check import CHECK, TableCheck  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else "e2e-out"
os.makedirs(OUT, exist_ok=True)
PORT = int(os.environ.get("PORT", "8095"))
BASE = f"http://127.0.0.1:{PORT}"
KEY = "e2ekey"
T = TableCheck(BASE, KEY, OUT, "liars-dice", CHECK)
a, shot, check, phone, problems = T.a, T.shot, T.check, T.phone, T.problems

# The phone's own action buttons must be on screen on its turn (after the page scrolls them into view, which a
# player would do too: the builder sits below the cup).
ON_SCREEN = """() => {
  const out = [];
  for (const s of ['.ld-bid', '.ld-liar']) {
    const b = document.querySelector(s);
    if (!b || b.closest('[hidden]')) { out.push(`${s} missing`); continue; }
    const r = b.getBoundingClientRect();
    if (r.bottom > innerHeight + 1 || r.top < 0) out.push(`${s} is off screen (${Math.round(r.top)}..${Math.round(r.bottom)} in ${innerHeight})`);
  }
  return out;
}"""


def main():
    proc = start_table(PORT, TABLE_KEY=KEY, GAMES_DIR=os.path.join(ROOT, "games"), AI_DELAY_MS="300", PUBLIC_URL=BASE)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            board = browser.new_page(viewport={"width": 1920, "height": 1080})
            watch(board, "board")
            board.goto(BASE + "/board/")
            board.wait_for_selector("button.tile")  # the lobby pages its games: pick_game below pages to this one
            shot(board, "lobby")
            decks = [phone(browser, "Klaus", 390, 844), phone(browser, "Mira", 360, 640), phone(browser, "Jo", 320, 568)]
            a("POST", "/ai", {})
            # The game's settings dialog: take the defaults, then make it quick through the API.
            T.start_game(board, "liars-dice", decks, {"startDice": 2, "turnSeconds": 60, "revealSeconds": 3})
            for d in decks:
                d.wait_for_selector(".ld-cup .ld-die")
            time.sleep(0.6)
            shot(board, "board-opening")

            # The rules on the smallest phone (games-service D-099): title, this table's settings, the illustration.
            small = decks[2]
            T.rules_sheet(small, "Liar's Dice", 4, top_shot="rules")

            # Privacy while bidding: the board has no cup, each phone shows exactly its own dice.
            assert board.locator(".ld-cup").count() == 0, "the board shows cups while bidding"
            for d in decks:
                n = d.locator(".ld-cup .ld-die").count()
                assert n == 2, f"{d.label} shows {n} dice, expected their own 2"

            seen_reveal = False
            checked_turn = set()
            end = time.time() + 180
            while time.time() < end:
                st = a("GET", "/state")
                if st["phase"] == "finished":
                    break
                acted = False
                for d in decks:
                    if not d.locator(".ld-builder").is_visible():
                        continue
                    # Layout on this phone's turn, once per phone.
                    if d.label not in checked_turn:
                        check(d, f"{d.label} on turn")
                        d.locator(".ld-actions").scroll_into_view_if_needed()
                        problems.extend(f"{d.label}: {x}" for x in d.evaluate(ON_SCREEN))
                        shot(d, f"deck-turn-{d.label}")
                        checked_turn.add(d.label)
                    liar = d.locator(".ld-liar")
                    # Call once the bid reaches two dice; before that, raise with the preset bid.
                    current = d.locator(".ld-current .display").inner_text() if d.locator(".ld-current .display").count() else ""
                    if liar.is_enabled() and current and int(current.split()[0]) >= 2:
                        liar.click()
                    else:
                        d.locator(".ld-bid").click()
                    acted = True
                    time.sleep(0.35)
                    break
                if not seen_reveal and board.locator(".ld-cup").count():
                    seen_reveal = True
                    time.sleep(0.5)
                    for d in decks:  # the loser's too: a cup shows the dice of the call (M-008)
                        n = d.locator(".ld-cup .ld-die").count()
                        assert n == 2, f"{d.label} shows {n} dice in the reveal, expected the 2 they called with"
                    shot(board, "board-reveal")
                    for d in decks:
                        check(d, f"{d.label} in the reveal")
                    shot(decks[2], "deck-reveal-small")
                    # Every player still in at the call has a cup on the board (four players, none out yet).
                    cups = board.locator(".ld-cup").count()
                    assert cups == 4, f"the reveal shows {cups} cups, expected 4"
                if not acted:
                    time.sleep(0.2)
            st = a("GET", "/state")
            assert st["phase"] == "finished", f"the game did not finish (phase {st['phase']})"
            assert seen_reveal, "no reveal was seen on the board"
            summary = st["summary"]["text"]
            assert "wins with" in summary, summary
            time.sleep(0.8)
            shot(board, "board-final")
            browser.close()
    finally:
        proc.terminate()
    if errors or problems:
        print("BROWSER ERRORS:\n" + "\n".join(errors) if errors else "", "\nLAYOUT PROBLEMS:\n" + "\n".join(problems) if problems else "")
        sys.exit(1)
    print(f"ok: Liar's Dice played to the end ({summary}); screenshots in {OUT}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        # On GitHub, an annotation carries the reason to the PR page, where the job log may not be at hand.
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error file=scripts/e2e/liars_dice.py::{type(e).__name__}: {str(e)[:900]}".replace("\n", " "))
        raise
