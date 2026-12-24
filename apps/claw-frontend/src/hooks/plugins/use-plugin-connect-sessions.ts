import { useCallback, useEffect, useState } from 'react';

import { PluginConnectPhase } from '@/enums/plugin-connect-request.enum';
import type {
  PluginConnectRequestView,
  PluginConnectSession,
  PluginConnectSessions,
} from '@/types/plugin-connect.types';
import { advancePluginConnectSessions } from '@/utilities/plugin-connect.utility';

import { usePluginConnectTiming } from './use-plugin-connect-timing';

/**
 * What the user has already done on each card. A card in the middle of a sign-in becomes
 * "connected" when the server says so, or "finished" when the request has left the open list;
 * either one stays for the admin's connections.lingerMs and then goes, so the turn can be seen to go on
 * (at once when the server's timings are not known).
 */
export function usePluginConnectSessions(requests: readonly PluginConnectRequestView[]) {
  const [sessions, setSessions] = useState<PluginConnectSessions>({});
  const lingerMs = usePluginConnectTiming()?.lingerMs ?? 0;

  useEffect(() => {
    setSessions((previous) => advancePluginConnectSessions(previous, requests));
  }, [requests]);

  const settledKey = Object.values(sessions)
    .filter(
      (session) =>
        session.phase === PluginConnectPhase.Connected ||
        session.phase === PluginConnectPhase.Finished,
    )
    .map((session) => session.request.id)
    .join(',');
  useEffect(() => {
    if (settledKey === '') {
      return undefined;
    }
    const ids = settledKey.split(',');
    const timer = setTimeout(() => {
      setSessions((previous) => {
        const next = { ...previous };
        for (const id of ids) {
          delete next[id];
        }
        return next;
      });
    }, lingerMs);
    return () => {
      clearTimeout(timer);
    };
  }, [settledKey, lingerMs]);

  const begin = useCallback((request: PluginConnectRequestView): void => {
    setSessions((previous) => ({
      ...previous,
      [request.id]: {
        request,
        phase: PluginConnectPhase.Opening,
        authorizeUrl: null,
        failed: false,
      },
    }));
  }, []);

  const patch = useCallback((id: string, next: Partial<PluginConnectSession>): void => {
    setSessions((previous) => {
      const current = previous[id];
      return current === undefined ? previous : { ...previous, [id]: { ...current, ...next } };
    });
  }, []);

  const markConnected = useCallback((slug: string): void => {
    setSessions((previous) => {
      const next = { ...previous };
      for (const session of Object.values(previous)) {
        if (session.request.slug === slug && session.phase === PluginConnectPhase.Waiting) {
          next[session.request.id] = { ...session, phase: PluginConnectPhase.Connected };
        }
      }
      return next;
    });
  }, []);

  return { sessions, begin, patch, markConnected };
}
