export enum DeepJobReportStatus {
  WRITING = 'WRITING',
  READY = 'READY',
  /** A model was asked and no usable report came back; the job's sources are untouched. */
  UNAVAILABLE = 'UNAVAILABLE',
}
