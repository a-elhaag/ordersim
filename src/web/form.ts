/** The parameter controls, shared by all tabs. */
import type { Config } from "../sim/run.ts";
import { $, $$, el } from "./dom.ts";
import { startEditors } from "./editor.ts";
import { buildConfig, type Fields, SERVER_LIMITS, TIERS } from "./params.ts";

const form = () => $<HTMLFormElement>("#params");
const control = (name: string) => form().elements.namedItem(name) as HTMLInputElement;

function assign(name: string, value: string): void {
  if (control(name).type === "checkbox") control(name).checked = value === "on";
  else control(name).value = value;
}

/** One hidden distribution per possible server; shown() reveals the ones in use. */
function addServerEditors(): void {
  for (const name of TIERS) {
    const title = $(`[data-own="${name}"]`);
    title.after(...Array.from({ length: SERVER_LIMITS[name] }, (_, i) =>
      el("div", { className: "dist own" }, el("input", { type: "hidden", name: `${name}_service_${i + 1}` }))));
    [...title.parentElement!.querySelectorAll<HTMLElement>(".own")].filter((box) => !box.dataset.title).forEach((box, i) =>
      Object.assign(box.dataset, { title: `${name} server ${i + 1}`, unit: "hours", exponential: "", tier: name, server: String(i + 1) }));
  }
}

function shown(): void {
  for (const box of $$(".own")) {
    const { tier, server } = box.dataset;
    box.hidden = !control(`${tier}_own`).checked || Number(server) > Number(control(`${tier}_servers`).value);
  }
}

/** Show the number next to each slider. */
function labels(): void {
  for (const slider of $$<HTMLInputElement>("#params input[type=range]")) {
    slider.parentElement!.querySelector("output")!.textContent = slider.name === "rate" ? `×${slider.value}` : slider.value;
  }
}

export const fields = {
  all: () => Object.fromEntries(new FormData(form())) as Fields,
  set(name: string, value: string) {
    assign(name, value);
    labels();
    shown();
  },
};

export const rate = {
  get: () => Number(control("rate").value),
  set: (value: number) => fields.set("rate", String(value)),
};

export const readConfig = (): Config => buildConfig(fields.all(), rate.get());

export function showError(error: unknown): void {
  $("#error").textContent = error ? (error as Error).message : "";
}

export function startForm(values: Fields, onChange: () => void): void {
  addServerEditors();
  for (const [name, value] of Object.entries(values)) assign(name, value);
  labels();
  startEditors();
  shown();
  form().oninput = () => { labels(); shown(); };
  // a run keeps the parameters it started with, so a change starts it again
  form().onchange = onChange;
  form().onsubmit = (event) => event.preventDefault();
}
