/** Friendly editor for a distribution. It writes the same text into a hidden field. */
import { $$, el } from "./dom.ts";
import { type Choices, readChoices, writeChoices } from "./params.ts";

function numberBox(value: number, label: string, onInput: (v: number) => void): HTMLInputElement {
  const input = el("input", { type: "number", value: String(value), min: "0", step: "any", ariaLabel: label });
  input.oninput = () => onInput(input.value === "" ? NaN : Number(input.value));
  return input;
}

function build(box: HTMLElement): void {
  const hidden = box.querySelector<HTMLInputElement>("input[type=hidden]")!;
  const { title, unit = "", exponential } = box.dataset;
  let choices: Choices = readChoices(hidden.value);
  const body = el("div");
  const note = el("p", { className: "note" });

  const valid = () => "average" in choices
    ? choices.average > 0
    : choices.rows.every(([v, p]) => v >= 0 && p >= 0) &&
      Math.abs(choices.rows.reduce((a, [, p]) => a + p, 0) - 100) < 1e-6;

  /** Update the message and, only when complete, the hidden field. */
  const check = () => {
    const ok = valid();
    note.classList.toggle("bad", !ok);
    if ("average" in choices) {
      note.textContent = ok ? "Random around this average" : "Enter an average above 0";
    } else {
      const total = choices.rows.reduce((a, [, p]) => a + (p || 0), 0);
      const mean = choices.rows.reduce((a, [v, p]) => a + (v * p) / 100, 0);
      note.textContent = ok ? `Average ${+mean.toFixed(2)} ${unit}` : `Chances add up to ${+total.toFixed(2)}%, need 100%`;
    }
    if (ok) hidden.value = writeChoices(choices);
  };

  const changed = () => hidden.dispatchEvent(new Event("change", { bubbles: true }));

  const render = () => {
    if ("average" in choices) {
      body.replaceChildren(el("label", { className: "average" }, `Average (${unit})`,
        numberBox(choices.average, `${title} average`, (v) => { choices = { average: v }; check(); })));
    } else {
      const rows = choices.rows;
      body.replaceChildren(
        el("div", { className: "choice head" }, el("span", { textContent: unit }), el("span", { textContent: "chance %" })),
        ...rows.map((row, i) => {
          const bar = el("i");
          const size = () => (bar.style.transform = `scaleX(${Math.min(Math.max(row[1] || 0, 0), 100) / 100})`);
          size();
          const remove = el("button", { type: "button", textContent: "×", ariaLabel: "Remove this choice", disabled: rows.length === 1 });
          remove.onclick = () => { rows.splice(i, 1); render(); changed(); };
          return el("div", { className: "choice" },
            numberBox(row[0], `${title} ${unit}`, (v) => { row[0] = v; check(); }),
            numberBox(row[1], `${title} chance`, (v) => { row[1] = v; size(); check(); }),
            remove, el("div", { className: "meter" }, bar));
        }),
        el("button", { type: "button", className: "add", textContent: "+ add choice",
          onclick: () => { rows.push([(rows.at(-1)?.[0] ?? 0) + 1, 0]); render(); check(); } }));
    }
    check();
  };

  const parts: Node[] = [el("h3", { textContent: title })];
  if (exponential !== undefined) {
    const kind = el("select", { ariaLabel: `${title}: kind` },
      el("option", { value: "rows", textContent: "Pick from choices" }),
      el("option", { value: "average", textContent: "Random (exponential)" }));
    kind.value = "average" in choices ? "average" : "rows";
    kind.onchange = () => {
      choices = kind.value === "average" ? { average: 2 } : { rows: [[1, 50], [2, 50]] };
      render();
    };
    parts.push(kind);
  }
  box.replaceChildren(hidden, ...parts, body, note);
  render();
}

export function startEditors(): void {
  for (const box of $$(".dist")) build(box);
}
