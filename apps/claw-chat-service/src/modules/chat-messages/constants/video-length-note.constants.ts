import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * Said on a project whose scenes could not add up to the asked length, in the 13 UI languages, written by the
 * platform: no model, no tokens.
 */
export const VIDEO_LENGTH_NOTES: Readonly<Record<ConfirmationLocale, string>> = {
  en: 'It is {actual} seconds long, not the {asked} you asked for: its scenes could not be made any closer to that.',
  ar: 'مدته {actual} ثانية وليست {asked} كما طلبت، لأن مشاهده لا يمكن تقريبها أكثر من ذلك.',
  de: 'Es dauert {actual} Sekunden statt der gewünschten {asked}: Die Szenen ließen sich nicht näher daran anpassen.',
  es: 'Dura {actual} segundos y no los {asked} que pediste: las escenas no se pudieron ajustar más.',
  fa: 'مدت آن {actual} ثانیه است، نه {asked} ثانیه‌ای که خواستید: صحنه‌ها را نمی‌شد بیشتر از این تنظیم کرد.',
  fr: 'Elle dure {actual} secondes et non les {asked} demandées : les scènes ne pouvaient pas être ajustées davantage.',
  hi: 'यह आपके माँगे {asked} के बजाय {actual} सेकंड का है: इसके दृश्यों को इससे ज़्यादा करीब नहीं लाया जा सका।',
  it: 'Dura {actual} secondi e non i {asked} richiesti: non è stato possibile avvicinare di più le scene.',
  ja: 'ご指定の{asked}秒ではなく{actual}秒です。シーンをこれ以上近づけることはできませんでした。',
  pt: 'Tem {actual} segundos e não os {asked} que pediu: as cenas não puderam ser ajustadas mais.',
  ru: 'Длина {actual} с вместо запрошенных {asked} с: подогнать сцены точнее не получилось.',
  th: 'วิดีโอยาว {actual} วินาที ไม่ใช่ {asked} วินาทีตามที่ขอ เพราะปรับฉากให้ใกล้กว่านี้ไม่ได้',
  zh: '时长为 {actual} 秒，而不是您要求的 {asked} 秒：各场景无法再调得更接近。',
};
