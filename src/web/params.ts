/** Page fields <-> model config, with validation. No DOM in here, so it is testable. */
import { type Config } from "../sim/run.ts";
import type { Spec } from "../sim/variates.ts";

export type Fields = Record<string, string>;

export const TIERS = ["web", "app", "db"] as const;
export const SERVER_LIMITS = { web: 4, app: 6, db: 2 };
const MAX_RUN_LENGTH = 100_000;

function number(text: string, name: string, low: number, high: number, whole = false): number {
  const value = Number(text);
  if (String(text).trim() === "" || !(value >= low && value <= high) || (whole && !Number.isInteger(value))) {
    throw new Error(`${name} must be ${whole ? "a whole number " : ""}from ${low} to ${high}`);
  }
  return value;
}

/** "1:0.25, 2:0.75" is a table; "exp 0.8" is exponential with that rate. */
function distribution(text: string, name: string, exponential = false): Spec {
  const words = text.trim().split(/\s+/);
  if (exponential && words[0].toLowerCase() === "exp") {
    return { type: "exponential", rate: number(words[1] ?? "", `${name} rate`, 1e-6, 1e6) };
  }
  const table = text.split(",").map((pair): [number, number] => {
    const parts = pair.split(":");
    if (parts.length !== 2) {
      throw new Error(`${name}: write value:probability, ...${exponential ? " or exp rate" : ""}`);
    }
    return [number(parts[0], `${name} value`, 0, 1e6), number(parts[1], `${name} probability`, 0, 1)];
  });
  if (Math.abs(table.reduce((a, [, p]) => a + p, 0) - 1) > 1e-9) throw new Error(`${name}: probabilities must sum to 1`);
  return { type: "table", table };
}

const text = (spec: Spec) =>
  spec.type === "exponential" ? `exp ${spec.rate}` : spec.table.map(([v, p]) => `${v}:${p}`).join(", ");

/** A distribution as the editor shows it: choices in percent, or an exponential average. */
export type Choices = { rows: [number, number][] } | { average: number };

const tidy = (x: number) => +x.toFixed(6);

export function readChoices(text: string): Choices {
  const [first, second] = text.trim().split(/\s+/);
  if (first === "exp") return { average: tidy(1 / Number(second)) };
  return { rows: text.split(",").map((pair) => pair.split(":").map(Number)).map(([v, p]) => [v, tidy(p * 100)]) };
}

export function writeChoices(choices: Choices): string {
  if ("average" in choices) return `exp ${1 / choices.average}`;
  return choices.rows.map(([v, percent]) => `${v}:${tidy(percent / 100)}`).join(", ");
}

export function formFromConfig(config: Config): Fields {
  const stock = config.inventory!;
  const fields: Fields = {
    seed: String(config.seed), run_length: String(config.run_length),
    warmup: String(config.warmup ?? 0), replications: String(config.replications ?? 10),
    interarrival: text(config.interarrival), demand: text(config.demand!), lead_time: text(stock.lead_time),
    target: String(stock.target), period: String(stock.period),
  };
  for (const tier of config.tiers) {
    fields[`${tier.name}_servers`] = String(tier.servers);
    fields[`${tier.name}_service`] = text(tier.service);
    fields[`${tier.name}_own`] = tier.speeds ? "on" : "";
    for (let i = 1; i <= SERVER_LIMITS[tier.name as keyof typeof SERVER_LIMITS]; i++) {
      fields[`${tier.name}_service_${i}`] = text(tier.speeds?.[i - 1] ?? tier.service);
    }
  }
  return fields;
}

/** `rate` multiplies the arrival rate (the page slider). */
export function buildConfig(fields: Fields, rate = 1): Config {
  const runLength = number(fields.run_length, "run length", 1, MAX_RUN_LENGTH);
  const demand = distribution(fields.demand, "demand");
  if (demand.type === "table" && demand.table.some(([v]) => !Number.isInteger(v))) {
    throw new Error("demand: units must be whole numbers");
  }
  let interarrival = distribution(fields.interarrival, "interarrival", true);
  interarrival = interarrival.type === "exponential"
    ? { type: "exponential", rate: interarrival.rate * rate }
    : { type: "table", table: interarrival.table.map(([v, p]) => [v / rate, p]) };
  return {
    seed: number(fields.seed, "seed", 0, 2 ** 31 - 1, true),
    run_length: runLength,
    warmup: number(fields.warmup, "warm-up", 0, runLength),
    replications: number(fields.replications, "replications", 1, 30, true),
    interarrival,
    tiers: TIERS.map((name) => {
      const servers = number(fields[`${name}_servers`], `${name} servers`, 1, SERVER_LIMITS[name], true);
      const service = distribution(fields[`${name}_service`], `${name} service`, true);
      if (fields[`${name}_own`] !== "on") return { name, servers, service };
      const speeds = Array.from({ length: servers }, (_, i) =>
        distribution(fields[`${name}_service_${i + 1}`], `${name} server ${i + 1}`, true));
      return { name, servers, service, speeds };
    }),
    demand,
    inventory: {
      lead_time: distribution(fields.lead_time, "lead time"),
      target: number(fields.target, "M", 1, 1e6, true),
      period: number(fields.period, "N", 1, 1e6),
    },
  };
}

export interface Chapter {
  title: string;
  story: string;
  rate: number;
  fields: Fields;
}

const BASE: Fields = { web_own: "", app_own: "", db_own: "", web_servers: "2", app_servers: "3", db_servers: "1", target: "90", period: "96" };

export const CHAPTERS: Chapter[] = [
  { title: "A normal day", rate: 1, fields: BASE,
    story: "Each dot is an order. It passes web, app and database, waiting if every server is busy. Then it takes its units from the warehouse. Every N hours we check the shelves and send a truck." },
  { title: "Rush hour", rate: 1.6, fields: BASE,
    story: "Orders now arrive 1.6 times as fast. Watch the app and database queues: servers that were fine a moment ago cannot keep up, and waiting piles up." },
  { title: "Add servers", rate: 1.6, fields: { ...BASE, app_servers: "5", db_servers: "2" },
    story: "Same rush, but with 5 app servers and 2 database servers. The queues almost disappear." },
  { title: "Shelves run dry", rate: 1, fields: { ...BASE, target: "60" },
    story: "We only refill up to M = 60. Before the truck arrives the shelves empty and we owe customers units. That is backlog, shown in red." },
  { title: "Check more often", rate: 1, fields: { ...BASE, target: "60", period: "72" },
    story: "Same small M, but we review every 72 hours. Less runs out between trucks, but we send more of them." },
];
