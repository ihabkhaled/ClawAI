import { resolveClientSurface, type UserLoginPayload } from '@claw/shared-types';

import type { SessionClient } from '../types/token-session.types';

/**
 * The `user.login` event every sign-in publishes (password, VS Code code
 * exchange, device flow). The address and user agent go only when the request
 * had them; they are personal data and only audit-service keeps them.
 */
export function buildLoginEvent(
  user: { id: string; email: string },
  client: SessionClient,
): UserLoginPayload {
  const ipAddress = client.origin?.ipAddress ?? null;
  const userAgent = client.origin?.userAgent ?? null;
  return {
    userId: user.id,
    email: user.email,
    client: resolveClientSurface(client.kind),
    ...(ipAddress === null ? {} : { ipAddress }),
    ...(userAgent === null ? {} : { userAgent }),
    timestamp: new Date().toISOString(),
  };
}
