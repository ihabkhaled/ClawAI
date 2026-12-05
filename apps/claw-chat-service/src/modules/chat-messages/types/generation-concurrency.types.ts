// A slot taken from the per-user AI-generation concurrency cap
// (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §3).
export interface GenerationConcurrencySlot {
  readonly acquired: boolean;
  readonly slotId: string;
}
