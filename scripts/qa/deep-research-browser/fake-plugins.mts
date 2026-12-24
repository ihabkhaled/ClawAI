// The plugin side of the fake API, for the platform-connections browser lane: quiet empty answers, so a screen that
// asks "is anything waiting?" or "what is installed?" gets a valid empty list. The specs mock what they test
// (`page.route`), and that wins over these.
export type PluginAnswer = { status: number; payload: unknown };

export function handlePlugins(method: string, path: string): PluginAnswer | null {
  if (method !== 'GET') return null;
  if (
    path === '/plugins/connect-requests' ||
    path === '/plugins/consent-requests' ||
    path === '/plugins/chat-grants' ||
    path === '/plugins/connections' ||
    path === '/plugins/installs' ||
    path === '/plugins'
  )
    return { status: 200, payload: [] };
  return null;
}
