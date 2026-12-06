// A slot taken from the per-user AI-generation concurrency cap
// (docs/11-runbooks/dos-resilience-controls.md §3).
export interface GenerationConcurrencySlot {
  readonly acquired: boolean;
  readonly slotId: string;
}
