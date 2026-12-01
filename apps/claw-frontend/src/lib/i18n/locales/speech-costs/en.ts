import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsEn: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Speech costs' },
  title: 'Speech-to-text costs',
  description:
    'What the platform paid for speech-to-text that no user was charged. Live Intelligence and Highlight Studio audio is counted on their own admin pages, unless the reply never reached them.',
  periodLabel: 'Period',
  periodDays: 'Last {days} days',
  periodNote: 'Days are counted in UTC.',
  loading: 'Loading costs…',
  error: 'The costs could not be loaded.',
  empty: 'No platform speech-to-text costs in this period.',
  help: 'Cut off, blocked, reply never received and other failed add up to all calls. An estimated call never answered: its cost is the most it could have been, and it is also counted in one of those columns.',
  totals: {
    cost: 'Platform cost',
    calls: 'Calls',
    failed: 'Other failed',
    cutOff: 'Cut off',
    blocked: 'Blocked',
    undelivered: 'Reply never received',
    estimated: 'Estimated',
    estimatedCost: '{cost} of the total is estimated',
    unknownCalls: 'Calls with no known cost: {count}',
  },
  tables: {
    byDay: 'By day',
    bySource: 'By source',
    byProvider: 'By provider',
    byModel: 'By model',
    day: 'Day',
    source: 'Source',
    provider: 'Provider',
    model: 'Provider and model',
  },
  sources: {
    TRANSCRIPTION: 'Uploads and video audio',
    TRANSCRIPTION_READ: 'Media reads',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Research recordings',
  },
};
