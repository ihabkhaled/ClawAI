import type { FileIntent, FileOp } from '@claw/shared-types';

import { reading } from './file-turn.harness';

/**
 * Whole chats as the owner types them, with what a user expects of every turn, written before the first
 * run. The model's reading is given per turn and is sloppy on purpose now and then: no source, the wrong
 * word for the action, an operation left out. Every password is made up.
 *
 * A name in `from` is a file of the chat; `#2` is what turn 2 handed over.
 */
export type Expected = {
  /** One thing is made: out of what, into which type, with which operations and password. */
  made?: {
    from?: string[];
    to: string;
    ops?: string[];
    /** A part of the operations as they reach the worker. */
    op?: object;
    password?: string;
    has?: string[];
    not?: string[];
  };
  /** How many files are handed over, when more than one. */
  count?: number;
  /** Nothing is made, fetched or charged. */
  none?: true;
  /** The model answers the message. */
  chat?: true;
  says?: RegExp;
  never?: RegExp;
};
export type Turn = {
  say: string;
  read: FileIntent | null;
  expect: Expected;
  files?: string[];
  metadata?: object;
};
export type Conversation = { id: string; title: string; turns: Turn[] };

type Loose = Omit<Partial<FileIntent>, 'action' | 'sources'>;

const read = (
  action: string,
  sources: string[] = [],
  outputFormats: string[] = [],
  ops: object[] = [],
  more: Loose = {},
): FileIntent =>
  reading({
    action: action as FileIntent['action'],
    sources: sources as FileIntent['sources'],
    outputFormats,
    ops: ops as FileOp[],
    ...more,
  });
const t = (
  say: string,
  reads: FileIntent | null,
  expect: Expected,
  more: Pick<Turn, 'files' | 'metadata'> = {},
): Turn => ({ say, read: reads, expect, ...more });
const c = (id: string, title: string, ...turns: Turn[]): Conversation => ({ id, title, turns });

const talk = read('answer_only');
const chat: Expected = { none: true, chat: true };
const quiet = (says?: RegExp): Expected => ({
  none: true,
  ...(says === undefined ? {} : { says }),
});
const made = (
  to: string,
  from: string | string[] = [],
  more: Omit<NonNullable<Expected['made']>, 'to' | 'from'> = {},
): Expected => ({ made: { to, from: [from].flat(), ...more } });
const sent = (...files: string[]): Pick<Turn, 'files'> => ({ files });
const lock = (mode = 'add', passwordRef = 'SECRET_1'): object => ({
  type: 'password',
  mode,
  passwordRef,
});
const missing = (what: string, ...choices: string[]): Loose => ({
  ambiguity: { missing: what as never, choices },
});
const answer = { metadata: { answersArchivePassword: true } };
const TUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const TUBE_2 = 'https://youtu.be/abcdefghijk';
const PDF_LINK = 'https://example.com/a/report.pdf';

export const CONVERSATIONS: Conversation[] = [
  // Links -----------------------------------------------------------------------------------------
  c(
    'M01',
    'a video link: yes, then the other type with no second question',
    t(`${TUBE} mp3`, read('fetch', ['LINK1'], ['mp3']), quiet(/MP3/u)),
    t('اه', talk, made('mp3', TUBE)),
    t('و mp4 كمان', read('fetch', ['LINK1'], ['mp4']), made('mp4', TUBE)),
    t('شكرا 😂', talk, chat),
  ),
  c(
    'M02',
    'a yes that is not one, and the question again',
    t(`${TUBE} mp3`, read('fetch', ['LINK1'], ['mp3']), quiet(/yes/u)),
    // Corrected after the first run: "OK, nothing was fetched." is as good an answer as the model's.
    t('yes but its not mine', talk, quiet()),
    t('ok it is, mp3', read('fetch', ['LINK1'], ['mp3']), quiet(/yes/u)),
    t('yes', talk, made('mp3', TUBE)),
  ),
  c(
    'M03',
    'the type changes while the question is open',
    t(`نزلي ده ${TUBE}`, read('fetch', ['LINK1'], ['mp4']), quiet(/MP4/u)),
    t('mp3 بس', read('fetch', ['LINK1'], ['mp3']), quiet(/MP3/u)),
    t('ايوه', talk, made('mp3', TUBE)),
  ),
  c(
    'M04',
    'refused, then another link: asked again for the new one',
    t(`${TUBE} mp3`, read('fetch', ['LINK1'], ['mp3']), quiet(/yes/u)),
    t('la2', talk, quiet()),
    t(`${TUBE_2} mp4`, read('fetch', ['LINK1'], ['mp4']), quiet(/MP4/u)),
    t('aywa', talk, made('mp4', TUBE_2)),
  ),
  c(
    'M05',
    'a part of a video, then a shorter part',
    t(
      `${TUBE} first 30 s mp3`,
      read('fetch', ['LINK1'], ['mp3'], [{ type: 'trim', startSec: 0, endSec: 30 }]),
      quiet(/MP3/u),
    ),
    t('yes', talk, made('mp3', TUBE, { ops: ['trim'], op: { endSec: 30 } })),
    t(
      'لا 10',
      read('edit', ['LINK1'], ['mp3'], [{ type: 'trim', startSec: 0, endSec: 10 }]),
      made('mp3', TUBE, { ops: ['trim'], op: { endSec: 10 } }),
    ),
  ),
  c(
    'M06',
    'a file link in two types, then a question about it',
    t(`${PDF_LINK} word`, read('convert', ['LINK1'], ['docx']), made('docx', PDF_LINK)),
    t('txt كمان', read('convert', ['LINK1'], ['txt']), made('txt', PDF_LINK)),
    t('what is it about?', talk, chat),
  ),
  c(
    'M07',
    'a link in the middle of a chat about an attached file',
    t('pdf', read('convert', ['ATT1'], ['pdf']), made('pdf', 'cv.docx'), sent('cv.docx')),
    t(`and ${PDF_LINK} as word`, read('convert', ['LINK1'], ['docx']), made('docx', PDF_LINK)),
    t('the cv in txt', read('convert', ['FILE3'], ['txt']), made('txt', 'cv.docx')),
  ),

  // Our questions, and what does and does not answer them ---------------------------------------------
  c(
    'M08',
    'which type? he does not know, then he says it another way',
    t('حوله', read('convert', ['ATT1']), quiet(), sent('scan.jpg')),
    t('مش عارف', talk, chat),
    t('للطباعة', read('convert', ['FILE1'], ['pdf']), made('pdf', 'scan.jpg')),
  ),
  c(
    'M09',
    'which file? the first, and the second too',
    t('pdf', read('ask', [], ['pdf'], [], missing('source', 'a.docx', 'b.docx')), quiet(), {
      files: ['a.docx', 'b.docx'],
    }),
    t('الاول', read('convert', ['FILE1'], ['pdf']), made('pdf', 'a.docx')),
    t('والتاني', read('convert', ['FILE3'], ['pdf']), made('pdf', 'b.docx')),
  ),
  c(
    'M10',
    'which file? he sends one',
    t('make it a pdf', read('convert', [], ['pdf']), quiet()),
    t('ده', read('convert', ['ATT1'], ['pdf']), made('pdf', 'letter.docx'), sent('letter.docx')),
    t('jpg', read('convert', ['FILE1'], ['jpg']), made('jpg', '#2')),
  ),
  c(
    'M11',
    'which type? a new file comes with the answer',
    t('convert', read('convert', ['ATT1']), quiet(), sent('old.png')),
    t(
      'webp this one',
      read('convert', ['ATT1'], ['webp']),
      made('webp', 'new.png'),
      sent('new.png'),
    ),
    t('and the old one', read('convert', ['FILE3'], ['webp']), made('webp', 'old.png')),
  ),
  c(
    'M12',
    'a new topic leaves the question behind',
    t('convert this', read('convert', ['ATT1']), quiet(), sent('photo.jpg')),
    t('5*8 كام', talk, chat),
    t('png', read('convert', ['FILE1'], ['png']), made('png', 'photo.jpg')),
    t('thx', talk, chat),
  ),
  c(
    'M13',
    'what should be in it? the answer goes with the request',
    t('عايز عقد', read('ask', [], ['docx'], [], missing('content')), quiet()),
    t('ايجار شقة سنتين', read('create', [], ['docx']), {
      made: { to: 'docx', has: ['عقد', 'ايجار شقة سنتين'] },
    }),
    t('pdf', read('convert', ['FILE1'], ['pdf']), made('pdf', '#2')),
  ),
  c(
    'M14',
    'what should be in it? never mind, something else',
    t('make a pdf', read('ask', [], ['pdf'], [], missing('content')), quiet()),
    t('forget it', talk, chat),
    t('list of 3 fruits in excel', read('create', [], ['xlsx']), {
      made: { to: 'xlsx', has: ['3 fruits'], not: ['make a pdf'] },
    }),
  ),
  c(
    'M15',
    'how much? then the number',
    t('قصه', read('ask', ['ATT1'], ['mp3'], [], missing('value')), quiet(), sent('song.mp3')),
    t(
      'اول ٥ ثواني',
      read('edit', ['FILE1'], ['mp3'], [{ type: 'trim', startSec: 0, endSec: 5 }]),
      made('mp3', 'song.mp3', { ops: ['trim'], op: { endSec: 5 } }),
    ),
    t(
      'louder',
      read('edit', ['FILE1'], ['mp3'], [{ type: 'volume', gainDb: 6 }]),
      made('mp3', '#2', { ops: ['volume'] }),
    ),
  ),
  c(
    'M16',
    'which language? then another one, from the original again',
    t('ترجمه', read('ask', ['ATT1'], ['docx'], [], missing('content')), quiet(), sent('deed.docx')),
    t(
      'english',
      read('edit', ['FILE1'], ['docx'], [{ type: 'translate', targetLanguage: 'en' }]),
      made('docx', 'deed.docx'),
    ),
    t(
      'و فرنساوي',
      read('edit', ['FILE2'], ['docx'], [{ type: 'translate', targetLanguage: 'fr' }]),
      made('docx', 'deed.docx'),
    ),
  ),

  // Change of mind, the other one, the last one ----------------------------------------------------------
  c(
    'M17',
    'again but in word, and then the pdf once more',
    t('pdf of 3 tips for sleep', read('create', [], ['pdf']), made('pdf')),
    t('again but in word', read('convert', ['FILE1'], ['docx']), made('docx', '#1')),
    t('no the pdf was better, png', read('convert', ['FILE2'], ['png']), made('png', '#1')),
  ),
  c(
    'M18',
    'smaller, still too big, the exact size',
    t(
      'smaller',
      read('edit', ['ATT1'], ['same'], [{ type: 'compress' }]),
      made('jpg', 'big.jpg', { ops: ['compress'] }),
      sent('big.jpg'),
    ),
    t(
      'لسه كبيرة',
      read('edit', ['FILE1'], ['same'], [{ type: 'compress', quality: 'low' }]),
      made('jpg', '#1', { ops: ['compress'], op: { quality: 'low' } }),
    ),
    t(
      '100kb',
      read('edit', ['FILE3'], ['same'], [{ type: 'compress', targetBytes: 100_000 }]),
      made('jpg', 'big.jpg', { ops: ['compress'], op: { targetBytes: 100_000 } }),
    ),
  ),
  c(
    'M19',
    'the same for the second, and for both',
    t(
      'png',
      read('convert', ['ATT1'], ['png']),
      made('png', 'one.jpg'),
      sent('one.jpg', 'two.jpg'),
    ),
    t('same for the second', read('convert', ['FILE3'], ['png']), made('png', 'two.jpg')),
    t(
      'both in one pdf',
      read('convert', ['FILE2', 'FILE1'], ['pdf'], [{ type: 'merge' }]),
      made('pdf', ['#1', '#2'], { ops: ['merge'] }),
    ),
  ),
  c(
    'M20',
    'undo: the original is asked for by its place',
    t(
      'لفها',
      read('edit', ['ATT1'], ['same'], [{ type: 'rotate', degrees: 90 }]),
      made('jpg', 'pic.jpg', { ops: ['rotate'] }),
      sent('pic.jpg'),
    ),
    t(
      'لا الناحية التانية',
      read('edit', ['FILE2'], ['same'], [{ type: 'rotate', degrees: 270 }]),
      made('jpg', 'pic.jpg', { ops: ['rotate'], op: { degrees: 270 } }),
    ),
    t('تمام، pdf', read('convert', ['FILE1'], ['pdf']), made('pdf', '#2')),
    t('gamda', talk, chat),
  ),
  c(
    'M21',
    'the model forgets the source: the newest file is meant',
    t('csv', read('convert', [], ['csv']), made('csv', 'plan.xlsx'), sent('plan.xlsx')),
    t('json', read('convert', [], ['json']), made('json', '#1')),
    t('nice, how many rows?', talk, chat),
    t('yaml', read('convert', [], ['yaml']), made('yaml', '#2')),
  ),
  c(
    'M22',
    'the model says edit for a conversion and convert for an edit',
    t('word', read('edit', ['ATT1'], ['docx']), made('docx', 'form.pdf'), sent('form.pdf')),
    t(
      'اول صفحتين بس',
      read('convert', ['FILE2'], ['pdf'], [{ type: 'pages', ranges: [{ from: 1, to: 2 }] }]),
      made('pdf', 'form.pdf', { ops: ['pages'] }),
    ),
    t(
      'رقم الصفحات',
      read('convert', ['FILE1'], ['pdf'], [{ type: 'page_numbers' }]),
      made('pdf', '#2', { ops: ['page_numbers'] }),
    ),
  ),
  c(
    'M23',
    'two types at once, then a third of the first file',
    t('pdf w word', read('convert', ['ATT1'], ['pdf', 'docx']), { count: 2 }, sent('book.epub')),
    t('w txt', read('convert', ['FILE3'], ['txt']), made('txt', 'book.epub')),
    t('mersi ya basha', talk, chat),
  ),
  c(
    'M24',
    'a table: rows, order, then back to the full one',
    t(
      'sort by age',
      read('edit', ['ATT1'], ['same'], [{ type: 'sort', column: 3 }]),
      made('csv', 'list.csv', { ops: ['sort'] }),
      sent('list.csv'),
    ),
    t(
      'without duplicates',
      read('edit', ['FILE1'], ['same'], [{ type: 'dedupe' }]),
      made('csv', '#1', { ops: ['dedupe'] }),
    ),
    t('excel', read('convert', ['FILE1'], ['xlsx']), made('xlsx', '#2')),
    t('the first one in excel', read('convert', ['FILE4'], ['xlsx']), made('xlsx', 'list.csv')),
  ),

  // Passwords that lock a file -------------------------------------------------------------------------------
  c(
    'M25',
    'locked, then another password',
    t('lock it', read('edit', ['ATT1'], ['same'], [lock()]), quiet(/password/iu), sent('pay.pdf')),
    t('4821', null, made('pdf', 'pay.pdf', { ops: ['password'], password: '4821' }), answer),
    t(
      'make the password 9999',
      read('edit', ['FILE2'], ['same'], [lock()]),
      made('pdf', 'pay.pdf', { ops: ['password'], password: '9999' }),
    ),
  ),
  c(
    'M26',
    'converted and locked in one sentence, the model misses the lock',
    t(
      'حوله pdf بباسورد Nile#7',
      read('convert', ['ATT1'], ['pdf']),
      made('pdf', 'deal.docx', { ops: ['password'], password: 'Nile#7' }),
      sent('deal.docx'),
    ),
    t('مين بعته؟', talk, chat),
    t(
      'والـ word كمان بنفس الباسورد',
      read('edit', ['FILE2'], ['docx'], [lock()]),
      // Corrected after the first run: no engine locks a Word file, so it is said and offered as PDF or ZIP.
      quiet(/DOCX/u),
    ),
    t(
      'طب zip بنفس الباسورد',
      read('archive', ['FILE2'], ['zip'], [lock()]),
      made('zip', 'deal.docx', { ops: ['password'], password: 'Nile#7' }),
    ),
  ),
  c(
    'M27',
    'a password question left for another job',
    t('اقفله', read('edit', ['ATT1'], ['same'], [lock()]), quiet(/كلمة/u), sent('tax.pdf')),
    t('لا خلاص، word', read('convert', ['FILE1'], ['docx']), made('docx', 'tax.pdf')),
    t('شكرا', talk, chat),
  ),
  c(
    'M28',
    'a password question answered with a question',
    t('protect it', read('edit', ['ATT1'], ['same'], [lock()]), quiet(), sent('plan.docx')),
    t('what do you suggest?', talk, chat),
    t(
      'ok password Maple#3',
      read('edit', ['FILE1'], ['same'], [lock()]),
      // Corrected after the first run: a Word file cannot be locked here, and that is said.
      quiet(/DOCX.*PDF/u),
    ),
    t('pdf', talk, made('pdf', 'plan.docx', { ops: ['password'], password: 'Maple#3' })),
  ),
  c(
    'M29',
    'a new document, locked, then changed: still locked',
    t('write a will as pdf, password Rose#1', read('create', [], ['pdf'], [lock()]), {
      made: { to: 'pdf', ops: ['password'], password: 'Rose#1', not: ['Rose#1'] },
    }),
    t('word', read('convert', ['FILE1'], ['docx']), made('docx', '#1')),
    t('lol why so sad', talk, chat),
  ),
  c(
    'M30',
    'a wifi sign prints its password; the lock does not',
    t('wifi sign pdf, wifi password Sunny#20', read('create', [], ['pdf']), {
      made: { to: 'pdf', has: ['Sunny#20'] },
    }),
    t(
      'اقفله بباسورد Moon#5',
      read('edit', ['FILE1'], ['same'], [lock()]),
      made('pdf', '#1', { ops: ['password'], password: 'Moon#5' }),
    ),
    t('ok thanks', talk, chat),
  ),

  // Delete and send ----------------------------------------------------------------------------------------------
  c(
    'M31',
    'delete: a remark is not a yes',
    t('delete it', read('delete_files', ['ATT1']), quiet(/yes/u), sent('junk.txt')),
    t('hmm', talk, chat),
    t('delete it', read('delete_files', ['FILE1']), quiet(/yes/u)),
    t('yes', null, quiet(/Deleted/u)),
  ),
  c(
    'M32',
    'delete: no, keep it, as word',
    t('امسحه', read('delete_files', ['ATT1']), quiet(/نعم/u), sent('memo.txt')),
    t('لا سيبه', null, quiet()),
    t('word', read('convert', ['FILE1'], ['docx']), made('docx', 'memo.txt')),
  ),
  c(
    'M33',
    'a delete question answered with a job',
    t('delete', read('delete_files', ['ATT1']), quiet(/yes/u), sent('trip.jpg')),
    t('no wait png first', read('convert', ['FILE1'], ['png']), made('png', 'trip.jpg')),
    t('yes', talk, chat),
  ),
  c(
    'M34',
    'to my mail, the other one',
    t('pdf', read('convert', ['ATT1'], ['pdf']), made('pdf', 'bill.docx'), sent('bill.docx')),
    t(
      'email it',
      read('send_file', ['FILE1'], [], [], { destination: 'EMAIL' as never }),
      quiet(/linked-1\.pdf/u),
    ),
    t(
      'no the word one',
      read('send_file', ['FILE2'], [], [], { destination: 'EMAIL' as never }),
      quiet(/bill\.docx/u),
    ),
  ),

  // Ordinary chat around files --------------------------------------------------------------------------------------
  c(
    'M35',
    'nothing but questions about a file',
    t('ايه ده', talk, chat, sent('contract.pdf')),
    t('is it legal in egypt?', talk, chat),
    t('what does pdf mean', talk, chat),
    t('هو word احسن ولا pdf؟', talk, chat),
    t('😂', talk, chat),
  ),
  c(
    'M36',
    'the answer in the chat becomes a file, not the notice under it',
    t('3 names for a cat', talk, chat),
    t('txt', read('convert', ['THREAD'], ['txt']), made('txt', [], { has: ['Got it.'] })),
    t('pdf', read('convert', ['THREAD'], ['pdf']), made('pdf', [], { has: ['Got it.'] })),
    t('5 more', talk, chat),
  ),
  c(
    'M37',
    'a paste, another type of the same paste, and a question',
    t('csv\nname,age\nSara,3\nAli,5', read('convert', ['PASTE'], ['csv']), {
      made: { to: 'csv', has: ['Sara,3'] },
    }),
    t('json', read('convert', ['FILE1'], ['json']), made('json', '#1')),
    t('who is older', talk, chat),
  ),
  c(
    'M38',
    'an old file after three other topics',
    t('png', read('convert', ['ATT1'], ['png']), made('png', 'logo.svg'), sent('logo.svg')),
    t('good morning', talk, chat),
    t('اكلة سريعة؟', talk, chat),
    t('تمام', talk, chat),
    t('the logo as pdf', read('convert', ['FILE2'], ['pdf']), made('pdf', 'logo.svg')),
  ),
  c(
    'M39',
    'a refusal in the middle, then the work goes on',
    t(
      'make it dwg',
      read('refuse', ['ATT1'], ['dwg'], [], { refusal: 'unsupported' as never }),
      quiet(/DWG/u),
      sent('room.png'),
    ),
    t('طب pdf', read('convert', ['FILE1'], ['pdf']), made('pdf', 'room.png')),
    t(
      'dwg',
      read('refuse', ['FILE1'], ['dwg'], [], { refusal: 'unsupported' as never }),
      quiet(/DWG/u),
    ),
  ),

  // Several files ------------------------------------------------------------------------------------------------------
  c(
    'M40',
    'joined, one more, then in another order',
    t(
      'one pdf',
      read('convert', ['ATT1', 'ATT2'], ['pdf'], [{ type: 'merge' }]),
      made('pdf', ['x.pdf', 'y.pdf'], { ops: ['merge'] }),
      sent('x.pdf', 'y.pdf'),
    ),
    t(
      'add this too',
      read('edit', ['FILE1', 'ATT1'], ['pdf'], [{ type: 'merge' }]),
      made('pdf', ['#1', 'z.pdf'], { ops: ['merge'] }),
      sent('z.pdf'),
    ),
    t(
      'اقسمهم',
      read('edit', ['FILE1'], ['same'], [{ type: 'split', every: 1 }]),
      made('pdf', '#2', { ops: ['split'] }),
    ),
  ),
  c(
    'M41',
    'all of them in a zip, without one, with a lock',
    t(
      'zip',
      read('archive', ['ATT1', 'ATT2', 'ATT3'], ['zip']),
      made('zip', ['a.txt', 'b.txt', 'c.txt']),
      sent('a.txt', 'b.txt', 'c.txt'),
    ),
    t(
      'من غير الاخير',
      read('archive', ['FILE2', 'FILE3'], ['zip']),
      made('zip', ['a.txt', 'b.txt']),
    ),
    t(
      'again with password Fox#8',
      read('archive', ['FILE3', 'FILE4'], ['zip'], [lock()]),
      made('zip', ['a.txt', 'b.txt'], { ops: ['password'], password: 'Fox#8' }),
    ),
  ),
  c(
    'M42',
    'compare, then with another file',
    t(
      'diff',
      read('create', ['ATT1', 'ATT2'], ['pdf'], [{ type: 'compare' }]),
      made('pdf', ['v1.docx', 'v2.docx'], { ops: ['compare'] }),
      sent('v1.docx', 'v2.docx'),
    ),
    t('which is newer?', talk, chat),
    t(
      'قارن الاول بده',
      read('create', ['FILE2', 'ATT1'], ['pdf'], [{ type: 'compare' }]),
      made('pdf', ['v1.docx', 'v3.docx'], { ops: ['compare'] }),
      sent('v3.docx'),
    ),
  ),
  c(
    'M43',
    'photos of a receipt: a table, then sorted',
    t(
      'excel',
      read('create', ['ATT1'], ['xlsx']),
      made('xlsx', 'receipt.jpg'),
      sent('receipt.jpg'),
    ),
    t(
      'رتبها بالسعر',
      read('edit', ['FILE1'], ['same'], [{ type: 'sort', column: 2 }]),
      made('xlsx', '#1', { ops: ['sort'] }),
    ),
    t('pdf', read('convert', ['FILE1'], ['pdf']), made('pdf', '#2')),
  ),

  // Sound and video ------------------------------------------------------------------------------------------------------
  c(
    'M44',
    'mp3, shorter, faster, the whole one again',
    t('mp3', read('convert', ['ATT1'], ['mp3']), made('mp3', 'talk.mp4'), sent('talk.mp4')),
    t(
      'from 5 to 10',
      read('edit', ['FILE1'], ['same'], [{ type: 'trim', startSec: 5, endSec: 10 }]),
      made('mp3', '#1', { ops: ['trim'] }),
    ),
    t(
      '1.5x',
      read('edit', ['FILE1'], ['same'], [{ type: 'speed', factor: 1.5 }]),
      made('mp3', '#2', { ops: ['speed'] }),
    ),
    t('the full one as wav', read('convert', ['FILE3'], ['wav']), made('wav', '#1')),
  ),
  c(
    'M45',
    'a gif that is too long',
    t('gif', read('convert', ['ATT1'], ['gif']), made('gif', 'cat.mov'), sent('cat.mov')),
    t(
      'اول ٣ ثواني بس',
      read('convert', ['FILE2'], ['gif'], [{ type: 'trim', startSec: 0, endSec: 3 }]),
      made('gif', 'cat.mov', { ops: ['trim'], op: { endSec: 3 } }),
    ),
    t(
      'smaller',
      read('edit', ['FILE1'], ['same'], [{ type: 'compress' }]),
      made('gif', '#2', { ops: ['compress'] }),
    ),
  ),
  c(
    'M46',
    'subtitles of a clip, then translated',
    t('srt', read('create', ['ATT1'], ['srt']), made('srt', 'lesson.mp4'), sent('lesson.mp4')),
    t(
      'بالعربي',
      read('edit', ['FILE1'], ['srt'], [{ type: 'translate', targetLanguage: 'ar' }]),
      made('srt', '#1'),
    ),
    t('vtt', read('convert', ['FILE1'], ['vtt']), made('vtt', '#2')),
  ),

  // Written documents, changed --------------------------------------------------------------------------------------------
  c(
    'M47',
    'a letter, then a change in it, then as pdf',
    t('letter to my landlord, word', read('create', [], ['docx']), {
      made: { to: 'docx', has: ['landlord'] },
    }),
    t('shorter', read('create', ['FILE1'], ['docx']), made('docx', '#1')),
    t('pdf', read('convert', ['FILE1'], ['pdf']), made('pdf', '#2')),
  ),
  c(
    'M48',
    'slides out of a document, one more try, a question',
    t('slides', read('create', ['ATT1'], ['pptx']), made('pptx', 'thesis.pdf'), sent('thesis.pdf')),
    t('10 slides max', read('create', ['FILE2'], ['pptx']), made('pptx', 'thesis.pdf')),
    t('do i need notes?', talk, chat),
  ),
  c(
    'M49',
    'a summary file of an attached one, in Arabic, then the original in word',
    t('ملخص pdf', read('create', ['ATT1'], ['pdf']), made('pdf', 'paper.pdf'), sent('paper.pdf')),
    t(
      'بالعربي',
      read('create', ['FILE2'], ['pdf'], [{ type: 'translate', targetLanguage: 'ar' }]),
      made('pdf', 'paper.pdf'),
    ),
    t('الاصلي وورد', read('convert', ['FILE3'], ['docx']), made('docx', 'paper.pdf')),
  ),

  // Archives as routing reads them ------------------------------------------------------------------------------------------
  c(
    'M50',
    'an archive in the chat does not stop other jobs',
    t('keep this', talk, chat, sent('stuff.zip')),
    t('pdf', read('convert', ['ATT1'], ['pdf']), made('pdf', 'note.txt'), sent('note.txt')),
    t('png', read('convert', ['FILE1'], ['png']), made('png', '#2')),
    t('wow', talk, chat),
  ),
  c(
    'M51',
    'two archives: each request goes to the one that was named',
    t('hi', talk, chat, sent('first.zip')),
    t('and', talk, chat, sent('second.zip')),
    t('first one as 7z', read('archive', ['FILE2'], ['7z']), made('7z', 'first.zip')),
    t('والتاني', read('archive', ['FILE2'], ['7z']), made('7z', 'second.zip')),
  ),
  c(
    'M52',
    'a zip made here is locked and unlocked, not the file it came from',
    t('zip', read('archive', ['ATT1'], ['zip']), made('zip', 'mix.pdf'), sent('mix.pdf')),
    t(
      'password Oak#2',
      read('edit', ['FILE1'], ['same'], [lock()]),
      made('zip', '#1', { password: 'Oak#2' }),
    ),
    t('7z', read('archive', ['FILE1'], ['7z']), made('7z', '#2')),
  ),
];
