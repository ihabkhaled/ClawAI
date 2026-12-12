/**
 * The plan allowance a turn needs left before it counts as covered by the allowance (micro-USD).
 *
 * The reservation spends the allowance first and purchased credit after, and chat-service does
 * not know a turn's price (auth does). One request is never held above $0.15 on a metered
 * surface by default (ADR-142's per-request ceiling), so an allowance of at least that much
 * covers the turn and purchased credit stays untouched. Below it, the turn is treated as one that
 * would reach the purchased credit. Never a price: a threshold for a preference, the charge
 * itself stays auth-service's.
 */
export const CREDIT_GUARD_ALLOWANCE_COVERS_TURN_MICRO_USD = 150_000;

/** The routing mode the guard protects: the user did not pick the model, so they did not agree to its price. */
export const CREDIT_GUARD_ROUTING_MODE = 'AUTO';
