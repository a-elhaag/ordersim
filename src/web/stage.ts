/** The animated pipeline. It only reads the model; every position comes from its state. */
import type { Model } from "../sim/run.ts";
import type { Order } from "../sim/queueModel.ts";
import { reducedMotion, squircle } from "./dom.ts";

export const TIER_COLORS = ["#52718f", "#8a6a7c", "#5d7f68"];
const TIER_NAMES = ["Web", "App", "Database"];
const W = 1100, H = 470, MID = 185, SLOT = 50;
const SERVER_X = [250, 490, 730];
const QUEUE_COLUMNS = 7, QUEUE_ROWS = 4;
const SHELF = { x: 920, y: 95, w: 150, h: 180 };
const ROAD_Y = 420;

interface Dot { x: number; y: number; alpha: number; order: Order; leaving: boolean; age: number; ring: number | null; trail: [number, number][] }
const BURST_MS = 500;
/** Grows past 1 and settles back, for things that pop into place. */
const overshoot = (t: number) => (t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2);

export class Stage {
  private context: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private dots = new Map<number, Dot>();
  private pulses: { at: number; color: string }[] = [];
  private bursts: { x: number; y: number; at: number; color: string }[] = [];
  private level: number | null = null; // crates shown, easing toward the real stock
  private heights: number[] = []; // tier boxes grow and shrink toward the new server count

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d")!;
  }

  clear(): void {
    this.dots.clear();
    this.pulses = [];
    this.bursts = [];
    this.level = null;
  }

  /** Ring around the warehouse for a review or a delivery. */
  pulse(color: string): void {
    this.pulses.push({ at: performance.now(), color });
  }

  /** Where every order should be right now. */
  private targets(model: Model): Map<number, { x: number; y: number; order: Order; ring: number | null; tier: number }> {
    const result = new Map<number, { x: number; y: number; order: Order; ring: number | null; tier: number }>();
    model.tiers.forEach((tier, i) => {
      for (const order of model.network.active.values()) {
        const visit = order.visits[tier.name];
        if (!visit || visit.start === null || visit.end !== null) continue;
        result.set(order.id, { x: SERVER_X[i], y: this.slotY(visit.server! - 1, tier.servers), order, ring: i, tier: i });
      }
      tier.queue.slice(0, QUEUE_COLUMNS * QUEUE_ROWS).forEach((order, k) => {
        const column = Math.floor(k / QUEUE_ROWS), row = k % QUEUE_ROWS;
        result.set(order.id, { x: SERVER_X[i] - 52 - column * 18, y: MID - 27 + row * 18, order, ring: null, tier: i });
      });
    });
    return result;
  }

  private slotY(slot: number, servers: number): number {
    return MID + (slot - (servers - 1) / 2) * SLOT;
  }

  draw(model: Model, now: number, seconds: number, speed: number): void {
    const c = this.context, scale = (this.canvas.clientWidth * devicePixelRatio) / W;
    if (this.canvas.width !== Math.round(W * scale)) {
      this.canvas.width = Math.round(W * scale);
      this.canvas.height = Math.round(H * scale);
    }
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, W, H);

    this.drawPaths();
    model.tiers.forEach((tier, i) => this.drawTier(i, tier.servers, tier.busy.value, tier.queue.length));
    this.drawWarehouse(model, seconds);
    this.drawRoad(model, now, speed);
    this.drawOrders(model, now, seconds, speed);
    this.drawBursts();
  }

  /** Sparks where an order has just left a server. */
  private drawBursts(): void {
    const c = this.context, now = performance.now();
    this.bursts = this.bursts.filter((b) => now - b.at < BURST_MS);
    for (const burst of this.bursts) {
      const t = (now - burst.at) / BURST_MS, far = 14 + 22 * (1 - (1 - t) ** 3);
      c.globalAlpha = 1 - t;
      c.fillStyle = burst.color;
      for (let k = 0; k < 8; k++) {
        const angle = (k * Math.PI) / 4 + t;
        c.beginPath();
        c.arc(burst.x + Math.cos(angle) * far, burst.y + Math.sin(angle) * far, 3 * (1 - t), 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  private text(value: string, x: number, y: number, size = 13, color = "#5d574f", weight = 500): void {
    const c = this.context;
    c.fillStyle = color;
    c.font = `${weight} ${size}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.fillText(value, x, y);
  }

  private box(x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string): void {
    const c = this.context;
    const path = new Path2D(squircle(x, y, w, h, r));
    c.fillStyle = fill;
    c.fill(path);
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = 2;
      c.stroke(path);
    }
  }

  private drawPaths(): void {
    const c = this.context;
    c.strokeStyle = "#ddd5c8";
    c.lineWidth = 3;
    c.setLineDash([2, 10]);
    c.lineDashOffset = reducedMotion() ? 0 : -performance.now() / 60;
    c.beginPath();
    c.moveTo(25, MID);
    c.lineTo(SHELF.x, MID);
    c.stroke();
    c.setLineDash([]);
    this.text("customers", 45, MID - 18);
  }

  private drawTier(i: number, servers: number, busy: number, waiting: number): void {
    const x = SERVER_X[i], color = TIER_COLORS[i], wanted = servers * SLOT + 12;
    const height = (this.heights[i] = reducedMotion() ? wanted : (this.heights[i] ?? wanted) + (wanted - (this.heights[i] ?? wanted)) * 0.15);
    this.box(x - 32, MID - height / 2, 64, height, 16, "#fff", color);
    for (let s = 0; s < servers; s++) {
      this.box(x - 20, this.slotY(s, servers) - 20, 40, 40, 10, "#f4efe6");
    }
    this.text(TIER_NAMES[i], x, 28, 18, color, 600);
    this.text(`${busy} of ${servers} busy`, x, 46);
    if (waiting) {
      const shown = QUEUE_COLUMNS * QUEUE_ROWS;
      this.text(waiting > shown ? `${waiting} waiting (+${waiting - shown} hidden)` : `${waiting} waiting`,
        x - 100, MID + 62, 13, waiting > 5 ? "#c0392b" : "#5d574f", 700);
    }
  }

  private drawWarehouse(model: Model, seconds: number): void {
    const stock = model.inventory!.stock, target = model.inventory!.settings.target;
    const c = this.context, { x, y, w, h } = SHELF;
    const short = stock < 0, edge = short ? "#c0392b" : "#8a7a62";
    c.beginPath();
    c.moveTo(x - 8, y);
    c.lineTo(x + w / 2, y - 38);
    c.lineTo(x + w + 8, y);
    c.fillStyle = edge;
    c.fill();
    this.box(x, y, w, h, 6, short ? "#fdecea" : "#fff", edge);
    // one crate per slice of M, so the shelves empty as stock goes
    const crates = 30, full = Math.ceil((Math.max(stock, 0) / target) * crates);
    const level = this.level ?? full;
    this.level = reducedMotion() ? full : level + (full - level) * Math.min(1, seconds * 4);
    for (let k = 0; k < crates; k++) {
      const cx = x + 12 + (k % 5) * 26, cy = y + h - 30 - Math.floor(k / 5) * 27;
      this.box(cx, cy, 22, 22, 4, "#f4efe6");
      const size = 22 * Math.min(1, Math.max(0, this.level - k)); // a crate shrinks away or grows in
      if (size > 1) this.box(cx + (22 - size) / 2, cy + (22 - size) / 2, size, size, 4, "#a8a29e");
    }
    this.text(short ? `owes ${-stock} units` : `${stock} of ${target} units`, x + w / 2, y + h + 22, 15, edge, 600);
    const now = performance.now();
    this.pulses = this.pulses.filter((p) => now - p.at < 900);
    for (const pulse of this.pulses) {
      const t = (now - pulse.at) / 900;
      c.globalAlpha = 1 - t;
      c.strokeStyle = pulse.color;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(x + w / 2, y + h / 2, 70 + t * 60, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  private drawRoad(model: Model, now: number, speed: number): void {
    const c = this.context, stock = model.inventory!;
    this.box(20, ROAD_Y + 16, W - 40, 6, 3, "#ddd5c8");
    this.box(20, ROAD_Y - 26, 70, 42, 6, "#8a7a62");
    this.text("supplier", 55, ROAD_Y + 40);
    if (!stock.onOrder) {
      const next = Math.floor(now / stock.settings.period + 1) * stock.settings.period;
      const left = Math.max(0, Math.ceil(next - now));
      this.text(`next stock review in ${left} h`, W / 2, ROAD_Y - 8);
      return;
    }
    const progress = Math.min(1, (now - stock.orderedAt) / (stock.dueAt - stock.orderedAt));
    const x = 95 + progress * (SHELF.x - 80);
    const moving = speed > 0 && progress < 1 && !reducedMotion();
    const bob = moving ? Math.sin(x / 5) * 1.5 : 0;
    if (moving) {
      c.fillStyle = "#c9c4bf";
      for (let k = 0; k < 4; k++) {
        const drift = (performance.now() / 600 + k / 4) % 1; // each puff drifts back and fades
        c.globalAlpha = 0.7 * (1 - drift);
        c.beginPath();
        c.arc(x - 4 - drift * 34, ROAD_Y + 8 - drift * 14, 3 + drift * 6, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    this.box(x, ROAD_Y - 24 + bob, 52, 32, 4, "#a8a29e");
    this.box(x + 53, ROAD_Y - 14 + bob, 22, 22, 5, "#3a352f");
    for (const wheel of [x + 11, x + 40, x + 66]) {
      c.fillStyle = "#3a352f";
      c.beginPath();
      c.arc(wheel, ROAD_Y + 10, 7, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#f4efe6"; // one spoke, so the wheel is seen to turn
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(wheel, ROAD_Y + 10);
      c.lineTo(wheel + Math.cos(x / 7) * 5, ROAD_Y + 10 + Math.sin(x / 7) * 5);
      c.stroke();
    }
    this.text(`+${stock.onOrder}`, x + 26, ROAD_Y - 3 + bob, 14, "#3a352f", 600);
  }

  private drawOrders(model: Model, now: number, seconds: number, speed: number): void {
    const c = this.context, targets = this.targets(model);
    // dots must catch up faster when the clock runs faster, or servers look empty
    const ease = reducedMotion() ? 1 : Math.min(1, seconds * (8 + speed * 1.5));
    for (const [id, target] of targets) {
      if (!this.dots.has(id)) this.dots.set(id, { x: 25, y: MID, alpha: 1, order: target.order, leaving: false, age: 0, ring: null, trail: [] });
    }
    for (const [id, dot] of this.dots) {
      const target = targets.get(id);
      dot.leaving = !target && !model.network.active.has(id);
      if (!target && !dot.leaving) { this.dots.delete(id); continue; } // beyond the visible queue
      const tx = target?.x ?? SHELF.x + SHELF.w / 2, ty = target?.y ?? MID;
      const still = reducedMotion();
      const ring = target?.ring ?? null;
      if (dot.ring !== null && ring !== dot.ring && !still) {
        this.bursts.push({ x: dot.x, y: dot.y, at: performance.now(), color: TIER_COLORS[dot.ring] });
      }
      dot.ring = ring;
      const dx = (tx - dot.x) * ease, dy = (ty - dot.y) * ease;
      dot.x += dx;
      dot.y += dy;
      dot.age += seconds;
      dot.trail = still ? [] : [...dot.trail.slice(-7), [dot.x, dot.y]];
      if (dot.leaving) dot.alpha -= seconds * (1.6 + speed / 10);
      if (dot.alpha <= 0) { this.dots.delete(id); continue; }

      const visit = target && target.ring !== null ? dot.order.visits[model.tiers[target.ring].name] : null;
      const tier = target?.tier ?? 2;
      const radius = (5 + Math.min(dot.order.units, 5)) * (still ? 1 : overshoot(dot.age / 0.35));
      c.fillStyle = c.strokeStyle = TIER_COLORS[tier];
      c.lineCap = "round";
      dot.trail.slice(1).forEach(([px, py], k) => {
        c.globalAlpha = Math.max(dot.alpha, 0) * (k / dot.trail.length) * 0.35;
        c.lineWidth = radius * 2 * (k / dot.trail.length);
        c.beginPath();
        c.moveTo(...dot.trail[k]);
        c.lineTo(px, py);
        c.stroke();
      });
      c.globalAlpha = Math.max(dot.alpha, 0);
      const stretch = still ? 1 : 1 + Math.min(Math.hypot(dx, dy) / 30, 0.5); // squash and stretch along the way it moves
      c.beginPath();
      c.ellipse(dot.x, dot.y, radius * stretch, radius / stretch, Math.atan2(dy, dx), 0, Math.PI * 2);
      c.fill();
      if (visit && visit.service > 0) {
        const done = Math.min(1, Math.max(0, (now - visit.start!) / visit.service));
        c.strokeStyle = TIER_COLORS[tier];
        c.lineWidth = 3;
        c.beginPath();
        c.arc(dot.x, dot.y, 16, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;
    }
  }
}
