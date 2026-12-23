import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The browser checks run in parallel CI jobs, one per shard of scripts/e2e/shards.txt (E-078): a check left out of the
// list would never run in CI, one listed twice would run twice.
const dir = new URL("../scripts/e2e/", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");
const listed = read("shards.txt")
  .split("\n")
  .map((l) => l.replace(/#.*/, "").trim())
  .filter(Boolean)
  .map((l) => l.split(/\s+/));
// A check script is one run on its own (`if __name__ == "__main__"`); game_check.py is a helper the checks import.
const checks = readdirSync(dir)
  .filter((f) => f.endsWith(".py") && /^if __name__ == "__main__":/m.test(read(f)))
  .map((f) => f.slice(0, -3))
  .sort();

describe("the browser checks' shards (E-078)", () => {
  it("puts every check script in exactly one shard, and names no other", () => {
    expect(listed.every((l) => l.length === 2 && /^[1-9]\d*$/.test(l[1]))).toBe(true);
    const names = listed.map((l) => l[0]);
    const twice = names.filter((n, i) => names.indexOf(n) !== i);
    expect(twice, "checks in two shards").toEqual([]);
    expect([...names].sort()).toEqual(checks);
    expect(checks.length).toBeGreaterThan(0);
  });

  it("runs each shard in its own job of the workflow's e2e-shard matrix", () => {
    const workflow = readFileSync(new URL("../.github/workflows/checks.yml", import.meta.url), "utf8");
    const matrix = /e2e-shard:[\s\S]*?shard: \[([^\]]*)\]/.exec(workflow);
    expect(matrix, "the e2e-shard matrix in checks.yml").not.toBeNull();
    const jobs = matrix![1].split(",").map((s) => s.trim());
    const shards = [...new Set(listed.map((l) => l[1]))].sort();
    expect([...jobs].sort()).toEqual(shards);
  });

  it("gates every shard job on release PRs (E-079)", () => {
    const workflow = readFileSync(new URL("../.github/workflows/checks.yml", import.meta.url), "utf8");
    const gated = /^  GATE_CHECKS: (.*)$/m.exec(workflow);
    expect(gated, "GATE_CHECKS in checks.yml").not.toBeNull();
    const shards = [...new Set(listed.map((l) => l[1]))].sort();
    const names = gated![1].split(",").map((s) => s.trim());
    expect(names.filter((n) => n.startsWith("e2e-shard")).sort()).toEqual(shards.map((n) => `e2e-shard (${n})`));
  });
});

describe("the browser checks' setup from apt (E-080)", () => {
  const wf = readFileSync(new URL("../.github/workflows/checks.yml", import.meta.url), "utf8");
  it("retries only apt's install of Chromium's system packages, waiting for dpkg's lock", () => {
    // A stalled Ubuntu mirror failed the production check of 1 Dec before any check ran (as games-service D-363).
    expect(wf).not.toContain("--with-deps");
    expect(wf).toContain('Acquire::Retries "5"');
    // dpkg's lock is waited for well within a try, and a retry first finishes what an ended try left (E-081).
    expect(wf).toContain('DPkg::Lock::Timeout "120"');
    expect(wf).toContain("$SUDO timeout -k 5 90 sh -c 'export DEBIAN_FRONTEND=noninteractive; dpkg --configure -a; apt-get -f install -y' || true");
    expect(wf).toMatch(/\n\s+timeout -k 10 270 python -m playwright install-deps chromium && exit 0\n/);
    // The apt-get an ended try started as root is ended before the retry, so it cannot hold dpkg's lock (E-114).
    expect(wf).toMatch(/sleep \$\(\(\(i - 1\) \* 15\)\)\n\s+\$SUDO pkill -TERM -x apt-get \|\| true\n[^\n]*pgrep -x apt-get[^\n]*\n\s+\$SUDO pkill -KILL -x apt-get \|\| true\n\s+\$SUDO timeout -k 5 90 sh -c/);
    expect(wf).not.toMatch(/for i in [^\n]*\n[^\n]*run-all\.sh/); // never a check
  });
});
