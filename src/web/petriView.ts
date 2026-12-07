/** Petri net tab: the whole order flow in one net; tokens fly along the arcs when a transition fires. */
import { type Net, orderNet } from "../sim/petri.ts";
import { LCG } from "../sim/rng.ts";
import { $, el, reducedMotion, squircle, svg, table } from "./dom.ts";
import { readConfig, showError } from "./form.ts";
import { TIERS } from "./params.ts";
import { TIER_COLORS } from "./stage.ts";

type Point = [number, number];
const NAMES = ["Web", "App", "Database"];
const WIDTH = 330, TOP = 90, BOTTOM = 220;
const queueAt = (i: number): Point => [140 + i * WIDTH, TOP]; // i = 3 is "done"
const startAt = (i: number): Point => [220 + i * WIDTH, TOP];
const busyAt = (i: number): Point => [305 + i * WIDTH, TOP];
const finishAt = (i: number): Point => [390 + i * WIDTH, TOP];
const freeAt = (i: number): Point => [305 + i * WIDTH, BOTTOM];
const ARRIVE: Point = [50, TOP];

let net: Net | null = null;
let timer = 0;
let random = new LCG(7); // picks which enabled transition auto play fires
let last = "Nothing fired yet, click a lit box";
let fired = ""; // the transition and places to animate on the next draw
let gained: string[] = [];

function describe(name: string): string {
  if (name === "arrive") return "Order arrives";
  const [tier, kind] = name.split("_");
  return `${NAMES[TIERS.indexOf(tier as (typeof TIERS)[number])]} ${kind}`;
}

function explain(name: string): string {
  if (name === "arrive") return "Order arrives: 1 token appears in the web queue";
  return name.endsWith("start")
    ? `${describe(name)}: took 1 waiting order and 1 free server, made 1 busy`
    : `${describe(name)}: freed the server and passed the order on`;
}

function place([x, y]: Point, key: string, label: string, color: string): SVGElement {
  const tokens = net!.marking[key];
  const shown = tokens > 6 ? 0 : tokens;
  return svg("g", { class: gained.includes(key) ? "pop" : "" },
    svg("circle", { cx: x, cy: y, r: 30, fill: "#fff", stroke: color, "stroke-width": 2.5 }),
    ...Array.from({ length: shown }, (_, i) => svg("circle", {
      cx: x + ((i % 3) - (Math.min(shown, 3) - 1) / 2) * 13, cy: y + (Math.floor(i / 3) - (shown > 3 ? 0.5 : 0)) * 13, r: 5, fill: color,
    })),
    svg("text", { x, y: y + 6, "text-anchor": "middle", class: "count" }, tokens > 6 ? String(tokens) : ""),
    svg("text", { x, y: y + 46, "text-anchor": "middle" }, label));
}

function transition([x, y]: Point, name: string, label: string): SVGElement {
  const enabled = net!.enabled().includes(name);
  const node = svg("g", { class: `${enabled ? "enabled" : ""} ${name === fired ? "fired" : ""}` },
    svg("path", { d: squircle(x - 14, y - 28, 28, 56, 8), fill: "#eee7dc", stroke: "#3a352f", "stroke-width": 2 }),
    svg("text", { x, y: y - 36, "text-anchor": "middle" }, label));
  if (enabled) node.addEventListener("click", () => fire(name));
  return node;
}

const arrow = (...points: Point[]) => svg("path", {
  d: points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" "),
  fill: "none", stroke: "#8a7a62", "stroke-width": 2, "marker-end": "url(#head)",
});

function drawTier(tier: string, i: number): SVGElement[] {
  const color = TIER_COLORS[i];
  const [sx] = startAt(i), [fx] = finishAt(i), [bx] = busyAt(i), [nx] = queueAt(i + 1);
  return [
    svg("text", { x: bx, y: 22, "text-anchor": "middle", style: `fill:${color};font-weight:600;font-size:15px` }, NAMES[i]),
    arrow([queueAt(i)[0] + 31, TOP], [sx - 15, TOP]), arrow([sx + 14, TOP], [bx - 31, TOP]),
    arrow([bx + 31, TOP], [fx - 15, TOP]), arrow([fx + 14, TOP], [nx - 31, TOP]),
    arrow([bx - 31, BOTTOM], [sx, BOTTOM], [sx, TOP + 29]), arrow([fx, TOP + 28], [fx, BOTTOM], [bx + 32, BOTTOM]),
    place(queueAt(i), `${tier}_queue`, "Waiting", color),
    transition(startAt(i), `${tier}_start`, "Start"),
    place(busyAt(i), `${tier}_busy`, "Busy", color),
    transition(finishAt(i), `${tier}_finish`, "Finish"),
    place(freeAt(i), `${tier}_free`, "Free servers", color),
  ];
}

function draw(): void {
  const m = net!.marking;
  $("#net").replaceChildren(svg("svg", { viewBox: "0 0 1170 280" },
    svg("marker", { id: "head", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" },
      svg("path", { d: "M0 0L10 5L0 10z", fill: "#8a7a62" })),
    transition(ARRIVE, "arrive", "Arrive"), arrow([ARRIVE[0] + 14, TOP], [queueAt(0)[0] - 31, TOP]),
    ...TIERS.flatMap(drawTier),
    place(queueAt(3), "done", "Done", "#3a352f")));
  $("#petri-last").textContent = last;
  $("#petri-enabled").textContent = "Can fire now: " + net!.enabled().map(describe).join(", ");
  $("#marking").replaceChildren(
    table(["Stage", "Waiting", "Busy", "Free", "Servers"], TIERS.map((t, i) =>
      [NAMES[i], m[`${t}_queue`], m[`${t}_busy`], m[`${t}_free`], m[`${t}_busy`] + m[`${t}_free`]])),
    el("p", { textContent: `Marking M = (${TIERS.flatMap((t) => [m[`${t}_queue`], m[`${t}_busy`], m[`${t}_free`]]).join(", ")}, ${m.done}), in the order waiting, busy, free for each stage, then done.` }));
}

/** Move a token along a path of points, purely for show. */
function fly(color: string, ...path: Point[]): void {
  if (reducedMotion()) return;
  const token = svg("circle", { r: 7, fill: color, cx: 0, cy: 0 });
  const frames = path.map(([x, y]) => ({ transform: `translate(${x}px, ${y}px)` }));
  for (let ghost = 3; ghost >= 0; ghost--) { // the later ones trail behind and are fainter
    const copy = ghost ? token.cloneNode() as SVGElement : token;
    copy.setAttribute("opacity", String(1 - ghost * 0.27));
    copy.setAttribute("r", String(7 - ghost * 1.3));
    $("#net svg").append(copy);
    copy.animate(frames, { duration: 600, delay: ghost * 45, easing: "cubic-bezier(.6, 0, .2, 1)", fill: "backwards" })
      .onfinish = () => copy.remove();
  }
}

function fire(name: string): void {
  net!.fire(name);
  last = explain(name);
  fired = name;
  gained = net!.transitions[name][1];
  draw();
  fired = "";
  gained = [];
  if (name === "arrive") return fly(TIER_COLORS[0], ARRIVE, queueAt(0));
  const [tier, kind] = name.split("_");
  const i = TIERS.indexOf(tier as (typeof TIERS)[number]), color = TIER_COLORS[i];
  if (kind === "start") {
    fly(color, queueAt(i), startAt(i), busyAt(i));
    fly(color, freeAt(i), [startAt(i)[0], BOTTOM], startAt(i), busyAt(i));
  } else {
    fly(color, busyAt(i), finishAt(i), queueAt(i + 1));
    fly(color, busyAt(i), finishAt(i), [finishAt(i)[0], BOTTOM], freeAt(i));
  }
}

function setAuto(on: boolean): void {
  clearInterval(timer);
  timer = on ? setInterval(() => {
    if ($("#petri").hidden) return setAuto(false);
    const choices = net!.enabled();
    fire(choices[Math.floor(random.next() * choices.length)]);
  }, 600) : 0;
  $("#petri-auto").textContent = on ? "Pause" : "Play";
  $("#petri-auto").classList.toggle("on", on);
}

export function resetNet(): void {
  try {
    const config = readConfig();
    net = orderNet(Object.fromEntries(config.tiers.map((t) => [t.name, t.servers])));
    random = new LCG(7);
    last = "Nothing fired yet, click a lit box";
    setAuto(false);
    showError(null);
    draw();
  } catch (error) {
    showError(error);
  }
}

export function startPetri(): void {
  $("#petri-add").onclick = () => fire("arrive");
  $("#petri-auto").onclick = () => setAuto(!timer);
  $("#petri-reset").onclick = resetNet;
  $("#params").addEventListener("change", resetNet); // new server counts mean new tokens
  resetNet();
}
