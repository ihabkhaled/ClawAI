/** One call to file-service. The same figure the store and download calls of this service use. */
// invariant(wire): a call over the internal network; the job's own time limit is the setting.
export const SOURCE_FILE_TIMEOUT_MS = 30_000;
