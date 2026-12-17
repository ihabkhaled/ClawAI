import type { DeepJobSocialOutcome, DeepJobSocialRequest } from '../types/deep-discovery.types';

/**
 * What Deep research needs from social search (the vendor-read module binds it). An abstract class is the Nest token,
 * so this module compiles and runs with nothing bound: a job then simply has no social results.
 */
export abstract class DeepJobSocialSearchPort {
  /** Never throws for a vendor reason; the port itself keeps the vendor money under the job's cap. */
  abstract search(request: DeepJobSocialRequest): Promise<DeepJobSocialOutcome>;
}
