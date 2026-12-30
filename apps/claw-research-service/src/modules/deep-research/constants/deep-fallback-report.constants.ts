/**
 * The two fixed sentences of the source-list report code builds when no written report exists, per UI language.
 * Code writes them; no model does.
 */
export type DeepFallbackReportText = { notice: string; heading: string };

export const DEEP_FALLBACK_REPORT_TEXT: ReadonlyMap<string, DeepFallbackReportText> = new Map([
  [
    'en',
    {
      notice:
        'A written report is not available for this research. These are the sources it collected, with the notes taken from them.',
      heading: 'Sources and notes',
    },
  ],
  [
    'ar',
    {
      notice:
        'لا يتوفر تقرير مكتوب لهذا البحث. هذه هي المصادر التي جُمعت مع الملاحظات المأخوذة منها.',
      heading: 'المصادر والملاحظات',
    },
  ],
  [
    'de',
    {
      notice:
        'Für diese Recherche liegt kein geschriebener Bericht vor. Hier sind die gesammelten Quellen mit den Notizen dazu.',
      heading: 'Quellen und Notizen',
    },
  ],
  [
    'es',
    {
      notice:
        'No hay un informe escrito para esta investigación. Estas son las fuentes recopiladas, con las notas tomadas de ellas.',
      heading: 'Fuentes y notas',
    },
  ],
  [
    'fa',
    {
      notice:
        'گزارش نوشته‌شده‌ای برای این پژوهش موجود نیست. این‌ها منابع گردآوری‌شده همراه با یادداشت‌های آن‌ها هستند.',
      heading: 'منابع و یادداشت‌ها',
    },
  ],
  [
    'fr',
    {
      notice:
        "Aucun rapport rédigé n'est disponible pour cette recherche. Voici les sources recueillies, avec les notes qui en ont été tirées.",
      heading: 'Sources et notes',
    },
  ],
  [
    'hi',
    {
      notice: 'इस शोध की लिखी हुई रिपोर्ट उपलब्ध नहीं है। ये इसके द्वारा जुटाए गए स्रोत और उनसे लिए गए नोट हैं।',
      heading: 'स्रोत और नोट',
    },
  ],
  [
    'it',
    {
      notice:
        'Per questa ricerca non è disponibile un rapporto scritto. Queste sono le fonti raccolte, con le note tratte da esse.',
      heading: 'Fonti e note',
    },
  ],
  [
    'ja',
    {
      notice:
        'この調査の文章レポートはありません。以下は収集した情報源と、そこから取ったメモです。',
      heading: '情報源とメモ',
    },
  ],
  [
    'pt',
    {
      notice:
        'Não há um relatório escrito para esta pesquisa. Estas são as fontes reunidas, com as notas tiradas delas.',
      heading: 'Fontes e notas',
    },
  ],
  [
    'ru',
    {
      notice:
        'Письменного отчёта по этому исследованию нет. Ниже собранные источники и заметки по ним.',
      heading: 'Источники и заметки',
    },
  ],
  [
    'th',
    {
      notice: 'ไม่มีรายงานที่เขียนไว้สำหรับการวิจัยนี้ นี่คือแหล่งข้อมูลที่รวบรวมได้ พร้อมบันทึกจากแหล่งข้อมูลเหล่านั้น',
      heading: 'แหล่งข้อมูลและบันทึก',
    },
  ],
  [
    'zh',
    {
      notice: '本次研究没有撰写好的报告。以下是收集到的来源以及从中摘录的笔记。',
      heading: '来源与笔记',
    },
  ],
]);

export const DEEP_FALLBACK_REPORT_LANGUAGE = 'en';

// invariant(abuse-bound): a note comes from the open web; only this many characters of it reach the report.
export const DEEP_FALLBACK_NOTE_CHARS = 400;
// invariant(abuse-bound): a title comes from the open web; only this many characters of it reach the report.
export const DEEP_FALLBACK_TITLE_CHARS = 200;
