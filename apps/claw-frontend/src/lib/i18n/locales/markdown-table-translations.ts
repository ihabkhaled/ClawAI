import { Locale } from '@/enums/locale.enum';
import type { MarkdownTableLocaleTranslation } from '@/types/i18n.types';

/**
 * The note under a table that was shortened before rendering. `{shownRows}`, `{totalRows}`,
 * `{shownColumns}` and `{totalColumns}` are counts.
 */
export const MARKDOWN_TABLE_TRANSLATIONS: Record<Locale, MarkdownTableLocaleTranslation> = {
  [Locale.EN]: {
    shortened:
      'This table was shortened to keep the page responsive. Shown: {shownRows} of {totalRows} rows and {shownColumns} of {totalColumns} columns.',
    hidden:
      'Some table content was too large to show here. The download holds all of what was left out.',
    download: 'Download full table (CSV)',
  },
  [Locale.AR]: {
    shortened:
      'اختُصر هذا الجدول لتبقى الصفحة سريعة الاستجابة. المعروض: {shownRows} من {totalRows} صفًا و{shownColumns} من {totalColumns} عمودًا.',
    hidden: 'بعض محتوى الجداول أكبر من أن يُعرض هنا. ملف التنزيل يحتوي على كل ما لم يُعرض.',
    download: 'تنزيل الجدول كاملًا (CSV)',
  },
  [Locale.DE]: {
    shortened:
      'Diese Tabelle wurde gekürzt, damit die Seite flüssig bleibt. Angezeigt: {shownRows} von {totalRows} Zeilen und {shownColumns} von {totalColumns} Spalten.',
    hidden:
      'Einige Tabelleninhalte waren zu groß, um sie hier anzuzeigen. Der Download enthält alles Ausgelassene.',
    download: 'Ganze Tabelle herunterladen (CSV)',
  },
  [Locale.ES]: {
    shortened:
      'Esta tabla se ha acortado para que la página siga siendo fluida. Se muestran {shownRows} de {totalRows} filas y {shownColumns} de {totalColumns} columnas.',
    hidden:
      'Parte del contenido de tablas era demasiado grande para mostrarlo aquí. La descarga incluye todo lo omitido.',
    download: 'Descargar la tabla completa (CSV)',
  },
  [Locale.FA]: {
    shortened:
      'این جدول کوتاه شد تا صفحه روان بماند. نمایش داده‌شده: {shownRows} از {totalRows} ردیف و {shownColumns} از {totalColumns} ستون.',
    hidden:
      'بخشی از محتوای جدول‌ها برای نمایش در اینجا بیش از حد بزرگ بود. فایل دانلودی همهٔ بخش‌های حذف‌شده را دارد.',
    download: 'دانلود کل جدول (CSV)',
  },
  [Locale.FR]: {
    shortened:
      'Ce tableau a été raccourci pour que la page reste fluide. Affichage : {shownRows} lignes sur {totalRows} et {shownColumns} colonnes sur {totalColumns}.',
    hidden:
      'Une partie du contenu en tableau était trop grande pour être affichée ici. Le téléchargement contient tout ce qui a été omis.',
    download: 'Télécharger le tableau complet (CSV)',
  },
  [Locale.HI]: {
    shortened:
      'पेज को तेज़ बनाए रखने के लिए यह तालिका छोटी की गई है। दिखाया गया: {totalRows} में से {shownRows} पंक्तियाँ और {totalColumns} में से {shownColumns} कॉलम।',
    hidden: 'तालिका की कुछ सामग्री यहाँ दिखाने के लिए बहुत बड़ी थी। छोड़ी गई पूरी सामग्री डाउनलोड में मौजूद है।',
    download: 'पूरी तालिका डाउनलोड करें (CSV)',
  },
  [Locale.IT]: {
    shortened:
      'Questa tabella è stata accorciata per mantenere la pagina fluida. Visualizzate {shownRows} righe su {totalRows} e {shownColumns} colonne su {totalColumns}.',
    hidden:
      'Una parte del contenuto in tabella era troppo grande per essere mostrata qui. Il download contiene tutto ciò che è stato omesso.',
    download: 'Scarica la tabella completa (CSV)',
  },
  [Locale.JA]: {
    shortened:
      'ページの動作を軽く保つため、この表は一部のみ表示しています。{totalRows} 行中 {shownRows} 行、{totalColumns} 列中 {shownColumns} 列を表示中です。',
    hidden:
      '表の一部は大きすぎるため、ここに表示できません。省略した内容はすべてダウンロードしたファイルに含まれます。',
    download: '表全体をダウンロード（CSV）',
  },
  [Locale.PT]: {
    shortened:
      'Esta tabela foi encurtada para a página continuar fluida. Exibidas {shownRows} de {totalRows} linhas e {shownColumns} de {totalColumns} colunas.',
    hidden:
      'Parte do conteúdo em tabela era grande demais para ser exibida aqui. O download contém tudo o que ficou de fora.',
    download: 'Baixar a tabela completa (CSV)',
  },
  [Locale.RU]: {
    shortened:
      'Таблица сокращена, чтобы страница не зависала. Показано строк: {shownRows} из {totalRows}, столбцов: {shownColumns} из {totalColumns}.',
    hidden:
      'Часть табличных данных слишком велика, чтобы показать её здесь. В скачанном файле есть всё пропущенное.',
    download: 'Скачать всю таблицу (CSV)',
  },
  [Locale.TH]: {
    shortened:
      'ตารางนี้ถูกย่อเพื่อให้หน้าเว็บตอบสนองได้ลื่นไหล แสดง {shownRows} จาก {totalRows} แถว และ {shownColumns} จาก {totalColumns} คอลัมน์',
    hidden: 'เนื้อหาตารางบางส่วนใหญ่เกินกว่าจะแสดงที่นี่ ไฟล์ดาวน์โหลดมีส่วนที่ไม่ได้แสดงครบทั้งหมด',
    download: 'ดาวน์โหลดตารางทั้งหมด (CSV)',
  },
  [Locale.ZH]: {
    shortened:
      '为保持页面流畅，此表格已缩短。当前显示 {totalRows} 行中的 {shownRows} 行、{totalColumns} 列中的 {shownColumns} 列。',
    hidden: '部分表格内容过大，无法在此显示。下载的文件包含所有未显示的内容。',
    download: '下载完整表格（CSV）',
  },
};
