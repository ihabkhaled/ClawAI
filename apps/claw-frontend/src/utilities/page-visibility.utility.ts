/** Subscribes to the tab being shown or hidden. Returns the unsubscribe function. */
export function subscribePageVisibility(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

export const readPageVisible = (): boolean => document.visibilityState !== 'hidden';

/** The server has no tab: treat it as visible so the first client render matches. */
export const readPageVisibleOnServer = (): boolean => true;
