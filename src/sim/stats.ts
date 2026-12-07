/** Time-weighted averages and confidence intervals. */

// t_{0.025, df} for df = 1..30 [B, appendix]
const T_95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086,
  2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];

/** Average of a piecewise constant value, weighted by how long it lasted. */
export class TimeWeighted {
  value: number;
  private total = 0;
  private last = 0;
  private start = 0;

  constructor(value = 0) {
    this.value = value;
  }

  set(now: number, value: number): void {
    this.total += this.value * (now - this.last);
    this.last = now;
    this.value = value;
  }

  /** Forget everything before `now` (warm-up). */
  reset(now: number): void {
    this.total = 0;
    this.last = this.start = now;
  }

  area(now: number): number {
    return this.total + this.value * (now - this.last);
  }

  mean(now: number): number {
    return now > this.start ? this.area(now) / (now - this.start) : 0;
  }
}

/** Mean and 95 percent half-width [B, ch. 11]; no half-width from one value. */
export function meanCi(values: number[]): [number, number | null] {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return [mean, null];
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1);
  return [mean, T_95[Math.min(n - 1, T_95.length) - 1] * Math.sqrt(variance / n)];
}
