/**
 * The words of an instruction that stands next to pasted material ("turn this into a PDF"), so it
 * can be told from the material itself. They decide only what is left out of the file, never whether
 * a file is made. Lower case and without accents, like `answerText` leaves them.
 */
export const REQUEST_VERBS: ReadonlySet<string> = new Set([
  ...['make', 'turn', 'convert', 'save', 'export', 'put', 'create', 'generate', 'write', 'print'],
  ...['format', 'change', 'transform', 'give', 'send', 'need', 'want', 'get', 'render', 'type'],
  ...[
    'حول',
    'حولي',
    'حوله',
    'حولها',
    'اعمل',
    'اعملي',
    'اعمله',
    'اعملها',
    'اعملهولي',
    'خلي',
    'خليه',
  ],
  ...['خليها', 'حط', 'حطه', 'حطها', 'احفظ', 'احفظه', 'احفظها', 'عايز', 'عايزه', 'عاوز', 'عاوزه'],
  ...['اريد', 'اريده', 'ابغي', 'ابي', 'بدي', 'انشئ', 'انشي', 'اكتب', 'اكتبه', 'ضع', 'ضعه', 'هات'],
  ...['mach', 'mache', 'machen', 'wandle', 'wandeln', 'konvertiere', 'speichere', 'erstelle'],
  ...['erstellen', 'brauche', 'mochte', 'exportiere'],
  ...['haz', 'hazlo', 'hazme', 'convierte', 'conviertelo', 'convertir', 'guarda', 'guardalo'],
  ...['pon', 'ponlo', 'crea', 'crear', 'genera', 'quiero', 'necesito', 'pasalo', 'pasa'],
  ...['تبدیل', 'کن', 'بساز', 'ذخیره', 'میخوام', 'میخواهم', 'تحویل', 'بده'],
  ...[
    'fais',
    'faites',
    'mets',
    'mettez',
    'convertis',
    'convertissez',
    'enregistre',
    'cree',
    'creer',
  ],
  ...['transforme', 'transformez', 'exporte', 'veux', 'voudrais'],
  ...['बनाओ', 'बनाइए', 'बना', 'बदलो', 'बदल', 'करो', 'चाहिए', 'banao', 'bana', 'chahiye', 'karo'],
  ...['fai', 'fammi', 'fallo', 'converti', 'convertilo', 'salva', 'salvalo', 'metti', 'mettilo'],
  ...['creare', 'voglio', 'trasforma', 'trasformalo'],
  ...['faz', 'faca', 'converta', 'converte', 'salve', 'coloque', 'coloca', 'crie', 'cria', 'gere'],
  ...['quero', 'preciso', 'transforme', 'transforma'],
  ...['сделаи', 'сделаите', 'преобразуи', 'конвертируи', 'сохрани', 'сохраните', 'создаи'],
  ...['переведи', 'помести', 'нужен', 'нужно', 'хочу', 'превра', 'преврати'],
]);

/** Verbs of the scripts that do not put spaces between words, found anywhere in the sentence. */
export const REQUEST_VERBS_UNSPACED =
  /して|作って|作成|変換|保存|ください|转|轉|做成|生成|保存|制作|製作|变成|變成|导出|ทำ|แปลง|บันทึก|สร้าง|ขอ/u;

/** "file", in the product's languages. */
export const FILE_NOUNS: ReadonlySet<string> = new Set([
  ...['file', 'document', 'ملف', 'مستند', 'datei', 'dokument', 'archivo', 'documento', 'فايل'],
  ...['fichier', 'फ़ाइल', 'फाइल', 'arquivo', 'ficheiro', 'фаил', 'документ'],
]);
export const FILE_NOUNS_UNSPACED = /文件|檔案|ファイル|ไฟล์/u;

export const TARGET_WORDS: ReadonlySet<string> = new Set([
  ...['as', 'to', 'into', 'in', 'الي', 'ل', 'ك', 'ب', 'بصيغه', 'als', 'zu', 'en', 'como'],
  ...['به', 'au', 'में', 'mein', 'come', 'em', 'в', 'как'],
]);

export const CONNECTING_WORDS: ReadonlySet<string> = new Set([
  ...['for', 'of', 'from', 'with', 'to', 'من', 'ل', 'علي', 'عن', 'fur', 'von', 'mit', 'para', 'de'],
  ...['del', 'con', 'برای', 'pour', 'avec', 'per', 'di', 'के', 'для', 'из'],
]);

/** What else an instruction is made of. A word outside these ends it. */
export const REQUEST_FRAME: ReadonlySet<string> = new Set([
  ...[
    'a',
    'an',
    'the',
    'this',
    'that',
    'these',
    'it',
    'its',
    'as',
    'to',
    'into',
    'in',
    'of',
    'for',
  ],
  ...['me', 'my', 'i', 'im', 'please', 'pls', 'plz', 'thanks', 'thank', 'you', 'can', 'could'],
  ...['would', 'like', 'will', 'just', 'now', 'with', 'from', 'and', 'here', 'hi', 'hello'],
  ...[
    'hey',
    'really',
    'kindly',
    'doc',
    'version',
    'one',
    'all',
    'everything',
    'following',
    'below',
  ],
  ...[
    'above',
    'text',
    'content',
    'message',
    'material',
    'nice',
    'clean',
    'simple',
    'single',
    'new',
  ],
  ...['ده', 'دي', 'دا', 'هذا', 'هذه', 'هدا', 'لي', 'ل', 'الي', 'في', 'ك', 'كـ', 'ب', 'من', 'فضلك'],
  ...['لو', 'سمحت', 'شكرا', 'ملف', 'بصيغه', 'صيغه', 'النص', 'الكلام', 'المحتوي', 'اللي', 'تحت'],
  ...['التالي', 'علي', 'شكل', 'ممكن', 'و', 'كله'],
  ...['das', 'dies', 'diesen', 'dieses', 'den', 'die', 'der', 'es', 'ein', 'eine', 'einem', 'als'],
  ...[
    'im',
    'zu',
    'bitte',
    'danke',
    'daraus',
    'mir',
    'ich',
    'datei',
    'kannst',
    'du',
    'um',
    'folgenden',
  ],
  ...[
    'esto',
    'este',
    'esta',
    'en',
    'un',
    'una',
    'el',
    'la',
    'lo',
    'por',
    'favor',
    'gracias',
    'como',
  ],
  ...['archivo', 'formato', 'texto', 'siguiente', 'de', 'del'],
  ...['این', 'را', 'رو', 'به', 'یک', 'لطفا', 'فایل', 'متن', 'صورت', 'فرمت', 'برام'],
  ...['ceci', 'ca', 'ce', 'cet', 'cette', 'le', 'les', 'au', 'sil', 'vous', 'te', 'plait', 'merci'],
  ...['fichier', 'texte', 'suivant', 'tout', 'moi', 'je', 'svp', 'stp'],
  ...['इसे', 'इसको', 'यह', 'ये', 'एक', 'में', 'को', 'की', 'का', 'दो', 'दीजिए', 'कृपया', 'फ़ाइल', 'मुझे'],
  ...['isko', 'ise', 'ye', 'yeh', 'ek', 'mein', 'me', 'ko', 'ki', 'ka', 'do'],
  ...['questo', 'questa', 'uno', 'il', 'per', 'favore', 'grazie', 'documento', 'testo', 'seguente'],
  ...[
    'isto',
    'isso',
    'em',
    'um',
    'uma',
    'o',
    'obrigado',
    'obrigada',
    'arquivo',
    'ficheiro',
    'para',
  ],
  ...['это', 'этот', 'в', 'из', 'как', 'мне', 'пожалуиста', 'спасибо', 'фаил', 'текст', 'формате'],
]);

/** Where a sentence or a lead ("... as a pdf:") ends. Never inside a time, a link or "1.". */
export const PASTE_BOUNDARY =
  /(?::(?=\s|$|[^\x20-\x7E])|：|(?<!\d)[.!?;؛]+(?=\s|$)|[。！？؟]+|\s[-–—](?=\s))/gu;

/** How material starts when nothing separates it from the instruction. */
export const MATERIAL_START = /^(?:\p{Lu}|\d|https?:|[#*•"“«([])/u;

// invariant(security): how long one sentence may be and still be read as the instruction.
export const INSTRUCTION_MAX_CHARS = 200;

// invariant(security): how long a request with no spaces in it ("把下面的内容做成pdf") may be.
export const UNSPACED_REQUEST_MAX_CHARS = 24;

/** Whole empty lines at the start; the indentation of the first real line stays. */
// oxlint-disable-next-line security/detect-unsafe-regex -- anchored, and each round must eat a line break; timed in file-turn.answers.spec
export const LEADING_BLANK_LINES = /^(?:[^\S\n]*\n)+/u;

/** One word of a sentence, a name like "tar.gz" whole. */
// oxlint-disable-next-line security/detect-unsafe-regex -- each round starts with a dot no word part holds; timed in file-turn.answers.spec
export const PASTE_WORD = /[\p{L}\p{N}\p{M}'’]+(?:\.[\p{L}\p{N}]+)*/gu;
