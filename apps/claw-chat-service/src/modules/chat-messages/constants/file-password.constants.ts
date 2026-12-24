/**
 * Words around a password of any file (PDF, Office, archive, link), in the 13 UI languages. They
 * decide whether a value locks or opens a file, or is content the user wants printed in it.
 */

/** A file is being talked about, so a short number or a plain word beside a label is its password. */
export const FILE_WORD_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /(?<![\p{Script=Latin}\p{N}])(?:pdfs?|docx?|xlsx?|pptx?|word|excel|powerpoint|files?|documents?|docs?|sheets?|spreadsheets?|workbooks?|presentations?|slides|zip|7z|7zip|rar|tar|archives?|unzip|extract|dateie?n?|dokumente?|archivos?|documentos?|fichiers?|arquivos?|documenti?|cartella)(?![\p{Script=Latin}\p{N}])|\.(?:pdf|docx?|xlsx?|pptx?|zip|7z|rar|tar|gz)(?![\p{Script=Latin}\p{N}])|https?:\/\/|ملف|مستند|وثيقة|وورد|اكسل|إكسل|بي ?دي ?اف|مضغوط|أرشيف|الضغط|فایل|سند|फ़ाइल|फाइल|दस्तावेज|पीडीएफ|ファイル|文書|書類|文件|文档|文檔|檔案|压缩|壓縮|圧縮|表格|файл|документ|архив|таблиц|ไฟล์|เอกสาร/iu;

/** "lock", "protect", "encrypt": what is locked is the file that is made. */
export const LOCK_WORD_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /(?<![\p{Script=Latin}\p{N}])(?:(?:pass(?:word)?[- ])?(?:lock|protect)(?:ed|ing|s)?|encrypt(?:ed|ing|s)?|(?:ver|ab)?sperre?n?|gesperrt|(?:be)?schütze?n?|geschützt|verschlüssel[nt]?e?|sichere|prot[eé]g[eé]?[rz]?(?:l[aoe]|r?l[ao]s?)?|protegid[ao]|bloqu[eé][ae]r?(?:l[ao]s?)?|bloqueie|c[ií]fr[ae]r?(?:l[ao]s?)?|verrouille[rz]?|chiffre[rz]?|proteggi(?:l[ao])?|proteggere|protett[ao]|blocca(?:l[ao])?|proteja|proteger|criptograf\p{L}+)(?![\p{Script=Latin}\p{N}])|اقفل|أقفل|إقفل|قفل|مقفول|يتقفل|احم(?!د)|حماي|محمي|شفر|تشفير|محافظت|رمزگذاری|رمزدار|लॉक|सुरक्षित|प्रोटेक्ट|एन्क्रिप्ट|ロック|保護|暗号化|加密|加锁|上锁|锁定|锁上|鎖定|鎖上|保护|保護|защит\p{L}*|заблокир\p{L}*|запарол\p{L}*|зашифр\p{L}*|ล็อก|ล็อค|ป้องกัน|เข้ารหัส/iu;

/** "unlock", "open", "extract": the password belongs to the file that came. */
export const OPEN_WORD_PATTERN =
  /(?<![\p{Script=Latin}\p{N}])(?:unlock(?:ed|ing|s)?|open(?:s|ing)?|decrypt(?:ed)?|unzip|extract|entsperre?n?|öffne[nt]?|entschlüssel[nt]?|entpacke[nt]?|abre|abrir|ábrelo|desbloque[ae]r?(?:l[ao])?|descifra|déverrouille[rz]?|ouvr(?:e|ir|ez)|déchiffre[rz]?|apri(?:l[ao])?|aprire|sblocca(?:l[ao])?|abra|desbloqueie|descriptograf\p{L}+)(?![\p{Script=Latin}\p{N}])|افتح|فتح|(?<!\p{L})فك(?:ه|ها)?(?!\p{L})|استخرج|باز کن|بازش|खोल|अनलॉक|開い|開け|解除|解凍|打开|打開|解锁|解鎖|解压|解壓|解密|откро\p{L}*|открыть|открыва\p{L}*|разблок\p{L}*|расшифр\p{L}*|распак\p{L}*|เปิด|ปลดล็อก|ปลดล็อค|แตกไฟล์/iu;

/** Things with a password of their own: on a sign or in a list of details it is content. */
export const PRINTED_THING_PATTERN =
  /(?<![\p{Script=Latin}\p{N}])(?:wi[- ]?fi|wlan|ssid|hotspot|routers?|modems?|gates?|doors?|alarms?|network(?=\s*(?:name|password|:))|user ?names?|(?:user|log[ -]?in)(?=\s*[:=])|netzwerk|benutzer(?:name)?|türe?|puerta|usuario|nom d.utilisateur|identifiant|utilisateur|utente|usuário|r[ée]seau)(?![\p{Script=Latin}\p{N}])|واي ?فاي|الواي|راوتر|البوابة|الباب|اسم المستخدم|اليوزر|اسم الشبكة|وای ?فای|مودم|نام کاربری|वाई[- ]?फ़?फ?ाई|राउटर|यूज़रनेम|ユーザー名|ワイファイ|ルーター|ネットワーク名|无线|無線|路由器|网络名|網路名|用户名|使用者名稱|вай[- ]?фай|роутер|имя пользователя|логин(?=\s*[:=])|ไวไฟ|เราเตอร์|ชื่อผู้ใช้/iu;

/** What ends the part of a message one password belongs to. */
export const PASSWORD_SENTENCE_END_PATTERN = /[\n!?؟。！？]|\.(?=\s|$)/gu;

/**
 * "lock it with 4821", "احميه بـ 4821", "用4821加密": a value given to the lock with no label. Group 1
 * is the value.
 */
export const LOCK_WITH_PATTERNS: readonly RegExp[] = [
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /(?<![\p{Script=Latin}\p{N}])(?:lock|protect|encrypt|unlock|open|decrypt|sperr\p{L}*|schütz\p{L}*|verschlüssel\p{L}*|protege\p{L}*|protég\p{L}*|proteggi\p{L}*|protej\p{L}*|bloque\p{L}*|blocca\p{L}*|cifr\p{L}*|verrouille\p{L}*|chiffre\p{L}*|защит\p{L}*|заблок\p{L}*|запарол\p{L}*|зашифр\p{L}*)(?:[^\n.!?]|[.!?](?=\S)){0,80}?\s(?:with|using|by|mit|con|avec|com|с)\s+(?:(?:the|a|dem|der|el|la|le|o|il)\s+)?(?:(?:code|pin|key|number|clave|clé|chiave|chave|код\p{L}*|пин\p{L}*)\s*[:=]?\s*)?(\S+)/giu,
  /(?:اقفل|أقفل|قفل|احم(?!د)|شفر|افتح|فك)(?:[^\n.!?؟]|[.!?](?=\S)){0,80}?\sب(?:ـ|رقم|كود|الرقم|الكود)*\s*([^\s،؛.؟!ا-ي]\S*)/gu,
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /با\s+(?:کد\s+|عدد\s+)?(\S+)\s+(?:قفل|رمزگذاری|محافظت)/gu,
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /(?<![!-~])([!-~]{3,}?)\s*(?:से|で|来|來)\s*(?:इसे\s*|これを\s*)?(?:लॉक|सुरक्षित|प्रोटेक्ट|खोल|ロック|保護|暗号化|開|加密|锁|鎖|保护|保護)/gu,
  /用\s*([!-~]{3,}?)\s*(?:来|來|把|将|將|对|對)?[^\n。!-~]{0,12}(?:加密|锁|鎖|保护|保護|打开|打開|解锁|解鎖|解压)/gu,
  /(?:ล็อก|ล็อค|ป้องกัน|เข้ารหัส|ปลดล็อก|เปิด)[^\n]{0,30}?(?:ด้วย|โดยใช้)\s*(?:รหัส)?\s*([!-~]{3,})/gu,
];

/** "protect it with a watermark": what follows is a means, not a value. */
export const LOCK_MEANS: ReadonlySet<string> = new Set([
  ...['a', 'an', 'the', 'my', 'your', 'our', 'this', 'that', 'it', 'password', 'passwords', 'pass'],
  ...['passcode', 'passphrase', 'encryption', 'aes', 'aes-128', 'aes-256', 'drm', 'watermark'],
  ...[
    'watermarks',
    'something',
    'strong',
    'one',
    'code',
    'pin',
    'key',
    'random',
    'any',
    'copyright',
  ],
  ...['aes256', 'aes128', 'sha256', 'sha512', 'rsa', 'rsa2048', 'oauth2', 'auth0', 'bcrypt', 'jwt'],
  ...[
    'argon2',
    'gpg',
    'ssl',
    'tls',
    'https',
    'two-factor',
    '2fa',
    'restrictions',
    'permissions',
    'word',
    'excel',
    'pdf',
    'adobe',
    'acrobat',
    'preview',
    'winrar',
  ],
  ...[
    '7zip',
    '7-zip',
    'read-only',
    'no',
    'same',
    'einem',
    'passwort',
    'kennwort',
    'una',
    'un',
    'une',
  ],
  ...['uma', 'um', 'contraseña', 'clave', 'mot', 'senha', 'паролем', 'пароль', 'кодом', 'помощью'],
]);

/** Where a user hands a password over right after its label: "بباسورد نور", "加上密码4821". */
export const GLUED_GIVING_PATTERN =
  /(?:^|[\s،])(?:و?ب|و?بال|و?ال|و|بـ)$|[加设設置上用以个個为為是]$/u;
export const FILE_GIVING_WORDS: ReadonlySet<string> = new Set([
  ...['put', 'apply', 'by', 'give', 'its', 'new', 'setze', 'setz', 'mit', 'pon', 'ponle', 'poner'],
  ...[
    'mets',
    'mettre',
    'ajoute',
    'metti',
    'imposta',
    'coloca',
    'coloque',
    'ponha',
    'agrega',
    'añade',
  ],
  ...['حط', 'ضع', 'اعمل', 'عايز', 'خلي', 'استخدم', 'با', 'поставь', 'установи', 'добавь', 'लगाओ'],
]);
export const FILE_ARTICLE_END_PATTERN =
  /(?:^|\s)(?:the|a|an|this|dem|der|das|ein|einem|el|la|le|un|una|une|il|lo|o|uma|um|as?)\s*$/iu;

/** Words that end a value in a request about a file, besides those of the archive step. */
export const FILE_CLAUSE_JOINERS: ReadonlySet<string> = new Set([
  ...['on', 'onto', 'in', 'into', 'when', 'before', 'after', 'as', 'it', 'by', 'at', 'from'],
  ...['auf', 'an', 'für', 'und', 'damit', 'en', 'para', 'al', 'y', 'sur', 'pour', 'au', 'et', 'à'],
  ...['su', 'per', 'e', 'em', 'no', 'na', 'ao', 'на', 'для', 'и', 'к', 'чтобы'],
  ...['على', 'علي', 'عليه', 'عليها', 'للملف', 'لل', 'في', 'لو', 'وابعته', 'وابعتهولي', 'لما'],
  ...['روی', 'برای', 'را', 'رو', 'بذار', 'بگذار', 'قرار', 'قفل', 'کن'],
  ...['से', 'डाल', 'डालो', 'लगा', 'लगाओ', 'लगाकर', 'रखो', 'रख', 'पर', 'में', 'और', 'के', 'है'],
]);

/** File nouns between a label and its value: "a password to this pdf: 4821". */
export const FILE_LABEL_FILLERS: ReadonlySet<string> = new Set([
  ...[
    'pdf',
    'word',
    'excel',
    'document',
    'doc',
    'docx',
    'xlsx',
    'sheet',
    'spreadsheet',
    'on',
    'code',
  ],
  ...[
    'datei',
    'auf',
    'diese',
    'archivo',
    'este',
    'fichier',
    'ce',
    'arquivo',
    'documento',
    'questo',
  ],
  ...['ده', 'دي', 'هذا', 'هذه', 'الـ', 'عليه', 'على', 'علي', 'на', 'файл', 'этот', 'فایل', 'این'],
]);

/** "عالملف", "للمستند": Arabic writes "on the" and "for the" onto the file, so it reads as one word. */
export const FILE_PLACE_WORD_PATTERN =
  /^(?:عهال|عهل|عال|عل|لهال|بهال|بال|فال|هال|لل|ال|ع|ل|ب)(?:ملف|ملفات|ملفين|فايل|فايلات|مستند|مستندات|وثيقة|وورد|اكسل|إكسل|جدول|صورة|صور|فيديو)$/u;

/** "password tips", "password-safety guide": the label names a subject, not a value. */
export const PASSWORD_SUBJECTS: ReadonlySet<string> = new Set([
  ...[
    'tips',
    'tip',
    'hint',
    'hints',
    'safety',
    'security',
    'guide',
    'guidelines',
    'advice',
    'best',
  ],
  ...[
    'practices',
    'practice',
    'column',
    'columns',
    'section',
    'chapter',
    'table',
    'list',
    'row',
    'rows',
  ],
  ...[
    'requirements',
    'examples',
    'example',
    'template',
    'history',
    'management',
    'statistics',
    'stats',
  ],
  ...[
    'article',
    'poster',
    'policies',
    'attack',
    'attacks',
    'cracking',
    'habits',
    'questions',
    'quiz',
  ],
  ...[
    'to',
    'later',
    'myself',
    'yourself',
    'removed',
    'please',
    'if',
    'when',
    'because',
    'about',
    'by',
  ],
  ...[
    'this',
    'my',
    'his',
    'her',
    'their',
    'our',
    'here',
    'soon',
    'tomorrow',
    'today',
    'it',
    'on',
    'at',
  ],
  ...['who', 'where', 'why', 'how', 'can', 'could', 'should', 'must', 'does', 'did', 'was', 'were'],
  ...[
    'للملف',
    'على',
    'عليه',
    'قوية',
    'قوي',
    'امن',
    'آمن',
    'من',
    'عشان',
    'لو',
    'ليه',
    'ازاي',
    'ايه',
  ],
  ...['sicher', 'stark', 'vergessen', 'segura', 'fuerte', 'olvidada', 'oublié', 'fort', 'sicura'],
  ...['forte', 'esquecida', 'सुरक्षा', 'क्या', 'भूल', 'забыл', 'надежный', 'надёжный', 'не', 'قوی'],
]);

/**
 * Words of a sentence, not of a passphrase. A reply of several plain words with one of these is
 * talk; without any it is taken for a password of several words and kept from every model.
 */
export const SENTENCE_WORDS: ReadonlySet<string> = new Set([
  ...[
    'i',
    "i'm",
    'im',
    'you',
    'we',
    'he',
    'she',
    'they',
    'it',
    'its',
    "it's",
    'this',
    'that',
    'the',
  ],
  ...[
    'a',
    'an',
    'to',
    'of',
    'in',
    'on',
    'for',
    'with',
    'from',
    'at',
    'as',
    'is',
    'are',
    'was',
    'be',
  ],
  ...[
    'me',
    'my',
    'your',
    'his',
    'her',
    'our',
    'their',
    'and',
    'or',
    'but',
    'if',
    'then',
    'so',
    'not',
  ],
  ...[
    'no',
    'yes',
    'ok',
    'okay',
    'please',
    'thanks',
    'thank',
    'can',
    'could',
    'would',
    'should',
    'will',
  ],
  ...[
    'do',
    'does',
    'did',
    "don't",
    'dont',
    'have',
    'has',
    'had',
    'what',
    'which',
    'who',
    'where',
    'how',
  ],
  ...[
    'why',
    'when',
    'make',
    'give',
    'send',
    'convert',
    'write',
    'show',
    'tell',
    'use',
    'try',
    'just',
  ],
  ...[
    'forget',
    'never',
    'mind',
    'cancel',
    'skip',
    'stop',
    'leave',
    'remove',
    'without',
    'any',
    'some',
  ],
  ...[
    'instead',
    'again',
    'later',
    'now',
    'file',
    'pdf',
    'password',
    'summarize',
    'translate',
    'explain',
  ],
  ...[
    'open',
    'delete',
    'create',
    'need',
    'want',
    'know',
    'about',
    'there',
    'here',
    'let',
    'go',
    'wait',
  ],
  ...[
    'انا',
    'أنا',
    'انت',
    'مش',
    'ما',
    'لا',
    'من',
    'في',
    'على',
    'عن',
    'الى',
    'إلى',
    'ده',
    'دي',
    'هذا',
  ],
  ...[
    'هذه',
    'عايز',
    'اريد',
    'أريد',
    'ممكن',
    'لو',
    'بس',
    'خلاص',
    'اعمل',
    'خلي',
    'خليه',
    'الملف',
    'ايه',
  ],
  ...['ليه', 'ازاي', 'كيف', 'ماذا', 'سيبه', 'بدون', 'من غير', 'لسه', 'مش عارف', 'نسيت', 'يا'],
  ...[
    'ich',
    'du',
    'es',
    'das',
    'der',
    'die',
    'ein',
    'eine',
    'nicht',
    'und',
    'oder',
    'ist',
    'bitte',
  ],
  ...[
    'mach',
    'ohne',
    'mit',
    'was',
    'wie',
    'kann',
    'yo',
    'el',
    'la',
    'los',
    'un',
    'una',
    'que',
    'de',
  ],
  ...[
    'es',
    'por',
    'para',
    'con',
    'sin',
    'hazlo',
    'quiero',
    'je',
    'tu',
    'il',
    'le',
    'les',
    'une',
    'pas',
  ],
  ...[
    'est',
    'et',
    'ou',
    'sans',
    'avec',
    'fais',
    'veux',
    'io',
    'lo',
    'non',
    'che',
    'di',
    'per',
    'senza',
  ],
  ...[
    'fallo',
    'voglio',
    'eu',
    'o',
    'os',
    'não',
    'nao',
    'um',
    'uma',
    'em',
    'sem',
    'faça',
    'quero',
    'я',
  ],
  ...['ты', 'это', 'не', 'и', 'или', 'на', 'в', 'с', 'без', 'как', 'что', 'сделай', 'хочу', 'мне'],
  ...['من', 'این', 'را', 'رو', 'که', 'نه', 'بدون', 'میخوام', 'کن', 'चाहिए', 'है', 'में', 'को', 'का'],
  ...['की', 'के', 'और', 'या', 'नहीं', 'मुझे', 'क्या', 'यह', 'करो', 'दो', 'बिना'],
]);
// invariant(security): how many words an unquoted passphrase of a reply may have; a parsing rule.
export const PASSPHRASE_MAX_WORDS = 8;
// invariant(security): a request this short may end in a password no word announces; a parsing rule.
export const BARE_SECRET_MAX_WORDS = 8;
/** Said of a lock and of nothing else, so "open" is not here. */
export const UNLOCK_WORD_PATTERN = /\b(?:unlock|decrypt)\b|افتح القفل|فك (?:القفل|التشفير)/iu;
/** "4821", "007": a short number is a password only beside a file. */
export const SHORT_DIGITS_PATTERN = /^\d{3,}$/u;
/** The value where no space ends it: "密码4821加密", "パスワード4821で". Not a year, a page or a count. */
export const UNSPACED_VALUE_PATTERN =
  /^[!-~]{3,}?(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}，。、])(?![年月日页頁个個位ページ])/u;
/** A plain word of any script: letters, with the marks and dashes names have. */
export const PLAIN_WORD_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\p{N}'’_-]*$/u;

/** "4821是密码", "4821をパスワードに": the value right before its label. */
export const UNSPACED_LINK_VALUE_PATTERN =
  /(?<![!-~])([!-~]{3,}?)\s*(?:是|作为|作為|当作|當作|を|が|は)$/u;
/** Before "X as the password". */
export const VALUE_GIVING_WORDS: ReadonlySet<string> = new Set([
  ...['use', 'using', 'with', 'set', 'put', 'take', 'and'],
]);
/** Right before a label: "with password X", "بكلمة سر X", "加上密码X". */
export const HANDS_OVER_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /(?<![\p{L}])(?:with|using|by|mit|con|avec|com|с|با)\s+(?:(?:the|a|this|dem|der|el|la|le|une?|o|uma)\s+)?$|(?:^|\s)(?:و?ب|و?بال)$|[加设設用]$/iu;
/** "this locked pdf": how the file that came is, which asks for no new lock. */
export const LOCKED_STATE_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-password.utility.spec
  /(?<![\p{Script=Latin}\p{N}])(?:pass(?:word)?[- ])?(?:locked|protected|encrypted|gesperrt\p{L}*|geschützt\p{L}*|verschlüsselte\p{L}*|protegid[ao]s?|bloquead[ao]s?|cifrad[ao]s?|protégée?s?|verrouillée?s?|protett[ao]|bloccat[ao])(?![\p{Script=Latin}\p{N}])|محمي|مقفول|مشفر|قفل شده|रक्षित|保護された|ロックされた|受保护|受保護|加密的|已加密|защищ[её]нн\p{L}*|заблокированн\p{L}*|ที่ล็อก/giu;
