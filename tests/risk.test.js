import test from "node:test";
import assert from "node:assert/strict";
import { scoreRisk } from "../server/risk.js";

for (const [label, newDevice, changedNetwork, failures, score, decision] of [
  ["familiar", false, false, 0, 0, "allow"],
  ["first visit", true, false, 0, 25, "allow"],
  ["step-up boundary", true, false, 1, 40, "step-up"],
  ["changed network and device", true, true, 0, 45, "step-up"],
  ["three failures on a new device", true, false, 3, 70, "deny"],
  ["score cap", true, true, 100, 100, "deny"],
])
  test(label, () => {
    const result = scoreRisk({ newDevice, changedNetwork, failures });
    assert.equal(result.score, score);
    assert.equal(result.decision, decision);
    assert.equal(
      result.score,
      Math.min(
        100,
        result.signals.reduce((n, s) => n + s.points, 0),
      ),
    );
  });
