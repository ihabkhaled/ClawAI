/** Web chats plus coding-agent threads; null until both are known. */
export function sumThreadTotals(web: number | undefined, agent: number | undefined): number | null {
  return web === undefined || agent === undefined ? null : web + agent;
}
