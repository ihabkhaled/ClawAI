import { HighlightYoutubeAppRequirement, HighlightYoutubeAppState } from '@claw/shared-types';

/** The TikTok app's state on the admin page. The states are shared with the Google app. */
export const HIGHLIGHT_TIKTOK_STATE_KEYS: Readonly<Record<HighlightYoutubeAppState, string>> = {
  [HighlightYoutubeAppState.NOT_CONFIGURED]: 'highlights.admin.tiktokNotConfigured',
  [HighlightYoutubeAppState.DISABLED]: 'featureAccess.youtubeSetup.configuredOff',
  [HighlightYoutubeAppState.READY]: 'featureAccess.youtubeSetup.ready',
};

/** `CLIENT_ID` is TikTok's client key here. */
export const HIGHLIGHT_TIKTOK_REQUIREMENT_KEYS: Readonly<
  Record<HighlightYoutubeAppRequirement, string>
> = {
  [HighlightYoutubeAppRequirement.ENCRYPTION_KEY]: 'featureAccess.youtubeSetup.missingEncryption',
  [HighlightYoutubeAppRequirement.CLIENT_ID]: 'highlights.admin.tiktokMissingKey',
  [HighlightYoutubeAppRequirement.CLIENT_SECRET]: 'featureAccess.youtubeSetup.missingSecret',
  [HighlightYoutubeAppRequirement.REDIRECT_URI]: 'highlights.admin.tiktokMissingRedirect',
};

/** The setup steps at TikTok, in order (runbook-tiktok-publish-setup). */
export const HIGHLIGHT_TIKTOK_SETUP_STEP_KEYS: readonly string[] = [
  'highlights.admin.tiktokStep1',
  'highlights.admin.tiktokStep2',
  'highlights.admin.tiktokStep3',
  'highlights.admin.tiktokStep4',
  'highlights.admin.tiktokStep5',
  'highlights.admin.tiktokStep6',
];
