import { Injectable } from '@nestjs/common';

import type { ComposeRun } from '../types/compose.types';

/** The renders of this process by user and request, so Stop reaches one and a repeated delivery does not start a second. */
@Injectable()
export class ComposeStopsManager {
  private readonly active = new Map<string, AbortController>();

  /** Null when this request is already being worked on. The run ends when the caller hangs up or on Stop. */
  begin(userId: string, requestId: string, callerSignal: AbortSignal): ComposeRun | null {
    const key = this.keyOf(userId, requestId);
    if (this.active.has(key)) {
      return null;
    }
    const controller = new AbortController();
    this.active.set(key, controller);
    return {
      signal: AbortSignal.any([callerSignal, controller.signal]),
      end: () => {
        if (this.active.get(key) === controller) {
          this.active.delete(key);
        }
      },
    };
  }

  /** True when a render of this user's request was running or waiting and was told to stop. */
  stop(userId: string, requestId: string): boolean {
    const controller = this.active.get(this.keyOf(userId, requestId));
    controller?.abort();
    return controller !== undefined;
  }

  private keyOf(userId: string, requestId: string): string {
    return JSON.stringify([userId, requestId]);
  }
}
