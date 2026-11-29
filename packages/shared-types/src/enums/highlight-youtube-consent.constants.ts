/**
 * The version of the YouTube consent text the user accepts before connecting a channel
 * (`POST /highlights/youtube/oauth/start`). The frontend sends it and live-service refuses any
 * other. Change it together with the consent text in every locale.
 */
export const HIGHLIGHT_YOUTUBE_CONSENT_VERSION = 'highlight-youtube-consent-v1';
