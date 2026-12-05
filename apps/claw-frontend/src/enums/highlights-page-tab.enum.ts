/**
 * The two tabs of `/highlights`. Values match the backend `scope` query param of `GET /highlights/jobs`
 * exactly, so a tab's value is forwarded straight through as the request param.
 */
export enum HighlightsPageTab {
  Active = 'ACTIVE',
  Previous = 'PREVIOUS',
}
