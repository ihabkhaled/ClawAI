/** The only words this module draws into a picture, in the 13 app locales. `{count}` is a number. */
export const VISUAL_TRANSLATIONS = {
  ar: {
    illustrative: 'أرقام توضيحية لم يتم التحقق منها',
    skipped: 'صفوف متروكة (بلا رقم صالح): {count}',
  },
  de: {
    illustrative: 'Beispielzahlen, nicht überprüft',
    skipped: 'Übersprungene Zeilen (keine gültige Zahl): {count}',
  },
  en: {
    illustrative: 'Illustrative figures, not verified',
    skipped: 'Rows left out (no valid number): {count}',
  },
  es: {
    illustrative: 'Cifras ilustrativas, sin verificar',
    skipped: 'Filas omitidas (sin número válido): {count}',
  },
  fa: {
    illustrative: 'اعداد نمایشی و تأییدنشده',
    skipped: 'ردیف‌های کنارگذاشته (بدون عدد معتبر): {count}',
  },
  fr: {
    illustrative: 'Chiffres indicatifs, non vérifiés',
    skipped: 'Lignes ignorées (sans nombre valide) : {count}',
  },
  hi: {
    illustrative: 'उदाहरण के आंकड़े, सत्यापित नहीं',
    skipped: 'छोड़ी गई पंक्तियाँ (मान्य संख्या नहीं): {count}',
  },
  it: {
    illustrative: 'Cifre indicative, non verificate',
    skipped: 'Righe escluse (nessun numero valido): {count}',
  },
  ja: { illustrative: '参考値（未検証）', skipped: '除外した行（有効な数値なし）: {count}' },
  pt: {
    illustrative: 'Números ilustrativos, não verificados',
    skipped: 'Linhas ignoradas (sem número válido): {count}',
  },
  ru: {
    illustrative: 'Примерные цифры, не проверены',
    skipped: 'Пропущено строк (нет числа): {count}',
  },
  th: { illustrative: 'ตัวเลขตัวอย่าง ยังไม่ได้ตรวจสอบ', skipped: 'แถวที่ข้าม (ไม่มีตัวเลขที่ใช้ได้): {count}' },
  zh: { illustrative: '示意数据，未经核实', skipped: '已略过的行（无有效数字）：{count}' },
} as const;
