/**
 * How many extra queries each paid provider (Exa, Firecrawl) may still answer in ONE research run
 * (`research.search.paidExpansionMaxPerRun`). The first query of a run is not counted: every provider answers it
 * (ADR-210). One instance per run; a provider is taken a turn when its query is planned, so a cached answer still
 * uses the turn (the bound can only be too tight, never too loose).
 */
export class PaidExpansionBudget {
  private readonly used = new Map<string, number>();

  constructor(private readonly perProvider: number) {}

  /** Takes one turn for the provider; false when its turns for this run are spent. */
  tryTake(providerId: string): boolean {
    const taken = this.used.get(providerId) ?? 0;
    if (taken >= this.perProvider) {
      return false;
    }
    this.used.set(providerId, taken + 1);
    return true;
  }

  /** Turns taken so far, per provider id (for a log line and the tests). */
  takenBy(providerId: string): number {
    return this.used.get(providerId) ?? 0;
  }
}
