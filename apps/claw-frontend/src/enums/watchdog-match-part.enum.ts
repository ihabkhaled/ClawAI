/** The part of a request a detector pattern matched (wire values). */
export enum WatchdogMatchPart {
  PATH = 'path',
  QUERY = 'query',
  REFERER = 'referer',
  USER_AGENT = 'userAgent',
}
