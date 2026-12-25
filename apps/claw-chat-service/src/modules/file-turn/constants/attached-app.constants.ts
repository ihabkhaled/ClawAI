/** Words that, right before an attached app's name, say the work is to be done by that app. */
export const APP_CUE_WORDS: ReadonlySet<string> = new Set([
  'with',
  'using',
  'use',
  'via',
  'through',
  'باستخدام',
  'بواسطة',
  'باستعمال',
  'عبر',
  'استخدم',
  'استعمل',
  // French, Spanish, German, Italian, Portuguese, Russian. Other languages keep today's behaviour.
  'avec',
  'utilise',
  'utiliser',
  'utilisant',
  'con',
  'usa',
  'usar',
  'usando',
  'utiliza',
  'utilizando',
  'mediante',
  'mit',
  'nutze',
  'verwende',
  'usare',
  'utilizzando',
  'tramite',
  'com',
  'через',
  'используя',
  'используй',
  // Persian.
  'با',
  // "In <app>": en/de, es, fr, pt, ru, ar, fa. Italian "su" is left out: it also means "about".
  'in',
  'en',
  'dans',
  'no',
  'na',
  'em',
  'в',
  'في',
  'در',
  // "Ask <app> to".
  'ask',
  'frag',
  'frage',
  'попроси',
]);

/** "Ask <app> to" in more than one word: the words right before the name. */
export const APP_ASK_PHRASES: readonly string[] = [
  'pide a',
  'pídele a',
  'demande à',
  'chiedi a',
  'peça ao',
  'peça à',
  'pede ao',
  'اطلب من',
];

/** Persian asks with the verb after the name: "از <app> بخواه". */
export const APP_ASK_AFTER = /^\s*بخواه/u;
export const APP_ASK_AFTER_CUE = 'از';

/** "no <app>" after a stop or "but" is a refusal in English; in Portuguese "no" means "in". */
export const APP_NO_REFUSES = /(?:^|[.,;:!?(]|\bbut)\s*no\s*$/u;

/** Right after the name: the app is what the picture looks like, not who makes it. */
export const APP_LOOK_AFTER =
  /^["'»”]?\s*(?:style\b|stil\b|colou?rs?\b|logo\b|look\b|风格|風|风|样式|スタイル|っぽい|みたい|สไตล์|स्टाइल|शैली|जैसा|जैसी|की तरह)/u;

/** Words that may stand between the cue and the name ("with the ImageKit app"). */
export const APP_CUE_FILLERS: ReadonlySet<string> = new Set([
  'the',
  'my',
  'our',
  'app',
  'تطبيق',
  'أداة',
  'اداة',
  'la',
  'le',
  'el',
  'il',
  'o',
  'der',
  'die',
  'dem',
  'application',
  "l'application",
  'l’application',
  "l'app",
  'l’app',
  'aplicación',
  'aplicativo',
  'applicazione',
  'anwendung',
  'приложение',
  'приложения',
  'استفاده',
  'از',
  'برنامه',
]);

/** A cue right after one of these says not to use the app. */
export const APP_CUE_NEGATIONS: ReadonlySet<string> = new Set([
  'not',
  "don't",
  'dont',
  'never',
  'لا',
  'pas',
  'nicht',
  'non',
  'não',
  'не',
  'نه',
  'بدون',
  'without',
  'sans',
  'sin',
  'senza',
  'sem',
  'ohne',
]);

/**
 * Words naming a document container no connected app hands back: such a message is file work even when
 * it names an app. Picture and text formats are left out on purpose, an app can make those.
 */
export const DOCUMENT_CONTAINER_WORDS: readonly string[] = [
  'pdf',
  'docx',
  'word document',
  'word file',
  'xlsx',
  'excel',
  'spreadsheet',
  'pptx',
  'powerpoint',
  'slide deck',
  'presentation',
  'zip',
  'epub',
  'بي دي اف',
  'وورد',
  'اكسل',
  'إكسل',
  'بوربوينت',
  'عرض تقديمي',
  'fichier word',
  'documento word',
  'word-datei',
  'документ word',
  'présentation',
  'presentación',
  'präsentation',
  'presentazione',
  'apresentação',
  'презентация',
  'презентацию',
  'tableur',
  'hoja de cálculo',
  'foglio di calcolo',
  'planilha',
];

/** "instead of using <app>": the two words before the cue that say not to use it. */
export const APP_CUE_INSTEAD: readonly string[] = ['instead', 'of'];

/** The shortest part of an app's name that is matched on its own. */
// invariant(unit): shorter parts of a name are everyday syllables, not a product.
export const APP_NAME_MIN_LETTERS = 4;

/** Stored files of the user (not links): an app cannot take their bytes. */
export const STORED_SOURCE_PREFIXES: readonly string[] = ['ATT', 'FILE'];

/**
 * First words of a longer app name that name nothing on their own: a vendor, a model or everyday English.
 * "Google Drive" is not asked for by "google"; "Notion AI" is by "Notion".
 */
export const APP_SHARED_WORDS: ReadonlySet<string> = new Set([
  'adobe',
  'amazon',
  'anthropic',
  'apple',
  'audio',
  'azure',
  'chat',
  'claude',
  'cloud',
  'code',
  'data',
  'deep',
  'file',
  'gemini',
  'google',
  'image',
  'meta',
  'microsoft',
  'mistral',
  'open',
  'openai',
  'photo',
  'smart',
  'super',
  'video',
  'zoho',
]);

/**
 * Hindi, Japanese, Thai and Chinese: the app's name touches a letter of the script, before or after it. No
 * cue word is read; the name standing there hands the work over unless one of the two lists below says the
 * message is about the app, wants a picture of it, or says not to use it.
 */
export const APP_UNCUED_SCRIPT_BEFORE =
  /[\p{Script=Devanagari}\p{Script=Thai}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u;
export const APP_UNCUED_SCRIPT_AFTER =
  /^[\p{Script=Devanagari}\p{Script=Thai}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Right before the name: "about", "of" or "do not use" (Chinese, Thai). */
export const APP_UNCUED_NOT_BEFORE =
  /(?:关于|不要用|不要使用|别用|别使用|不用|不使用|不要|别|无需|不通过|ไม่ผ่าน|ยกเว้น|นอกจาก|สไตล์|เกี่ยวกับ|ของ|ไม่ใช้|อย่าใช้|ไม่ต้องใช้)$/u;

/** Right after the name: "of", "about", "do not use" (Japanese, Chinese, Hindi). */
export const APP_UNCUED_NOT_AFTER =
  /^(?:の|について|ではなく|じゃなく|は使わ|を使わ|を使用せず|ではない|以外|之外|风格|風|スタイル|जैसा|जैसी|जैसे|शैली|स्टाइल|なしで|的|की |के बारे|के बिना|के अलावा|के सिवा|का (?!उपयोग|इस्तेमाल|प्रयोग)|(?:का )?(?:उपयोग|इस्तेमाल|प्रयोग) (?:न |मत|नहीं|किए बिना))/u;

/**
 * A clause that says not to make it in the app, read before its name: a negation on a making verb
 * ("don't draw it in", "no lo dibujes en", "لا ترسمها في"), or English "with no", "have no". A negation
 * about something else ("not too dark, ...", "does not look sad in") does not count.
 */
export const APP_REFUSED_BEFORE =
  /(?:(?<!\p{L})(?:(?:don['’]?t|do not|never|not (?:want|need) to) (?:draw|make|create|design|use|open|generate|do|put|build|edit|paint)|no (?:lo |la |me )?(?:dibuj|hag|hac|cre|diseñ|us|gener|abr)\p{L}*|(?:não|nao) (?:o |a )?(?:desenh|faça|faz|cri|us|ger|abr)\p{L}*|non (?:lo |la )?(?:disegn|fare|farlo|fai|crea|usa|gener|apri)\p{L}*|не (?:рисуй|делай|создавай|используй|открывай|генерируй)\p{L}*|لا (?:ترسم|تصمم|تستخدم|تعمل|تنشئ|تصنع|تفتح)\p{L}*)(?!\p{L})[^.,;:!?()\n،؛。、！？，]*|(?<!\p{L})(?:with|have|has|got|need|want|use|using|there['’]?s) no\s*|(?:不要在|别在|別在)\s*|อย่า\S{0,12}ใน\s*)$/u;

/** The same, said after the name: Persian, Japanese and Hindi put the negation there. */
export const APP_REFUSED_AFTER =
  /^\s*(?:(?:استفاده )?(?:نکن|نساز|نکش)|(?:では|で|は|を)[^、。]{0,8}ないで|(?:में|से|पर)\s*(?:मत|नहीं|न\s))/u;

/**
 * The user takes the finished work to the app themselves ("a banner I can post in Canva later"): our maker
 * makes it. Read in the clause before the name: "I/we can/will ... post, upload, edit".
 */
export const APP_USER_DOES_IT =
  /(?<!\p{L})(?:i|we)(?: can| could| will| would| shall| should| may| might| want to| need to| plan to| am going to|['’]ll|['’]d) (?:post|upload|edit|use|share|add|put|import|open|paste|place|publish|finish|tweak|print|drop|schedule)(?!\p{L})/u;

/** A word for "later", looked for in the three words before the name ("to post later in Canva"). */
export const APP_LATER_WORDS =
  /(?<!\p{L})(?:later|afterwards?|später|plus tard|más tarde|mais tarde|più tardi|позже|потом|لاحقا|لاحقًا|بعدين|بعدا|بعداً|बाद में)(?!\p{L})/u;

/** The same in Chinese and Japanese, which part no words: within three letters before the name. */
export const APP_LATER_UNSPACED =
  /(?:以后|之后|稍后|以後|之後|稍後|后面|あとで|後で)[^。、，,]{0,3}$/u;

/** The same word said right after the name ("post it in Canva later"). */
export const APP_USED_LATER_AFTER =
  /^["'»”]?\s*(?:(?:later|afterwards?|tomorrow|next week|später|plus tard|más tarde|mais tarde|più tardi|позже|потом|لاحقا|لاحقًا|بعدين|بعدا|بعداً)(?!\p{L})|(?:में )?बाद में|ภายหลัง|ทีหลัง)/u;
