import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';

export const PLUGIN_CONSENT_BASE_PATH = '/plugins/consent-requests';
export const PLUGIN_CHAT_GRANTS_PATH = '/plugins/chat-grants';

/**
 * The card is looked for while a reply is in flight, so a reload or a dropped stream still finds
 * it. Both numbers cap the polling: it ends with the turn, and never runs past this ceiling.
 */
export const PLUGIN_CONSENT_POLL_MS = 2_000;
export const PLUGIN_CONSENT_POLL_MAX_MS = 180_000;
export const PLUGIN_CONSENT_TICK_MS = 1_000;

/**
 * The card's question by what the tool does: "wants to read from <platform>" opens private data
 * and is asked too, "wants to change something in" and "wants to delete" say more.
 */
export const PLUGIN_CONSENT_TITLE_KEYS: Readonly<Record<PluginRiskLevel, string>> = {
  [PluginRiskLevel.Read]: 'pluginConnect.consent.readTitle',
  [PluginRiskLevel.Write]: 'pluginConnect.consent.changeTitle',
  [PluginRiskLevel.Destructive]: 'pluginConnect.consent.deleteTitle',
};

/** What the card says when the answer could not be saved, by the server's error code. */
export const PLUGIN_CONSENT_ERROR_KEYS: Readonly<Record<string, string>> = {
  SCOPE_NOT_ALLOWED: 'pluginConsent.card.scopeRefused',
};
export const PLUGIN_CONSENT_ERROR_FALLBACK_KEY = 'pluginConsent.card.error';
