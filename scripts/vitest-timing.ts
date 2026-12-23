// A vitest reporter beside the default one (E-078): each test file's duration, slowest first, as a table in the CI job's
// summary ($GITHUB_STEP_SUMMARY; vitest.config.ts adds it only when that is set), to see where the test job's time goes.
import { appendFileSync } from "node:fs";
import type { Reporter, TestModule } from "vitest/node";

export default class TimingReporter implements Reporter {
  onTestRunEnd(modules: ReadonlyArray<TestModule>) {
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (!file) return;
    const rows = modules
      .map((m) => ({ id: m.relativeModuleId, ms: m.diagnostic().duration, tests: [...m.children.allTests()].length, state: m.state() }))
      .sort((a, b) => b.ms - a.ms)
      .map((r) => `| ${r.id} | ${r.tests} | ${(r.ms / 1000).toFixed(1)} | ${r.state} |`);
    appendFileSync(file, ["### Test files, slowest first", "", "| file | tests | seconds | result |", "|---|--:|--:|---|", ...rows, ""].join("\n") + "\n");
  }
}
