/**
 * `{ routingRefusalCode }` from a message.routed payload: why routing answered
 * UNAVAILABLE / NONE instead of picking a model. `{}` when absent.
 */
export function routingRefusalField(raw: unknown): { routingRefusalCode?: string } {
  return typeof raw === 'string' ? { routingRefusalCode: raw } : {};
}
