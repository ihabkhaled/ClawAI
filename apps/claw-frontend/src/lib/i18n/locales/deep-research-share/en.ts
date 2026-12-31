import type { DeepResearchShareLocaleTranslation } from '@/types/deep-research-share-i18n.types';

export const deepResearchShareEn: DeepResearchShareLocaleTranslation = {
  button: 'Share',
  title: 'Share a private link',
  description:
    'Anyone who has the link can read the report and its sources, without signing in, and watch it while the research runs.',
  warning:
    'Only share it with people you trust. It shows your question and the questions the research asked. Stopping cannot take back what someone already copied.',
  aiNote:
    'Written by AI from web sources at the request of a ClawAI user. It is not a statement by ClawAI; check it before you act on it.',
  editedNote:
    'Edited by the person who shared it. It began as AI research from web sources, but the text may have been changed or replaced. It is not a statement by ClawAI; check it before you act on it.',
  savePublishes:
    'A link to this report is live: saving an edit publishes it at once to everyone who has the link.',
  expiryLabel: 'The link works for',
  hours2: '2 hours',
  hours3: '3 hours',
  hours12: '12 hours',
  days7: '7 days',
  days30: '30 days',
  never: 'Until I stop it',
  create: 'Create link',
  replace: 'Replace with a new link',
  linkLabel: 'Private link',
  copy: 'Copy link',
  copied: 'Copied',
  open: 'Open link',
  onceNote: 'Copy it now: it is not shown again. A new link stops the old one.',
  active: 'A link is active.',
  activeUntil: 'A link is active until {date}.',
  inactive: 'No link is active.',
  stop: 'Stop sharing',
  error: 'That did not work. Try again.',
  heading: 'Shared research report',
  waiting: 'Waiting',
  working: 'Researching',
  writing: 'Writing the report',
  finished: 'Finished',
  stopped: 'Stopped',
  progress: '{read} pages read, {found} sources found',
  noReport: 'The report is not ready yet. This page updates by itself.',
  sources: 'Sources',
  until: 'This link works until {date}.',
  notFoundTitle: 'This link is not available',
  notFoundDescription:
    'It may have expired or been stopped. Ask the person who sent it for a new one.',
  truncated: 'The report is too long to show in full.',
  loadError: 'The report could not be loaded. It will be tried again.',
  translatedNotice: 'Translated automatically. The original is the reference.',
  signInToTranslate: 'Sign in, then open this link again to read it in another language.',
  translateLimit: 'No more translations today. Try again tomorrow.',
};
