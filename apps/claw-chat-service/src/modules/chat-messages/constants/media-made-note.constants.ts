import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * Said when a picture or a sound was made and the model wrote nothing after it (an empty reply would drop the
 * card), in the 13 UI languages, written by the platform: no model, no tokens.
 */
export const MEDIA_MADE_NOTES: Readonly<Record<ConfirmationLocale, string>> = {
  en: 'Your media is below.',
  ar: 'ستجد الوسائط التي طلبتها أدناه.',
  de: 'Deine Medien findest du unten.',
  es: 'Aquí abajo tienes tu contenido.',
  fa: 'رسانهٔ شما در پایین است.',
  fr: 'Votre média se trouve ci-dessous.',
  hi: 'आपका मीडिया नीचे है।',
  it: 'Il tuo contenuto è qui sotto.',
  ja: '作成したメディアは下にあります。',
  pt: 'A sua mídia está abaixo.',
  ru: 'Ваши материалы ниже.',
  th: 'สื่อของคุณอยู่ด้านล่าง',
  zh: '您的媒体内容在下方。',
};
