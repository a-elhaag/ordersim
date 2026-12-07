
import { type Cell, type LectureTable, toCsv } from "../sim/table.ts";
import { $, $$, el, genie, morph, round, slide } from "./dom.ts";
import { readConfig, showError, startForm } from "./form.ts";
import { restart, startLive } from "./live.ts";
import { formFromConfig } from "./params.ts";
import { resetNet, startPetri } from "./petriView.ts";
import type { Jobs } from "./worker.ts";

// ---- worker ----
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
let nextId = 0;
worker.onmessage = ({ data }) => {
  const job = waiting.get(data.id)!;
  waiting.delete(data.id);
  if (data.error) job.reject(new Error(data.error));
  else job.resolve(data.result as never);
};

function compute<K extends keyof Jobs>(name: K, payload: Parameters<Jobs[K]>[0]): Promise<ReturnType<Jobs[K]>> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, name, payload });
  });
}

/** Disable the button while it works and show any error. */
async function working(button: HTMLButtonElement, task: () => Promise<void>): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Working…";
  try {
    showError(null);
    await task();
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

let csv = "";
const cell = (value: Cell) => (typeof value === "number" ? String(round(value, 4)) : value);

/** Two header rows when servers have their own column groups, as on the lecture 6 slide. */
function lectureElement({ columns, body, waited, totals }: LectureTable): HTMLTableElement {
  const grouped = columns.some((c) => c.group);
  const top: HTMLTableCellElement[] = [], bottom: HTMLTableCellElement[] = [];
  columns.forEach((c, i) => {
    if (!c.group) top.push(el("th", { textContent: c.label, rowSpan: grouped ? 2 : 1 }));
    else {
      if (columns[i - 1].group !== c.group) top.push(el("th", { textContent: c.group, colSpan: 3 }));
      bottom.push(el("th", { textContent: c.label }));
    }
  });
  const row = (cells: Cell[], className = "") =>
    el("tr", { className }, ...cells.map((c) => el("td", { textContent: cell(c) })));
  return el("table", { className: "lecture" },
    el("thead", {}, el("tr", {}, ...top), ...(grouped ? [el("tr", {}, ...bottom)] : [])),
    el("tbody", {}, ...body.map((cells, i) => {
      const node = row(cells, waited[i] ? "waited" : "");
      node.style.setProperty("--i", String(Math.min(i, 30))); // rows after the 30th arrive together
      return node;
    })),
    el("tfoot", {}, row(totals)));
}

$<HTMLSelectElement>("#table-tier").onchange = (e) => {
  const stock = (e.target as HTMLSelectElement).value === "stock";
  $("#table-count-name").textContent = stock ? "Cycles" : "Customers";
  $<HTMLInputElement>("#table-count").value = stock ? "5" : "20";
};

$<HTMLButtonElement>("#build").onclick = (e) => working(e.currentTarget as HTMLButtonElement, async () => {
  const count = Number($<HTMLInputElement>("#table-count").value);
  if (!(Number.isInteger(count) && count >= 1 && count <= 1000)) throw new Error("the number must be 1 to 1000");
  const out = await compute("table", { config: readConfig(), tier: $<HTMLSelectElement>("#table-tier").value, count });
  const names = out.columns.map((c) => (c.group ? `${c.group} ${c.label}` : c.label));
  csv = toCsv([...out.body, out.totals].map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]]))));
  $<HTMLButtonElement>("#export").disabled = false;
  morph(() => {
    $("#order-table").replaceChildren(lectureElement(out));
    $("#table-stats").replaceChildren(...out.stats.map(([label, value]) => el("div", { className: "card" },
      el("span", { textContent: label }), el("strong", { textContent: String(round(value, 2)) }))));
  });
});

$("#export").onclick = () => {
  const link = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "orders.csv" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

// ---- tabs and start ----
$$<HTMLDetailsElement>("details.group").forEach(slide);

/** The picked page pours down out of its tab. */
function openFrom(tab: HTMLElement): Promise<unknown> {
  const from = tab.getBoundingClientRect(), page = $("main").getBoundingClientRect();
  const x = from.left + from.width / 2 - page.left;
  const options = { duration: 600, easing: "linear", fill: "both" as const, pseudoElement: "::view-transition-new(page)" };
  const frames = genie(x / page.width).map((frame) => ({ ...frame, transformOrigin: `${x}px ${from.bottom - page.top}px` }));
  return document.documentElement.animate(frames, options).finished;
}

for (const button of $$<HTMLButtonElement>("nav button")) {
  button.onclick = () => {
    if (button.classList.contains("active")) return;
    morph(() => {
      for (const other of $$("nav button")) other.classList.toggle("active", other === button);
      for (const section of $$("main > section")) section.hidden = section.id !== button.dataset.tab;
      if (button.dataset.tab === "petri") resetNet();
    }, () => openFrom(button));
  };
}

try {
  const response = await fetch("config/defaults.json");
  if (!response.ok) throw new Error("could not load config/defaults.json (open the page through a web server)");
  startForm({ ...formFromConfig(await response.json()), rate: "1" }, restart);
  startLive();
  startPetri();
} catch (error) {
  showError(error);
}
