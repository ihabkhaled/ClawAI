// invariant(wire): how often the page asks whether a translation is ready.
export const DEEP_REPORT_TRANSLATION_POLL_MS = 3_000;
// invariant(wire): polling always ends; past this the person presses the language again.
export const DEEP_REPORT_TRANSLATION_MAX_POLLS = 200;
