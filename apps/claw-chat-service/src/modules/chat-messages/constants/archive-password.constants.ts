import type { PasswordValues } from '../types/archive-password.types';

/** "password" as users write it, in the product's languages. All global, for `matchAll`. */
export const ARCHIVE_PASSWORD_LABEL_PATTERNS: readonly RegExp[] = [
  /\bpass[ -]?(?:word|code|phrase)\b/giu,
  /\bpass(?=[:=])/giu,
  /\bpwd\b/giu,
  /\bpw(?=[:=])/giu,
  /mot de passe|contraseña|\bclave\b|\bsenha\b|passwort|kennwort/giu,
  /parola d'ordine|парол(?:ь|я|ю|ем|е)(?!\p{L})|पासवर्ड|รหัสผ่าน|密码|密碼|口令|パスワード/giu,
  /پسورد|گذرواژه|رمز عبور|رمز المرور|رمز السر|رمز/gu,
  /كلمة السر|كلمه السر|كلمة سر|كلمه سر/gu,
  /كلمة المرور|كلمه المرور|كلمة مرور|كلمه مرور/gu,
  /الباسورد|الباسوورد|باسورد|باسوورد/gu,
  /الرقم السري|رقم السري/gu,
];

/** Words that mean an archive is being talked about, for redaction when no file is attached. */
export const ARCHIVE_WORD_PATTERN =
  /\b(?:zip|7z|7zip|rar|tar|archive|unzip|extract)\b|\.(?:zip|7z|7zip|rar|tar|gz)\b|مضغوط|الأرشيف|فك الضغط|压缩|圧縮/iu;

/** Words that may stand between the label and the password. */
export const ARCHIVE_PASSWORD_FILLERS: ReadonlySet<string> = new Set([
  'is',
  'it',
  "it's",
  'its',
  'are',
  'the',
  'a',
  'an',
  'for',
  'of',
  'to',
  'this',
  'that',
  'these',
  'here',
  'file',
  'files',
  'archive',
  'zip',
  '7z',
  'rar',
  'tar',
  '7zip',
  '7-zip',
  'my',
  'be',
  'should',
  'will',
  'as',
  'set',
  'هي',
  'هو',
  'هى',
  'بتاع',
  'بتاعه',
  'بتاعته',
  'الملف',
  'للملف',
  'es',
  'est',
  'ist',
  'le',
  'la',
  'el',
  'de',
  'der',
  'die',
  'das',
  'это',
  'är',
  'é',
  'est:',
]);

/** Words that follow a label in ordinary talk and are never taken for the password. */
export const ARCHIVE_PASSWORD_STOPWORDS: ReadonlySet<string> = new Set([
  'protect',
  'protecting',
  'protected',
  'protection',
  'lock',
  'encrypt',
  'wrong',
  'correct',
  'right',
  'required',
  'needed',
  'missing',
  'same',
  'new',
  'old',
  'attached',
  'above',
  'below',
  'please',
  'and',
  'or',
  'but',
  'so',
  'then',
  'extract',
  'open',
  'unzip',
  'again',
  'before',
  'from',
  'with',
  'i',
  'you',
  'we',
  'me',
  'not',
  'no',
  'yes',
  'in',
  'on',
  'earlier',
  'given',
  'gave',
  'sent',
  'what',
  'which',
  'المحمي',
  'محمي',
  'نفس',
  'نفسه',
  'your',
  'choice',
  'any',
  'broken',
  'stored',
  // "password validation", "reset password email": the label names a thing, no value follows.
  'validation',
  'validator',
  'field',
  'input',
  'form',
  'reset',
  'email',
  'manager',
  'policy',
  'rules',
  'hashing',
  'hash',
  'salt',
  'strength',
  'page',
  'change',
  'recovery',
  'generator',
  'length',
  'check',
  'storage',
  'encryption',
  'authentication',
  'auth',
  'login',
  'flow',
  'link',
  'expiry',
  'expiration',
  'screen',
  'button',
  'dialog',
  // "the password is incorrect" reports on a password; it does not give one.
  'incorrect',
  'invalid',
  'expired',
  'unknown',
  'empty',
  'lost',
  'weak',
  'strong',
  'long',
  'short',
  'too',
  'case',
  'there',
  'gone',
  'secret',
  'different',
  'important',
  'irrelevant',
  'visible',
  'saved',
  'optional',
  'mandatory',
  // Type and literal names in pasted code.
  'confirmation',
  'validated',
  'hashed',
  'encrypted',
  'checked',
  'generated',
  'configured',
  'handled',
  'defined',
  'verified',
  'managed',
  'used',
  'kept',
  'salted',
  'leaked',
  'exposed',
  'compromised',
  'changed',
  'support',
  'الخطأ',
  'الخطا',
  'التحقق',
  'confirm',
  'toggle',
  'meter',
  'masking',
  'visibility',
  'autocomplete',
  'instead',
  'only',
  'based',
  'fields',
  'غلط',
  'خطأ',
  'خطا',
  'خاطئة',
  'خاطئه',
  'صحيحة',
  'صح',
  'مش',
  'ليست',
  'غير',
  'string',
  'number',
  'boolean',
  'null',
  'undefined',
  'true',
  'false',
]);

/** A one-word reply that names a format answers "which format?", not "which password?". */
export const ARCHIVE_FORMAT_WORD_PATTERN = /^\.?(?:zip|7z|7zip|7-zip|rar|tar)[.!]?$/iu;

/** Words after "password" that name a format, a size or a version, never a password. */
export const ARCHIVE_NOT_PASSWORD_PATTERNS: readonly RegExp[] = [
  /^(?:aes-?(?:128|192|256)|utf-?(?:8|16)|base64|sha-?(?:1|256|512)|h\.?26[45]|mp[34])$/iu,
  /^\d+(?:st|nd|rd|th|kb|mb|gb|tb|px|fps)?$/iu,
  /^v?\d+\.[\d.]*\d$/iu,
];

/** A file name, a link or a mail address is not a password. */
export const ARCHIVE_FILE_NAME_PATTERN =
  /\.(?:zip|7z|7zip|rar|tar|gz|tgz|bz2|xz|txt|md|pdf|docx?|xlsx?|pptx?|csv|json|xml|png|jpe?g|gif|webp|svg|mp3|mp4|js|ts|py|java|html?|css)$/iu;
export const ARCHIVE_LINK_OR_MAIL_PATTERN = /^(?:https?:\/\/|www\.)|^[^\s@]+@[^\s@]+\.[a-z]{2,}$/iu;

export const ARCHIVE_WRAPPER_START_PATTERN = /^[("'`«“‘[{<]+/u;
export const ARCHIVE_WRAPPER_END_CHAR_PATTERN = /[)"'`»”’\]}>.,;:،؛。，、]/u;

/** A part in quotes or brackets, after a space or the start. One group each. */
export const ARCHIVE_QUOTED_PATTERNS: readonly RegExp[] = [
  /(?<=^|[\s:=(（])"([^"\n]{1,99})"/gu,
  /(?<=^|[\s:=(（])'([^'\n]{1,99})'/gu,
  /(?<=^|[\s:=(（])`([^`\n]{1,99})`/gu,
  /(?<=^|[\s:=(（])“([^”\n]{1,99})”/gu,
  /(?<=^|[\s:=(（])«([^»\n]{1,99})»/gu,
  /(?<=^|[\s:=(（])[(（]([^\s()（）]{1,99})[)）]/gu,
];

/** How far past the label a filler word may push the password. */
export const ARCHIVE_WORDS_AFTER_LABEL = 6;

/** Between a label and its value these say "the value is": "password is", "كلمة السر هي". */
export const ARCHIVE_PASSWORD_COPULAS: ReadonlySet<string> = new Set([
  'is',
  'be',
  'هي',
  'هو',
  'هى',
  'es',
  'est',
  'ist',
  'é',
  'это',
  'وهي',
  'وهو',
  'اهي',
  'أهي',
  'هاهي',
]);
export const ARCHIVE_PASSWORD_CONNECTOR_PATTERN = /^(?:=>|->|[:=：]|[-–—](?=\s)|是|为|為|は)/u;

/** A password value ends before these words. */
export const ARCHIVE_CLAUSE_JOINERS: ReadonlySet<string> = new Set([
  'and',
  'then',
  'please',
  'so',
  'now',
  'thanks',
  'for',
  'to',
  'with',
  'if',
  'that',
  'which',
  'but',
  'or',
  'extract',
  'open',
  'unzip',
  'make',
  'و',
  'ثم',
]);
export const ARCHIVE_CLAUSE_END_PATTERN = /[,;.!?،؛。，]$/u;

/** A label after one of these hands a password over: "with password sunshine". */
export const ARCHIVE_GIVING_WORDS: ReadonlySet<string> = new Set([
  'with',
  'using',
  'use',
  'set',
  'add',
  'and',
  'here',
  'mit',
  'con',
  'avec',
  'com',
  'с',
]);
export const ARCHIVE_GIVING_END_PATTERN = /(?:^|[,.;:!?،؛。，(\n])$/u;
export const ARCHIVE_ARTICLE_END_PATTERN = /(?:^|\s)(?:the|a|an)\s*$/iu;

/** "Made#up77 is the password": the words between the value and its label. */
export const ARCHIVE_VALUE_LINKS: ReadonlySet<string> = new Set(['is', 'as']);
export const ARCHIVE_LINK_ARTICLES: ReadonlySet<string> = new Set([
  'the',
  'its',
  'my',
  'a',
  'our',
  'their',
]);
// invariant(security): how much text around a label is read, which bounds the work per message.
export const ARCHIVE_PASSWORD_WINDOW_CHARS = 400;

/** "here is the password, extract it: X". The value must look like one. */
export const ARCHIVE_VALUE_AFTER_COLON_PATTERN = /^[^.!?\n]{0,60}?[:：]\s*(\S+)/u;

/** What a secret of several words ends in: "Summer 2024!". */
export const ARCHIVE_SECRET_MARK_PATTERN = /[\d!@#$%^&*]/u;
// invariant(security): how far an unquoted passphrase is read; a parsing rule, not a tunable.
export const ARCHIVE_PHRASE_MAX_WORDS = 4;

/** Words a reply to our password question may start or end with around the password. */
export const ARCHIVE_REPLY_LEADINS: ReadonlySet<string> = new Set([
  'it',
  "it's",
  'its',
  'is',
  'the',
  'here',
  'هي',
  'هو',
]);
export const ARCHIVE_REPLY_TAILS: ReadonlySet<string> = new Set(['please', 'thanks']);

/** One-word replies, and openings, that are talk and never a password. */
export const ARCHIVE_REPLY_STOPWORDS: ReadonlySet<string> = new Set([
  'تمام',
  'نعم',
  'لا',
  'حسنا',
  'حسناً',
  'شكرا',
  'شكراً',
  'موافق',
  'continue',
  'proceed',
  'go',
  'done',
  'sure',
  'ok',
  'okay',
  'thanks',
  'thank',
  'no',
  'yes',
  'cancel',
  'stop',
  'why',
  'what',
  'how',
  'hello',
  'hi',
  'help',
  'retry',
  'again',
  'sorry',
  'for',
  'so',
  'with',
  'to',
  'in',
  'on',
  'try',
  'use',
  'make',
]);
export const ARCHIVE_WHOLE_QUOTED_PATTERN = /^["'`“«](.{1,99})["'`”»]$/u;

/** Pasted code, not a password: a call, an empty string, or `req.body.password`. */
export const ARCHIVE_CODE_CALL_PATTERN = /^(?:[a-z_$][\w$.]*\(|["']{2})/iu;
export const ARCHIVE_CODE_NAME_PATTERN = /^[a-z_$][\w$]*\??;?$/iu;
/** Glued to the value in Japanese: "パスワードはXです". */
export const ARCHIVE_SENTENCE_TAIL_PATTERN = /(?:です|だ)$/u;

/** A shorter value would blank half of every message it is taken out of. */
export const ARCHIVE_PASSWORD_MIN_CHARS = 3;
// invariant(security): the shortest letters-and-digits value taken after "lock with" when only the file stands before it ("xl-91").
export const ARCHIVE_ORDERED_MIXED_MIN_CHARS = 4;
// invariant(security): the shortest letters-and-digits word taken as a password with no order beside it; a parsing rule.
export const ARCHIVE_MIXED_MIN_CHARS = 6;

export const ARCHIVE_NO_PASSWORD_READING: PasswordValues = { clear: [], hidden: [] };

/** Talk around a password in a reply: "sure, X", "here you go: X", "X extract it". */
export const ARCHIVE_REPLY_TALK: ReadonlySet<string> = new Set([
  'pass',
  'pw',
  ...ARCHIVE_REPLY_LEADINS,
  ...ARCHIVE_REPLY_TAILS,
  'try',
  'use',
  'sure',
  'you',
  'go',
  'ok',
  'okay',
  'yes',
  'now',
  'extract',
  'open',
  'unzip',
  'with',
  'this',
  'then',
  'and',
  'اهي',
  'أهي',
  'هاهي',
  'وهي',
  'استخدم',
  'جرب',
  'نعم',
  'تمام',
]);

/** The words of a message. Scripts written without spaces end a word, so a value in them stands alone. */
export const ARCHIVE_TOKEN_PATTERN =
  /[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}，。、：]+/gu;
export const ARCHIVE_TOKEN_LABEL_PATTERN = /^(?:pass(?:word|code|phrase)?|pwd|pw)[:=]+/iu;
export const ARCHIVE_QUESTION_PATTERN = /[?？؟]\s*$/u;
export const ARCHIVE_QUESTION_CHAR_PATTERN = /[?？؟]/u;
export const ARCHIVE_WORD_CHAR_PATTERN = /[\p{L}\p{N}_]/u;
export const ARCHIVE_UNSPACED_SCRIPT_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Hangul}]/u;
/** "password-protected": the label is half of a word, so no value follows it. */
export const ARCHIVE_COMPOUND_PATTERN = /^-\p{L}/u;
/** "name, password, age": a list, where the next plain word is not a value. */
export const ARCHIVE_LIST_PATTERN = /^\s*[,，،]/u;

/** Only these mark a word as password-like on sight: not the - . _ / of iPhone-15 or user_id2. */
export const ARCHIVE_MIXED_SYMBOL_PATTERN = /[!@#$%^&*~]/u;
/** "pass X" and "pw X": too common as words, so read only beside an archive, and only a shaped X. */
export const ARCHIVE_SHORT_LABEL_PATTERN = /\b(?:pass|pw)[ \t]+(\S+)/giu;
/** Courtesies that may follow a value that still ends the message. */
export const ARCHIVE_CLOSING_WORDS: ReadonlySet<string> = new Set([
  'please',
  'Please',
  'thanks',
  'Thanks',
  'شكرا',
  'شكراً',
]);
export const ARCHIVE_DIGITS_PATTERN = /^\d{4,}$/u;
