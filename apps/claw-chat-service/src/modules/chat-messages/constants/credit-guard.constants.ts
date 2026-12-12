/**
 * The routing mode the guard protects: the user did not pick the model, so they did not agree to its price.
 *
 * The per-turn allowance ceiling is NOT a constant here: auth-service owns it (registry setting
 * `auth.freeTurnCeilingMicroUsd`, ADR-296) and sends it in `paygWallet.turnCeilingMicroUsd`. Chat keeps no copy.
 */
export const CREDIT_GUARD_ROUTING_MODE = 'AUTO';
