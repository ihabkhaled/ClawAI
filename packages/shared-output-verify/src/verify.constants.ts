/**
 * The writer's system prompt asks for this first line when it will not or cannot write the file:
 * `CANNOT: <reason_code>`. A marker works in every language; refusal phrase lists do not.
 */
export const WRITER_CANNOT_MARKER = 'CANNOT:';

/** "template" or "blank form" in the request: placeholders are then what was asked for. */
export const TEMPLATE_REQUEST_WORDS: readonly string[] = [
  'template',
  'placeholder',
  'lorem',
  'blank form',
  'fill in',
  'plantilla',
  'modèle',
  'gabarit',
  'vorlage',
  'modello',
  'modelo',
  'sjabloon',
  'szablon',
  'şablon',
  'шаблон',
  'قالب',
  'نموذج',
  'تمبلت',
  'الگو',
  'סבלונה',
  'תבנית',
  'टेम्पलेट',
  'ٹیمپلیٹ',
  'แม่แบบ',
  '模板',
  '範本',
  'テンプレート',
  '雛形',
  '템플릿',
  '양식',
  'mẫu',
  'templat',
];

export const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /\[(?:insert|enter|add|your|todo|placeholder)\b[^\]\n]{0,60}\]/iu,
  /\{\{\s{0,4}[\p{L}\p{N}_. -]{1,60}\}\}/u,
  /\blorem ipsum\b/iu,
  /<(?:insert|your)\b[^<>\n]{0,60}>/iu,
];
