export const CONNECTOR_SELECT = {
  id: true,
  name: true,
  provider: true,
  status: true,
} as const;

/**
 * Per-user budget for saving or editing an action draft (a minute). An upload draft costs a virus scan through
 * file-service (rule 73), so the route that takes the bytes is not left on the service-wide budget alone.
 */
export const ACTION_DRAFT_THROTTLE = { default: { limit: 30, ttl: 60_000 } } as const;
