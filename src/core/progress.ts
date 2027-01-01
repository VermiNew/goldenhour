/*
  Loading progress that the loading screen can show honestly: every task adds its
  weight up front, then reports how far it got. The bar only moves forward.
*/
export type ProgressListener = (fraction: number, label: string) => void;

export class Progress {
  private total = 0;
  private done = 0;
  private label = '';
  private shown = 0;
  private readonly listeners = new Set<ProgressListener>();

  onChange(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Adds a task of `weight` units and returns a function that marks it finished. */
  task(label: string, weight = 1): () => void {
    this.total += weight;
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      this.done += weight;
      this.label = label;
      this.emit();
    };
  }

  /** Runs `work` as one task and marks it finished when it settles. */
  async run<T>(label: string, weight: number, work: () => Promise<T>): Promise<T> {
    const finish = this.task(label, weight);
    try {
      return await work();
    } finally {
      finish();
    }
  }

  setLabel(label: string): void {
    this.label = label;
    this.emit();
  }

  private emit(): void {
    const fraction = this.total > 0 ? this.done / this.total : 0;
    this.shown = Math.max(this.shown, fraction);
    for (const listener of this.listeners) listener(this.shown, this.label);
  }
}
