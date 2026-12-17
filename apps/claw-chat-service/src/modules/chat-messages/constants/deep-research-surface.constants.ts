/**
 * Deep research on the other chat surfaces (ADR-307, rule 59). One job per send; Compare, Consensus, Escalation and the
 * labs run their normal flow on that job's sources. Numbers a person may tune are the `chat.deepResearch*` settings.
 */

/** On the user's message of a surface run: which surface and which card carries its job. */
export const DEEP_RESEARCH_SURFACE_METADATA_KEY = 'deepResearchSurface';
/** In the card's `deepResearch` metadata: the plan the run is made from when the sources are ready. */
export const DEEP_RESEARCH_SURFACE_PLAN_KEY = 'surface';

/**
 * The bearer the managers are given for the run of a job's sources. Not a secret and never accepted by any service:
 * the research enricher answers a DEEP_RESEARCH request from the job's own sources before any call is made.
 */
export const DEEP_RESEARCH_SURFACE_EVIDENCE_BEARER = 'deep-research-job-sources';

/**
 * Redis: one run of a job's sources at a time, and a marker that the first run happened (a redelivered event is a no-op).
 * Both live as long as normal chat's report writer's own (the `deepResearchWriterLockTtlMs` and
 * `deepResearchDoneMarkerTtlMs` settings).
 */
export const DEEP_RESEARCH_SURFACE_LOCK_PREFIX = 'chat:deep-research:surface-lock:';
export const DEEP_RESEARCH_SURFACE_DONE_PREFIX = 'chat:deep-research:surface-done:';

/** The word the transcript warning carries when the run is not a job's run (the enricher never searches for it). */
export const DEEP_RESEARCH_SURFACE_NOT_HERE_WARNING = 'research.deepResearchNotHere';
export const DEEP_RESEARCH_SURFACE_NO_SOURCES_WARNING = 'research.deepResearchNoSources';

/** Texts of the card when the surface has taken over (the interface draws the card from the metadata). */
export const DEEP_RESEARCH_SURFACE_CARD_INTRO =
  'Deep research is done. Each model answers from these same sources, below.';
export const DEEP_RESEARCH_SURFACE_CARD_NO_SOURCES =
  'Deep research found no sources for this question, so no model was asked.';
export const DEEP_RESEARCH_SURFACE_CARD_RUN_REFUSED =
  'Deep research is done, but the models could not be asked now. The sources are kept on the Deep research page.';

/** What a surface says when it cannot take a Deep research send (the typed code is the one chat already uses). */
export const DEEP_RESEARCH_SURFACE_NEEDS_TEXT_MESSAGE =
  'Deep research needs a question typed as text. Type it in the message box and send again.';
export const DEEP_RESEARCH_SURFACE_LOCAL_ONLY_MESSAGE =
  'Deep research reads the web and cannot run in a local-only conversation.';
export const DEEP_RESEARCH_SURFACE_NOT_FINISHED_MESSAGE =
  'This Deep research is still running or its sources were removed, so it cannot be run again now.';
