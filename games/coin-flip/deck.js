// Coin Flip deck UI: two big buttons, the countdown while choosing, and how the last round went for you (D-091).
import { esc, remainingMs } from "/shared/board-kit.js";

const SPIN_MS = 1100; // the coin's time in the air on the board (board.js)

export function mount(root, ctx) {
  root.innerHTML = `<div class="card"><div class="stat"><span class="eyebrow cf-round"></span><span class="n cf-score"></span></div>
      <div class="muted cf-last" style="font-size:.85em"></div></div>
    <div class="cf-clock" style="min-height:44px"></div>
    <div class="choices"><button data-guess="heads">Heads</button><button data-guess="tails">Tails</button></div>
    <div class="muted center cf-hint"></div>`;
  root.querySelectorAll("[data-guess]").forEach((b) =>
    b.addEventListener("click", () => ctx.send("guess", b.dataset.guess)),
  );
  let view = null;
  let info = null;
  let landing = null; // the timer while the coin is in the air on the board
  const clock = () => {
    const el = root.querySelector(".cf-clock");
    const ms = view && !view.done ? remainingMs(info, "round") : null;
    if (ms === null) return void (el.innerHTML = "");
    const s = Math.ceil(ms / 1000);
    const frac = view.roundMs ? Math.max(0, Math.min(1, ms / view.roundMs)) : 0;
    const color = s <= 5 ? "var(--ruby, #e8735f)" : "var(--brass)";
    el.innerHTML = `<div style="display:flex;justify-content:space-between;font-size:.85em" class="muted"><span>${view.myGuess ? "Waiting for the others" : "Time to pick"}</span><span style="color:${color};font-family:var(--mono)">${s} s</span></div>
      <div style="height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:6px"><div style="height:100%;width:${(frac * 100).toFixed(1)}%;background:${color};transition:width .25s linear"></div></div>`;
  };
  const tick = setInterval(clock, 250);
  function draw() {
    const v = view;
    root.querySelector(".cf-round").textContent = v.done ? `All ${v.rounds} rounds played` : `Round ${v.round} of ${v.rounds}`;
    // In the air, the phone doesn't tell how the coin lands, nor does its score (M-008).
    root.querySelector(".cf-score").textContent = v.myScore - (landing && v.myLastGuess === v.lastFlip ? 1 : 0);
    const mine = v.myLastGuess === undefined ? "" : v.myLastGuess ? ` · you picked ${esc(v.myLastGuess)} ${v.myLastGuess === v.lastFlip ? "✓" : "✗"}` : " · you didn't pick";
    root.querySelector(".cf-last").innerHTML = landing ? "The coin is in the air…" : v.flipped ? `Round ${v.flipped} came up ${esc(v.lastFlip)}${mine}` : "Guess the first flip";
    root.querySelectorAll("[data-guess]").forEach((b) => {
      b.classList.toggle("picked", v.myGuess === b.dataset.guess);
      b.disabled = !!v.myGuess || v.done;
    });
    root.querySelector(".cf-hint").textContent = v.done ? "Game over" : v.myGuess ? "Waiting for the others…" : "Your call";
    clock();
  }
  return {
    update(v, events, i) {
      view = v;
      info = i;
      // After an AI player's pick the phone hears of the flip once the board has shown it: then there is no wait.
      if (events.some((e) => e.name === "coinFlipped") && !i.shownOnBoard) {
        clearTimeout(landing);
        landing = setTimeout(() => {
          landing = null;
          draw();
        }, SPIN_MS);
      }
      draw();
    },
    destroy() {
      clearInterval(tick);
      clearTimeout(landing);
    },
  };
}
