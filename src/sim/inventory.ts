/** Periodic review stock with backlog [L7]. */
import type { Engine, SimEvent } from "./engine.ts";
import { TimeWeighted } from "./stats.ts";

export interface StockSettings {
  target: number;
  period: number;
}

/** `stock` is signed: a negative value is the backlog. */
export class Inventory {
  stock: number;
  onOrder = 0;
  /** When the order on the way was placed and when it lands. */
  orderedAt = 0;
  dueAt = 0;
  ordersPlaced = 0;
  shortOrders = 0;
  /** Running totals and the last lead time draw, for the lecture table; warm-up does not clear them. */
  demanded = 0;
  delivered = 0;
  leadU = 0;
  readonly settings: StockSettings;
  private engine: Engine;
  private leadTime: () => number;
  private onHand: TimeWeighted;
  private backlog = new TimeWeighted();
  private inBacklog = new TimeWeighted();

  constructor(engine: Engine, settings: StockSettings, leadTime: () => number) {
    this.engine = engine;
    this.settings = settings;
    this.leadTime = leadTime;
    this.stock = settings.target;
    this.onHand = new TimeWeighted(settings.target);
    engine.schedule(settings.period, () => this.review());
  }

  private setStock(stock: number): void {
    const now = this.engine.now;
    this.stock = stock;
    this.onHand.set(now, Math.max(stock, 0));
    this.backlog.set(now, Math.max(-stock, 0));
    this.inBacklog.set(now, stock < 0 ? 1 : 0);
  }

  take(units: number): void {
    if (units > Math.max(this.stock, 0)) this.shortOrders++;
    this.demanded += units;
    this.setStock(this.stock - units);
  }

  private review(): SimEvent {
    // Q = M - I + B, lec 7, with I and B split from the signed stock
    const quantity = this.settings.target - Math.max(this.stock, 0) + Math.max(-this.stock, 0);
    const now = this.engine.now;
    if (quantity > 0) {
      this.onOrder = quantity;
      this.ordersPlaced++;
      this.orderedAt = now;
      this.dueAt = now + this.leadTime();
      this.engine.schedule(this.dueAt, () => this.deliver());
    }
    this.engine.schedule(now + this.settings.period, () => this.review());
    return { kind: "review", quantity, stock: this.stock };
  }

  private deliver(): SimEvent {
    const quantity = this.onOrder;
    this.delivered += quantity;
    this.setStock(this.stock + quantity);
    this.onOrder = 0;
    return { kind: "deliver", quantity };
  }

  reset(): void {
    for (const average of [this.onHand, this.backlog, this.inBacklog]) average.reset(this.engine.now);
    this.ordersPlaced = this.shortOrders = 0;
  }

  measures(now: number) {
    return {
      mean_stock: this.onHand.mean(now) - this.backlog.mean(now),
      orders_placed: this.ordersPlaced,
      short_orders: this.shortOrders,
      backlog_fraction: this.inBacklog.mean(now),
    };
  }
}
