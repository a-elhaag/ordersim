import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { replicate, simulate } from "../src/sim/run.ts";
import { genie, squircle } from "../src/web/dom.ts";
import { buildConfig, CHAPTERS, formFromConfig, readChoices, writeChoices } from "../src/web/params.ts";

const DEFAULTS = JSON.parse(readFileSync(new URL("../config/defaults.json", import.meta.url), "utf8"));
const FORM = formFromConfig(DEFAULTS);

test("form round trip", () => {
  assert.deepEqual(simulate(buildConfig(FORM), 42).system, simulate(DEFAULTS, 42).system);
});

test("arrival factor speeds up arrivals", () => {
  const table = buildConfig(FORM, 2).interarrival;
  assert.equal(table.type === "table" && table.table[0][0], 0.5);
  assert.deepEqual(buildConfig({ ...FORM, interarrival: "exp 0.5" }, 2).interarrival, { type: "exponential", rate: 1 });
});

test("bad input is refused", () => {
  for (const change of [{ interarrival: "abc" }, { web_servers: "9" }, { demand: "1:0.5" }, { lead_time: "exp 1" },
    { run_length: "1e9" }, { interarrival: "exp 0" }, { seed: "" }, { demand: "1.5:1" }]) {
    assert.throws(() => buildConfig({ ...FORM, ...change }), JSON.stringify(change));
  }
});

test("the story chapters tell the truth", () => {
  const [normal, rush, servers, dry, often] = CHAPTERS.map((chapter) => {
    const config = buildConfig({ ...FORM, ...chapter.fields }, chapter.rate);
    return replicate(config, DEFAULTS.seed, 10);
  });
  const mean = (s: typeof normal, key: string) => s[key][0];
  assert.ok(mean(rush, "system.Lq") > 5 * mean(normal, "system.Lq"), "rush hour builds queues");
  assert.ok(mean(servers, "system.Lq") < mean(rush, "system.Lq") / 3, "servers clear them");
  assert.ok(mean(dry, "inventory.backlog_fraction") > 2 * mean(normal, "inventory.backlog_fraction"), "low M runs dry");
  assert.ok(mean(often, "inventory.backlog_fraction") < mean(dry, "inventory.backlog_fraction"), "short N helps");
});

test("own server speeds are used only when switched on", () => {
  const fields = { ...FORM, web_service_1: "2:1", web_service_2: "4:1", web_service_3: "9:1" };
  assert.equal(buildConfig(fields).tiers[0].speeds, undefined);
  assert.deepEqual(buildConfig({ ...fields, web_own: "on" }).tiers[0].speeds,
    [{ type: "table", table: [[2, 1]] }, { type: "table", table: [[4, 1]] }]); // 2 web servers by default
});

test("one clock: the page shows the model's own numbers, in hours", () => {
  assert.equal(FORM.period, "96");
  assert.equal(FORM.run_length, "1152");
  assert.deepEqual(buildConfig(FORM).inventory, DEFAULTS.inventory);
});

test("the friendly editor keeps the same distributions", () => {
  for (const text of [FORM.interarrival, FORM.lead_time, "exp 0.5"]) {
    assert.equal(writeChoices(readChoices(text)), text);
  }
  assert.deepEqual(readChoices("1:0.25, 2:0.75"), { rows: [[1, 25], [2, 75]] });
  assert.deepEqual(readChoices("exp 0.5"), { average: 2 });
});

test("squircle path stays inside its box, even when the radius is too big", () => {
  const numbers = squircle(10, 20, 40, 30, 100).match(/-?[\d.]+/g)!.map(Number);
  const xs = numbers.filter((_, i) => i % 2 === 0), ys = numbers.filter((_, i) => i % 2 === 1);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [10, 50, 20, 50]);
});

test("genie opens from a thin neck at the tab and ends as the whole page", () => {
  const frames = genie(0.2);
  const points = (i: number) => String(frames[i].clipPath).slice(8, -1).split(",").map((p) => p.trim().split(" ").map(parseFloat));
  assert.ok(points(0).every(([x, y]) => y === 0 && x >= 16 && x <= 24), "starts as a sliver around 20%");
  const last = points(frames.length - 1);
  assert.deepEqual([...new Set(last.map(([x]) => x))], [0, 100]);
  assert.equal(Math.max(...last.map(([, y]) => y)), 100);
  const half = points(frames.length >> 1), widthAt = (row: number) => half[half.length - 1 - row][0] - half[row][0];
  assert.ok(widthAt(0) > widthAt(half.length / 2 - 1), "the top is wider than the bottom while opening");
});
