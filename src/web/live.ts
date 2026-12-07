/** Live tab: plays the model in the browser, one frame at a time. */
import type { SimEvent } from "../sim/engine.ts";
import { Model } from "../sim/run.ts";
import { lineChart } from "./charts.ts";
import { $, $$, el, morph, round } from "./dom.ts";
import { CHAPTERS, TIERS } from "./params.ts";
import { Stage, TIER_COLORS } from "./stage.ts";
import { fields, rate, readConfig, showError } from "./form.ts";

const stage = new Stage($<HTMLCanvasElement>("#stage"));
let model: Model | null = null;
let clock = 0;
let playing = false;
let history: number[][] = []; // [time, queue web, app, db, stock]
let lastFrame = 0;
let lastPanel = 0;

export function restart(): boolean {
  try {
    const config = readConfig();
    model = new Model(config, config.seed!);
  } catch (error) {
    showError(error);
    model = null;
    return false;
  }
  showError(null);
  clock = 0;
  history = [];
  stage.clear();
  record(0);
  panels();
  return true;
}

function record(time: number): void {
  history.push([time, ...model!.tiers.map((t) => t.queue.length), model!.inventory!.stock]);
  // ponytail: halve the history when it gets long; short spikes can vanish from the chart
  if (history.length > 3000) history = history.filter((_, i) => i % 2 === 0);
}

function handle(event: SimEvent): void {
  if (event.kind === "review") stage.pulse("#52718f");
  if (event.kind === "deliver") stage.pulse("#5d7f68");
  record(model!.engine.now);
}

function advance(until: number): void {
  while (model!.engine.peek() <= Math.min(until, model!.end)) handle(model!.step()!);
}

/** One sentence about what matters right now. */
function narrate(): string {
  const worst = model!.tiers.reduce((a, b) => (b.queue.length > a.queue.length ? b : a));
  const stock = model!.inventory!;
  if (clock >= model!.end) return "Run finished, change a setting and press Restart";
  if (stock.stock < 0) return `Shelves are empty: we owe ${-stock.stock} units until the truck arrives`;
  if (worst.queue.length >= 4) return `The ${worst.name} tier is the bottleneck: ${worst.queue.length} orders waiting`;
  if (stock.onOrder) return `A truck with ${stock.onOrder} units is on the way, orders keep taking stock meanwhile`;
  return "Everything is keeping up";
}

function card(label: string, value: string, share?: number, color = "#52718f"): HTMLElement {
  const node = el("div", { className: "card" }, el("span", { textContent: label }), el("strong", { textContent: value }));
  if (share !== undefined) {
    const fill = el("i");
    fill.style.width = `${Math.round(share * 100)}%`;
    fill.style.background = color;
    node.append(el("div", { className: "meter" }, fill));
  }
  return node;
}

function panels(): void {
  const now = Math.max(clock, 1e-9);
  const result = model!.result(Math.max(now, model!.engine.now));
  $("#cards").replaceChildren(
    card("Time", `${round(clock, 0)} / ${model!.end} h`, clock / model!.end, "#8a7a62"),
    card("Orders done", String(model!.network.finished)),
    card("Time in system", `${round(result.system.W, 1)} h`),
    ...TIERS.map((name, i) => card(`${name === "db" ? "Database" : name[0].toUpperCase() + name.slice(1)} busy`, `${Math.round(result.tiers[name].rho * 100)}%`, result.tiers[name].rho, TIER_COLORS[i])));
  $("#narration").textContent = narrate();
  const end = model!.end;
  const upto = Math.min(clock, end);
  const series = (name: string, column: number, color: string) => ({
    name, color,
    points: [...history.map((h): [number, number] => [h[0], h[column]]), [upto, history[history.length - 1][column]] as [number, number]],
  });
  lineChart($("#queue-chart"), TIERS.map((name, i) => series(name, i + 1, TIER_COLORS[i])), true, Math.max(upto, 60));
  lineChart($("#stock-chart"), [series("stock", 4, "#57534e")], true, Math.max(upto, 60));
}

function setPlaying(value: boolean): void {
  playing = value;
  $("#play").textContent = value ? "Pause" : "Play";
  $("#play").classList.toggle("on", value);
}

function frame(time: number): void {
  requestAnimationFrame(frame);
  const seconds = Math.min((time - lastFrame) / 1000, 0.1);
  lastFrame = time;
  if (!model || $("#live").hidden) return;
  const speed = Number($<HTMLInputElement>("#speed").value);
  if (playing) {
    clock = Math.min(clock + seconds * speed, model.end);
    advance(clock);
    if (clock >= model.end) {
      model.step();
      setPlaying(false);
      lastPanel = 0;
    }
  }
  stage.draw(model, clock, seconds, playing ? speed : 0);
  if (time - lastPanel > 250) {
    panels();
    lastPanel = time;
  }
}

function openChapter(index: number): void {
  const chapter = CHAPTERS[index];
  for (const [name, value] of Object.entries(chapter.fields)) fields.set(name, value);
  rate.set(chapter.rate);
  $("#story").textContent = chapter.story;
  $$("#chapters button").forEach((b, i) => b.classList.toggle("active", i === index));
  if (restart()) setPlaying(true);
}

export function startLive(): void {
  $("#chapters").replaceChildren(...CHAPTERS.map((chapter, i) =>
    el("button", { type: "button", textContent: `${i + 1}. ${chapter.title}`, onclick: () => morph(() => openChapter(i)) })));
  $("#play").onclick = () => {
    if (!model || clock >= model.end) if (!restart()) return;
    setPlaying(!playing);
  };
  $("#step").onclick = () => {
    if (!model) return;
    setPlaying(false);
    const next = Math.min(model.engine.peek(), model.end);
    clock = next;
    if (model.engine.peek() <= model.end) handle(model.step()!);
    panels();
  };
  $("#restart").onclick = () => { setPlaying(false); restart(); };
  openChapter(0);
  setPlaying(false);
  requestAnimationFrame((time) => { lastFrame = time; frame(time); });
}
