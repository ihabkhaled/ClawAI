import type { IncomingMessage } from 'node:http';
import type { AuthenticatedUser } from './authenticated-user.type.js';

/** Every admin-settings handler answers with exactly this shape. */
export type WatchdogHttpResult = {
  status: number;
  body: unknown;
};

export type WatchdogRequestContext = {
  /** Named path segments, e.g. `{ role: 'triage' }` for `/model-roles/:role`. */
  params: Record<string, string>;
  /** The verified caller — always present by the time a handler runs. */
  user: AuthenticatedUser;
  /** The parsed JSON body, or `undefined` for a method with none. */
  body: unknown;
};

export type WatchdogRouteHandler = (
  request: IncomingMessage,
  context: WatchdogRequestContext,
) => Promise<WatchdogHttpResult>;

export type WatchdogHttpMethod = 'GET' | 'PUT' | 'PATCH' | 'DELETE';

export type WatchdogRoute = {
  method: WatchdogHttpMethod;
  /** Segments of the path, e.g. `['watchdog', 'admin', 'model-roles', ':role']`. */
  segments: readonly string[];
  handler: WatchdogRouteHandler;
};

/** Thrown by any admin-settings code path that wants a specific HTTP status answered. */
export class WatchdogHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly errorCode: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'WatchdogHttpError';
  }
}
