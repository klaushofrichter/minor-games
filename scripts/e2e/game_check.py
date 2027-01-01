"""What the game browser checks here share: a table with its board open, the table's API, screenshots, phones that join
it, starting a game, the rules sheet, a finger on a card, the phone layout rules of games-service (D-065), and the
problems found, told at the end. Builds on games-service's own e2e helpers (`common`, from .games-service).

    T = TableCheck(BASE, KEY, OUT, "chess")
    a, shot, check, phone, problems = T.a, T.shot, T.check, T.phone, T.problems
"""
import os, sys, time
from contextlib import contextmanager
from playwright.sync_api import sync_playwright
from common import api, errors, join_deck, pick_game, start_table, wait, watch

GAMES = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "games")
CHROMIUM = os.environ.get("CHROMIUM_PATH")  # a browser installed elsewhere (e.g. a container without Playwright's)


def layout_check(cards=".card", skip_svg_parts=False):
    """The phone layout rules as a page function returning the problems found: no sideways scrolling, every button on
    screen and at least 40 px high, and (with `cards`) nothing sticking out of a card. `skip_svg_parts`: an SVG inside a
    card is checked as a whole, not by its parts."""
    card_rule = "" if not cards else f"""
  for (const card of document.querySelectorAll('{cards}')) {{
    const c = card.getBoundingClientRect();
    if (!c.width) continue;
    for (const el of card.querySelectorAll('*')) {{
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height{" || el.closest('svg') && el.tagName !== 'svg'" if skip_svg_parts else ""}) continue;
      if (r.left < c.left - 1 || r.right > c.right + 1) out.push(`${{el.tagName.toLowerCase()}}.${{String(el.getAttribute('class') || '').split(' ')[0]}} sticks out of its card by ${{Math.round(Math.max(c.left - r.left, r.right - c.right))}}px`);
    }}
  }}"""
    return """() => {
  const w = innerWidth, out = [];
  if (document.documentElement.scrollWidth > w + 1) out.push(`page is ${document.documentElement.scrollWidth}px wide in a ${w}px window`);
  for (const b of document.querySelectorAll('button')) {
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    if (!r.width || !r.height || cs.visibility === 'hidden' || b.closest('[hidden]')) continue;
    if (r.right > w + 1) out.push(`"${(b.textContent || b.className).trim().slice(0, 30)}" sticks out to ${Math.round(r.right)}px`);
    if (r.height < 40) out.push(`"${(b.textContent || b.getAttribute('aria-label') || b.className).trim().slice(0, 30)}" is only ${Math.round(r.height)}px high`);
  }""" + card_rule + """
  return out;
}"""


CHECK = layout_check()


class TableCheck:
    """One check's Table Host: its API with the table key, screenshots named after the game, phones that join it, and
    the layout problems found on them (reported at the end)."""

    def __init__(self, base, key, out, prefix, check_js=CHECK):
        self.base, self.key, self.out, self.prefix, self.check_js = base, key, out, prefix, check_js
        self.problems = []

    @contextmanager
    def table(self, port, ai_ms):
        """A Table Host with this repository's games, and its board in a browser: (browser, board). AI players wait
        `ai_ms` before a move. Both end with the block."""
        proc = start_table(port, TABLE_KEY=self.key, GAMES_DIR=GAMES, AI_DELAY_MS=str(ai_ms), PUBLIC_URL=self.base)
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(**({"executable_path": CHROMIUM} if CHROMIUM else {}))
                board = browser.new_page(viewport={"width": 1920, "height": 1080})
                watch(board, "board")
                board.goto(self.base + "/board/")
                board.wait_for_selector("button.tile")
                yield browser, board
                browser.close()
        finally:
            proc.terminate()

    def finish(self, ok):
        """The end of a check: what went wrong in the browsers and with the layout, and exit 1; or `ok`."""
        if errors or self.problems:
            print("\n".join(["BROWSER ERRORS:", *errors, "LAYOUT PROBLEMS:", *self.problems]))
            sys.exit(1)
        print(f"ok: {ok}; screenshots in {self.out}")

    def a(self, method, path, body=None):
        return api(method, path, body, base=self.base, key=self.key)

    def shot(self, page, name):
        page.screenshot(path=os.path.join(self.out, f"{self.prefix}-{name}.png"))

    def check(self, page, where):
        for p in page.evaluate(self.check_js):
            self.problems.append(f"{where}: {p}")

    def phone(self, browser, name, w, h):
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, has_touch=True)
        d = ctx.new_page()
        watch(d, name)
        join_deck(d, self.a("GET", "/join")["url"], name)
        d.label = name
        return d

    def start_game(self, board, game_id, decks, settings=None):
        """Choose the game on the board, take its settings dialog's defaults, then `settings` through the API, every
        phone in `decks` ready, start."""
        pick_game(board, game_id)
        board.locator(".dialog [data-x=yes]").click()
        time.sleep(0.4)
        if settings:
            self.a("POST", "/game/settings", {"settings": settings})
        for d in decks:
            d.click("#ready")
        time.sleep(0.4)
        self.a("POST", "/game/start")

    def rules_sheet(self, d, title, settings, shot="rules-illustration", top_shot=None):
        """The rules on a phone (games-service D-099): the game's title, this table's `settings` (how many), the
        illustration loaded (screenshot `shot`; `top_shot` also the sheet scrolled to its top), closed again. During a
        game Rules sit on the player's own tab (games-service D-123)."""
        if d.locator("#tab-table").count():
            d.locator("#tab-table").click()
        d.locator("[data-rules]").click()
        # The sheet shows the game's name at once and the rules when they have loaded: wait for the rules.
        d.locator(".rules-modal .md h2, .rules-modal .md h3").first.wait_for()
        assert title in d.inner_text(".rules-modal .rules-head h2")
        assert d.locator(".rules-settings tr").count() == settings, f"the {settings} settings at this table"
        img = d.locator(".rules-modal .md img")
        img.scroll_into_view_if_needed()
        wait(lambda: img.evaluate("i => i.complete && i.naturalWidth > 0"), 10, "the rules illustration")
        self.shot(d, shot)
        if top_shot:
            d.locator(".rules-modal .rules-body").evaluate("b => b.scrollTop = 0")
            self.shot(d, top_shot)
        d.locator(".rules-modal .rules-close").click()
        d.wait_for_selector(".rules-modal", state="detached")
        if d.locator("#tab-game").count():
            d.locator("#tab-game").click()


# A point of a card that no other card covers (a hand's cards overlap): a finger there touches this card, not its
# neighbour. Tried across, then down, in the order given.
VISIBLE = """(e, [xs, ys]) => { const r = e.getBoundingClientRect();
  for (const fy of ys) for (const fx of xs) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy, t = document.elementFromPoint(x, y);
    if (t && e.contains(t)) return [x, y]; }
  return null; }"""


def grab(el, xs=(0.5, 0.3, 0.15, 0.7, 0.85), ys=(0.5, 0.3, 0.7, 0.15, 0.85)):
    """Where a finger touches this card, or None when other cards cover all of it."""
    return el.evaluate(VISIBLE, [list(xs), list(ys)])
