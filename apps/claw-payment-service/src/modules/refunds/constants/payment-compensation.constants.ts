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
// The gateway never answered, so the money may have left: the row stays PENDING and reserved.
export const REFUND_ANSWER_UNKNOWN_CODE = 'REFUND_ANSWER_UNKNOWN';
// Written before the gateway is called. Left there past the settle time, the caller died.
export const REFUND_IN_FLIGHT_CODE = 'REFUND_CALL_IN_FLIGHT';
export const REFUND_NOT_PAID_CODE = 'CONFIRMED_NOT_REFUNDED';
export const REFUND_RESOLUTION_AUDIT_ACTION = 'refund.unanswered.closed';
export const REFUND_RESOLUTION_AUDIT_SERVICE_NAME = 'claw-payment-service';
// invariant(provider-limit): PayPal keeps a refund's request id about 45 days; a later resend pays again.
export const PAYPAL_RESEND_WINDOW_MS = 2_592_000_000;
// Who reserves a refund the gateway reports and we did not ask for, and why.
export const PROVIDER_ACTOR_PREFIX = 'provider:';
export const PROVIDER_REFUND_REASON = 'PROVIDER_CONFIRMED_REFUND';
