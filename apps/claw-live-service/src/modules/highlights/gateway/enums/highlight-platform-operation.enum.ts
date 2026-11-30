/**
 * The platform-paid model calls the highlight worker may ask for. Each names one fixed system
 * prompt, stage, chain, reply shape and output ceiling: the worker sends none of them.
 */
export enum HighlightPlatformOperation {
  OBSERVE = 'OBSERVE',
  RESEARCH_IDENTIFY = 'RESEARCH_IDENTIFY',
  RESEARCH_BRIEF = 'RESEARCH_BRIEF',
  CAPTION_TRANSLATION = 'CAPTION_TRANSLATION',
}
