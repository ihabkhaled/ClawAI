/**
 * Options every PDF is opened with. The bytes are a stranger's, so pdf.js may not
 * build code from them (`isEvalSupported`, on by default), render XFA forms, or
 * fetch font, CMap or WASM files itself (no URL for any of them is ever set).
 * Document JavaScript needs no option: pdf.js runs it only in its viewer.
 *
 * Spread it into a new object per open: pdf-parse writes into what it is given.
 */
export const PDF_OPEN_SAFE_OPTIONS = {
  isEvalSupported: false,
  enableXfa: false,
  useWorkerFetch: false,
} as const;
