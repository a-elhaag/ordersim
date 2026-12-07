import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Engine } from "../src/sim/engine.ts";
import { Inventory } from "../src/sim/inventory.ts";
import { orderNet } from "../src/sim/petri.ts";
import { hullDobell, LCG, makeStreams, Midsquare, STREAM_NAMES } from "../src/sim/rng.ts";
import { autocorrelation, chiSquare, lagCorrelation } from "../src/sim/rngTests.ts";
import { type Config, Model, replicate, simulate } from "../src/sim/run.ts";
import { meanCi } from "../src/sim/stats.ts";
import { inventoryTable, lectureTable, randomDigits, rows, toCsv } from "../src/sim/table.ts";
import { exponential, type Spec, tableLookup } from "../src/sim/variates.ts";

const load = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const DEFAULTS: Config = load("../config/defaults.json");
const GOLDEN = load("./golden.json"); // written by the earlier Python version
const OLD: Config = load("./golden_config.json"); // the settings it was written with

const near = (got: number, want: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(got - want) <= tolerance * Math.max(1, Math.abs(want)), `${got} != ${want}`);

/** Same keys and same numbers, allowing floating point noise. */
function same(got: unknown, want: unknown, path = "$"): void {
  if (typeof want === "number") return near(got as number, want);
  if (want === null || typeof want !== "object") return assert.equal(got, want, path);
  const g = got as Record<string, unknown>;
  assert.deepEqual(Object.keys(g).sort(), Object.keys(want).sort(), path);
  for (const [key, value] of Object.entries(want)) same(g[key], value, `${path}.${key}`);
}

const fixed = (value: number): Spec => ({ type: "table", table: [[value, 1]] });
const expo = (rate: number): Spec => ({ type: "exponential", rate });
const take = (source: { next(): number }, n: number) => Array.from({ length: n }, () => source.next());

// arrivals every 1 min, service 3 min, one server: easy to follow on paper
const DET: Config = {
  run_length: 10,
  interarrival: fixed(1),
  tiers: [{ name: "web", servers: 1, service: fixed(3) }],
};

test("LCG reference values", () => {
  const g = new LCG(42);
  const states = Array.from({ length: 5 }, () => (g.next(), g.seed));
  assert.deepEqual(states, [1250496027, 1116302264, 1000676753, 1668674806, 908095735]);
});

test("midsquare takes the middle digits", () => assert.equal(new Midsquare(5497).next(), 0.217));

test("Hull-Dobell", () => {
  assert.equal(hullDobell(1103515245, 12345, 2 ** 31), true);
  assert.equal(hullDobell(2, 0, 2 ** 31), false);
  assert.equal(hullDobell(3, 1, 8), false);
});

test("streams are not correlated at small lags", () => {
  const streams = makeStreams(42);
  const runs = STREAM_NAMES.map((name) => take(streams[name], 1990));
  const corr = (x: number[], y: number[]) => {
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const mx = mean(x), my = mean(y);
    let xy = 0, xx = 0, yy = 0;
    x.forEach((v, i) => { xy += (v - mx) * (y[i] - my); xx += (v - mx) ** 2; yy += (y[i] - my) ** 2; });
    return xy / Math.sqrt(xx * yy);
  };
  runs.forEach((a, i) => runs.slice(i + 1).forEach((b, j) => {
    for (let lag = -3; lag <= 3; lag++) {
      const x = a.slice(Math.max(lag, 0)), y = b.slice(Math.max(-lag, 0));
      assert.ok(Math.abs(corr(x.slice(0, 1980), y.slice(0, 1980))) < 0.1, `streams ${i} ${i + 1 + j} lag ${lag}`);
    }
  }));
});

test("streams match the Python version", () => {
  for (const [kind, key] of [["lcg", "streams"], ["midsquare", "midsquare"]] as const) {
    const streams = makeStreams(42, kind);
    for (const name of STREAM_NAMES) same(take(streams[name], 3), GOLDEN[key][name]);
  }
});

test("chi-square hand value", () => {
  const sample = Array.from({ length: 20 }, (_, i) => ((i % 10) + 0.5) / 10);
  sample[0] = sample[1] = 0.25; // counts 1, 1, 4, 2, ...: (1 + 1 + 4) / 2 = 3
  const result = chiSquare(sample);
  near(result.statistic, 3);
  assert.equal(result.critical, 16.919);
  assert.equal(result.passed, true);
});

test("default LCG test results (SPEC 11.3)", () => {
  const sample = take(new LCG(42), 100);
  near(chiSquare(sample).statistic, 5.2);
  near(autocorrelation(sample, 1).z, -1.48, 0.01);
  near(autocorrelation(sample, 5).z, -2.63, 0.01);
});

test("autocorrelation hand value", () => {
  near(autocorrelation([0.1, 0, 0.3, 0, 0.5, 0, 0.7], 2).z, (0.53 / 3 - 0.25) / (Math.sqrt(33) / 36));
});

test("table lookup boundaries", () => {
  const table: [number, number][] = [[1, 0.6], [2, 0.3], [3, 0.1]];
  for (const [u, value] of [[0, 1], [0.5999, 1], [0.6, 2], [0.8999, 2], [0.9, 3], [0.9999, 3]]) {
    assert.equal(tableLookup(table, u), value, String(u));
  }
  assert.throws(() => tableLookup([[1, 0.5]], 0.7));
});

test("exponential", () => near(exponential(2, 0.5), Math.log(2) / 2));

test("equal times run in creation order", () => {
  const engine = new Engine(), seen: string[] = [];
  for (const label of "abcde") engine.schedule(5, () => void seen.push(label));
  engine.run(5);
  assert.equal(seen.join(""), "abcde");
});

test("hand check of six orders", () => {
  const got = rows(simulate({ ...DET, run_length: 30 }, 42).orders.slice(0, 6))
    .map((r) => [r.arrival, r.web_start, r.web_end, r.web_wait]);
  assert.deepEqual(got, [[1, 1, 4, 0], [2, 4, 7, 2], [3, 7, 10, 4], [4, 10, 13, 6], [5, 13, 16, 8], [6, 16, 19, 10]]);
});

test("averages are time weighted, warm-up is dropped", () => {
  const web = simulate(DET, 42).tiers.web;
  near(web.Lq, 2.7); near(web.Ls, 3.6); near(web.rho, 0.9);
  near(simulate({ ...DET, warmup: 5 }, 42).tiers.web.rho, 1);
});

test("active orders are the ones still in the system", () => {
  const model = new Model(DET, 42);
  while (model.step());
  assert.deepEqual([...model.network.active.keys()], [4, 5, 6, 7, 8, 9, 10]);
});

test("bad settings are refused", () => {
  assert.throws(() => simulate({ ...DET, generator: "midsquare", interarrival: expo(1) }, 42));
  assert.throws(() => simulate({ ...DET, interarrival: fixed(0) }, 42));
  assert.throws(() => simulate({ ...DET, demand: fixed(1), inventory: {
    target: 10, period: 5, lead_time: fixed(5) } }, 42));
});

function makeStock(stock: number) {
  const engine = new Engine();
  const inventory = new Inventory(engine, { target: 11, period: 10 }, () => 2);
  inventory.take(11 - stock);
  return { engine, inventory };
}

test("order quantity, Q = M - I + B", () => {
  for (const [stock, quantity] of [[4, 7], [-3, 14]]) {
    const { engine, inventory } = makeStock(stock);
    engine.run(10);
    assert.equal(inventory.onOrder, quantity);
    engine.run(12);
    assert.equal(inventory.stock, 11);
  }
});

test("shortage measures", () => {
  const { engine, inventory } = makeStock(-3);
  engine.run(20);
  const m = inventory.measures(20);
  near(m.backlog_fraction, 0.6);
  assert.equal(m.short_orders, 1); // the setup itself takes 14 of 11
});

test("mean and confidence interval", () => {
  const [mean, half] = meanCi([1, 2, 3]);
  assert.equal(mean, 2);
  near(half!, 4.303 / Math.sqrt(3));
  assert.equal(meanCi([1])[1], null);
});

test("Petri net conserves servers", () => {
  const servers = { web: 2, app: 3, db: 1 };
  const net = orderNet(servers), rng = new LCG(7);
  for (let i = 0; i < 5000; i++) {
    const choices = net.enabled();
    net.fire(choices[Math.floor(rng.next() * choices.length)]);
    for (const [tier, c] of Object.entries(servers)) assert.equal(net.marking[`${tier}_free`] + net.marking[`${tier}_busy`], c);
  }
  assert.throws(() => orderNet({ web: 1 }).fire("web_start"));
});

test("lag correlation r(k), lecture 9 example", () => {
  const sample = [0.44, 0.81, 0.14, 0.05, 0.93];
  [-0.28595, -0.61613, 0.546638, -0.10112].forEach((want, i) => near(lagCorrelation(sample, i + 1), want, 1e-4));
});

test("each server can have its own speed", () => {
  const own: Config = { ...DET, tiers: [{ name: "web", servers: 2, service: fixed(3), speeds: [fixed(3), fixed(5)] }] };
  const result = simulate(own, 42);
  assert.deepEqual(rows(result.orders.slice(0, 5)).map((r) => r.web_server), [1, 2, 1, 2, 1]);
  near(result.tiers.web.rho1, 0.9);
  near(result.tiers.web.rho2, 0.8);
  // both idle: the first server takes the order, as Able does in lecture 6
  near(simulate({ ...own, run_length: 100, interarrival: fixed(10) }, 42).tiers.web.rho2, 0);
});

test("longest wait", () => {
  const own: Config = { ...DET, tiers: [{ name: "web", servers: 2, service: fixed(3), speeds: [fixed(3), fixed(5)] }] };
  near(simulate(own, 42).tiers.web.Wqmax, 2); // order 5 arrives at 5 and starts at 7
});

test("table laid out as in lectures 5 and 6", () => {
  const one = lectureTable(simulate(DET, 42).orders, "web", 1, 20);
  assert.deepEqual(one.columns.map((c) => c.label), ["Customer", "Random digits (arrival)", "Time between arrivals",
    "Arrival time", "Random digits (service)", "Service time", "Service begins", "Waiting time", "Service ends",
    "Time in system", "Server idle"]);
  const skipRandom = (row: unknown[]) => row.filter((_, i) => i !== 1 && i !== 4);
  assert.deepEqual(one.body.map(skipRandom), [
    [1, 1, 1, 3, 1, 0, 4, 3, 1], [2, 1, 2, 3, 4, 2, 7, 5, 0], [3, 1, 3, 3, 7, 4, 10, 7, 0]]);
  // two digits, 01 to 99 then 00, as the slides write them: 01-25 is the first 25 percent
  assert.match(String(one.body[0][1]), /^\d\d$/);
  assert.deepEqual([0, 0.2499, 0.25, 0.999].map(randomDigits), ["01", "25", "26", "00"]);
  assert.deepEqual(skipRandom(one.totals), ["Total", 3, "", 9, "", 6, "", 15, 1]);
  assert.deepEqual(one.stats.map(([, value]) => value), [2, 2 / 3, 0.1, 3, 1, 3, 5]);

  const own: Config = { ...DET, tiers: [{ name: "web", servers: 2, service: fixed(3), speeds: [fixed(3), fixed(5)] }] };
  const two = lectureTable(simulate(own, 42).orders, "web", 2, 2);
  assert.deepEqual(two.columns.slice(5, 11).map((c) => `${c.group}: ${c.label}`), ["Server 1: Begins",
    "Server 1: Service", "Server 1: Ends", "Server 2: Begins", "Server 2: Service", "Server 2: Ends"]);
  assert.deepEqual(two.body[1].slice(5, 11), ["", "", "", 2, 5, 7]);
});

test("stock table laid out as in lecture 7", () => {
  // one unit leaves each minute from t = 2; rows of 2 hours, so five per cycle of 10
  const config: Config = {
    run_length: 20, interarrival: fixed(1), demand: fixed(1),
    tiers: [{ name: "web", servers: 1, service: fixed(1) }],
    inventory: { target: 11, period: 10, lead_time: fixed(3) },
  };
  const table = inventoryTable(new Model(config, 42), 2, 2);
  assert.equal(table.body.length, 10);
  const withoutRandom = (i: number) => table.body[i].filter((_, k) => k !== 8);
  //                                       cycle, time, begin, in, demand, end, short, order, arrives in
  assert.deepEqual(withoutRandom(0), [1, "0 to 2", 11, 0, 1, 10, 0, "", ""]);
  assert.deepEqual(withoutRandom(4), ["", "8 to 10", 4, 0, 2, 2, 0, 8, 3]); // review sees 3, Q = 11 - 3
  assert.deepEqual(withoutRandom(5), [2, "10 to 12", 2, 0, 2, 0, 0, "", 1]);
  assert.deepEqual(withoutRandom(6), ["", "12 to 14", 0, 8, 2, 6, 0, "", ""]);
  assert.equal(inventoryTable(new Model(config, 42), 99, 2).body.length, 10); // stops with the run
  // a row never crosses a review: rows of 4 in a period of 10 are 4, 4 and 2 hours
  assert.deepEqual(inventoryTable(new Model(config, 42), 1, 4).body.map((r) => r[1]), ["0 to 4", "4 to 8", "8 to 10"]);
});

// the Python version had costs and had no longest wait or server number, so compare without them
const asPython = (value: unknown) =>
  JSON.parse(JSON.stringify(value, (key, v) => (/(Wqmax|_server|_cost)$/.test(key) ? undefined : v)));

test("full runs match the Python version", () => {
  for (const [key, config, seed] of [["full", OLD, 42], ["warm", { ...OLD, warmup: 100 }, 7]] as const) {
    const { orders, ...measures } = simulate(config, seed);
    same(asPython(measures), asPython(GOLDEN[key]));
  }
  same(asPython(rows(simulate(OLD, 42).orders.slice(0, 25))), GOLDEN.rows);
  same(asPython(replicate(OLD, 42, 10)), asPython(GOLDEN.replicate));
  assert.equal(toCsv(rows(simulate(OLD, 42).orders.slice(0, 2))).trim().split("\n").length, 3);
});

test("table numbers customers in the order they reach the tier", () => {
  const orders = simulate(DEFAULTS, 43).orders; // with this seed one order overtakes another before the app tier
  const numbers = lectureTable(orders, "app", 3, 20).body.map((row) => row[0]);
  assert.deepEqual(numbers, Array.from({ length: 20 }, (_, i) => i + 1));
});
