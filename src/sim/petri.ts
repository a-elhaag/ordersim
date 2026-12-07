/** Order flow as a Petri net [M, L8-PN]. Untimed: the user fires transitions. */
export class Net {
  readonly marking: Record<string, number>;
  /** name -> [input places, output places] */
  readonly transitions: Record<string, [string[], string[]]>;

  constructor(marking: Record<string, number>, transitions: Record<string, [string[], string[]]>) {
    this.marking = marking;
    this.transitions = transitions;
  }

  enabled(): string[] {
    return Object.keys(this.transitions).filter((name) => this.transitions[name][0].every((p) => this.marking[p] > 0));
  }

  fire(name: string): void {
    if (!this.enabled().includes(name)) throw new Error(`${name} is not enabled`);
    const [inputs, outputs] = this.transitions[name];
    for (const place of inputs) this.marking[place]--;
    for (const place of outputs) this.marking[place]++;
  }
}

/** Tiers in series; each tier's output is the next tier's queue. `arrive` is always enabled. */
export function orderNet(servers: Record<string, number>): Net {
  const names = Object.keys(servers);
  const queues = [...names.map((n) => `${n}_queue`), "done"];
  const marking: Record<string, number> = Object.fromEntries(queues.map((q) => [q, 0]));
  const transitions: Record<string, [string[], string[]]> = { arrive: [[], [queues[0]]] };
  names.forEach((name, i) => {
    const free = `${name}_free`, busy = `${name}_busy`;
    marking[free] = servers[name];
    marking[busy] = 0;
    transitions[`${name}_start`] = [[queues[i], free], [busy]];
    transitions[`${name}_finish`] = [[busy], [free, queues[i + 1]]];
  });
  return new Net(marking, transitions);
}
