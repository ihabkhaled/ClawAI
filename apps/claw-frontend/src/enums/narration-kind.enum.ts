/**
 * One step in a turn's narrated work log. Mirrors chat-service's NarrationKind.
 *
 * Rendered through i18n from the kind and its params, so the log reads in the
 * user's language. PLANNED and REPLANNED also carry the planner's own sentence.
 */
export enum NarrationKind {
  PLANNED = 'planned',
  CRAWL_STARTED = 'crawl_started',
  CRAWL_PROGRESS = 'crawl_progress',
  CRAWL_DONE = 'crawl_done',
  BACK_TO_AI = 'back_to_ai',
  REPLANNED = 'replanned',
  SEARCH_STARTED = 'search_started',
  SEARCH_DONE = 'search_done',
  RESEARCH_FAILED = 'research_failed',
  /** A page was read by an escalated fetch tier; params: host, strategy, blocked. */
  PAGE_READ = 'page_read',
  AI_THINKING = 'ai_thinking',
  LONG_INPUT = 'long_input',
  LONG_OUTPUT = 'long_output',
  /** The planner's own reasoning, model-written text shown as the AI speaking. */
  AI_THOUGHT = 'ai_thought',
  INFO_MISSING = 'info_missing',
  /** Linked videos and posts (ADR-271); params: title, platform / code, host / reason, title. */
  MEDIA_LINK_READ = 'media_link_read',
  MEDIA_LINK_DOWNLOADING = 'media_link_downloading',
  MEDIA_LINK_TRANSCRIBING = 'media_link_transcribing',
  MEDIA_LINK_FAILED = 'media_link_failed',
  MEDIA_LINK_SKIPPED = 'media_link_skipped',
  MEDIA_LINK_NO_TRANSCRIPT = 'media_link_no_transcript',
}
