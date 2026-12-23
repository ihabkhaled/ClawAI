import type {
  FileEditTokenKind,
  FileEditVocabulary,
  FileEditWordClass,
} from '../types/file-edit-words.types';

/**
 * The words of a short change of a file ("first 10 seconds only", "لفها يمين", "lock it"). A message is
 * read with all lists at once, because people mix them ("resize الصورة 800"), and one word none of them
 * knows makes it ordinary chat. So a word belongs here only when it says part of such a request.
 */
export const FILE_EDIT_ARABIC: FileEditVocabulary = {
  endings: {
    object:
      'ها, ه, هم, هن, ن, يها, يه, يهم, هالي, هولي, هملي, هولنا, هالنا, لي ياه, لي ياها, لي اياه, لي اياها, ه لي, ها لي',
    plain: ', لي, ي, يلي, لنا',
  },
  on: 'علي, عليه, عليها, عليهم, ع, عل, له, لها, لهم',
  get: 'هات~, عايز~, عاوز~, ابي, ابيه, ابيها, ابغي, ابغيه, ابغيها, بدي, اريد~, محتاج~, اعطني, اعطيني, عطني, عطيني, ادي~, اديني, طلع~, استخرج~, خد~, خذ~',
  keep: 'سيب~, خلي~, خل~, اترك~',
  remove: 'شيل~, احذف~, امسح~, امحي~, امح~, ازل, ازيل~',
  cut: 'قص~, اقطع~',
  rotate:
    'لفها!, لفه!, لفهالي!, لفلي ياها!, لفيها!, دورها!, دوره!, دورهالي!, برمها!, برمه!, برميها!, اقلبها!',
  turn: 'لف, لفي, لفلي, ادر, برم, دوران',
  merge: 'ادمج~, دمج, ضم~, يدمج~',
  lock: 'قفل بباسورد, احميه بباسورد, احميها بباسورد, احمي~, تشفير, شفر~',
  close: 'اقفل~, سكر~',
  make: 'اعمل~, سوي~, سو~, حول~, اعملي~',
  put: 'حط~, حطله!, حطلها!, ضع~, ضيف~, اضف~',
  send: 'ابعت~, ابعث~, ارسل~, طرش~, دز~',
  sound: 'صوت',
  image: 'صوره, صورتي',
  video: 'فيديو, مقطع',
  page: 'صفحه, صفحات',
  pages2: 'صفحتين',
  second: 'ثانيه, ثواني, ثوان',
  seconds2: 'ثانيتين',
  minute: 'دقيقه, دقايق, دقائق',
  minutes2: 'دقيقتين',
  file: 'ملف, ملفات, ملفين, فايل, فايلات, فايلين, مستند, ملفي',
  password:
    'باسورد, باسوورد, باسورود, رقم سري, الرقم السري, كلمه سر, كلمه السر, كلمه مرور, كلمه المرور',
  email: 'ايميل, ايميلي, ميل, ميلي, بريد, بريدي, البريد الالكتروني, بريدي الالكتروني',
  width: 'عرض, عرضها, عرضه',
  height: 'طول, طولها, طوله, ارتفاع, ارتفاعها',
  resize: 'مقاس, مقاسها',
  shrink: 'صغر~, كبر~',
  only: 'بس, فقط',
  first: 'اول, اولي, اولانيه',
  from: 'من',
  to: 'ل, الي, لحد, لغايه, حتي',
  into: 'في, ف, جوا',
  right: 'يمين',
  left: 'شمال, يسار',
  degrees: 'درجه, درجات',
  pixels: 'بكسل, بيكسل',
  together: 'سوا, مع بعض, مع بعضهم, كلهم',
  it: 'ياه, ياها, ياهن, ياهم, اياه, اياها',
  this: 'ده, دي, دا, دول, هذا, هذه, هذي, هاي, هاد, هدول, هذول, هيدا',
  my: 'بتاعي, بتاعتي, بتوعي, حقي, حقتي, تبعي, تبعتي, الخاص بي, مالي',
  me: 'لي, ليا, الي',
  small:
    'لو سمحت, لو سمحتي, من فضلك, بليز, بلييز, معلش, طيب, يلا, اوك, اوكي, ياريت, يا ريت, ال, ب, كده, هيك, خالص',
  modal: 'ممكن, تقدر, ينفع, فيك',
  where: 'فين, وين, اين',
  numbers:
    'واحد 1, واحده 1, اتنين 2, اثنين 2, تلات 3, تلاته 3, ثلاث 3, ثلاثه 3, اربع 4, اربعه 4, خمس 5, خمسه 5, ست 6, سته 6, سبع 7, تمن 8, تسع 9, عشر 10, عشره 10, نص 0.5',
};

/** Typed as it sounds; matched by its sound, so one spelling of a word is enough. */
export const FILE_EDIT_FRANCO: FileEditVocabulary = {
  endings: {
    object: 'ha, aha, iha, ho, o, oh, hom, hum, haly, holy, homly, iih, eh, lo, lha',
    plain: ', ly, i, ily, lna',
  },
  get: 'hat~, 3ayez~, 3aiz~, 3awez~, 3awz~, 3ayza, 3awza, tala3~, talla3~, edeny, khod~',
  keep: 'seb~, sib~, khali~, 5ali~',
  remove: 'sheel~, shil~, sheyel~, emsa7~, 2ems7~, 2emsa7~, ems7~, e7zef~, a7zef~, 2e7zef~',
  cut: '2oss~, 2os~, oss~, 2ot3~, 2ata3~',
  rotate: 'lefha!, lefaha!, lefo!, lefho!, lefhaly!, dawarha!, dawrha!, lafefha!',
  turn: 'lef, leff, lefely',
  merge: 'edmeg~, edmg~, 2edmeg~, admeg~, idmig~',
  close: '2efel~, 2fel~, e2fel~, a2fel~, 2efl~, e2fl~',
  make: 'e3mel~, e3ml~, 2e3mel~, a3mel~, 3mel~',
  put: '7ot~, 7otelo!',
  send: 'eb3at~, eb3t~, ab3at~, 2eb3at~, ib3at~, 2b3at~',
  sound: 'sot, soot, sout, elsot',
  image: 'soora, sora, sura',
  page: 'saf7a, saf7at, saf7et, saf7t, safha',
  pages2: 'saf7eten, saf7etein, saf7tein',
  second: 'sanya, sania, thanya, sawany, sawani, thawany',
  seconds2: 'sanyeten, sanyetein',
  minute: 'de2e2a, d2e2a, da2e2a, d2i2a, da2ay2, de2ay2, d2aye2',
  minutes2: 'de2e2ten, d2e2ten, de2e2tein',
  file: 'malaf, malafat, malafen, malafein',
  password: 'basword, bassword, basoord',
  email: 'emaily, emeel, imail, elmail',
  only: 'bas, bs, bass',
  first: 'awel, awl, awwel, awal',
  from: 'men, mn, min',
  to: 'le, l, li, la7ad, le7ad, lel, ela',
  into: 'f, fe, fi',
  on: '3ala, 3al, 3aleh, 3alih, 3aleeh, 3aleha, 3aliha',
  right: 'yemen, yemeen, yamen, ymin, ymeen, yemin, lelyemen',
  left: 'shemal, shmal, shimal, yasar',
  degrees: 'daraga, darga',
  pixels: 'bixel, biksel',
  together: 'sawa, ma3 ba3d',
  this: 'da, dah, de, di, dol, dool',
  my: 'bta3y, bta3i, betaa3y, btaa3y, bta3ty, beta3y, betaa3i',
  me: 'lya, leya',
  small: 'el, il, al, b, be, bel, law sama7t, lw sm7t, law sam7t, plz, pls, kda, keda, tyb, yalla',
  modal: 'momken, mumkin',
  where: 'fen, fein, feen, wen, wein, ween',
  numbers:
    'wa7ed 1, wa7da 1, etnen 2, talat 3, talata 3, arba3 4, khamas 5, khamsa 5, 3ashr 10, nos 0.5',
};

/** English, and what is typed the same in all of them. */
export const FILE_EDIT_ENGLISH: FileEditVocabulary = {
  get: 'want, need, give, get, extract, take',
  keep: 'keep, leave',
  remove: 'remove, delete, drop, get rid of',
  cut: 'cut, trim, cut off, trim off, chop off, cut out',
  rotate: 'rotate',
  turn: 'turn, spin',
  merge: 'merge, combine, join',
  lock: 'lock, protect, password protect, encrypt',
  resize: 'resize, resize to, scale',
  shrink: 'shrink',
  make: 'make, set, do',
  put: 'put, add',
  send: 'send, forward',
  sound: 'audio, sound, soundtrack',
  image: 'image, photo, picture, pic, img',
  video: 'video, clip, vid',
  page: 'page, pages, pg',
  second: 'second, seconds, sec, secs, s',
  minute: 'minute, minutes, min, mins',
  file: 'file, files, document, documents, doc',
  password: 'password, passcode',
  email: 'email, mail, e-mail, inbox',
  width: 'width, wide',
  height: 'height, high, tall',
  only: 'only, just',
  first: 'first, 1st',
  from: 'from, of',
  to: 'to, till, until, through',
  into: 'into, in, as',
  on: 'on',
  right: 'right, clockwise',
  left: 'left, counterclockwise, anticlockwise, counter clockwise',
  degrees: 'degrees, degree, deg, °',
  pixels: 'pixels, pixel, px',
  together: 'together, all',
  it: 'it, them',
  this: 'this, these, that, those',
  my: 'my',
  me: 'me, myself, i, for me',
  small: 'the, a, an, please, pls, plz, by, with, ok, okay, now, and, off',
  modal: 'can you, could you, can u, would you',
  where: "where is, where's, wheres, where are",
  numbers:
    'one 1, single 1, two 2, both 2, three 3, four 4, five 5, six 6, seven 7, eight 8, nine 9, ten 10, half 0.5',
};

/** The nouns Arabic glues "the", "to", "with" and "on" to. */
export const FILE_EDIT_NOUNS: ReadonlySet<FileEditTokenKind> = new Set<FileEditTokenKind>([
  'sound',
  'image',
  'video',
  'page',
  'pages2',
  'second',
  'seconds2',
  'minute',
  'minutes2',
  'file',
  'password',
  'email',
  'right',
  'left',
  'first',
  'format',
  'number',
]);

/** What a glued letter says before such a noun. Longest first. */
export const FILE_EDIT_PREFIXES: readonly (readonly [
  letters: string,
  kind: FileEditWordClass,
  definite: boolean,
])[] = [
  ['وال', 'small', true],
  ['بال', 'small', true],
  ['فال', 'into', true],
  ['عال', 'on', true],
  ['هال', 'this', true],
  ['لل', 'to', true],
  ['ال', 'small', true],
  ['ل', 'to', false],
  ['ب', 'small', false],
  ['ف', 'into', false],
  ['ع', 'on', false],
];

const kinds = (...allowed: FileEditTokenKind[]): ReadonlySet<FileEditTokenKind> => new Set(allowed);

/** What may stand in each request. One other word, and it is not that request. */
export const FILE_EDIT_ALLOWED = {
  sound: kinds(
    ...([
      'sound',
      'only',
      'get',
      'keep',
      'make',
      'me',
      'from',
      'video',
      'file',
      'this',
      'it',
    ] as const),
    ...(['small', 'format'] as const),
  ),
  trim: kinds(
    ...([
      'first',
      'number',
      'second',
      'minute',
      'only',
      'get',
      'keep',
      'make',
      'remove',
      'cut',
    ] as const),
    ...([
      'from',
      'to',
      'into',
      'sound',
      'video',
      'file',
      'format',
      'this',
      'it',
      'me',
      'small',
    ] as const),
  ),
  pages: kinds(
    ...(['page', 'number', 'first', 'from', 'to', 'only', 'get', 'keep', 'remove', 'cut'] as const),
    ...(['file', 'format', 'this', 'it', 'my', 'me', 'small'] as const),
  ),
  betweenPages: kinds('to', 'page'),
  rotate: kinds(
    ...([
      'get',
      'rotate',
      'turn',
      'make',
      'right',
      'left',
      'number',
      'degrees',
      'to',
      'on',
      'image',
    ] as const),
    ...(['video', 'file', 'format', 'this', 'it', 'my', 'me', 'small'] as const),
  ),
  merge: kinds(
    ...([
      'get',
      'merge',
      'make',
      'number',
      'file',
      'format',
      'image',
      'into',
      'to',
      'together',
    ] as const),
    ...(['this', 'it', 'my', 'me', 'small'] as const),
  ),
  lock: kinds(
    ...([
      'get',
      'lock',
      'close',
      'put',
      'make',
      'password',
      'secret',
      'on',
      'to',
      'file',
      'format',
    ] as const),
    ...(['this', 'it', 'my', 'me', 'small'] as const),
  ),
  resize: kinds(
    ...([
      'get',
      'resize',
      'shrink',
      'make',
      'keep',
      'number',
      'size',
      'pixels',
      'width',
      'height',
    ] as const),
    ...(['to', 'image', 'video', 'file', 'format', 'this', 'it', 'my', 'me', 'small'] as const),
  ),
  email: kinds(
    ...(['send', 'get', 'email', 'on', 'to', 'file', 'format', 'image', 'video', 'my'] as const),
    ...(['this', 'it', 'me', 'small'] as const),
  ),
} as const;

// invariant(unit): the longest phrase of the lists, in words
export const FILE_EDIT_PHRASE_WORDS = 3;
/** What Arabic puts before a verb after "can you" and "I want to": "ممكن تلفها", "عايز الفها". */
export const FILE_EDIT_VERB_PREFIX = /^(?:[تا]|t[ae]?|a)(?=.{2})/u;
export const FILE_EDIT_VERBS: ReadonlySet<FileEditTokenKind> = new Set<FileEditTokenKind>([
  ...(['get', 'keep', 'remove', 'cut', 'rotate', 'turn', 'merge', 'lock', 'close'] as const),
  ...(['resize', 'shrink', 'make', 'put', 'send'] as const),
]);
/** "I want to send it by email" is to somebody else, unless the address is the user's own. */
export const FILE_EDIT_MY_EMAIL = /^(?:ايميلي|ميلي|بريدي.*|emaily)$/u;
/** "This email" in English; the other languages say "this" after it, or glued to it. */
export const FILE_EDIT_THIS_BEFORE = /^(?:this|these|that|those)$/u;
/** Arabic says two of a thing in one word. */
export const FILE_EDIT_PAIRS: ReadonlyMap<FileEditTokenKind, FileEditWordClass> = new Map([
  ['pages2', 'page'],
  ['seconds2', 'second'],
  ['minutes2', 'minute'],
]);
// invariant(unit): seconds in a minute
export const FILE_EDIT_MINUTE_SEC = 60;
/** Quarter turns; any other angle is not one the engines make. */
export const FILE_EDIT_TURNS: ReadonlyMap<number, 90 | 180 | 270> = new Map([
  [90, 90],
  [180, 180],
  [270, 270],
]);

/** Words, "800x600", "3-7" and a question mark; everything else only separates. */
export const FILE_EDIT_RUN = /[\p{L}\p{N}_°][\p{L}\p{M}\p{N}_'’°]*|[?؟]|[-–](?=\s*\d)/gu;
/** At least three digits a side: "2x2", "16x9" and "4x6" are a grid, a ratio and a print. */
export const FILE_EDIT_SIZE = /^(\d{3,5})[x×*](\d{3,5})$/u;
export const FILE_EDIT_SIZE_GAPS = /(\d{3,5})\s*[x×*]\s*(\d{3,5})/gu;
export const FILE_EDIT_NUMBER_AND_UNIT = /^(\d{1,5})(px|s|sec|secs|min|mins)$/u;
export const FILE_EDIT_NUMBER = /^\d{1,5}$/u;
export const FILE_EDIT_SECRET = /^secret_\d{1,3}$/u;
/** "العقد" is "عقد" with "the" on it. */
export const FILE_EDIT_ARTICLE = /^ال(?=.{2})/u;
export const FILE_EDIT_ARABIC_SCRIPT = /\p{Script=Arabic}/u;

/**
 * "Where is the config file" is about a program, not about something the user stored. Compared with
 * the word as normalised, without its article.
 */
export const FILE_PROGRAM_FILE_WORDS: ReadonlySet<string> = new Set(
  [
    'config, configuration, conf, settings, setting, preferences, log, logs, hosts, host, env, system, cache',
    'temp, temporary, tmp, save, saved, savegame, lock, swap, package, ini, registry, profile, source, header',
    'key, license, manifest, build, makefile, docker, dockerfile, compose, crash, dump, error, git, gitignore',
    'ssh, bashrc, zshrc, game, plugin, theme, mod, mods, startup, boot, driver, dll, exe, batch, script, main',
    'index, output, input, download, downloads, upload, uploaded, attached, last, first, new, old, other, same',
    'wsl, wslconfig, npmrc, php, java, python, class, test, migration, schema, service, module, dotfile, page',
    'كونفيج, كونفج, اعدادات, لوج, لوجات, هوست, هوستس, نظام, سيستم, كاش, مؤقت, موقت, سيرفر, برنامج, لعبه, سيف',
    'كود, سورس, مفتاح, ترخيص, تثبيت, تشغيل, تعريف, تعريفات, ويندوز, داتا, داتابيز, اكسس, سكريبت, تحديث, قديم',
    'today, yesterday, tomorrow, النهارده, نهارده, امبارح, بكره, يوم, اسبوع, شهر, انهارده, naharda',
    'جديد, اخير, اول, تاني, ثاني, مضغوط, مرفق, تمبليت, بلجن, ثيم, اندكس, بيلد, باك اب, باكب',
  ]
    .join(', ')
    .split(', '),
);
/** A one-letter name finds everything. */
// invariant(security): the shortest name a library search starts from on words alone
export const FILE_EDIT_MIN_NAME = 3;
