export const WORKER_SERVICE_NAME = 'convert-worker';
/** Every interface on purpose: the container has one internal network and publishes no port. */
export const WORKER_DEFAULT_HOST = '0.0.0.0';
export const WORKER_SCRATCH_PREFIX = 'claw-convert-';
/** Set in a forked job process, so tools it spawns stay in its process group and die with it. */
export const JOB_CHILD_ENV_FLAG = 'CLAW_JOB_CHILD';
// invariant(math): the longest file ending kept when a label is cut, ".parquet" and ".tar.gz" included
export const MAX_ENDING_LENGTH = 10;
