/** Long computations run here so the page keeps animating. */
import { type Config, Model } from "../sim/run.ts";
import { inventoryTable, type LectureTable, lectureTable } from "../sim/table.ts";

export interface Jobs {
  table: (args: { config: Config; tier: string; count: number }) => LectureTable;
}

const jobs: Jobs = {
  table({ config, tier, count }) {
    const model = new Model(config, config.seed!);
    if (tier === "stock") return inventoryTable(model, count);
    model.engine.run(model.end);
    const servers = config.tiers.find((t) => t.name === tier)!.servers;
    return lectureTable(model.network.orders, tier, servers, count);
  },
};

onmessage = ({ data }) => {
  try {
    postMessage({ id: data.id, result: jobs[data.name as keyof Jobs](data.payload) });
  } catch (error) {
    postMessage({ id: data.id, error: (error as Error).message });
  }
};
