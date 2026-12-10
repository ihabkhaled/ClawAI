/**
 * One step in a turn's narrated work log.
 *
 * Kinds, not sentences: the frontend renders each through i18n in the reader's
 * language. The two exceptions carry model-written `text` — PLANNED and
 * REPLANNED are the planner's own words ("You shared a site, so I'll read it
 * first"), shown as the AI speaking.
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
  /** The planner's own reasoning, model-written `text`, shown as the AI speaking. */
  AI_THOUGHT = 'ai_thought',
  /** The chat does not hold what was asked, so the web is searched. */
  INFO_MISSING = 'info_missing',
  /** A file larger than the model's window is read in parts (ADR-231); params: name, parts, done. */
  LONG_INPUT = 'long_input',
  /** A long answer cut by the output limit is being continued (ADR-231); params: part. */
  LONG_OUTPUT = 'long_output',
  /** A platform link's details and captions were read (ADR-271); params: title, platform. */
  MEDIA_LINK_READ = 'media_link_read',
  /** The linked video is being downloaded to be watched; params: title. */
  MEDIA_LINK_DOWNLOADING = 'media_link_downloading',
  /** The downloaded video is being transcribed and its frames sampled; params: title. */
  MEDIA_LINK_TRANSCRIBING = 'media_link_transcribing',
  /** A link could not be read or downloaded; params: code (MediaLinkFailureCode), host, captionsUnread. */
  MEDIA_LINK_FAILED = 'media_link_failed',
  /** The video was not downloaded (plan or privacy); params: reason (MediaWatchRefusal), title. */
  MEDIA_LINK_SKIPPED = 'media_link_skipped',
  /** A downloaded recording has no transcript because the user's credit refused it. */
  MEDIA_LINK_NO_TRANSCRIPT = 'media_link_no_transcript',
}
