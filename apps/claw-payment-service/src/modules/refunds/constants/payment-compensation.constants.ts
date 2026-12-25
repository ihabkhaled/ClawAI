export const AUTOMATIC_COMPENSATION_CRON = '*/1 * * * *';
export const AUTOMATIC_COMPENSATION_BATCH_SIZE = 25;
export const AUTOMATIC_COMPENSATION_JOB_NAME = 'automatic-payment-compensation';
export const AUTOMATIC_COMPENSATION_LOCK_KEY = 'lock:automatic-payment-compensation';
export const AUTOMATIC_COMPENSATION_LOCK_TTL_SECONDS = 55;
export const AUTOMATIC_REFUND_ACTOR = 'system:payment-compensation';
// The stored code of an automatic refund that used every attempt. A person refunds it from here.
export const AUTOMATIC_REFUND_EXHAUSTED_CODE = 'AUTOMATIC_REFUND_EXHAUSTED';
export const AUTOMATIC_REFUND_REASON = 'POST_CAPTURE_ACTIVATION_FAILURE';
// Kept on a hand refund that an event finished while our own gateway call failed.
export const HAND_CALL_FAILED_CODE = 'HAND_CALL_FAILED';
// Who reserves a refund the gateway reports and we did not ask for, and why.
export const PROVIDER_ACTOR_PREFIX = 'provider:';
export const PROVIDER_REFUND_REASON = 'PROVIDER_CONFIRMED_REFUND';
