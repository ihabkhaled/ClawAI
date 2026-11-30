/**
 * Which ClawAI app a person is using: the web app, the VS Code coding agent or
 * its command line.
 *
 * ANALYTICS ONLY. auth-service takes it from the session row (the client named
 * it at sign-in) and signs it into the access token. It is never an input to a
 * permission, a limit, a plan gate or a price: a client chooses what it calls
 * itself. A missing or unrecognised value is UNKNOWN, never WEB.
 */
export enum ClientSurface {
  WEB = 'WEB',
  VSCODE = 'VSCODE',
  CLI = 'CLI',
  UNKNOWN = 'UNKNOWN',
}

/** Any stored or claimed value as a surface. Anything unrecognised is UNKNOWN. */
export function resolveClientSurface(value: unknown): ClientSurface {
  return Object.values(ClientSurface).find((surface) => surface === value) ?? ClientSurface.UNKNOWN;
}

/** The value to write to a ledger: UNKNOWN is written as nothing (a null column). */
export function knownClientSurface(
  surface: ClientSurface | null | undefined,
): ClientSurface | undefined {
  return surface === null || surface === undefined || surface === ClientSurface.UNKNOWN
    ? undefined
    : surface;
}
