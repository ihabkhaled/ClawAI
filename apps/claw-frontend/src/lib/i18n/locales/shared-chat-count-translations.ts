import { Locale } from '@/enums/locale.enum';
import type { PluralForms, RawPluralForms } from '@/types/plugin-qa-fixes-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

/** "N messages" in the header of a shared chat page; `{count}` is the number of messages. */
const RAW_TRANSLATIONS: Record<Locale, RawPluralForms> = {
  [Locale.EN]: { one: '{count} message', other: '{count} messages' },
  [Locale.AR]: {
    zero: 'لا رسائل',
    one: 'رسالة واحدة',
    two: 'رسالتان',
    few: '{count} رسائل',
    many: '{count} رسالة',
    other: '{count} رسالة',
  },
  [Locale.DE]: { one: '{count} Nachricht', other: '{count} Nachrichten' },
  [Locale.ES]: { one: '{count} mensaje', other: '{count} mensajes' },
  [Locale.FA]: { other: '{count} پیام' },
  [Locale.FR]: { one: '{count} message', other: '{count} messages' },
  [Locale.HI]: { other: '{count} संदेश' },
  [Locale.IT]: { one: '{count} messaggio', other: '{count} messaggi' },
  [Locale.JA]: { other: '{count}件のメッセージ' },
  [Locale.PT]: { one: '{count} mensagem', other: '{count} mensagens' },
  [Locale.RU]: {
    one: '{count} сообщение',
    few: '{count} сообщения',
    many: '{count} сообщений',
    other: '{count} сообщения',
  },
  [Locale.TH]: { other: '{count} ข้อความ' },
  [Locale.ZH]: { other: '{count} 条消息' },
};

export const SHARED_CHAT_COUNT_TRANSLATIONS = Object.fromEntries(
  Object.entries(RAW_TRANSLATIONS).map(([locale, raw]) => [locale, fillPluralForms(raw)]),
) as Record<Locale, PluralForms>;
