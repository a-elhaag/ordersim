/** DOM and SVG helpers. Text is always set as text, never as HTML. */
export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
export const $$ = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: (Node | string)[]): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  node.append(...children);
  return node;
}

export const round = (x: number, places = 3) => +x.toFixed(places);

export function table(headers: string[], body: (string | number)[][], rowClass: (i: number) => string = () => "") {
  return el("table", {},
    el("thead", {}, el("tr", {}, ...headers.map((h) => el("th", { textContent: h })))),
    el("tbody", {}, ...body.map((cells, i) =>
      el("tr", { className: rowClass(i) }, ...cells.map((c) => el("td", { textContent: String(c) }))))));
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Path of a box with continuous corners. The canvas and SVG have no native squircle, so we draw one. */
export function squircle(x: number, y: number, w: number, h: number, r: number): string {
  const c = Math.min(r * 1.6, w / 2, h / 2), k = c * 0.1, right = x + w, bottom = y + h;
  return `M${x + c} ${y} L${right - c} ${y} C${right - k} ${y} ${right} ${y + k} ${right} ${y + c} ` +
    `L${right} ${bottom - c} C${right} ${bottom - k} ${right - k} ${bottom} ${right - c} ${bottom} ` +
    `L${x + c} ${bottom} C${x + k} ${bottom} ${x} ${bottom - k} ${x} ${bottom - c} ` +
    `L${x} ${y + c} C${x} ${y + k} ${x + k} ${y} ${x + c} ${y} Z`;
}

/** Let the browser morph the old screen into the new one, where it can. `opening` runs once the animation can start. */
export function morph(update: () => void, opening?: () => Promise<unknown>): void {
  if (!document.startViewTransition || reducedMotion()) return update();
  const root = document.documentElement;
  root.classList.toggle("genie", !!opening);
  const transition = document.startViewTransition(update);
  // a second click skips the first transition, which rejects `ready`; that is not an error for us
  transition.ready.then(opening, () => {});
}

/**
 * Keyframes of a genie opening downward: the page pours out of a thin neck (at `neck`, 0 to 1 across the page)
 * and the top reaches full width before the bottom does.
 */
export function genie(neck: number, steps = 12, rows = 10): Keyframe[] {
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const centre = Math.min(0.96, Math.max(0.04, neck)), percent = (x: number) => `${+(x * 100).toFixed(2)}%`;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const p = step / steps, height = 1 - (1 - clamp(p * 1.3)) ** 2, grow = 1 - (1 - p) ** 3;
    const side = (edge: number) => Array.from({ length: rows }, (_, i) => {
      const down = i / (rows - 1), q = clamp(p * 2 - down), open = q * q * (3 - 2 * q);
      const from = centre + (edge ? 0.04 : -0.04);
      return `${percent(from + (edge - from) * open)} ${percent(down * height)}`;
    });
    return {
      clipPath: `polygon(${[...side(0), ...side(1).reverse()].join(", ")})`,
      transform: `scale(${(0.2 + 0.8 * grow).toFixed(3)}, ${(0.1 + 0.9 * grow).toFixed(3)})`,
    };
  });
}

/** Slide a <details> panel open and shut. CSS cannot animate to its natural height in every browser. */
export function slide(details: HTMLDetailsElement): void {
  const summary = details.querySelector("summary")!;
  let closing = false;
  summary.addEventListener("click", (event) => {
    if (reducedMotion()) return;
    event.preventDefault();
    const from = details.offsetHeight, opening = !details.open || closing;
    details.getAnimations({ subtree: true }).forEach((a) => a.cancel()); // a second click turns round mid-way
    details.open = true;
    closing = !opening;
    const { paddingTop, paddingBottom } = getComputedStyle(details);
    const to = opening ? details.offsetHeight : summary.offsetHeight + parseFloat(paddingTop) + parseFloat(paddingBottom);
    const timing: KeyframeAnimationOptions = { duration: 350, easing: "cubic-bezier(.16, 1, .3, 1)", fill: "forwards" };
    const hidden = { opacity: 0, transform: "translateY(-8px)" }, shown = { opacity: 1, transform: "none" };
    for (const child of details.children) {
      if (child !== summary) child.animate(opening ? [hidden, shown] : [shown, hidden], timing);
    }
    const slideIt = details.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], timing);
    slideIt.onfinish = () => {
      details.open = opening;
      closing = false;
      details.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    };
  });
}
