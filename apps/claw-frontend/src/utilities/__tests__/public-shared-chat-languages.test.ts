import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { MessageRole } from '@/enums/message-role.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import type { PublicChatShare } from '@/types/chat-share.types';

import { buildSharedChatViewModel } from '../public-shared-chat.utility';

const COUNTS = [1, 2, 5, 11, 21];

/** The exact line per language for 1, 2, 5, 11 and 21 messages. */
const EXPECTED: Record<Locale, readonly string[]> = {
  [Locale.EN]: ['1 message', '2 messages', '5 messages', '11 messages', '21 messages'],
  [Locale.AR]: ['رسالة واحدة', 'رسالتان', '5 رسائل', '11 رسالة', '21 رسالة'],
  [Locale.DE]: [
    '1 Nachricht',
    '2 Nachrichten',
    '5 Nachrichten',
    '11 Nachrichten',
    '21 Nachrichten',
  ],
  [Locale.ES]: ['1 mensaje', '2 mensajes', '5 mensajes', '11 mensajes', '21 mensajes'],
  [Locale.FA]: ['1 پیام', '2 پیام', '5 پیام', '11 پیام', '21 پیام'],
  [Locale.FR]: ['1 message', '2 messages', '5 messages', '11 messages', '21 messages'],
  [Locale.HI]: ['1 संदेश', '2 संदेश', '5 संदेश', '11 संदेश', '21 संदेश'],
  [Locale.IT]: ['1 messaggio', '2 messaggi', '5 messaggi', '11 messaggi', '21 messaggi'],
  [Locale.JA]: [
    '1件のメッセージ',
    '2件のメッセージ',
    '5件のメッセージ',
    '11件のメッセージ',
    '21件のメッセージ',
  ],
  [Locale.PT]: ['1 mensagem', '2 mensagens', '5 mensagens', '11 mensagens', '21 mensagens'],
  [Locale.RU]: ['1 сообщение', '2 сообщения', '5 сообщений', '11 сообщений', '21 сообщение'],
  [Locale.TH]: ['1 ข้อความ', '2 ข้อความ', '5 ข้อความ', '11 ข้อความ', '21 ข้อความ'],
  [Locale.ZH]: ['1 条消息', '2 条消息', '5 条消息', '11 条消息', '21 条消息'],
};

function view(locale: Locale, messageCount: number): ReturnType<typeof buildSharedChatViewModel> {
  const share = {
    publicShareId: 'abc',
    title: 'T',
    description: null,
    contentLocale: locale,
    publishedAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
    messageCount,
    messages: [
      {
        id: 'm',
        role: MessageRole.USER,
        content: 'x',
        createdAt: '2026-12-30T10:00:00.000Z',
        assets: [],
        providerLabel: null,
        modelLabel: null,
      },
    ],
  } as unknown as PublicChatShare;
  const dictionary = getDictionary(locale);
  return buildSharedChatViewModel(share, 'https://claw.example', (key, params) =>
    resolveTranslation(dictionary, key, params),
  );
}

describe('the shared chat page in every language', () => {
  it.each(Object.values(Locale))('[%s] counts messages in the right plural form', (locale) => {
    const lines = COUNTS.map((count) => view(locale, count).headerProps.messageCountLabel);
    expect(lines).toEqual(EXPECTED[locale]);
  });

  it.each(Object.values(Locale))(
    '[%s] keeps a date left to right inside its sentence',
    (locale) => {
      const { publishedLabel, updatedLabel } = view(locale, 1).headerProps;
      expect(publishedLabel).toContain('\u20662026-12-30\u2069');
      expect(updatedLabel).toContain('\u20662026-12-31\u2069');
    },
  );
});
