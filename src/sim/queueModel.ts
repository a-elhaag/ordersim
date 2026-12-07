/** Orders moving through FIFO multi-server tiers [L6]. */
import type { Engine, SimEvent } from "./engine.ts";
import type { RandomStream, StreamName } from "./rng.ts";
import { TimeWeighted } from "./stats.ts";
import { draw, type Spec } from "./variates.ts";

export interface Visit {
  enter: number;
  u: number;
  service: number;
  start: number | null;
  end: number | null;
  /** 1-based, set when service starts. */
  server?: number;
}

export interface Order {
  id: number;
  uInterarrival: number;
  interarrival: number;
  arrival: number;
  units: number;
  visits: Record<string, Visit>;
}

export class Tier {
  readonly name: string;
  readonly servers: number;
  readonly service: Spec;
  /** One distribution per server, lecture 6 style; absent when all are alike. */
  readonly speeds?: Spec[];
  occupied: (Order | null)[];
  serverBusy: TimeWeighted[];
  maxWait = 0;
  readonly stream: RandomStream;
  queue: Order[] = [];
  waiting = new TimeWeighted();
  busy = new TimeWeighted();
  served = 0;
  totalWait = 0;
  totalTime = 0;

  constructor(name: string, servers: number, service: Spec, stream: RandomStream, speeds?: Spec[]) {
    this.speeds = speeds;
    this.occupied = new Array(servers).fill(null);
    this.serverBusy = Array.from({ length: servers }, () => new TimeWeighted());
    this.name = name;
    this.servers = servers;
    this.service = service;
    this.stream = stream;
  }

  reset(now: number): void {
    this.waiting.reset(now);
    this.busy.reset(now);
    for (const server of this.serverBusy) server.reset(now);
    this.served = this.totalWait = this.totalTime = this.maxWait = 0;
  }

  measures(now: number) {
    const lq = this.waiting.mean(now), busy = this.busy.mean(now), served = this.served || 1;
    const own = this.speeds ? this.serverBusy.map((s, i) => [`rho${i + 1}`, s.mean(now)]) : [];
    return {
      Lq: lq, Ls: lq + busy, Wq: this.totalWait / served, Wqmax: this.maxWait, Ws: this.totalTime / served,
      rho: busy / this.servers, ...(Object.fromEntries(own) as Record<string, number>),
    };
  }
}

export interface NetworkOptions {
  interarrival: Spec;
  streams: Record<StreamName, RandomStream>;
  demand?: Spec;
  onFinish?: (order: Order) => void;
  warmup: number;
}

const KEEP = 1000; // orders kept for the table

/** Tiers in series. */
export class QueueNetwork {
  orders: Order[] = [];
  /** Orders still in the system, for the animation. */
  active = new Map<number, Order>();
  arrivals = 0;
  finished = 0;
  totalTime = 0;
  readonly tiers: Tier[];
  private engine: Engine;
  private options: NetworkOptions;

  constructor(engine: Engine, tiers: Tier[], options: NetworkOptions) {
    this.engine = engine;
    this.tiers = tiers;
    this.options = options;
    this.scheduleArrival();
  }

  reset(): void {
    for (const tier of this.tiers) tier.reset(this.engine.now);
    this.finished = this.totalTime = 0;
  }

  private scheduleArrival(): void {
    const u = this.options.streams.interarrival.next();
    const gap = draw(this.options.interarrival, u);
    this.engine.schedule(this.engine.now + gap, () => this.arrive(u, gap));
  }

  private arrive(u: number, gap: number): SimEvent {
    const { demand, streams } = this.options;
    const order: Order = {
      id: ++this.arrivals, uInterarrival: u, interarrival: gap, arrival: this.engine.now,
      units: demand ? draw(demand, streams.demand.next()) : 0, visits: {},
    };
    if (this.orders.length < KEEP) this.orders.push(order);
    this.active.set(order.id, order);
    this.scheduleArrival();
    this.enter(0, order);
    return { kind: "arrive", order: order.id };
  }

  private enter(index: number, order: Order): void {
    const tier = this.tiers[index];
    order.visits[tier.name] = { enter: this.engine.now, u: 0, service: 0, start: null, end: null };
    if (tier.busy.value < tier.servers) {
      this.start(index, order);
    } else {
      tier.queue.push(order);
      tier.waiting.set(this.engine.now, tier.queue.length);
    }
  }

  private start(index: number, order: Order): void {
    const tier = this.tiers[index], now = this.engine.now;
    const visit = order.visits[tier.name];
    visit.u = tier.stream.next();
    const server = tier.occupied.indexOf(null); // lowest number first: Able before Baker, lecture 6
    tier.occupied[server] = order;
    tier.serverBusy[server].set(now, 1);
    visit.server = server + 1;
    visit.service = draw(tier.speeds?.[server] ?? tier.service, visit.u);
    visit.start = now;
    tier.busy.set(now, tier.busy.value + 1);
    this.engine.schedule(now + visit.service, () => this.done(index, order));
  }

  private done(index: number, order: Order): SimEvent {
    const tier = this.tiers[index], now = this.engine.now;
    const visit = order.visits[tier.name];
    visit.end = now;
    tier.busy.set(now, tier.busy.value - 1);
    const server = tier.occupied.indexOf(order);
    tier.occupied[server] = null;
    tier.serverBusy[server].set(now, 0);
    const counted = order.arrival >= this.options.warmup;
    if (counted) {
      tier.served++;
      tier.totalWait += visit.start! - visit.enter;
      tier.maxWait = Math.max(tier.maxWait, visit.start! - visit.enter);
      tier.totalTime += now - visit.enter;
    }
    const finished = index + 1 === this.tiers.length;
    if (!finished) {
      this.enter(index + 1, order);
    } else {
      this.active.delete(order.id);
      if (counted) {
        this.finished++;
        this.totalTime += now - order.arrival;
      }
      this.options.onFinish?.(order);
    }
    const next = tier.queue.shift();
    if (next) {
      tier.waiting.set(now, tier.queue.length);
      this.start(index, next);
    }
    return { kind: "leave", order: order.id, tier: tier.name, finished };
  }
}
