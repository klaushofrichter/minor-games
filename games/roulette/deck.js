// Roulette deck UI: balance, chip size, outside bets, number pad, and the result of each spin.
import { esc, remainingMs, useStyles } from "/shared/board-kit.js";

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const color = (n) => (n === 0 ? "green" : RED.has(n) ? "red" : "black");
const CHIPS = [10, 25, 50, 100, 250, 500];
/** The chips on offer: the smallest bet allowed, and the usual ones above it up to the maximum per spot. */
const chipsFor = (v) => [v.minBet, ...CHIPS.filter((c) => c > v.minBet && c <= v.maxBet)];
const SPIN_MS = 5200; // the board's wheel (SPIN_S in board.js)
const OUTSIDE = [
  ["red", null, "Red"], ["black", null, "Black"], ["even", null, "Even"],
  ["odd", null, "Odd"], ["low", null, "1–18"], ["high", null, "19–36"],
  ["dozen", 1, "1st 12"], ["dozen", 2, "2nd 12"], ["dozen", 3, "3rd 12"],
  ["column", 1, "Col 1"], ["column", 2, "Col 2"], ["column", 3, "Col 3"],
];
const keyOf = (type, target) => (target === null || target === undefined ? type : `${type}:${target}`);

export function mount(root, ctx) {
  useStyles("/games/roulette/deck.css");
  let chip = 10;
  let view = null;
  let info = null;
  let revealAt = 0; // keep the result hidden until the wheel on the board has stopped
  let revealTimer = null;
  let shownChips = "";
  let shownPhase = null;

  root.innerHTML = `
    <div class="card"><div class="rd-top"><div><div class="eyebrow rd-round"></div><div class="rd-balance"></div><div class="rd-sub rd-staked"></div></div>
      <div class="rd-clock"></div></div></div>
    <div class="card rd-resultcard" hidden></div>
    <div class="rd-play">
      <div class="rd-section">Chip</div>
      <div class="rd-chips"></div>
      <div class="rd-section" style="margin-top:14px">Outside bets</div>
      <div class="rd-out">${OUTSIDE.map(([t, n, l]) => `<button data-type="${t}" ${n ? `data-target="${n}"` : ""} class="${t === "red" || t === "black" ? t : ""}">${l}</button>`).join("")}</div>
      <div class="rd-section" style="margin-top:14px">Numbers · pays 35 to 1</div>
      <div class="rd-nums"><button data-type="straight" data-target="0" class="green">0</button>${Array.from({ length: 36 }, (_, i) => i + 1)
        .map((n) => `<button data-type="straight" data-target="${n}" class="${color(n)}">${n}</button>`)
        .join("")}</div>
    </div>
    <div class="rd-actions"><button class="rd-clear">Clear</button><button class="primary rd-done">Done betting</button></div>`;

  root.querySelector(".rd-chips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-chip]");
    if (!b) return;
    chip = Number(b.dataset.chip);
    paint();
  });
  root.querySelectorAll("[data-type]").forEach((b) =>
    b.addEventListener("click", () => {
      const payload = { type: b.dataset.type, amount: chip };
      if (b.dataset.target !== undefined) payload.target = Number(b.dataset.target);
      ctx.vibrate?.(15);
      ctx.send("placeBet", payload);
    }),
  );
  root.querySelector(".rd-clear").addEventListener("click", () => ctx.send("clearBets"));
  root.querySelector(".rd-done").addEventListener("click", () => ctx.send("done"));

  const clock = root.querySelector(".rd-clock");
  const tick = setInterval(() => {
    const ms = view?.phase === "betting" && !view.myDone ? remainingMs(info, "betting") : null;
    clock.textContent = ms === null ? "" : `${Math.ceil(ms / 1000)}s`;
    const next = view?.phase === "result" && !view.over && Date.now() >= revealAt ? remainingMs(info, "next") : null;
    const nx = root.querySelector(".rd-next");
    if (nx) nx.textContent = next === null ? "" : `Next spin in ${Math.ceil(next / 1000)}s`;
    clock.classList.toggle("hurry", ms !== null && ms < 6000);
  }, 200);

  function paint() {
    if (!view) return;
    const v = view;
    root.querySelector(".rd-round").textContent = v.over ? "Game over" : `Spin ${v.round} of ${v.rounds}`;
    // While the wheel turns, the points without the winnings: they would tell the result (M-008).
    const spinning = v.phase === "result" && Date.now() < revealAt;
    root.querySelector(".rd-balance").textContent = `${v.balance - (spinning ? (v.last?.mine?.returned ?? 0) : 0)} pts`;
    root.querySelector(".rd-staked").textContent = v.phase !== "betting" ? "" : v.staked ? `${v.staked} on the table` : "Place your bets";
    const chips = chipsFor(v);
    if (!chips.includes(chip)) chip = chips[0];
    const markup = chips.map((c) => `<button data-chip="${c}" class="${c === chip ? "on" : ""}">${c}</button>`).join("");
    if (markup !== shownChips) root.querySelector(".rd-chips").innerHTML = shownChips = markup;

    const mine = Object.fromEntries(v.myBets.map((b) => [keyOf(b.type, b.target), b.amount]));
    root.querySelectorAll("[data-type]").forEach((b) => {
      const amt = mine[keyOf(b.dataset.type, b.dataset.target === undefined ? null : Number(b.dataset.target))];
      b.querySelector(".rd-badge")?.remove();
      if (amt) b.insertAdjacentHTML("beforeend", `<span class="rd-badge">${amt}</span>`);
    });

    const betting = v.phase === "betting" && !v.myDone;
    const play = root.querySelector(".rd-play");
    play.hidden = v.phase !== "betting" || v.over;
    play.classList.toggle("rd-locked", !v.canBet);
    root.querySelector(".rd-actions").hidden = v.phase !== "betting" || v.over;
    if (v.phase !== shownPhase) {
      if (v.phase === "result") window.scrollTo({ top: 0, behavior: "smooth" });
      shownPhase = v.phase;
    }
    root.querySelector(".rd-clear").disabled = !betting || !v.myBets.length;
    const done = root.querySelector(".rd-done");
    done.disabled = !betting;
    done.textContent = v.phase !== "betting" ? "Wheel is spinning" : v.myDone ? "Waiting for the others" : v.myBets.length ? "Done betting" : "Skip this spin";

    const rc = root.querySelector(".rd-resultcard");
    if (spinning) {
      rc.hidden = false;
      rc.innerHTML = `<div class="rd-result"><div class="rd-ball green rd-spinning">?</div><div class="display" style="font-size:1.4em">The wheel is spinning…</div></div>`;
    } else if (v.last && (v.phase === "result" || v.over)) {
      const m = v.last.mine;
      const net = m && m.staked ? m.net : null;
      rc.hidden = false;
      rc.innerHTML = `<div class="rd-result"><div class="rd-ball ${v.last.color}">${v.last.number}</div>
        <div><div class="eyebrow">${esc(v.last.color)}</div>${net === null ? `<div class="muted">You sat this one out</div>`
          : `<div class="rd-net ${net >= 0 ? "up" : "down"}">${net >= 0 ? "+" : "−"}${Math.abs(net)}</div>`}
          <div class="muted rd-next" style="font-size:.85em"></div></div></div>`;
    } else rc.hidden = true;
  }

  let lastRound = 0;
  return {
    update(v, events, i) {
      view = v;
      info = i;
      if (events.some((e) => e.name === "wheelSpun") && v.last?.round !== lastRound) {
        lastRound = v.last.round;
        // After an AI player's move the phone hears of the spin once the board has shown it: nothing left to wait for.
        const wait = i.shownOnBoard ? 0 : SPIN_MS;
        revealAt = Date.now() + wait;
        clearTimeout(revealTimer);
        revealTimer = setTimeout(() => {
          paint();
          if (view?.last?.mine?.net > 0) ctx.vibrate?.([60, 40, 60]);
        }, wait + 50);
      }
      paint();
    },
    destroy() {
      clearInterval(tick);
      clearTimeout(revealTimer);
    },
  };
}
