// An uploaded archive waits for its turn as PENDING, in memory only. After a restart these bounds
// say how many one start takes up again; the rest is taken up by the next start.
export const ARCHIVE_RECOVERY_BATCH_SIZE = 20;
export const ARCHIVE_RECOVERY_MAX_BATCHES = 10;
