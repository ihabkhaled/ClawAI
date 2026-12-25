import { MediaNotMadeReason } from '../enums/media-not-made-reason.enum';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * Said when the platform itself made (or could not make) the media of a turn, because the answering model gets no
 * media tools. In the 13 UI languages, written by the platform: no model, no tokens.
 */
export const MEDIA_NOT_MADE_NOTES: Readonly<
  Record<MediaNotMadeReason, Readonly<Record<ConfirmationLocale, string>>>
> = {
  [MediaNotMadeReason.ALREADY]: {
    en: 'This was already started for this message, so it was not made or charged again.',
    ar: 'بدأ إنشاء هذا بالفعل لهذه الرسالة، فلم يُنشأ ولم تُحتسب تكلفته مرة أخرى.',
    de: 'Dies wurde für diese Nachricht bereits gestartet und daher nicht erneut erstellt oder berechnet.',
    es: 'Esto ya se había iniciado para este mensaje, así que no se creó ni se cobró de nuevo.',
    fa: 'ساخت این برای همین پیام قبلاً آغاز شده بود، پس دوباره ساخته نشد و هزینه‌ای هم کم نشد.',
    fr: 'Ceci avait déjà été lancé pour ce message : il n’a été ni recréé ni facturé à nouveau.',
    hi: 'यह इस संदेश के लिए पहले ही शुरू हो चुका था, इसलिए इसे दोबारा न बनाया गया और न शुल्क लिया गया।',
    it: 'Era già stato avviato per questo messaggio, quindi non è stato ricreato né addebitato di nuovo.',
    ja: 'このメッセージではすでに開始されていたため、再作成も再請求もしていません。',
    pt: 'Isto já tinha sido iniciado para esta mensagem, por isso não foi criado nem cobrado novamente.',
    ru: 'Для этого сообщения это уже было запущено, поэтому повторно не создавалось и не оплачивалось.',
    th: 'ข้อความนี้เริ่มสร้างไปแล้ว จึงไม่ได้สร้างหรือคิดค่าใช้จ่ายซ้ำ',
    zh: '此消息已开始生成过，因此没有重复生成，也没有重复扣费。',
  },
  [MediaNotMadeReason.FAILED]: {
    en: 'I could not make it. Please try again.',
    ar: 'تعذّر عليّ إنشاؤه. حاول مرة أخرى.',
    de: 'Ich konnte es nicht erstellen. Bitte versuche es erneut.',
    es: 'No pude crearlo. Inténtalo de nuevo.',
    fa: 'نتوانستم آن را بسازم. دوباره تلاش کنید.',
    fr: 'Je n’ai pas pu le créer. Veuillez réessayer.',
    hi: 'मैं इसे बना नहीं सका। कृपया फिर कोशिश करें।',
    it: 'Non sono riuscito a crearlo. Riprova.',
    ja: '作成できませんでした。もう一度お試しください。',
    pt: 'Não consegui criar. Tente novamente.',
    ru: 'Не удалось это создать. Попробуйте ещё раз.',
    th: 'ฉันสร้างไม่สำเร็จ โปรดลองอีกครั้ง',
    zh: '未能生成。请重试。',
  },
  [MediaNotMadeReason.CREDIT]: {
    en: 'Making this needs credit. Add credit and ask again.',
    ar: 'إنشاء هذا يحتاج إلى رصيد. أضف رصيدًا ثم اطلب مرة أخرى.',
    de: 'Dafür wird Guthaben benötigt. Lade Guthaben auf und frage erneut.',
    es: 'Para crearlo hace falta crédito. Añade crédito y vuelve a pedirlo.',
    fa: 'ساخت این به اعتبار نیاز دارد. اعتبار اضافه کنید و دوباره بخواهید.',
    fr: 'Il faut du crédit pour le créer. Ajoutez du crédit puis redemandez.',
    hi: 'इसे बनाने के लिए क्रेडिट चाहिए। क्रेडिट जोड़ें और फिर से पूछें।',
    it: 'Per crearlo serve credito. Aggiungi credito e richiedilo di nuovo.',
    ja: '作成にはクレジットが必要です。クレジットを追加して、もう一度ご依頼ください。',
    pt: 'Para criar é preciso crédito. Adicione crédito e peça novamente.',
    ru: 'Для этого нужны кредиты. Пополните баланс и попросите снова.',
    th: 'การสร้างนี้ต้องใช้เครดิต โปรดเติมเครดิตแล้วลองขออีกครั้ง',
    zh: '生成此内容需要余额。请充值后再试。',
  },
  [MediaNotMadeReason.LIMIT]: {
    en: 'This month’s usage limit of your plan is reached, so it was not made.',
    ar: 'تم بلوغ حد الاستخدام الشهري لخطتك، لذلك لم يتم إنشاؤه.',
    de: 'Das monatliche Nutzungslimit deines Plans ist erreicht, deshalb wurde nichts erstellt.',
    es: 'Has alcanzado el límite de uso mensual de tu plan, así que no se creó.',
    fa: 'به سقف استفادهٔ ماهانهٔ طرح خود رسیده‌اید، بنابراین ساخته نشد.',
    fr: 'La limite d’utilisation mensuelle de votre forfait est atteinte : rien n’a été créé.',
    hi: 'आपके प्लान की इस महीने की उपयोग सीमा पूरी हो गई है, इसलिए इसे नहीं बनाया गया।',
    it: 'Hai raggiunto il limite di utilizzo mensile del tuo piano, quindi non è stato creato.',
    ja: 'ご利用プランの今月の使用上限に達したため、作成されませんでした。',
    pt: 'O limite de uso mensal do seu plano foi atingido, por isso não foi criado.',
    ru: 'Достигнут месячный лимит использования по вашему тарифу, поэтому ничего не создано.',
    th: 'คุณใช้ครบขีดจำกัดรายเดือนของแพ็กเกจแล้ว จึงไม่ได้สร้างให้',
    zh: '您套餐的本月用量已达上限，因此未生成。',
  },
};

/** A media maker's refusal code, as told when no model writes the answer; anything else is `FAILED`. */
export const MEDIA_NOT_MADE_REASON_BY_CODE: ReadonlyMap<string, MediaNotMadeReason> = new Map([
  ['ALREADY_STARTED', MediaNotMadeReason.ALREADY],
  ['PAYMENT', MediaNotMadeReason.CREDIT],
  ['PLAN_LIMIT', MediaNotMadeReason.LIMIT],
]);
