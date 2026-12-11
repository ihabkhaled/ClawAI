/** connector-service's base URL (a platform-wide variable), without a trailing slash. Null when unset. */
export function getConnectorServiceUrl(): string | null {
  const raw = process.env['CONNECTOR_SERVICE_URL']?.trim() ?? '';
  let end = raw.length;
  while (end > 0 && raw[end - 1] === '/') end -= 1;
  return end === 0 ? null : raw.slice(0, end);
}
