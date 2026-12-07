/** Clock and event list (binary heap on time, then creation order). */
export type SimEvent =
  | { kind: "arrive"; order: number }
  | { kind: "leave"; order: number; tier: string; finished: boolean }
  | { kind: "review"; quantity: number; stock: number }
  | { kind: "deliver"; quantity: number }
  | { kind: "warmup" }
  | { kind: "other" };

type Action = () => SimEvent | void;
interface Entry { time: number; sequence: number; action: Action }

// equal-time events run in creation order
const before = (a: Entry, b: Entry) => a.time < b.time || (a.time === b.time && a.sequence < b.sequence);

export class Engine {
  now = 0;
  private heap: Entry[] = [];
  private sequence = 0;

  schedule(time: number, action: Action): void {
    const heap = this.heap, entry = { time, sequence: this.sequence++, action };
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (before(heap[parent], entry)) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = entry;
  }

  /** Time of the next event, or Infinity. */
  peek(): number {
    return this.heap.length ? this.heap[0].time : Infinity;
  }

  private pop(): Entry {
    const heap = this.heap, top = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (let child = 1; child < heap.length; child = 2 * i + 1) {
        if (child + 1 < heap.length && before(heap[child + 1], heap[child])) child++;
        if (before(last, heap[child])) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return top;
  }

  /** Run the next event if it is due by `until`; null (clock at `until`) otherwise. */
  step(until: number): SimEvent | null {
    if (this.peek() > until) {
      this.now = until;
      return null;
    }
    const entry = this.pop();
    this.now = entry.time;
    return entry.action() ?? { kind: "other" };
  }

  run(until: number): void {
    while (this.step(until));
  }
}
