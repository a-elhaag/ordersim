/** Our own generators [L8]. Nothing under src/ may use Math.random. */
export const STREAM_NAMES = ["interarrival", "web", "app", "db", "demand", "lead_time"] as const;
export type StreamName = (typeof STREAM_NAMES)[number];
export type GeneratorKind = "lcg" | "midsquare";

export interface RandomStream {
  seed: number;
  next(): number;
}

/** X_{n+1} = (a X_n + c) mod m [L8, HD]. BigInt because a * X exceeds 2^53. */
export class LCG implements RandomStream {
  private x: bigint;
  readonly a: bigint;
  readonly c: bigint;
  readonly m: bigint;

  constructor(seed: number, a = 1103515245, c = 12345, m = 2 ** 31) {
    this.a = BigInt(a);
    this.c = BigInt(c);
    this.m = BigInt(m);
    this.x = BigInt(seed);
  }

  get seed(): number {
    return Number(this.x);
  }

  set seed(value: number) {
    this.x = BigInt(value);
  }

  next(): number {
    this.x = (this.a * this.x + this.c) % this.m;
    return Number(this.x) / Number(this.m);
  }

  /** State after `steps` draws, by repeated squaring; does not move the generator. */
  jump(steps: number): number {
    let a = this.a, c = this.c, x = this.x;
    for (let n = BigInt(steps); n > 0n; n >>= 1n) {
      if (n & 1n) x = (a * x + c) % this.m;
      [a, c] = [(a * a) % this.m, (a * c + c) % this.m];
    }
    return Number(x);
  }
}

/** Middle four digits of the square [L8]. Degenerates quickly, by nature. */
export class Midsquare implements RandomStream {
  seed: number;

  constructor(seed: number) {
    this.seed = seed;
  }

  next(): number {
    this.seed = Math.floor((this.seed * this.seed) / 100) % 10_000;
    return this.seed / 10_000;
  }
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** True if the LCG has full period m [HD]. */
export function hullDobell(a: number, c: number, m: number): boolean {
  let rest = m;
  for (let p = 2; rest > 1; p++) {
    if (p * p > rest) p = rest;
    if (rest % p !== 0) continue;
    if ((a - 1) % p !== 0) return false;
    while (rest % p === 0) rest /= p;
  }
  return gcd(c, m) === 1 && (m % 4 !== 0 || (a - 1) % 4 === 0);
}

/**
 * One generator per source of randomness (ours). Seeds are floor(m/7) draws apart
 * on the default LCG. m/6 is wrong: streams 3 apart then sit m/2 apart, where a
 * power-of-two LCG gives U' = U + 0.5 mod 1.
 */
export function makeStreams(masterSeed: number, kind: GeneratorKind = "lcg"): Record<StreamName, RandomStream> {
  const base = new LCG(masterSeed);
  const gap = Math.floor(2 ** 31 / 7);
  const entries = STREAM_NAMES.map((name, i) => {
    const state = base.jump(i * gap);
    const stream = kind === "midsquare" ? new Midsquare(Math.floor((state * 10_000) / 2 ** 31)) : new LCG(state);
    return [name, stream] as const;
  });
  return Object.fromEntries(entries) as Record<StreamName, RandomStream>;
}
