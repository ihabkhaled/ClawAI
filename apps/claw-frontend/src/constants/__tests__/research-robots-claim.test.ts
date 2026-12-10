import { describe, expect, it } from 'vitest';

import { FEATURES_FLAGSHIP_CONTENT_BY_LOCALE } from '@/constants/features-flagship-content.constants';
import { FeatureCapability } from '@/enums/feature-capability.enum';
import { Locale } from '@/enums/locale.enum';

/**
 * robots.txt applies to searching and crawling. A single link the user pastes is opened anyway, under
 * a per-site speed limit (owner decision, 2026-12-11), so the page must never claim "every fetch".
 */
const PASTED_LINK_SENTENCE: Readonly<Record<Locale, string>> = {
  [Locale.EN]: 'A single link you paste yourself is opened for you, with a per-site speed limit.',
  [Locale.AR]: 'أما الرابط المفرد الذي تلصقه بنفسك فيُفتح لك، مع حدّ لسرعة الطلبات إلى كل موقع.',
  [Locale.DE]:
    'Ein einzelner Link, den Sie selbst einfügen, wird für Sie geöffnet, mit einer Geschwindigkeitsbegrenzung pro Website.',
  [Locale.ES]:
    'Un enlace suelto que pegues tú mismo se abre para ti, con un límite de velocidad por sitio.',
  [Locale.FA]:
    'پیوند تکی‌ای که خودتان جای‌گذاری می‌کنید برای شما باز می‌شود، با محدودیت سرعت برای هر وبگاه.',
  [Locale.FR]:
    'Un lien isolé que vous collez vous-même est ouvert pour vous, avec une limite de fréquence par site.',
  [Locale.HI]: 'जो एक लिंक आप खुद पेस्ट करते हैं, वह आपके लिए खोला जाता है, हर साइट के लिए गति-सीमा के साथ।',
  [Locale.IT]:
    'Un singolo link che incolli tu viene aperto per te, con un limite di frequenza per sito.',
  [Locale.JA]: 'ご自身で貼り付けた単独のリンクは、サイトごとの速度制限をかけたうえで開きます。',
  [Locale.PT]:
    'Um único link que você mesmo cola é aberto para você, com um limite de velocidade por site.',
  [Locale.RU]:
    'Одиночную ссылку, которую вы вставили сами, ClawAI откроет для вас — с ограничением частоты запросов к каждому сайту.',
  [Locale.TH]: 'ลิงก์เดี่ยวที่คุณวางเองจะถูกเปิดให้คุณ โดยจำกัดความเร็วการเรียกแต่ละเว็บไซต์',
  [Locale.ZH]: '你自己粘贴的单个链接会为你打开，并对每个网站限速。',
};

describe('the robots.txt claim on the research page', () => {
  it.each(Object.values(Locale))('names the pasted-link exception in %s', (locale) => {
    const content =
      FEATURES_FLAGSHIP_CONTENT_BY_LOCALE[locale].capabilities[FeatureCapability.NARRATED_RESEARCH];
    const answer = content.faq.find((entry) => entry.question.includes('robots.txt'))?.answer;
    const fetching = content.sections
      .find((section) => section.id === 'tiered-and-polite-fetching')
      ?.paragraphs.join(' ');

    expect(answer).toContain(PASTED_LINK_SENTENCE[locale]);
    expect(fetching).toContain(PASTED_LINK_SENTENCE[locale]);
  });
});
