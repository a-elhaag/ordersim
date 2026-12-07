/** Per-order simulation table, as in lectures 6 and 8. */
import type { Order } from "./queueModel.ts";
import type { Model } from "./run.ts";

export type Row = Record<string, number | null>;

/** One row per order. Cells stay empty for stages not reached when the run ended. */
export function rows(orders: Order[]): Row[] {
  const names = [...new Set(orders.flatMap((o) => Object.keys(o.visits)))];
  return orders.map((order) => {
    const row: Row = {
      order: order.id, u_interarrival: order.uInterarrival, interarrival: order.interarrival,
      arrival: order.arrival, units: order.units,
    };
    for (const name of names) {
      const visit = order.visits[name];
      const started = visit !== undefined && visit.start !== null;
      row[`${name}_server`] = started ? visit.server! : null;
      row[`${name}_u`] = started ? visit.u : null;
      row[`${name}_service`] = started ? visit.service : null;
      row[`${name}_start`] = started ? visit.start : null;
      row[`${name}_end`] = started ? visit.end : null;
      row[`${name}_wait`] = started ? visit.start! - visit.enter : null;
    }
    return row;
  });
}

export function toCsv(table: Record<string, number | string | null>[]): string {
  if (!table.length) return "";
  const names = Object.keys(table[0]);
  return [names.join(","), ...table.map((row) => names.map((n) => row[n] ?? "").join(","))].join("\n") + "\n";
}

export type Cell = number | string;
export interface LectureTable {
  columns: { group: string; label: string }[];
  body: Cell[][];
  waited: boolean[];
  totals: Cell[];
  stats: [string, number][];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** U written as the slides write random digits: 01 to 99, with 00 for the last hundredth. */
export const randomDigits = (u: number): string => String((Math.floor(u * 100) + 1) % 100).padStart(2, "0");

/** One tier laid out as the slides do it: single server [L5], one column group per server [L6]. */
export function lectureTable(orders: Order[], tier: string, servers: number, count: number): LectureTable {
  const first = orders.length > 0 && Object.keys(orders[0].visits)[0] === tier;
  const done = orders.filter((o) => o.visits[tier]?.end != null)
    .sort((a, b) => a.visits[tier].enter - b.visits[tier].enter || a.visits[tier].start! - b.visits[tier].start!)
    .slice(0, count);
  const data = done.map((order, i) => {
    const v = order.visits[tier], previous = done[i - 1]?.visits[tier];
    return {
      order, v, number: i + 1, // order of reaching this tier; orders can overtake each other earlier
      between: v.enter - (previous?.enter ?? 0),
      wait: v.start! - v.enter,
      system: v.end! - v.enter,
      idle: v.start! - (previous?.end ?? 0), // only meaningful with one server
    };
  });

  type Column = { group?: string; label: string; cell: (d: (typeof data)[number]) => Cell; total?: number };
  const column = (label: string, cell: Column["cell"], total?: number): Column => ({ label, cell, total });
  const total = (key: "between" | "wait" | "system" | "idle") => sum(data.map((d) => d[key]));
  const service = sum(data.map((d) => d.v.service));
  const arrival = [
    column("Customer", (d) => d.number),
    ...(first ? [column("Random digits (arrival)", (d) => randomDigits(d.order.uInterarrival))] : []),
    column("Time between arrivals", (d) => d.between, total("between")),
    column("Arrival time", (d) => d.v.enter),
    column("Random digits (service)", (d) => randomDigits(d.v.u)),
  ];
  const waiting = column("Waiting time", (d) => d.wait, total("wait"));
  const inSystem = column("Time in system", (d) => d.system, total("system"));
  const busy = (n: number) => sum(data.filter((d) => d.v.server === n).map((d) => d.v.service));
  const columns: Column[] = servers === 1
    ? [...arrival, column("Service time", (d) => d.v.service, service), column("Service begins", (d) => d.v.start!),
      waiting, column("Service ends", (d) => d.v.end!), inSystem, column("Server idle", (d) => d.idle, total("idle"))]
    : [...arrival, ...Array.from({ length: servers }, (_, i) => {
      const mine = (d: (typeof data)[number], value: number) => (d.v.server === i + 1 ? value : "");
      const group = `Server ${i + 1}`;
      return [
        { group, label: "Begins", cell: (d) => mine(d, d.v.start!) },
        { group, label: "Service", cell: (d) => mine(d, d.v.service), total: busy(i + 1) },
        { group, label: "Ends", cell: (d) => mine(d, d.v.end!) },
      ] as Column[];
    }).flat(), waiting, inSystem];

  const n = data.length || 1;
  const end = Math.max(0, ...data.map((d) => d.v.end!)) || 1;
  const waiters = data.filter((d) => d.wait > 0);
  const stats: [string, number][] = [
    ["Average waiting time", total("wait") / n],
    ["Probability of waiting", waiters.length / n],
    ...(servers === 1
      ? [["Probability server is idle", total("idle") / end] as [string, number]]
      : Array.from({ length: servers }, (_, i): [string, number] => [`Server ${i + 1} busy`, busy(i + 1) / end])),
    ["Average service time", service / n],
    ["Average time between arrivals", total("between") / n],
    ["Average wait of those who wait", total("wait") / (waiters.length || 1)],
    ["Average time in system", total("system") / n],
  ];
  return {
    columns: columns.map((c) => ({ group: c.group ?? "", label: c.label })),
    body: data.map((d) => columns.map((c) => c.cell(d))),
    waited: data.map((d) => d.wait > 0),
    totals: columns.map((c, i) => (i === 0 ? "Total" : c.total ?? "")),
    stats,
  };
}

/** Stock in the lecture 7 layout, one row per day. Runs the model, so give it a fresh one. */
export function inventoryTable(model: Model, cycles: number, rowHours = 24): LectureTable {
  const stock = model.inventory!, period = stock.settings.period;
  const labels = ["Cycle", "Time (hours)", "Beginning stock", "Delivered", "Demand", "Ending stock", "Shortage",
    "Order quantity", "Random digits (lead time)", "Order arrives in"];
  const body: Cell[][] = [];
  const tidy = (x: number) => +x.toFixed(4);
  for (let cycle = 0; cycle < cycles; cycle++) {
    // a row stops at the review, so the order always shows on the last row of its cycle
    for (let from = cycle * period; from < (cycle + 1) * period - 1e-9; from += rowHours) {
      const to = Math.min(from + rowHours, (cycle + 1) * period);
      if (to > model.end + 1e-9) break;
      const { demanded, delivered, orderedAt } = stock;
      const beginning = Math.max(stock.stock, 0);
      while (model.engine.peek() <= to + 1e-9) model.step();
      const ordered = stock.orderedAt > orderedAt; // not ordersPlaced: warm-up clears that
      body.push([
        from === cycle * period ? cycle + 1 : "", `${tidy(from)} to ${tidy(to)}`, beginning, stock.delivered - delivered,
        stock.demanded - demanded, Math.max(stock.stock, 0), Math.max(-stock.stock, 0),
        ordered ? stock.onOrder : "", ordered ? randomDigits(stock.leadU) : "", stock.onOrder ? tidy(stock.dueAt - to) : "",
      ]);
    }
  }
  const column = (k: number) => sum(body.map((row) => Number(row[k])));
  const n = body.length || 1;
  const short = body.filter((row) => Number(row[6]) > 0).length;
  return {
    columns: labels.map((label) => ({ group: "", label })),
    body,
    waited: body.map((row) => Number(row[6]) > 0),
    totals: ["Total", "", "", column(3), column(4), column(5), "", column(7), "", ""],
    stats: [["Average ending stock", column(5) / n], ["Rows with a shortage", short], ["Probability of shortage", short / n]],
  };
}
