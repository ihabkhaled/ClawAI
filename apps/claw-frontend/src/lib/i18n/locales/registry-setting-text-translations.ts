import { AUTH_ABUSE_ACCOUNTS_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/auth-abuse-accounts';
import { AUTH_SESSIONS_CREDIT_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/auth-sessions-credit';
import { CHAT_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/chat';
import { CHAT_DEEP_RESEARCH_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/chat-deep-research';
import { CHAT_LINK_FILES_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/chat-link-files';
import { DEEP_RESEARCH_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/deep-research';
import { FILE_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/file';
import { FILE_LINKS_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/file-links';
import { PAYMENT_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/payment';
import { RESEARCH_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research';
import { RESEARCH_ADMISSION_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-admission';
import { RESEARCH_CATALOG_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-catalog';
import { RESEARCH_DEEP_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-deep';
import { RESEARCH_DEEP_FREE_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-deep-free';
import { RESEARCH_DEEP_JOB_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-deep-job';
import { RESEARCH_DEEP_NOTES_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-deep-notes';
import { RESEARCH_DEEP_PLANNER_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-deep-planner';
import { RESEARCH_HEADLESS_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-headless';
import { RESEARCH_VENDOR_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-vendor';
import { RESEARCH_WORKER_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/research-worker';
import { ROUTING_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/routing';
import { THREAD_GENERATION_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/thread-generation';
import { THREADS_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/threads';
import type { RegistrySettingTextDictionary } from '@/types/registry-settings-i18n.types';

/**
 * The per-setting text of the generic admin settings page: a human title and the description of every
 * registered key, in every locale. A new service scope is one more block here and one row in the guard
 * spec (`registry-setting-text-guard.test.ts`); a key without text shows the server's English text.
 */
export const REGISTRY_SETTING_TEXT: RegistrySettingTextDictionary = {
  ...AUTH_SESSIONS_CREDIT_SETTING_TEXT,
  ...AUTH_ABUSE_ACCOUNTS_SETTING_TEXT,
  ...DEEP_RESEARCH_SETTING_TEXT,
  ...PAYMENT_SETTING_TEXT,
  ...ROUTING_SETTING_TEXT,
  ...CHAT_SETTING_TEXT,
  ...CHAT_DEEP_RESEARCH_SETTING_TEXT,
  ...CHAT_LINK_FILES_SETTING_TEXT,
  ...THREADS_SETTING_TEXT,
  ...THREAD_GENERATION_SETTING_TEXT,
  ...FILE_SETTING_TEXT,
  ...FILE_LINKS_SETTING_TEXT,
  ...RESEARCH_SETTING_TEXT,
  ...RESEARCH_WORKER_SETTING_TEXT,
  ...RESEARCH_DEEP_SETTING_TEXT,
  ...RESEARCH_DEEP_JOB_SETTING_TEXT,
  ...RESEARCH_DEEP_FREE_SETTING_TEXT,
  ...RESEARCH_VENDOR_SETTING_TEXT,
  ...RESEARCH_ADMISSION_SETTING_TEXT,
  ...RESEARCH_DEEP_PLANNER_SETTING_TEXT,
  ...RESEARCH_DEEP_NOTES_SETTING_TEXT,
  ...RESEARCH_CATALOG_SETTING_TEXT,
  ...RESEARCH_HEADLESS_SETTING_TEXT,
};
