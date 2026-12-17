import { deepResearchChatEn } from '@/lib/i18n/locales/deep-research-chat/en';
import { deepResearchJobsEn } from '@/lib/i18n/locales/deep-research-jobs/en';

/** The real English copy of this feature: a missing key shows as a raw key and fails the test. */
export function translateDeepChat(key: string, params?: Record<string, unknown>): string {
  const root = key.startsWith('deepResearchJobs.') ? deepResearchJobsEn : deepResearchChatEn;
  const known = key.startsWith('deepResearchChat.') || key.startsWith('deepResearchJobs.');
  const value = key
    .split('.')
    .slice(1)
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], root);
  const text = known && typeof value === 'string' ? value : key;
  return Object.entries(params ?? {}).reduce(
    (out, [name, param]) => out.replace(`{${name}}`, String(param)),
    text,
  );
}

export const deepChatI18nModule = () => ({
  useTranslation: () => ({ locale: 'en', dir: 'ltr', t: translateDeepChat }),
  useLocale: () => ({ locale: 'en' }),
});
