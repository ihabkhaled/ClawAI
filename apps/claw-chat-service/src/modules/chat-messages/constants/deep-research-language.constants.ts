/**
 * The language a Deep research report is written in (plan A9): the language of the user's message, unless the message
 * itself asks for another ("answer in English"). No detector existed in this service (routing-service's is a scaffold
 * that throws), so this is a small one: a script for non-Latin text, common words for the Latin-script languages the
 * interface speaks. Unsure means "no language sent", and research-service then uses its own default.
 */

/** Letters of one script, as a Unicode property escape each. Order is only the order they are counted in. */
export const DEEP_RESEARCH_SCRIPT_PATTERNS: ReadonlyArray<{ script: string; pattern: RegExp }> = [
  { script: 'arabic', pattern: /\p{Script=Arabic}/gu },
  { script: 'cyrillic', pattern: /\p{Script=Cyrillic}/gu },
  { script: 'devanagari', pattern: /\p{Script=Devanagari}/gu },
  { script: 'thai', pattern: /\p{Script=Thai}/gu },
  { script: 'kana', pattern: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu },
  { script: 'hangul', pattern: /\p{Script=Hangul}/gu },
  { script: 'han', pattern: /\p{Script=Han}/gu },
  { script: 'latin', pattern: /\p{Script=Latin}/gu },
];

/** Letters only Persian writes (peh, tcheh, jeh, gaf, Persian kaf and yeh): their presence makes Arabic script Persian. */
export const DEEP_RESEARCH_PERSIAN_LETTERS = /[پچژگکی]/u;
/** Letters only Ukrainian writes among the Cyrillic languages the interface speaks. */
export const DEEP_RESEARCH_UKRAINIAN_LETTERS = /[іїєґІЇЄҐ]/u;

// Heuristic cut-off, never a limit: a script must hold at least this share of a message's letters to decide its language.
export const DEEP_RESEARCH_SCRIPT_DECIDING_SHARE = 0.3;

/**
 * Common words per Latin-script language; a hit scores two, a language-only letter one. A word two languages share is
 * listed in both, so it cancels out: "wetter in hamburg" is not English and "precio de la casa" is not French.
 */
export const DEEP_RESEARCH_LATIN_WORDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'en',
    new Set([
      'no',
      'as',
      'the',
      'and',
      'of',
      'to',
      'is',
      'are',
      'in',
      'for',
      'with',
      'what',
      'how',
      'why',
      'about',
      'between',
      'on',
      'that',
      'this',
      'from',
      'compare',
      'research',
    ]),
  ],
  [
    'fr',
    new Set([
      'on',
      'en',
      'son',
      'que',
      'le',
      'la',
      'les',
      'des',
      'du',
      'de',
      'et',
      'est',
      'sont',
      'dans',
      'pour',
      'avec',
      'quel',
      'quelle',
      'quels',
      'comment',
      'pourquoi',
      'une',
      'un',
      'sur',
      'entre',
      'recherche',
    ]),
  ],
  [
    'es',
    new Set([
      'como',
      'de',
      'la',
      'que',
      'no',
      'o',
      'el',
      'los',
      'las',
      'del',
      'y',
      'es',
      'son',
      'en',
      'para',
      'con',
      'qué',
      'cómo',
      'por',
      'una',
      'un',
      'sobre',
      'entre',
      'investigación',
    ]),
  ],
  [
    'de',
    new Set([
      'in',
      'es',
      'der',
      'die',
      'das',
      'und',
      'ist',
      'sind',
      'im',
      'für',
      'mit',
      'welche',
      'wie',
      'warum',
      'eine',
      'ein',
      'über',
      'zwischen',
      'nicht',
      'recherche',
    ]),
  ],
  [
    'it',
    new Set([
      'in',
      'la',
      'le',
      'no',
      'il',
      'lo',
      'gli',
      'della',
      'dei',
      'e',
      'è',
      'sono',
      'nel',
      'per',
      'con',
      'quale',
      'come',
      'perché',
      'una',
      'un',
      'sul',
      'tra',
      'ricerca',
    ]),
  ],
  [
    'pt',
    new Set([
      'de',
      'que',
      'o',
      'os',
      'as',
      'dos',
      'das',
      'e',
      'é',
      'são',
      'no',
      'na',
      'para',
      'com',
      'qual',
      'como',
      'por',
      'uma',
      'um',
      'sobre',
      'entre',
      'pesquisa',
    ]),
  ],
]);

/** Letters that point at one Latin-script language, worth one point each. */
export const DEEP_RESEARCH_LATIN_HINTS: ReadonlyMap<string, RegExp> = new Map([
  ['es', /[ñ¿¡]/gu],
  ['de', /[äöüß]/gu],
  ['pt', /[ãõ]/gu],
  ['fr', /[èùêâîôûœ]/gu],
]);
// Heuristic cut-off, never a limit: the least score a Latin-script guess needs (one common word), and it must beat every other language.
export const DEEP_RESEARCH_LATIN_DECIDING_SCORE = 2;

/** An explicit request for a language inside the message. The first pattern that matches wins; `names` maps a word to a tag. */
export const DEEP_RESEARCH_EXPLICIT_LANGUAGE: ReadonlyArray<{
  pattern: RegExp;
  names: ReadonlyMap<string, string>;
}> = [
  {
    pattern:
      /\b(?:answer|reply|respond|write|written|report|summari[sz]e|present|deliver|give)\b[^.!?\n]{0,40}\b(?:in|into)\s(?:the\s)?(english|arabic|french|spanish|german|italian|portuguese|russian|chinese|japanese|hindi|persian|farsi|thai|korean|ukrainian)\b/iu,
    names: new Map([
      ['english', 'en'],
      ['arabic', 'ar'],
      ['french', 'fr'],
      ['spanish', 'es'],
      ['german', 'de'],
      ['italian', 'it'],
      ['portuguese', 'pt'],
      ['russian', 'ru'],
      ['chinese', 'zh'],
      ['japanese', 'ja'],
      ['hindi', 'hi'],
      ['persian', 'fa'],
      ['farsi', 'fa'],
      ['thai', 'th'],
      ['korean', 'ko'],
      ['ukrainian', 'uk'],
    ]),
  },
  {
    pattern:
      /\b(?:réponds?|répondez|rédige[rz]?|écris|écrivez|donne|livre)\b[^.!?\n]{0,40}?\ben\s+(anglais|français|francais|arabe|espagnol|allemand|italien|portugais|russe|chinois|japonais)\b/iu,
    names: new Map([
      ['anglais', 'en'],
      ['français', 'fr'],
      ['francais', 'fr'],
      ['arabe', 'ar'],
      ['espagnol', 'es'],
      ['allemand', 'de'],
      ['italien', 'it'],
      ['portugais', 'pt'],
      ['russe', 'ru'],
      ['chinois', 'zh'],
      ['japonais', 'ja'],
    ]),
  },
  {
    pattern:
      /\b(?:responde|responda|contesta|escribe|redacta|entrega|dame)\b[^.!?\n]{0,40}?\ben\s+(inglés|ingles|español|espanol|francés|frances|alemán|aleman|árabe|arabe|italiano|portugués|portugues|ruso|chino|japonés|japones)\b/iu,
    names: new Map([
      ['inglés', 'en'],
      ['ingles', 'en'],
      ['español', 'es'],
      ['espanol', 'es'],
      ['francés', 'fr'],
      ['frances', 'fr'],
      ['alemán', 'de'],
      ['aleman', 'de'],
      ['árabe', 'ar'],
      ['arabe', 'ar'],
      ['italiano', 'it'],
      ['portugués', 'pt'],
      ['portugues', 'pt'],
      ['ruso', 'ru'],
      ['chino', 'zh'],
      ['japonés', 'ja'],
      ['japones', 'ja'],
    ]),
  },
  {
    pattern:
      /\b(?:antworte|antworten|schreibe|schreib|verfasse|gib)\b[^.!?\n]{0,40}?\b(?:auf|in)\s+(englisch|deutsch|französisch|arabisch|spanisch|italienisch|portugiesisch|russisch|chinesisch|japanisch)\b/iu,
    names: new Map([
      ['englisch', 'en'],
      ['deutsch', 'de'],
      ['französisch', 'fr'],
      ['arabisch', 'ar'],
      ['spanisch', 'es'],
      ['italienisch', 'it'],
      ['portugiesisch', 'pt'],
      ['russisch', 'ru'],
      ['chinesisch', 'zh'],
      ['japanisch', 'ja'],
    ]),
  },
  {
    // Arabic: a verb or noun that asks for a written answer, then "in <language>" written as one word with the prefix ب.
    pattern:
      /(?:أجب|اجب|اكتب|اكتبه|اكتبي|الرد|رد|ردّ|التقرير|الإجابة|الاجابة|الجواب|أريد|اريد|أبغى|ابغى)[^.!?\n]{0,40}?\s(?:ب|باللغة\s+)(?:ال)?(إنجليزي|انجليزي|إنكليزي|عربي|فرنسي|إسباني|اسباني|ألماني|المانى|ألمانى|روسي|إيطالي)(?:ة)?/u,
    names: new Map([
      ['إنجليزي', 'en'],
      ['انجليزي', 'en'],
      ['إنكليزي', 'en'],
      ['عربي', 'ar'],
      ['فرنسي', 'fr'],
      ['إسباني', 'es'],
      ['اسباني', 'es'],
      ['ألماني', 'de'],
      ['المانى', 'de'],
      ['ألمانى', 'de'],
      ['روسي', 'ru'],
      ['إيطالي', 'it'],
    ]),
  },
];

/** How many earlier user turns are looked at when the message is too short to tell (a link, a name). */
// Looking further back than a few turns would answer in a language the user left long ago.
export const DEEP_RESEARCH_LANGUAGE_LOOKBACK_TURNS = 3;
