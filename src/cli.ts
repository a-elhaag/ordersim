// Headless run: node src/cli.ts --config config/defaults.json --seed 42 [--table N]
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { type Config, replicate, simulate } from "./sim/run.ts";
import { rows, toCsv } from "./sim/table.ts";

const { values } = parseArgs({
  options: { config: { type: "string", default: "config/defaults.json" }, seed: { type: "string" }, table: { type: "string" } },
});
const config: Config = JSON.parse(readFileSync(values.config, "utf8"));
const seed = Number(values.seed ?? config.seed);

if (values.table) {
  process.stdout.write(toCsv(rows(simulate(config, seed).orders.slice(0, Number(values.table)))));
} else {
  const count = config.replications ?? 10;
  console.log(`seed ${seed}, ${count} replications, mean +/- 95% half-width`);
  for (const [name, [mean, half]] of Object.entries(replicate(config, seed, count))) {
    console.log(`${name.padEnd(28)} ${mean.toFixed(4).padStart(12)} +/- ${half?.toFixed(4) ?? "-"}`);
  }
}
