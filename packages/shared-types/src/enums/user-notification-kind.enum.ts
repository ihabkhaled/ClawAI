/** What a user notification is about. The text is chosen from this, never sent in the event. */
export enum UserNotificationKind {
  THREAD_READY_FOR_REVIEW = 'THREAD_READY_FOR_REVIEW',
  THREAD_PUBLISHED = 'THREAD_PUBLISHED',
  THREAD_FAILED = 'THREAD_FAILED',
  /** Someone commented on your Thread (to the publication owner). */
  THREAD_COMMENTED = 'THREAD_COMMENTED',
  /** Someone replied to your comment. */
  THREAD_COMMENT_REPLIED = 'THREAD_COMMENT_REPLIED',
  /** Someone mentioned you with @username in a comment. */
  THREAD_MENTIONED = 'THREAD_MENTIONED',
  /** Someone liked (or first reacted to) your Thread. */
  THREAD_REACTED = 'THREAD_REACTED',
  /** Someone liked your comment. */
  THREAD_COMMENT_REACTED = 'THREAD_COMMENT_REACTED',
  /** Someone asked for a change to your Thread. */
  THREAD_CHANGE_REQUESTED = 'THREAD_CHANGE_REQUESTED',
  /** The owner accepted a change the person suggested (to the requester). */
  THREAD_CHANGE_ACCEPTED = 'THREAD_CHANGE_ACCEPTED',
  /** The owner republished the Thread with the person's suggestion applied (to the requester). */
  THREAD_CHANGE_APPLIED = 'THREAD_CHANGE_APPLIED',
  /** The owner declined a change the person suggested (to the requester). */
  THREAD_CHANGE_DECLINED = 'THREAD_CHANGE_DECLINED',
  /** An admin approved a remote MCP server the user registered. */
  MCP_SERVER_APPROVED = 'MCP_SERVER_APPROVED',
  /** An admin rejected a remote MCP server the user registered (the reason travels in params.excerpt). */
  MCP_SERVER_REJECTED = 'MCP_SERVER_REJECTED',
  /** A Highlight Studio job finished with at least one clip ready. */
  HIGHLIGHTS_READY = 'HIGHLIGHTS_READY',
  /** A Highlight Studio job ended FAILED with no clip (never sent for a cancel or a delete). */
  HIGHLIGHTS_FAILED = 'HIGHLIGHTS_FAILED',
  /** The linked YouTube channel must be connected again; queued uploads are held. */
  YOUTUBE_REAUTH_REQUIRED = 'YOUTUBE_REAUTH_REQUIRED',
  /** A job waits at its accepted limit for its owner; answered or finished by a deadline. */
  DEEP_RESEARCH_NEEDS_ANSWER = 'DEEP_RESEARCH_NEEDS_ANSWER',
  /** A finished report is close to its delete date. Told once per job; no topic travels. */
  DEEP_RESEARCH_EXPIRING = 'DEEP_RESEARCH_EXPIRING',
  /** A background ("deep") research job the user started finished. No topic or web text travels. */
  DEEP_RESEARCH_READY = 'DEEP_RESEARCH_READY',
  /** A background research job stopped before it finished (never sent for the user's own cancel). */
  DEEP_RESEARCH_FAILED = 'DEEP_RESEARCH_FAILED',
  /** A search provider ran out of credit and is skipped (to every administrator, once per vendor per outage). */
  SEARCH_PROVIDER_OUT_OF_CREDIT = 'SEARCH_PROVIDER_OUT_OF_CREDIT',
  /** The paid fetch service refuses the account's plan and is paused (to every administrator, once a day). */
  HIGHLIGHT_SOURCE_FETCH_LIMITED = 'HIGHLIGHT_SOURCE_FETCH_LIMITED',
}
