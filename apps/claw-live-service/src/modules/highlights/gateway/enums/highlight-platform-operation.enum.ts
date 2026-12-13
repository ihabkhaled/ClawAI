/**
 * The platform-paid model calls the highlight worker may ask for. Each names one fixed system
 * prompt, stage, chain, reply shape and output ceiling: the worker sends none of them.
 */
export enum HighlightPlatformOperation {
  OBSERVE = 'OBSERVE',
  RESEARCH_IDENTIFY = 'RESEARCH_IDENTIFY',
  RESEARCH_BRIEF = 'RESEARCH_BRIEF',
  CAPTION_TRANSLATION = 'CAPTION_TRANSLATION',
  /** One clip's caption correction (`hlk:<clip>:<attempt>:<offset>`), charged at its real cost (ADR-303). */
  CAPTION_CORRECTION = 'CAPTION_CORRECTION',
  /** One clip's fact sheet in COPY (`hlp:<job>:research:<rank>`), after its own web search. */
  COPY_CLIP_RESEARCH = 'COPY_CLIP_RESEARCH',
}
