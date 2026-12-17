/**
 * What happens once a job's final row is saved by a path other than the worker's finalize: the finished event goes
 * out and the owner's count and price are settled. The implementation is the end manager of the admission slice;
 * it is a class so it can be a Nest token. A job that is not told is still settled by the settlement loop.
 */
export abstract class DeepJobEnder {
  abstract ended(jobId: string): Promise<void>;
}
