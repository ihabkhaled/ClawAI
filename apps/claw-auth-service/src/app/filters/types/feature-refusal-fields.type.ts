import { type ErrorResponseBody } from './error-response-body.type';

/** The reviewed fields a thread budget refusal may add to an error body. */
export type FeatureRefusalFields = Pick<
  ErrorResponseBody,
  'feature' | 'reason' | 'featureState' | 'used' | 'limit' | 'window'
>;
