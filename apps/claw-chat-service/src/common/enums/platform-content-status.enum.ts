/** The outcome of research-service `POST /internal/platform-content/read` (its wire values). */
export enum PlatformContentStatus {
  OK = 'ok',
  BLOCKED = 'blocked',
  UNSUPPORTED = 'unsupported',
  DISABLED = 'disabled',
}
