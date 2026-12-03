/**
 * Runs the tasks of one key one after another, in arrival order; different keys do not wait for each
 * other. In memory, so it holds within one process only. A task that fails does not stop the next.
 */
export class KeyedQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const turn = previous.then(task, task);
    this.tails.set(key, turn);
    try {
      return await turn;
    } finally {
      if (this.tails.get(key) === turn) {
        this.tails.delete(key);
      }
    }
  }
}
