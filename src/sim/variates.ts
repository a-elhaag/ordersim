/** Turn uniform numbers into values. */
export type Spec =
  | { type: "table"; table: [number, number][] } // [value, probability]
  | { type: "exponential"; rate: number };

/** Pick by cumulative range [L8]. A number on a boundary belongs to the upper range. */
export function tableLookup(table: [number, number][], u: number): number {
  const sum = table.reduce((total, [, p]) => total + p, 0);
  if (Math.abs(sum - 1) > 1e-9) throw new Error("probabilities must sum to 1");
  let total = 0;
  for (const [value, p] of table) {
    total += p;
    // rounding: 0.6 + 0.3 is 0.8999999999999999 in floating point
    if (u < Math.round(total * 1e10) / 1e10) return value;
  }
  return table[table.length - 1][0];
}

/** Inverse transform [B, ch. 8]. */
export function exponential(rate: number, u: number): number {
  return -Math.log(1 - u) / rate;
}

export function draw(spec: Spec, u: number): number {
  return spec.type === "exponential" ? exponential(spec.rate, u) : tableLookup(spec.table, u);
}
