import { FileFormat } from '@claw/shared-types';

import { AnswerWord } from '../enums/answer-word.enum';

/**
 * The closed vocabulary of a short answer, in the 13 UI languages and Arabic in Latin letters. Read
 * only while a question of ours is open, and only when every word of the message is in it: one
 * unknown word makes the message a request of its own. Written as `answerText` leaves them:
 * lower case, no accents, no apostrophes.
 */
const YES_WORDS: readonly string[] = [
  ...['yes', 'y', 'ye', 'yep', 'yup', 'yea', 'yeah', 'yess', 'sure', 'ok', 'okay', 'okey', 'k'],
  ...['kk', 'fine', 'right', 'correct', 'exactly', 'absolutely', 'definitely', 'certainly'],
  ...['of course', 'agreed', 'i agree', 'confirm', 'confirmed', 'i confirm', 'do it', 'go ahead'],
  ...['go for it', 'proceed', 'i do', 'i am', 'it is', 'thats right', 'alright', 'all right'],
  ...['نعم', 'اه', 'ايوه', 'ايوا', 'اي', 'تمام', 'موافق', 'موافقه', 'اوك', 'اوكي', 'اكيد'],
  ...['طبعا', 'ماشي', 'حاضر', 'صح', 'بالتاكيد', 'اجل', 'بلي', 'يلا'],
  ...['aywa', 'aiwa', 'ewa', 'tamam', 'mashy', 'mashi', 'akeed', 'tab3an', 'na3am', 'naam'],
  ...['ja', 'jawohl', 'jep', 'klar', 'gerne', 'naturlich', 'genau', 'bestatigen', 'bestatigt'],
  ...['einverstanden', 'mach das', 'mach es'],
  ...['si', 'claro', 'vale', 'confirmar', 'confirmo', 'correcto', 'por supuesto', 'de acuerdo'],
  ...['dale', 'adelante', 'hazlo'],
  ...['بله', 'بلی', 'اره', 'اری', 'تایید', 'باشه', 'حتما', 'البته', 'موافقم', 'درسته'],
  ...['oui', 'ouais', 'daccord', 'd accord', 'confirmer', 'confirme', 'bien sur', 'vas y', 'exact'],
  ...['हाँ', 'हां', 'जी', 'ठीक है', 'ठीक', 'पुष्टि', 'बिल्कुल', 'सही', 'haan', 'han', 'ji'],
  ...['theek hai', 'thik hai', 'bilkul'],
  ...['certo', 'certamente', 'va bene', 'conferma', 'confermo', 'esatto', 'fallo'],
  ...[
    'はい',
    'うん',
    'ええ',
    'そうです',
    'もちろん',
    '確認',
    '確認しました',
    '了解',
    'わかりました',
  ],
  ...['お願いします', 'お願い', 'オーケー'],
  ...['sim', 'claro que sim', 'pode', 'pode sim', 'com certeza', 'isso', 'ta bom', 'tudo bem'],
  ...['да', 'ага', 'угу', 'конечно', 'подтверждаю', 'давай', 'хорошо', 'ладно', 'ок'],
  ...['согласен', 'согласна', 'верно', 'точно'],
  ...['ใช่', 'ตกลง', 'ได้', 'ยืนยัน', 'โอเค', 'แน่นอน'],
  ...['是', '是的', '对', '對', '好', '好的', '确认', '確認', '可以', '行', '嗯', '当然', '當然'],
  ...['没问题', '沒問題', '同意'],
  ...['👍', '✅', '👌', '✔'],
];

const NO_WORDS: readonly string[] = [
  ...[
    'no',
    'n',
    'nope',
    'nah',
    'not',
    'never',
    'dont',
    'do not',
    'doesnt',
    'isnt',
    'arent',
    'cant',
  ],
  ...['cannot', 'cancel', 'stop', 'keep', 'keep it', 'never mind', 'nevermind', 'forget it'],
  ...['leave it', 'no thanks'],
  ...['لا', 'لاء', 'مش', 'ليس', 'ليست', 'ليسوا', 'ما', 'مو', 'مب', 'غير', 'الغاء', 'الغي'],
  ...['الغيه', 'خلاص', 'بلاش', 'سيبه', 'سيبها', 'سيبهم', 'la2', 'laa', 'msh', 'mesh', 'mish'],
  ...['balash', 'khalas'],
  ...['nein', 'nee', 'nicht', 'kein', 'keine', 'niemals', 'abbrechen', 'behalten', 'stopp', 'lass'],
  ...['nunca', 'cancelar', 'cancela', 'dejalo', 'olvidalo'],
  ...['نه', 'خیر', 'لغو', 'نیست', 'نکن'],
  ...['non', 'pas', 'ne', 'jamais', 'annuler', 'annule', 'garde', 'laisse', 'laisse tomber'],
  ...['नहीं', 'नही', 'ना', 'मत', 'रद्द', 'रद्द करो', 'रहने दो', 'nahi', 'nahin', 'nai'],
  ...['mai', 'annulla', 'lascia', 'lascia stare', 'lascia perdere'],
  ...[
    'いいえ',
    'いえ',
    'いや',
    '違う',
    '違います',
    'キャンセル',
    'やめて',
    '結構です',
    'だめ',
    'ダメ',
  ],
  ...['ない', 'ではない', 'じゃない', 'ではありません', 'じゃありません'],
  ...['nao', 'deixa', 'deixa pra la'],
  ...['нет', 'не', 'не надо', 'отмена', 'отмени', 'оставь', 'никогда'],
  ...['ไม่', 'ไม่ใช่', 'ไม่ต้อง', 'ยกเลิก', 'อย่า'],
  ...['不', '不是', '不用', '不要', '不行', '不可以', '取消', '算了', '没有', '沒有', '别', '別'],
  ...['👎', '❌', '🚫'],
];

const CONDITION_WORDS: readonly string[] = [
  ...['but', 'however', 'although', 'though', 'except', 'unless', 'if', 'only', 'just', 'until'],
  ...['بس', 'لكن', 'الا', 'لو', 'اذا', 'فقط', 'bas'],
  ...['aber', 'wenn', 'falls', 'nur', 'pero', 'excepto', 'solo'],
  ...['اما', 'ولی', 'اگر', 'mais', 'sauf', 'seulement'],
  ...['लेकिन', 'मगर', 'अगर', 'सिर्फ', 'lekin', 'agar', 'tranne', 'soltanto'],
  ...['でも', 'しかし', 'けど', 'ただ', 'もし', 'だけ', 'mas', 'se', 'exceto', 'apenas'],
  ...['но', 'если', 'только', 'кроме', 'แต่', 'ถ้า', '但', '但是', '不过', '不過', '如果', '只'],
];

const OWN_WORDS: readonly string[] = [
  ...['mine', 'my', 'own', 'owner', 'ours', 'our', 'permission', 'the rights', 'myself'],
  ...[
    'ملكي',
    'بتاعي',
    'بتاعتي',
    'بتوعي',
    'حلالي',
    'تبعي',
    'حقي',
    'اذن',
    'بنفسي',
    'beta3i',
    'bta3i',
  ],
  ...['mein', 'meins', 'meine', 'eigenes', 'eigene', 'gehort mir', 'erlaubnis'],
  ...['mio', 'mia', 'mios', 'mi', 'propio', 'propia', 'permiso'],
  ...['مال من', 'مال خودم', 'مال خودمه', 'خودم', 'اجازه'],
  ...['a moi', 'mon', 'ma', 'propre', 'lautorisation', 'autorisation', 'la permission'],
  ...['मेरा', 'मेरी', 'मेरे', 'अपना', 'अनुमति', 'mera', 'meri', 'apna'],
  ...['permesso', 'proprio', 'propria', 'meu', 'minha', 'permissao'],
  ...['私の', '自分の', '僕の', '俺の', '許可', '自作'],
  ...['мое', 'мой', 'моя', 'мои', 'собственное', 'разрешение'],
  ...['ของฉัน', 'ของผม', 'ของเรา', 'อนุญาต', '我的', '自己的', '授权', '授權', '许可', '許可'],
];

const DELETE_WORDS: readonly string[] = [
  ...['delete', 'remove', 'erase', 'احذف', 'احذفه', 'احذفها', 'احذفهم', 'امسح', 'امسحه', 'امسحها'],
  ...['امسحهم', 'loschen', 'losche', 'borrar', 'borra', 'borralo', 'borrala', 'eliminar'],
  ...['elimina', 'eliminalo', 'حذف', 'حذف کن', 'پاک کن', 'supprime', 'supprimer', 'efface'],
  ...['हटा दो', 'हटाओ', 'मिटा दो', 'डिलीट', 'hata do', 'cancella', 'cancellalo'],
  ...['削除', '消して', 'apagar', 'apaga', 'apague', 'excluir', 'удали', 'удалить', 'удалите'],
  ...['ลบ', '删除', '删吧', '删掉', '刪除', '刪掉'],
];

const FILLER_WORDS: readonly string[] = [
  ...[
    'please',
    'pls',
    'plz',
    'thanks',
    'thank you',
    'thx',
    'it',
    'its',
    'is',
    'are',
    'this',
    'that',
  ],
  ...[
    'these',
    'those',
    'them',
    'i',
    'im',
    'am',
    'have',
    'got',
    'the',
    'a',
    'an',
    'one',
    'and',
    'for',
  ],
  ...[
    'me',
    'made',
    'created',
    'filmed',
    'recorded',
    'uploaded',
    'video',
    'videos',
    'audio',
    'sound',
  ],
  ...['song', 'clip', 'recording', 'file', 'content', 'copy', 'to', 'so', 'now', 'get', 'download'],
  ...['fetch', 'send', 'here', 'attached', 'use', 'number'],
  ...['من فضلك', 'لو سمحت', 'لو سمحتي', 'شكرا', 'هو', 'هي', 'ده', 'دي', 'دا', 'هذا', 'هذه', 'انا'],
  ...['الفيديو', 'فيديو', 'الصوت', 'المقطع', 'الملف', 'ملف', 'عندي', 'معايا', 'معاي', 'لدي', 'و'],
  ...['نزله', 'نزلها', 'هاته', 'هاتها', 'حمله', 'حملها', 'اهو', 'اهي', 'تفضل', 'رقم', 'da', 'di'],
  ...['bitte', 'danke', 'es', 'ist', 'das', 'ich', 'habe', 'die', 'der', 'hier', 'und', 'nummer'],
  ...['por favor', 'gracias', 'el', 'la', 'los', 'lo', 'tengo', 'este', 'esta', 'aqui', 'numero'],
  ...['لطفا', 'ممنون', 'این', 'است', 'من', 'دارم', 'ویدیو', 'فایل'],
  ...['sil vous plait', 'sil te plait', 'svp', 'stp', 'merci', 'cest', 'est', 'le', 'les', 'je'],
  ...['jai', 'et', 'voici', 'कृपया', 'धन्यवाद', 'है', 'यह', 'ये', 'वीडियो', 'hai', 'yeh', 'ye'],
  ...['per favore', 'grazie', 'e', 'il', 'ho', 'questo', 'questa', 'ecco'],
  ...[
    'です',
    'ます',
    'ください',
    'して',
    'どうぞ',
    'ありがとう',
    '動画',
    'ビデオ',
    'は',
    'の',
    'を',
    'よ',
  ],
  ...['これ', '番', 'obrigado', 'obrigada', 'o', 'eu', 'tenho', 'aqui esta', 'esse'],
  ...['пожалуиста', 'спасибо', 'это', 'у меня есть', 'я', 'видео', 'фаил', 'и', 'вот', 'номер'],
  ...['ครับ', 'ค่ะ', 'คะ', 'นะ', 'เลย', 'ขอบคุณ', 'วิดีโอ', 'นี้', 'เป็น', 'มี'],
  ...[
    '请',
    '請',
    '谢谢',
    '謝謝',
    '吧',
    '啊',
    '的',
    '了',
    '这',
    '這',
    '个',
    '個',
    '视频',
    '影片',
    '我',
    '有',
  ],
  ...['第', '号', '號'],
];

export const ANSWER_VOCABULARY: ReadonlyMap<string, AnswerWord> = new Map(
  (
    [
      [AnswerWord.FILLER, FILLER_WORDS],
      [AnswerWord.OWN, OWN_WORDS],
      [AnswerWord.DELETE, DELETE_WORDS],
      [AnswerWord.CONDITION, CONDITION_WORDS],
      [AnswerWord.YES, YES_WORDS],
      // Last, so a word two languages share is the more careful one.
      [AnswerWord.NO, NO_WORDS],
    ] as const
  ).flatMap(([kind, words]) => words.map((word) => [word, kind] as const)),
);

/** What may stand around a file type that answers "which format?": "as pdf", "خليها pdf". */
export const FORMAT_FRAME_WORDS: ReadonlySet<string> = new Set([
  ...['as', 'in', 'into', 'make', 'want', 'like', 'would', 'format', 'type', 'document', 'version'],
  ...['عايز', 'عايزه', 'عايزها', 'عاوز', 'عاوزه', 'عاوزها', 'خليها', 'خليه', 'اريد', 'ابغي', 'ابي'],
  ...['صيغه', 'بصيغه', 'ب', 'الي', 'als', 'im', 'ein', 'eine', 'datei', 'mochte', 'will'],
  ...['en', 'como', 'formato', 'quiero', 'un', 'una', 'به', 'صورت', 'فرمت', 'میخوام', 'می خواهم'],
  ...['au', 'comme', 'veux', 'में', 'चाहिए', 'बना दो', 'mein', 'chahiye', 'in formato', 'voglio'],
  ...['come', 'で', 'に', '形式', 'がいい', 'em', 'quero', 'в', 'как', 'формат', 'хочу', 'формате'],
  ...['ไฟล์', 'ขอ', '格式', '用', '要', '成', '文件', '转成', '轉成'],
]);

/** File types as people say them, next to the extensions `resolveFileFormat` knows. */
export const SPOKEN_FORMATS: ReadonlyMap<string, FileFormat> = new Map<string, FileFormat>([
  ...(['word', 'وورد', 'ورد', 'ワード', 'वर्ड', 'เวิร์ด', 'ворд', 'واورد'] as const).map(
    (word) => [word, FileFormat.DOCX] as const,
  ),
  ...(['excel', 'اكسل', 'اكسيل', 'エクセル', 'एक्सेल', 'เอ็กเซล', 'эксель'] as const).map(
    (word) => [word, FileFormat.XLSX] as const,
  ),
  ...(['powerpoint', 'power point', 'بوربوينت', 'باوربوينت', 'パワーポイント'] as const).map(
    (word) => [word, FileFormat.PPTX] as const,
  ),
  ...(['بي دي اف', 'بيدي اف', 'پی دی اف', 'पीडीएफ', 'พีดีเอฟ', 'пдф'] as const).map(
    (word) => [word, FileFormat.PDF] as const,
  ),
]);

const ORDINALS: ReadonlyArray<readonly [number, readonly string[]]> = [
  [
    1,
    [
      ...['first', '1st', 'الاول', 'الاولي', 'اول واحد', 'erste', 'ersten', 'primero', 'primera'],
      ...['premier', 'premiere', 'primo', 'prima', 'primeiro', 'primeira', 'первыи', 'первая'],
      ...['最初', '一番目', '第一个', '第一個', 'पहला', 'पहली', 'اولی', 'อันแรก'],
    ],
  ],
  [
    2,
    [
      ...['second', '2nd', 'الثاني', 'الثانيه', 'التاني', 'التانيه', 'تاني واحد', 'zweite'],
      ...['zweiten', 'segundo', 'segunda', 'deuxieme', 'secondo', 'seconda', 'второи', 'вторая'],
      ...['二番目', '第二个', '第二個', 'दूसरा', 'दूसरी', 'دومی', 'อันที่สอง'],
    ],
  ],
  [
    3,
    [
      ...['third', '3rd', 'الثالث', 'الثالثه', 'التالت', 'التالته', 'dritte', 'dritten', 'tercero'],
      ...['tercera', 'troisieme', 'terzo', 'terza', 'terceiro', 'terceira', 'третии', 'третья'],
      ...['三番目', '第三个', '第三個', 'तीसरा', 'तीसरी', 'سومی', 'อันที่สาม'],
    ],
  ],
];

/** "the second one": 1-based position by word, for an answer to a list of choices. */
export const ORDINAL_WORDS: ReadonlyMap<string, number> = new Map(
  ORDINALS.flatMap(([position, words]) => words.map((word) => [word, position] as const)),
);

// invariant(security): a longer message is a request; it also bounds the word-by-word reading.
export const ANSWER_MAX_CHARS = 160;

/** A digit of any script, with the zero of its row. */
export const DIGIT_ZEROS: readonly number[] = [0x06_60, 0x06_f0, 0x09_66, 0x0e_50];
