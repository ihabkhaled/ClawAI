/**
 * The platform-paid steps of the 2026-12-13 quality wave that are charged to the user at their real
 * reported cost (owner decision 2026-12-13, ADR-303). Each has a line in the estimate; the picks and the
 * plan fees keep their own paths. Every other platform call (RESEARCH, caption translation, the
 * whole-video speech) stays the platform's cost, as before.
 */
export enum HighlightPlatformChargeCategory {
  /** The per-clip research text call in COPY (`hlp:<job>:research:<rank>`). */
  CLIP_RESEARCH = 'CLIP_RESEARCH',
  /** The caption correction text call in RENDER (`hlk:<clip>:<attempt>:<offset>`). */
  CAPTION_CORRECTION = 'CAPTION_CORRECTION',
  /** One speech call that hears a clip again (`hl:<job>:clip:<clip>:<piece>`). */
  CLIP_REHEAR = 'CLIP_REHEAR',
  /** An OBSERVE request: only the share the doubled sweep added is charged. */
  SWEEP = 'SWEEP',
}
