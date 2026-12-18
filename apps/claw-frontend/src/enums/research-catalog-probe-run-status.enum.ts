/** Where a catalogue-wide probe run stands (research-service `ResearchCatalogProbeRunStatus`). */
export enum ResearchCatalogProbeRunStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  FAILED = 'FAILED',
}
