/** The literal held by the one active HighlightPolicyVersion row (emulated partial unique). */
export const HIGHLIGHT_POLICY_ACTIVE_KEY = 'active';
/** The only plan whose price may be zero: the platform pays, and its limits cap it. */
export const HIGHLIGHT_FREE_PLAN_SLUG = 'free';
/** Staff plan slug; the policy must have a row for it. */
export const HIGHLIGHT_ADMIN_PLAN_SLUG = 'admin';
/** The YouTube-link platform: its sources are never uploaded to YouTube. */
export const HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM = 'YOUTUBE';
/**
 * The version of the rights text a user certifies. It is a code constant tied to the text: change
 * both together, in all 13 languages.
 */
export const HIGHLIGHT_RIGHTS_VERSION = 'highlight-rights-v1';
