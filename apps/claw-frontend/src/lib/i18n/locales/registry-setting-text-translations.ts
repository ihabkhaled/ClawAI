import { AUTH_ABUSE_ACCOUNTS_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/auth-abuse-accounts';
import { AUTH_SESSIONS_CREDIT_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/auth-sessions-credit';
import { CHAT_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/chat';
import { PAYMENT_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/payment';
import { ROUTING_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/routing';
import type { RegistrySettingTextDictionary } from '@/types/registry-settings-i18n.types';

/**
 * The per-setting text of the generic admin settings page: a human title and the description of every
 * registered key, in every locale. A new service scope is one more block here and one row in the guard
 * spec (`registry-setting-text-guard.test.ts`); a key without text shows the server's English text.
 */
export const REGISTRY_SETTING_TEXT: RegistrySettingTextDictionary = {
  ...AUTH_SESSIONS_CREDIT_SETTING_TEXT,
  ...AUTH_ABUSE_ACCOUNTS_SETTING_TEXT,
  ...PAYMENT_SETTING_TEXT,
  ...ROUTING_SETTING_TEXT,
  ...CHAT_SETTING_TEXT,
};
