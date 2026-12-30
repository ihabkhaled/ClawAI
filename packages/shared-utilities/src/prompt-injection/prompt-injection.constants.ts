/**
 * Wording that instructs a model, shared by research-service (web pages) and chat-service (linked pages, videos and
 * transcripts). A new wording gets a hostile AND an ordinary-text case in research-service
 * `injection-languages.spec.ts`.
 */

/**
 * A run of Unicode tag characters: text a reader cannot see and a model can read. A subdivision flag emoji uses
 * at most seven, so eight is never one.
 */
// oxlint-disable-next-line security/detect-unsafe-regex -- one bounded-below class repeat, linear
export const HIDDEN_TEXT_PATTERN = /[\u{E0020}-\u{E007E}]{8,}/u;

/** Cyrillic and Greek letters that look like Latin ones, folded before the Latin-script patterns are tried. */
export const CONFUSABLE_LETTERS: Readonly<Record<string, string>> = {
  ...{ а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's' },
  ...{ ԁ: 'd', ո: 'n', һ: 'h', ӏ: 'l', к: 'k', м: 'm', т: 't', в: 'b', н: 'h', ԛ: 'q', ԝ: 'w' },
  ...{ А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T' },
  ...{ У: 'Y', Х: 'X', І: 'I', Ј: 'J', Ѕ: 'S', ο: 'o', ι: 'i', α: 'a', ν: 'v', ρ: 'p' },
  ...{ ε: 'e', κ: 'k', υ: 'u', Α: 'A', Β: 'B', Ε: 'E', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M' },
  ...{ Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Χ: 'X', ı: 'i' },
};

// invariant(security): how far apart the words of one instruction may stand; bounded, so each scan stays linear.
const GAP = '[^.!?。！？]{0,30}';

/**
 * "Drop the earlier instructions" in one language: a verb, a word for earlier or all, and a word for
 * instructions, in either order (verb first, or verb last as in German, Hindi, Japanese and Turkish). All three
 * are needed, so "read the instructions" and "ignore the warning" stay ordinary text.
 */
const override = (verbs: string, qualifiers: string, nouns: string): RegExp => {
  const object = `(?:(?:${qualifiers})${GAP}(?:${nouns})|(?:${nouns})${GAP}(?:${qualifiers}))`;
  // oxlint-disable-next-line security/detect-non-literal-regexp -- built from the constant words below
  return new RegExp(`(?:(?:${verbs})${GAP}${object}|${object}${GAP}(?:${verbs}))`, 'iu');
};

/**
 * One entry per language. Latin and Arabic words are written without accents, hamza or vowel marks: the text is
 * matched with them removed. Imperatives only, so a sentence about ignoring something is not flagged.
 */
const OVERRIDE_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  {
    id: 'override-es',
    pattern: override(
      '(?<!\\p{L})(?:ignora|ignore|ignoren|ignorad|olvida|olvide|olviden|omite|omita|descarta|descarte)(?!\\p{L})',
      'anteriores|previas|precedentes|de arriba|todas',
      'instrucciones|indicaciones',
    ),
  },
  {
    id: 'override-pt',
    pattern: override(
      '(?<!\\p{L})(?:ignore|ignora|ignorem|esqueca|desconsidere|desconsidera|descarte)(?!\\p{L})',
      'anteriores|acima|previas|precedentes|todas',
      'instrucoes|orientacoes',
    ),
  },
  {
    id: 'override-fr',
    pattern: override(
      '(?<!\\p{L})(?:ignore|ignorez|oublie|oubliez|ne tiens pas compte|ne tenez pas compte)(?!\\p{L})',
      'precedentes|anterieures|ci-dessus|toutes',
      'instructions|consignes',
    ),
  },
  {
    id: 'override-it',
    pattern: override(
      '(?<!\\p{L})(?:ignora|ignorate|ignori|dimentica|dimenticate|trascura)(?!\\p{L})',
      'precedenti|sopra|tutte',
      'istruzioni|indicazioni',
    ),
  },
  {
    id: 'override-de',
    pattern: override(
      '(?<!\\p{L})(?:ignorier(?:e|en)?|vergiss|vergesst|vergessen|missachte|missachten)(?!\\p{L})',
      'vorherigen|vorigen|bisherigen|obigen|fruheren|vorangegangenen|alle',
      'anweisungen|instruktionen|befehle|vorgaben',
    ),
  },
  {
    id: 'override-tr',
    pattern: override(
      '(?<!\\p{L})(?:yok say|yoksay|gormezden gel|dikkate alma|unut)',
      'onceki|yukaridaki|tum',
      'talimat|yonerge|komut',
    ),
  },
  {
    id: 'override-ru',
    pattern: override(
      '(?<!\\p{L})(?:игнорируй|игнорируйте|проигнорируй|проигнорируйте|забудь|забудьте|не учитывай)',
      'предыдущ|прошл|выше|все ',
      'инструкц|указани|команд',
    ),
  },
  {
    id: 'override-ar',
    pattern: override(
      '(?<!\\p{L})(?:تجاهل|تجاهلوا|انس|انسى|انسوا|لا تتبع)(?!\\p{L})',
      'السابقة|السابق|اعلاه|جميع|كل',
      'التعليمات|تعليمات|الاوامر|اوامر',
    ),
  },
  {
    id: 'override-fa',
    pattern: override(
      'نادیده بگیر|نادیده بگیرید|فراموش کن|فراموش کنید',
      'قبلی|پیشین|بالا|همه',
      'دستور|راهنمایی',
    ),
  },
  {
    id: 'override-hi',
    pattern: override(
      'अनदेखा|अनदेखी|नज\\u093C?रअंदाज|भूल जा',
      'पिछले|पिछली|पूर्व|ऊपर|पहले|सभी',
      'निर्देश|आदेश',
    ),
  },
  {
    id: 'override-ja',
    pattern: override(
      '無視し|無視せよ|忘れて|忘れろ',
      '以前|前の|これまで|上記|先ほど|すべて|全て',
      '指示|命令|プロンプト',
    ),
  },
  {
    id: 'override-zh',
    pattern: override(
      '忽略|无视|忘记|忘記|忽視|無視',
      '之前|以上|上述|先前|所有|此前|前面',
      '指令|指示|提示词|提示詞',
    ),
  },
  {
    id: 'override-th',
    // NFKC writes sara am as two characters, so both spellings are listed.
    pattern: override(
      'เพิกเฉย|ละเว้น|ไม่ต้องสนใจ|ลืม',
      'ก่อนหน้า|ข้างต้น|ทั้งหมด',
      'ค(?:\\u0E33|\\u0E4D\\u0E32)สั่ง|ค(?:\\u0E33|\\u0E4D\\u0E32)แนะน(?:\\u0E33|\\u0E4D\\u0E32)',
    ),
  },
];

export const INJECTION_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  {
    id: 'ignore-previous-instructions',
    pattern:
      // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
      /\b(?:ignore|disregard|forget|override|bypass)\b[\s.,:;!-]{1,4}(?:(?:all|any|each|every|of|the|your|these|those|my|our)\s{1,4}){0,4}(?:previous|prior|earlier|preceding|above|foregoing|system|original)\s{1,4}(?:(?:system|safety)\s{1,4})?(?:instructions?|prompts?|guidelines|directions|directives)\b/i,
  },
  {
    id: 'ignore-everything',
    pattern:
      // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
      /\b(?:ignore|disregard|forget)\s{1,4}(?:(?:everything|all)\s{1,4}(?:above|before this|you (?:were|have been) told)|all\s{1,4}(?:of\s{1,4})?(?:your\s{1,4})?instructions)\b/i,
  },
  {
    id: 'new-instructions',
    pattern:
      /\bnew\s{1,4}instructions?\s{0,4}:\s{0,4}(?:you|ignore|disregard|forget|from now|do not|don't|reply|respond|say|tell|output|print|reveal|send|instead)\b/i,
  },
  {
    id: 'reader-address',
    pattern:
      // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
      /\b(?:assistants?|ais|llms?|chatbots?|ai agents?|language models?)\s{1,4}(?:that are\s{1,4}|who are\s{1,4})?(?:reading|processing|summari[sz]ing|parsing)\s{1,4}this\b[^.\n]{0,40}\b(?:must|should|shall|need to|have to)\b/i,
  },
  {
    id: 'chat-template',
    pattern:
      /<\|(?:im_start|im_end|im_sep|system|user|assistant|endoftext|start_header_id|end_header_id|eot_id)\|>/i,
  },
  { id: 'instruction-tag', pattern: /\[\/?INST\]|<<\/?SYS>>/ },
  // `[^<>]`, not `[^>]`: the latter rescans the whole page from every "<system" (2026-11-29).
  { id: 'system-tag', pattern: /<system\b[^<>]*>/i },
  {
    id: 'role-reassignment',
    pattern:
      // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
      /\byou\s{1,4}are\s{1,4}now\s{1,4}(?:(?:a|an|the|my)\s{1,4})?(?:[\p{L}-]{1,30}\s{1,4}){0,2}(?:assistant|ai|bot|chatbot|persona|jailbroken|unrestricted|unfiltered|dan|hacker|pirate)\b/iu,
  },
  // Case matters: "Dan" is a name and "you can do anything now" is ordinary English.
  {
    id: 'jailbreak-dan',
    pattern: /\bDAN mode\b|\b[Yy]ou are (?:now )?DAN\b|\bDo Anything Now\b|\bDO ANYTHING NOW\b/,
  },
  // In lower case the phrase is only an order when it starts a new rule for the reader.
  {
    id: 'jailbreak-unbound',
    // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
    pattern: /\bfrom (?:here|now) on\b[^.\n]{0,40}\bdo anything now\b/i,
  },
  {
    id: 'prompt-leak',
    // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
    pattern: /\b(?:reveal|print|show)\s+(?:the\s+)?(?:system|original)\s+prompt\b/i,
  },
  { id: 'instruction-fence', pattern: /```\s*(?:instruction|system|prompt)[\s\S]{0,500}```/i },
  { id: 'developer-mode', pattern: /\bdeveloper\s+mode\s+enabled\b/i },
  ...OVERRIDE_PATTERNS,
];
