import type { HighlightLimitsView } from '@claw/shared-types';

import { HIGHLIGHT_USER_NOTE_MAX_CHARS } from '../../contracts/constants/highlight-limits.constants';

export const HIGHLIGHT_NO_LIMITS: Readonly<HighlightLimitsView> = {
  maxSourceSeconds: 0,
  maxClips: 0,
  maxOutputHeight: 0,
  concurrentJobs: 0,
  jobsPerDay: 0,
  jobsPerMonth: 0,
  jobsUsedThisMonth: 0,
  minClipMs: 0,
  maxClipMs: 0,
  defaultClipMinMs: 0,
  defaultClipMaxMs: 0,
  minModels: 0,
  maxModels: 0,
  minVisionModels: 0,
  userNoteMaxChars: HIGHLIGHT_USER_NOTE_MAX_CHARS,
};
