/** How the loop reaches the ordinary chat research path without importing the service that owns the loop. */
export const RUNTIME_V2_RESEARCH_RUNNER = Symbol('RUNTIME_V2_RESEARCH_RUNNER');

// invariant(wire): not a credential. The shared research path only asks that a caller is named; every call it makes
// to research-service uses the service token and the run owner's id.
export const RUNTIME_V2_RESEARCH_CALLER = 'runtime-v2-run';

// invariant(security): server research feeds read-only runs only. Web text in a run that can change files could steer
// an edit, and the installed agent applies edits without a question in its auto-edit mode.
export const RUNTIME_V2_RESEARCH_WITHHELD_NOTE =
  'The user asked for web research. The platform runs it only for read-only runs, and this run can change files or run commands, so nothing was searched. If a web tool is offered, use it; otherwise say that your answer was not checked on the web.';

/** Added to the run's system prompt when research was asked for and produced nothing. */
export const RUNTIME_V2_NO_WEB_RESULTS_NOTE =
  'The user asked for web research for this request, and it produced no usable web results. Say that plainly, and label anything you answer from your own knowledge as not checked on the web.';
