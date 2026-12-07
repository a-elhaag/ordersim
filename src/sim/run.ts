/** One run, stepping, and replications. */
import { Engine, type SimEvent } from "./engine.ts";
import { Inventory, type StockSettings } from "./inventory.ts";
import { QueueNetwork, Tier } from "./queueModel.ts";
import { type GeneratorKind, LCG, makeStreams, type StreamName } from "./rng.ts";
import { meanCi } from "./stats.ts";
import { draw, type Spec } from "./variates.ts";

export interface Config {
  seed?: number;
  generator?: GeneratorKind;
  run_length: number;
  warmup?: number;
  replications?: number;
  interarrival: Spec;
  tiers: { name: string; servers: number; service: Spec; speeds?: Spec[] }[];
  demand?: Spec;
  inventory?: StockSettings & { lead_time: Spec };
}

const REPLICATION_GAP = 10_000_000; // draws between master seeds, so replications do not overlap
export const MAX_REPLICATIONS = 30; // 30 gaps still fit in one stream's m/7

/** Refuse settings that would give wrong results or never finish. */
export function checkConfig(config: Config): void {
  const arrivals = config.interarrival;
  if (arrivals.type === "table" && arrivals.table.some(([v]) => v <= 0)) throw new Error("interarrival times must be positive");
  if (arrivals.type === "exponential" && config.generator === "midsquare") {
    throw new Error("midsquare can stick at 0, which freezes exponential arrivals");
  }
  if (config.tiers.some((t) => t.servers < 1)) throw new Error("every tier needs at least one server");
  const warmup = config.warmup ?? 0;
  if (!(warmup >= 0 && warmup < config.run_length)) throw new Error("warm-up must be shorter than the run");
  const stock = config.inventory;
  if (!stock) return;
  if (!config.demand) throw new Error("inventory needs a demand table");
  if (stock.lead_time.type !== "table" || stock.lead_time.table.some(([v]) => v >= stock.period)) {
    throw new Error("lead time must be a table with every value shorter than the review period N");
  }
}

/** One run that can be advanced event by event. */
export class Model {
  readonly engine = new Engine();
  readonly tiers: Tier[];
  readonly network: QueueNetwork;
  readonly inventory: Inventory | null = null;
  readonly warmup: number;
  readonly end: number;

  constructor(config: Config, seed: number) {
    checkConfig(config);
    const streams = makeStreams(seed, config.generator);
    this.warmup = config.warmup ?? 0;
    this.end = config.run_length;
    if (this.warmup) this.engine.schedule(this.warmup, () => this.dropWarmup());

    const stock = config.inventory;
    if (stock) this.inventory = new Inventory(this.engine, stock, () => {
      const u = streams.lead_time.next();
      this.inventory!.leadU = u;
      return draw(stock.lead_time, u);
    });

    this.tiers = config.tiers.map((t) => new Tier(t.name, t.servers, t.service, streams[t.name as StreamName], t.speeds));
    this.network = new QueueNetwork(this.engine, this.tiers, {
      interarrival: config.interarrival, streams, demand: config.demand, warmup: this.warmup,
      onFinish: (order) => this.inventory?.take(order.units),
    });
  }

  private dropWarmup(): SimEvent {
    this.network.reset();
    this.inventory?.reset();
    return { kind: "warmup" };
  }

  /** Run the next event; null once the run is over. */
  step(): SimEvent | null {
    return this.engine.step(this.end);
  }

  result(now = this.end) {
    const tiers = Object.fromEntries(this.tiers.map((t) => [t.name, t.measures(now)]));
    const sum = (key: "Ls" | "Lq") => Object.values(tiers).reduce((a, m) => a + m[key], 0);
    return {
      tiers,
      system: {
        L: sum("Ls"),
        Lq: sum("Lq"),
        W: this.network.totalTime / (this.network.finished || 1),
        throughput: now > this.warmup ? this.network.finished / (now - this.warmup) : 0,
      },
      inventory: (this.inventory?.measures(now) ?? {}) as Record<string, number>,
      arrivals: this.network.arrivals,
      orders: this.network.orders,
    };
  }
}

export function simulate(config: Config, seed: number) {
  const model = new Model(config, seed);
  model.engine.run(model.end);
  return model.result();
}

function flatten(result: ReturnType<typeof simulate>): Record<string, number> {
  const groups: Record<string, Record<string, number>> = { ...result.tiers, system: result.system, inventory: result.inventory };
  return Object.fromEntries(Object.entries(groups).flatMap(([group, measures]) =>
    Object.entries(measures).map(([key, value]) => [`${group}.${key}`, value])));
}

/** `count` runs with different master seeds: measure -> [mean, half-width]. */
export function replicate(config: Config, seed: number, count: number) {
  if (!(Number.isInteger(count) && count >= 1 && count <= MAX_REPLICATIONS)) {
    throw new Error(`replications must be 1 to ${MAX_REPLICATIONS}`);
  }
  const master = new LCG(seed);
  const runs: Record<string, number>[] = [];
  for (let i = 0; i < count; i++) {
    runs.push(flatten(simulate(config, master.seed)));
    master.seed = master.jump(REPLICATION_GAP);
  }
  return Object.fromEntries(Object.keys(runs[0]).map((key) => [key, meanCi(runs.map((r) => r[key]))]));
}

export type Summary = ReturnType<typeof replicate>;
