import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * The reply when the day's allowance of file work WITHOUT a model is used (convert, pack, unpack,
 * resize): the plan counts these apart from the files a model writes, so the text must not name
 * "AI-written files". The chat shows a translated card from `fileLimit`; this is what other clients
 * and later turns read. Placeholders: {used} {limit}.
 */
export const FILE_TASK_LIMIT_REPLIES: Readonly<Record<ConfirmationLocale, string>> = {
  en: "You've used today's file tasks on your plan ({used} of {limit}). It resets tomorrow; a higher plan raises the limit.",
  ar: 'استهلكت مهام الملفات المتاحة اليوم في باقتك ({used} من {limit}). يُعاد ضبط الحد غدًا، والباقة الأعلى ترفعه.',
  de: 'Die heutigen Dateiaufgaben deines Tarifs sind aufgebraucht ({used} von {limit}). Das Limit wird morgen zurückgesetzt; ein höherer Tarif erhöht es.',
  es: 'Ya usaste las tareas de archivos de hoy de tu plan ({used} de {limit}). Se restablece mañana; un plan superior sube el límite.',
  fa: 'سهم امروز کارهای فایل در طرح شما تمام شده است ({used} از {limit}). فردا دوباره تنظیم می‌شود؛ طرح بالاتر سقف را بیشتر می‌کند.',
  fr: 'Vous avez utilisé les tâches sur fichiers du jour de votre forfait ({used} sur {limit}). La limite se réinitialise demain ; un forfait supérieur la relève.',
  hi: 'आपके प्लान के आज के फ़ाइल काम पूरे हो चुके हैं ({limit} में से {used})। सीमा कल फिर से शुरू होगी; ऊँचा प्लान सीमा बढ़ाता है।',
  it: 'Hai usato le attività sui file di oggi del tuo piano ({used} su {limit}). Il limite si azzera domani; un piano superiore lo alza.',
  ja: 'プランの本日のファイル作業を使い切りました（{used}/{limit}）。上限は明日リセットされます。上位プランでは上限が上がります。',
  pt: 'Você usou as tarefas de arquivos de hoje do seu plano ({used} de {limit}). O limite é renovado amanhã; um plano superior o aumenta.',
  ru: 'Файловые задачи вашего тарифа на сегодня закончились ({used} из {limit}). Лимит обновится завтра; более высокий тариф его повышает.',
  th: 'คุณใช้งานไฟล์ของวันนี้ในแพ็กเกจครบแล้ว ({used} จาก {limit}) ขีดจำกัดจะรีเซ็ตพรุ่งนี้ และแพ็กเกจที่สูงขึ้นจะเพิ่มขีดจำกัดให้',
  zh: '你的套餐今天的文件任务已用完（{used}/{limit}）。限额明天重置；更高的套餐可提高限额。',
};
