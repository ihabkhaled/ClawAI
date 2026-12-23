import {
  PLUGIN_CONNECT_REASON_FALLBACK_KEY,
  PLUGIN_CONNECT_REASON_KEYS,
  SECONDS_PER_MINUTE,
} from '@/constants/plugin-connect.constants';
import { PluginConnectReason } from '@/enums/plugin-connect-reason.enum';
import { PluginConnectPhase, PluginConnectStatus } from '@/enums/plugin-connect-request.enum';
import type {
  PluginConnectCardState,
  PluginConnectRequestView,
  PluginConnectSession,
  PluginConnectSessions,
} from '@/types/plugin-connect.types';

import { secondsLeft } from './plugin-consent-card.utility';

/** A question the user can still answer: pending and not past its deadline. */
export function isOpenConnectRequest(request: PluginConnectRequestView, now: number): boolean {
  return request.status === PluginConnectStatus.Pending && secondsLeft(request.expiresAt, now) > 0;
}

function isKnownReason(reason: string): reason is PluginConnectReason {
  return Object.values<string>(PluginConnectReason).includes(reason);
}

/** The translation key for a reason code. A code this version does not know reads as the general sentence. */
export function connectReasonKey(reason: string): string {
  return isKnownReason(reason)
    ? PLUGIN_CONNECT_REASON_KEYS[reason]
    : PLUGIN_CONNECT_REASON_FALLBACK_KEY;
}

/** Seconds as `m:ss`, never negative. */
export function formatCountdown(seconds: number): string {
  const safe = Math.max(Math.floor(seconds), 0);
  const minutes = Math.floor(safe / SECONDS_PER_MINUTE);
  const rest = String(safe % SECONDS_PER_MINUTE).padStart(2, '0');
  return `${minutes}:${rest}`;
}

/**
 * What to draw: every open question (with the local progress of one the user already answered),
 * then the sessions that finished and are still lingering. Cards keep the server's order.
 */
export function buildConnectCards(
  requests: readonly PluginConnectRequestView[],
  sessions: Readonly<Record<string, PluginConnectSession>>,
  now: number,
): PluginConnectCardState[] {
  const live = requests
    .filter((request) => isOpenConnectRequest(request, now))
    .map((request): PluginConnectCardState => {
      const session = sessions[request.id];
      return {
        request,
        phase: session?.phase ?? PluginConnectPhase.Ask,
        authorizeUrl: session?.authorizeUrl ?? null,
        failed: session?.failed ?? false,
      };
    });
  const liveIds = new Set(live.map((card) => card.request.id));
  const settled = Object.values(sessions)
    .filter((session) => !liveIds.has(session.request.id))
    .filter(
      (session) =>
        session.phase === PluginConnectPhase.Connected ||
        session.phase === PluginConnectPhase.Finished,
    )
    .map((session): PluginConnectCardState => ({
      request: session.request,
      phase: session.phase,
      authorizeUrl: null,
      failed: false,
    }));
  return [...live, ...settled];
}

/**
 * A card in the middle of a sign-in becomes "connected" when the server says so, and "finished"
 * when its request has left the open list. The same object comes back when nothing changed.
 */
export function advancePluginConnectSessions(
  sessions: PluginConnectSessions,
  requests: readonly PluginConnectRequestView[],
): PluginConnectSessions {
  let changed = false;
  const next: PluginConnectSessions = { ...sessions };
  for (const session of Object.values(sessions)) {
    if (session.phase !== PluginConnectPhase.Waiting) {
      continue;
    }
    const current = requests.find((request) => request.id === session.request.id);
    if (current === undefined) {
      next[session.request.id] = { ...session, phase: PluginConnectPhase.Finished };
      changed = true;
    } else if (current.status === PluginConnectStatus.Connected) {
      next[session.request.id] = { ...session, phase: PluginConnectPhase.Connected };
      changed = true;
    }
  }
  return changed ? next : sessions;
}
