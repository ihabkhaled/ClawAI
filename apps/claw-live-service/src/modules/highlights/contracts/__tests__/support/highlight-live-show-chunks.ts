// Real data: a chunk of a live show (youtube.com/watch?v=4UD21rCcPpU, Creative Commons
// Attribution) where the speaker ran through a full stop and paused in the middle of the next
// sentence, so the full stop was matched to that hesitation.

import type { HighlightSpeechSegment } from '../../types/highlight-speech.types';

export const KEPLER_CHUNK: HighlightSpeechSegment = {
  startMs: 931_500,
  endMs: 960_500,
  text: 'Kepler showed that there are more planets in our galaxy than there are stars. But Kepler looked at only a small fraction of the sky, and many of the planets that are discovered are too far away to study in much further detail. And that brings us to Tess, our newest planet hunter. The Transiting Exoplanet Survey Satellite works like Kepler. And over the next two years, it will scan almost the entire sky. By looking at closer and brighter stars, Tess will',
  // The only pause: a hesitation at "than | there".
  pauses: [{ startMs: 934_060, endMs: 934_620 }],
};
