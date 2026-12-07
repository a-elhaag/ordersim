// M/M/c results [L5, L6, B ch. 6], SPEC 11.2. The only place theory values appear.
import assert from "node:assert/strict";
import { test } from "node:test";

import { simulate } from "../src/sim/run.ts";

for (const [name, lambda, mu, servers, wq] of [["M/M/1", 0.8, 1, 1, 4.0], ["M/M/3", 5, 2, 3, 0.702]] as const) {
  test(`${name} waiting time within 3 percent`, () => {
    const result = simulate({
      run_length: (200_000 / lambda) * 1.01,
      interarrival: { type: "exponential", rate: lambda },
      tiers: [{ name: "web", servers, service: { type: "exponential", rate: mu } }],
    }, 42);
    assert.ok(result.arrivals >= 200_000);
    const got = result.tiers.web.Wq;
    assert.ok(Math.abs(got - wq) / wq < 0.03, `simulated ${got}, theory ${wq}`);
  });
}
