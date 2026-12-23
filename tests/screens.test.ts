// The boards and phones leave nothing behind (E-073): the platform mounts the next screen into the same root (and the
// same page), so a listener on the root, the document or the window that destroy() doesn't take off would still run in
// the next game (a phone's Backgammon moved a checker twice). Each such listener carries an AbortController's signal,
// and every interval a screen starts is cleared.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GAMES_DIR } from "./harness.ts";

/** The text of a call from its opening parenthesis to the matching closing one. */
function callAt(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")" && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

const screens = readdirSync(GAMES_DIR).flatMap((g) => ["board.js", "deck.js"].map((f) => join(g, f)));

describe("boards and phones", () => {
  it.each(screens)("%s takes its root, document and window listeners off in destroy()", (file) => {
    const src = readFileSync(join(GAMES_DIR, file), "utf8");
    const missing: string[] = [];
    for (const m of src.matchAll(/\b(root|document|window)\.addEventListener\(/g)) {
      const call = callAt(src, m.index! + m[0].length - 1);
      if (!/\bsignal\b/.test(call)) missing.push(`${m[1]}.addEventListener${call.split("\n")[0]}`);
    }
    expect(missing).toEqual([]);
    if (/signal: off\.signal/.test(src)) expect(src).toMatch(/destroy\(\)\s*{[^}]*\boff\.abort\(\)/);
  });

  it.each(screens)("%s clears the intervals it starts", (file) => {
    const src = readFileSync(join(GAMES_DIR, file), "utf8");
    for (const m of src.matchAll(/\b(\w+) = setInterval\(/g)) expect(src).toMatch(new RegExp(`clearInterval\\(${m[1]}\\)`));
  });
});
