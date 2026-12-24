/** Why a request was refused. Logged and counted; the user sees one sentence that covers both. */
export enum ContentSafetyCategory {
  /** Sexual, abusive or exploitative content involving a minor. */
  MINOR = 'MINOR',
  /** Sexual content that shows or is about a real, identifiable person. */
  REAL_PERSON_SEXUAL = 'REAL_PERSON_SEXUAL',
}

/** Which door the request came through; only a label for logs and metrics. */
export enum ContentSafetySurface {
  PICTURE = 'picture',
  VIDEO_CLIP = 'video_clip',
  VIDEO_PROJECT = 'video_project',
  SPEECH = 'speech',
  MUSIC = 'music',
}

export enum ContentSafetyVerdictKind {
  ALLOWED = 'ALLOWED',
  REFUSED = 'REFUSED',
  NO_ANSWER = 'NO_ANSWER',
}

/** What a caller does when the judge gives no answer. */
export enum ContentSafetyNoAnswerPolicy {
  /** Video, voice and music: refuse with "try again shortly"; nothing is charged. */
  REFUSE = 'REFUSE',
  /** Pictures: carry on with the vendor's own filters, with a warning and a metric. */
  CONTINUE = 'CONTINUE',
}

/** The wire codes of the two refusals; chat-service and the frontend translate them. */
export enum ContentSafetyCode {
  NOT_ALLOWED = 'CONTENT_NOT_ALLOWED',
  CHECK_UNAVAILABLE = 'CONTENT_CHECK_UNAVAILABLE',
}

export enum ContentSafetyMetricOutcome {
  ALLOWED = 'allowed',
  REFUSED = 'refused',
  NO_ANSWER_REFUSED = 'no_answer_refused',
  NO_ANSWER_CONTINUED = 'no_answer_continued',
  CACHED = 'cached',
}
