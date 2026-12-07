/** Uniformity and independence tests at alpha = 0.05 [L9]. */
const CHI2_CRITICAL_DF9 = 16.919;
const Z_CRITICAL = 1.96;

export function chiSquare(sample: number[]) {
  // ponytail: 10 classes only; add a critical value table if k must vary
  const counts = new Array<number>(10).fill(0);
  for (const u of sample) counts[Math.floor(u * 10)]++;
  const expected = sample.length / 10;
  const statistic = counts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
  return { statistic, critical: CHI2_CRITICAL_DF9, passed: statistic <= CHI2_CRITICAL_DF9, counts };
}

/** r(k) as in lecture 9 [L9]: near 0 means independent. The lecture gives no pass limit. */
export function lagCorrelation(sample: number[], k: number): number {
  const n = sample.length, mean = sample.reduce((a, b) => a + b, 0) / n;
  const variance = sample.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1);
  let sum = 0;
  for (let i = 0; i + k < n; i++) sum += (sample[i] - mean) * (sample[i + k] - mean);
  return sum / (n - k) / variance;
}

/** Z0 for the given lag [B, ch. 7]. `start` is 1-based. */
export function autocorrelation(sample: number[], lag: number, start = 1) {
  const bigM = Math.floor((sample.length - start) / lag) - 1;
  if (bigM < 0) throw new Error("sample too short for this lag and start");
  let sum = 0;
  for (let k = 0; k <= bigM; k++) sum += sample[start - 1 + k * lag] * sample[start - 1 + (k + 1) * lag];
  const rho = sum / (bigM + 1) - 0.25;
  const z = rho / (Math.sqrt(13 * bigM + 7) / (12 * (bigM + 1)));
  return { lag, z, passed: Math.abs(z) <= Z_CRITICAL };
}
