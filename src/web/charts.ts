import { round, svg } from "./dom.ts";

export interface Series {
  name: string;
  color: string;
  points: [number, number][];
}

/** `step` means a value holds until the next point (queue and stock levels). */
export function lineChart(target: Element, series: Series[], step = true, xMax?: number): void {
  const [W, H, left, bottom, top] = [560, 200, 44, 20, 22];
  const all = series.flatMap((s) => s.points);
  if (!all.length) return target.replaceChildren();
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = step ? 0 : Math.min(...xs), x1 = xMax ?? Math.max(...xs, x0 + 1);
  const y0 = step ? Math.min(0, ...ys) : Math.min(...ys), y1 = Math.max(...ys, y0 + 1);
  const x = (v: number) => left + ((v - x0) / (x1 - x0)) * (W - left - 10);
  const y = (v: number) => H - bottom - ((v - y0) / (y1 - y0)) * (H - bottom - top);
  const chart = svg("svg", { viewBox: `0 0 ${W} ${H}` });
  for (const v of new Set([y0, 0, y1].filter((v) => v >= y0))) {
    chart.append(svg("line", { x1: left, x2: W - 10, y1: y(v), y2: y(v), stroke: "#e7e1d8" }),
      svg("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end" }, String(round(v, 0))));
  }
  chart.append(svg("text", { x: left, y: H - 5 }, String(round(x0, 1))),
    svg("text", { x: W - 10, y: H - 5, "text-anchor": "end" }, String(round(x1, 1))));
  series.forEach((s, i) => {
    const d = s.points.map(([a, b], j) =>
      j === 0 ? `M${x(a)} ${y(b)}` : step ? `H${x(a)} V${y(b)}` : `L${x(a)} ${y(b)}`).join(" ");
    chart.append(svg("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round" }),
      svg("text", { x: left + 4 + i * 62, y: 13, style: `fill:${s.color};font-weight:700` }, s.name));
  });
  target.replaceChildren(chart);
}

