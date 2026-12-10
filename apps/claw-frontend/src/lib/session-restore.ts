import { SESSION_RESTORE_RETRY_DELAYS_MS } from '@/constants/auth.constants';
import { refreshSession } from '@/lib/session-refresh';
import { clearAuthStorage } from '@/utilities/api.utility';

/**
 * Gets the access token back after a reload. Only a refused refresh signs out. A server that cannot
 * be reached is retried a few times, then again when the browser reconnects or the tab is focused.
 * Returns the function that stops it.
 */
export function startSessionRestore(): () => void {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const run = async (): Promise<void> => {
    try {
      if ((await refreshSession(null)) === null) {
        clearAuthStorage();
      }
    } catch {
      const delay = SESSION_RESTORE_RETRY_DELAYS_MS[attempt];
      attempt += 1;
      if (!stopped && delay !== undefined) {
        timer = setTimeout(() => void run(), delay);
      }
    }
  };
  const retryNow = (): void => {
    clearTimeout(timer);
    attempt = 0;
    void run();
  };

  window.addEventListener('online', retryNow);
  window.addEventListener('focus', retryNow);
  void run();

  return (): void => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener('online', retryNow);
    window.removeEventListener('focus', retryNow);
  };
}
