import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * Said after a file try that failed through our fault, and only once auth-service has recorded the refund of what it
 * cost (ADR-319). It claims nothing else: no file was made, and what the try was charged has been given back.
 */
export const FILE_TRY_REFUNDED_TEXT: Record<ConfirmationLocale, string> = {
  en: 'Nothing was charged for this try: what it cost has been given back to you.',
  ar: 'لم يُحتسب عليك أي رسوم لهذه المحاولة: أُعيد إليك ما كلّفته.',
  de: 'Für diesen Versuch wurde nichts berechnet: Was er gekostet hat, wurde Ihnen zurückgegeben.',
  es: 'No se te cobró nada por este intento: lo que costó se te ha devuelto.',
  fa: 'برای این تلاش چیزی از شما کسر نشد: هزینهٔ آن به شما بازگردانده شد.',
  fr: 'Rien n’a été facturé pour cet essai : ce qu’il a coûté vous a été rendu.',
  hi: 'इस कोशिश के लिए आपसे कुछ भी नहीं लिया गया: इसकी लागत आपको लौटा दी गई है।',
  it: 'Per questo tentativo non è stato addebitato nulla: quanto è costato ti è stato restituito.',
  ja: 'この試行では何も請求されていません。かかった分はお返ししました。',
  pt: 'Nada foi cobrado por esta tentativa: o que ela custou foi devolvido a você.',
  ru: 'За эту попытку ничего не списано: потраченное возвращено вам.',
  th: 'ไม่มีการเรียกเก็บเงินสำหรับการลองครั้งนี้ ค่าใช้จ่ายที่เกิดขึ้นได้คืนให้คุณแล้ว',
  zh: '这次尝试没有收费：已产生的费用已退还给您。',
};

// invariant(wire): the longest tag of a charged call; with the head, a message id and a counter it keeps a charge id
// under the 128 characters auth-service accepts (the credit hold's request id is the narrower limit)
export const FILE_TRY_CHARGE_TAG_MAX_LENGTH = 72;
