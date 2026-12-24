/**
 * Injection tokens of the ports in `types/incident-ports.types.ts`. A module provides its port with
 * `{ provide: TOKEN, useExisting: Class }` and exports the token; a consumer injects the token and the port type,
 * never another module's class.
 */
export const INCIDENT_BUDGETS = Symbol('INCIDENT_BUDGETS');
export const INCIDENT_NONCES = Symbol('INCIDENT_NONCES');
export const INCIDENT_CONFIG = Symbol('INCIDENT_CONFIG');
export const INCIDENT_AUDIT = Symbol('INCIDENT_AUDIT');
export const INCIDENT_KEYS = Symbol('INCIDENT_KEYS');
export const INCIDENT_SANITIZER = Symbol('INCIDENT_SANITIZER');
export const INCIDENT_QUEUE = Symbol('INCIDENT_QUEUE');
export const INCIDENT_METRICS = Symbol('INCIDENT_METRICS');
export const INCIDENT_FIX_REVIEW = Symbol('INCIDENT_FIX_REVIEW');
