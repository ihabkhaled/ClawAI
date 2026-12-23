import { Locale } from '@/enums/locale.enum';
import type { PluralForms, RawPluralForms } from '@/types/plugin-qa-fixes-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

/**
 * The line under a usage window that says tokens were given back because a file could not be made through
 * our own fault (ADR-319, 2026-12-23): "1,078 tokens given back: a file could not be made because of a
 * fault of ours." `{count}` is the number already written in the language's own digits. Each language
 * writes the plural forms it distinguishes (Arabic six, Russian four, Japanese one); the rest repeat
 * its general `other` form. One file imported by every locale, so a missing locale is a type error.
 */
const RAW_TRANSLATIONS: Record<Locale, RawPluralForms> = {
  [Locale.EN]: {
    one: '{count} token given back: a file could not be made because of a fault of ours.',
    other: '{count} tokens given back: a file could not be made because of a fault of ours.',
  },
  [Locale.AR]: {
    zero: 'أُعيد إليك {count} رمز: تعذّر إنشاء ملف بسبب خطأ من جانبنا.',
    one: 'أُعيد إليك رمز واحد ({count}): تعذّر إنشاء ملف بسبب خطأ من جانبنا.',
    two: 'أُعيد إليك رمزان ({count}): تعذّر إنشاء ملف بسبب خطأ من جانبنا.',
    few: 'أُعيد إليك {count} رموز: تعذّر إنشاء ملف بسبب خطأ من جانبنا.',
    many: 'أُعيد إليك {count} رمزًا: تعذّر إنشاء ملف بسبب خطأ من جانبنا.',
    other: 'أُعيد إليك {count} رمز: تعذّر إنشاء ملف بسبب خطأ من جانبنا.',
  },
  [Locale.DE]: {
    one: '{count} Token zurückerstattet: Eine Datei konnte wegen eines Fehlers auf unserer Seite nicht erstellt werden.',
    other:
      '{count} Tokens zurückerstattet: Eine Datei konnte wegen eines Fehlers auf unserer Seite nicht erstellt werden.',
  },
  [Locale.ES]: {
    one: '{count} token devuelto: no se pudo crear un archivo por un fallo nuestro.',
    many: '{count} de tokens devueltos: no se pudo crear un archivo por un fallo nuestro.',
    other: '{count} tokens devueltos: no se pudo crear un archivo por un fallo nuestro.',
  },
  [Locale.FA]: {
    one: '{count} توکن بازگردانده شد: ساخت یک فایل به‌دلیل خطای ما انجام نشد.',
    other: '{count} توکن بازگردانده شد: ساخت یک فایل به‌دلیل خطای ما انجام نشد.',
  },
  [Locale.FR]: {
    one: '{count} jeton rendu\u00a0: un fichier n’a pas pu être créé à cause d’une erreur de notre part.',
    many: '{count} de jetons rendus\u00a0: un fichier n’a pas pu être créé à cause d’une erreur de notre part.',
    other:
      '{count} jetons rendus\u00a0: un fichier n’a pas pu être créé à cause d’une erreur de notre part.',
  },
  [Locale.HI]: {
    one: '{count} टोकन वापस किया गया: हमारी ओर की गलती के कारण एक फ़ाइल नहीं बन सकी।',
    other: '{count} टोकन वापस किए गए: हमारी ओर की गलती के कारण एक फ़ाइल नहीं बन सकी।',
  },
  [Locale.IT]: {
    one: '{count} token restituito: non è stato possibile creare un file per un nostro errore.',
    many: '{count} di token restituiti: non è stato possibile creare un file per un nostro errore.',
    other: '{count} token restituiti: non è stato possibile creare un file per un nostro errore.',
  },
  [Locale.JA]: {
    other:
      '{count} トークンを返却しました: 当社側の不具合によりファイルを作成できなかったためです。',
  },
  [Locale.PT]: {
    one: '{count} token devolvido: não foi possível criar um arquivo por uma falha nossa.',
    many: '{count} de tokens devolvidos: não foi possível criar um arquivo por uma falha nossa.',
    other: '{count} tokens devolvidos: não foi possível criar um arquivo por uma falha nossa.',
  },
  [Locale.RU]: {
    one: '{count} токен возвращён: файл не удалось создать по нашей вине.',
    few: '{count} токена возвращены: файл не удалось создать по нашей вине.',
    many: '{count} токенов возвращены: файл не удалось создать по нашей вине.',
    other: '{count} токена возвращено: файл не удалось создать по нашей вине.',
  },
  [Locale.TH]: {
    other: 'คืนโทเค็นให้ {count} รายการแล้ว: สร้างไฟล์ไม่สำเร็จเพราะความผิดพลาดของเรา',
  },
  [Locale.ZH]: {
    other: '已退还 {count} 个 token：由于我们这边的故障，文件未能生成。',
  },
};

export const USAGE_REFUND_TRANSLATIONS: Record<Locale, PluralForms> = Object.fromEntries(
  Object.entries(RAW_TRANSLATIONS).map(([locale, forms]) => [locale, fillPluralForms(forms)]),
) as Record<Locale, PluralForms>;
