import { HighlightYoutubeAppRequirement, HighlightYoutubeAppState } from '@claw/shared-types';

export const HIGHLIGHT_YOUTUBE_STATE_KEYS: Readonly<Record<HighlightYoutubeAppState, string>> = {
  [HighlightYoutubeAppState.NOT_CONFIGURED]: 'featureAccess.youtubeSetup.notConfigured',
  [HighlightYoutubeAppState.DISABLED]: 'featureAccess.youtubeSetup.configuredOff',
  [HighlightYoutubeAppState.READY]: 'featureAccess.youtubeSetup.ready',
};

export const HIGHLIGHT_YOUTUBE_REQUIREMENT_KEYS: Readonly<
  Record<HighlightYoutubeAppRequirement, string>
> = {
  [HighlightYoutubeAppRequirement.ENCRYPTION_KEY]: 'featureAccess.youtubeSetup.missingEncryption',
  [HighlightYoutubeAppRequirement.CLIENT_ID]: 'featureAccess.youtubeSetup.missingClientId',
  [HighlightYoutubeAppRequirement.CLIENT_SECRET]: 'featureAccess.youtubeSetup.missingSecret',
  [HighlightYoutubeAppRequirement.REDIRECT_URI]: 'featureAccess.youtubeSetup.missingRedirect',
};

/** The setup steps in order. */
export const HIGHLIGHT_YOUTUBE_SETUP_STEP_KEYS: readonly string[] = [
  'featureAccess.youtubeSetup.step1',
  'featureAccess.youtubeSetup.step2',
  'featureAccess.youtubeSetup.step3',
  'featureAccess.youtubeSetup.step4',
  'featureAccess.youtubeSetup.step5',
  'featureAccess.youtubeSetup.step6',
];
