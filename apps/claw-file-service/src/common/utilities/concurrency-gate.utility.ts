/**
 * A counted gate that never waits: `tryEnter` takes a place or says there is none. For work that is refused
 * when busy and retried by its caller (a stream scan), where `ByteBudget` would queue it.
 */
export class ConcurrencyGate {
  private inside = 0;

  constructor(private readonly places: number) {}

  /** Places taken right now. */
  get active(): number {
    return this.inside;
  }

  /** A function that gives the place back (once), or null when every place is taken. */
  tryEnter(): (() => void) | null {
    if (this.inside >= this.places) {
      return null;
    }
    this.inside += 1;
    let left = false;
    return () => {
      if (!left) {
        left = true;
        this.inside -= 1;
      }
    };
  }
}
