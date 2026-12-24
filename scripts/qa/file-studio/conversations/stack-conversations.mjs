// Whole chats as the owner types them, with what a user expects of EVERY turn, written before the first run.
// Every password here is made up.
//
// t(message, expected, more): `more.in` are files sent with it, `more.plan` is what a model reads in the message
// (without it the keyword rules of the scripted planner answer), `more.arc` is the archive model's answer (without it
// that model is down and the plain words decide), `more.do` is edit, regenerate or stop.
//
// expected: `files` [{ t type, pw the password it opens with (null: opens with none), locked it must not open without
// one, wrong a password that must not open it, has text in it, not text that must not be there, w/h, pages, dur, names }],
// `none` no file, `chat` a model answered, `re` the reply has it, `not` the reply does not.
const t = (say, expect, more = {}) => ({ say, expect, ...more });
const plan = (action, sources, outputFormats = [], ops = [], more = {}) => ({
  action,
  sources,
  outputFormats,
  ops,
  ...more,
});
const arc = (action, newPassword = null, format = null) => ({
  action,
  newPassword,
  format,
  windowsCompatible: false,
});
const lock = (mode = 'add', passwordRef = 'SECRET_1') => ({ type: 'password', mode, passwordRef });
const one = (file) => ({ files: [file] });
const none = (re) => ({ none: true, ...(re === undefined ? {} : { re }) });
const chat = { none: true, chat: true };
const say = plan('answer_only', []);
const askPw = none(/password|كلمة/iu);
const trip = { has: ['ALPHA'], names: ['notes.txt', 'photo.png'] };
const open = (type) => one({ t: type, pw: null, ...trip });
/** "Unzip" hands over the files themselves, both of them, not one new open zip. */
const loose = {
  files: [
    { t: 'txt', has: ['ALPHA'] },
    { t: 'png', w: 800, h: 600 },
  ],
};
const locked = (type, pw, not) =>
  one({ t: type, pw, locked: true, ...(not === undefined ? {} : { wrong: not }), ...trip });
const unzip = (from = 'ATT1') => plan('archive', [from]);
const pack = (type, ...ops) => plan('archive', ['FILE1'], [type], ops);
const relock = plan('edit', ['FILE1'], ['same'], [lock()]);
const unlock = plan('edit', ['FILE1'], ['same'], [lock('remove')]);
const c = (id, title, ...turns) => ({ id, title, turns });

export const CONVERSATIONS = [
  // ---- The owner's own complaint, in 14 variants -------------------------------------------------------------------
  c(
    'A01',
    'zip, English, password in the next message, then every kind of packing again',
    t('unzip', askPw, { in: ['trip.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t('wrong123', none(/does not open/iu), { plan: say, arc: arc('EXTRACT') }),
    t('Tiger#2024', loose, { plan: say, arc: arc('EXTRACT') }),
    t('zip it again no password', open('zip'), {
      plan: pack('zip'),
      arc: arc('REPACKAGE', null, 'ZIP'),
    }),
    t('no wait with password Lion#77', locked('zip', 'Lion#77', 'Tiger#2024'), {
      plan: pack('zip', lock()),
      arc: arc('REPACKAGE', 'SECRET_1', 'ZIP'),
    }),
    t('now 7z same password', locked('7z', 'Lion#77', 'Tiger#2024'), {
      plan: pack('7z'),
      arc: arc('REPACKAGE', 'SAME', '7Z'),
    }),
    t('remove the password', open('7z'), { plan: unlock, arc: arc('REPACKAGE') }),
  ),
  c(
    'A02',
    'zip, Egyptian Arabic, next message',
    t('فكلي الضغط', askPw, { in: ['trip.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t('غلط1234', none(/لا تفتح/u), { plan: say, arc: arc('EXTRACT') }),
    t('Tiger#2024', loose, { plan: say, arc: arc('EXTRACT') }),
    t('اضغطهم تاني من غير باسورد', open('zip'), {
      plan: pack('zip'),
      arc: arc('REPACKAGE', null, 'ZIP'),
    }),
    t('لا حط باسورد Cairo#99', locked('zip', 'Cairo#99', 'Tiger#2024'), {
      plan: pack('zip', lock()),
      arc: arc('REPACKAGE', 'SECRET_1', 'ZIP'),
    }),
  ),
  c(
    'A03',
    '7z, English, password in the same message',
    t('unzip, password is Falcon#11', loose, {
      in: ['trip.7z'],
      plan: plan('archive', ['ATT1'], [], [lock('remove')]),
      arc: arc('EXTRACT'),
    }),
    t('zip it again with a password', askPw, {
      plan: pack('zip', lock()),
      arc: arc('REPACKAGE', 'UNSPECIFIED', 'ZIP'),
    }),
    t('Sky#500', locked('zip', 'Sky#500', 'Falcon#11'), {
      plan: say,
      arc: arc('REPACKAGE', 'SECRET_1', 'ZIP'),
    }),
    t('thanks!', chat, { plan: say, arc: arc('NONE') }),
  ),
  c(
    'A04',
    '7z, Arabic, same message, then the format changes and the lock stays',
    t('فك الضغط الباسورد Falcon#11', loose, {
      in: ['trip.7z'],
      plan: plan('archive', ['ATT1'], [], [lock('remove')]),
      arc: arc('EXTRACT'),
    }),
    t('اضغطها تاني بنفس الباسورد', locked(['zip', '7z'], 'Falcon#11'), {
      plan: pack('same'),
      arc: arc('REPACKAGE', 'SAME'),
    }),
    t('خليها zip', locked('zip', 'Falcon#11'), {
      plan: pack('zip'),
      arc: arc('REPACKAGE', null, 'ZIP'),
    }),
    t('شيل الباسورد', open('zip'), { plan: unlock, arc: arc('REPACKAGE') }),
  ),
  c(
    'A05',
    'password in quotes, with spaces',
    t('unzip password "blue moon 9"', loose, {
      in: ['spaces.zip'],
      plan: plan('archive', ['ATT1'], [], [lock('remove')]),
      arc: arc('EXTRACT'),
    }),
    t('zip again password "red sun 5"', locked('zip', 'red sun 5', 'blue moon 9'), {
      plan: pack('zip', lock()),
      arc: arc('REPACKAGE', 'SECRET_1', 'ZIP'),
    }),
    t('7z', locked('7z', 'red sun 5', 'blue moon 9'), {
      plan: pack('7z'),
      arc: arc('REPACKAGE', null, '7Z'),
    }),
  ),
  c(
    'A06',
    '7z, password with spaces alone in the next message, Arabic',
    t('افتحه', askPw, { in: ['spaces.7z'], plan: unzip(), arc: arc('EXTRACT') }),
    t('blue moon 9', loose, { plan: say, arc: arc('EXTRACT') }),
    t('اضغطه بباسورد "نهر النيل 3" 7z', locked('7z', 'نهر النيل 3', 'blue moon 9'), {
      plan: pack('7z', lock()),
      arc: arc('REPACKAGE', 'SECRET_1', '7Z'),
    }),
  ),
  c(
    'A07',
    'Franco-Arabic, and the archive model is down',
    t('fok el zip da', askPw, { in: ['trip.zip'], plan: unzip() }),
    t('el password Tiger#2024', loose, {
      plan: plan('archive', ['FILE1'], [], [lock('remove')]),
    }),
    t('zip it again mn 8er password', open('zip'), { plan: pack('zip') }),
    t('la2 7ot password Cairo#99', locked('zip', 'Cairo#99', 'Tiger#2024'), {
      plan: pack('zip', lock()),
    }),
  ),
  c(
    'A08',
    'he does not know the password and goes on with something else',
    t('unzip', askPw, { in: ['trip.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t('مش فاكره', { none: true, not: /Here is/u }, { plan: say, arc: arc('NONE') }),
    t('خلاص سيبك منه، 2+2 كام؟', chat, { plan: say, arc: arc('NONE') }),
    t('الباسورد Tiger#2024 افتحه', loose, {
      plan: plan('archive', ['FILE1'], [], [lock('remove')]),
      arc: arc('EXTRACT'),
    }),
  ),
  c(
    'A09',
    'two archives, the first one is meant',
    t('keep this', chat, { in: ['plain.zip'], plan: say, arc: arc('NONE') }),
    t('and this', chat, { in: ['second.zip'], plan: say, arc: arc('NONE') }),
    t('make the first one 7z', one({ t: '7z', pw: null, ...trip, not: ['OMEGA'] }), {
      plan: plan('archive', ['FILE2'], ['7z']),
      arc: arc('REPACKAGE', null, '7Z'),
    }),
    t(
      'same for the second',
      one({ t: '7z', pw: null, has: ['OMEGA'], names: ['other.txt', 'cat.png'] }),
      { plan: plan('archive', ['FILE2'], ['7z']), arc: arc('REPACKAGE', null, '7Z') },
    ),
  ),
  c(
    'A10',
    'loose files zipped, then locked, then changed',
    t('zip', open('zip'), {
      in: ['notes.txt', 'photo.png'],
      plan: plan('archive', ['ATT1', 'ATT2'], ['zip']),
    }),
    t('with password Rain#88', locked('zip', 'Rain#88'), {
      plan: relock,
      arc: arc('REPACKAGE', 'SECRET_1'),
    }),
    t('7z', locked('7z', 'Rain#88'), { plan: pack('7z'), arc: arc('REPACKAGE', null, '7Z') }),
    t('change the password to Snow#12', locked('7z', 'Snow#12', 'Rain#88'), {
      plan: relock,
      arc: arc('REPACKAGE', 'SECRET_1'),
    }),
  ),
  c(
    'A11',
    'questions about a zip are answered, not packed',
    t("what's in it?", chat, { in: ['plain.zip'], plan: say, arc: arc('READ') }),
    t('any photos?', chat, { plan: say, arc: arc('READ') }),
    t('ok 7z', open('7z'), { plan: pack('7z'), arc: arc('REPACKAGE', null, '7Z') }),
    t('حلو شكرا 😂', chat, { plan: say, arc: arc('NONE') }),
  ),
  c(
    'A12',
    'digits typed on an Arabic keyboard',
    t('افتح الملف', askPw, { in: ['digits.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t('٤٨٢١', loose, { plan: say, arc: arc('EXTRACT') }),
    t('اضغطه تاني بنفس الباسورد', locked('zip', '4821'), {
      plan: pack('zip'),
      arc: arc('REPACKAGE', 'SAME', 'ZIP'),
    }),
  ),
  c(
    'A13',
    'wrong in the same message, sorry, right one, packed again, locked with a plain word',
    t('unzip this pass Wrong#1', none(/does not open/iu), {
      in: ['classic.zip'],
      plan: plan('archive', ['ATT1'], [], [lock('remove')]),
      arc: arc('EXTRACT'),
    }),
    t('sorry Tiger#2024', loose, { plan: say, arc: arc('EXTRACT') }),
    t('zip it again', open('zip'), { plan: pack('zip'), arc: arc('REPACKAGE', null, 'ZIP') }),
    t('lock it', askPw, { plan: relock, arc: arc('REPACKAGE', 'UNSPECIFIED') }),
    t('moon', locked('zip', 'moon', 'Tiger#2024'), {
      plan: say,
      arc: arc('REPACKAGE', 'SECRET_1'),
    }),
  ),
  c(
    'A14',
    'Arabic password on a 7z',
    t('فك الضغط', askPw, { in: ['arabic.7z'], plan: unzip(), arc: arc('EXTRACT') }),
    t('قمر77', loose, { plan: say, arc: arc('EXTRACT') }),
    t('اضغطه 7z بنفس الباسورد', locked('7z', 'قمر77'), {
      plan: pack('7z'),
      arc: arc('REPACKAGE', 'SAME', '7Z'),
    }),
  ),

  // ---- Pictures ----------------------------------------------------------------------------------------------------
  c(
    'B01',
    'smaller, smaller again, then another type of the last one',
    t('صغرها', one({ t: 'png', lt: 'photo.png' }), {
      in: ['photo.png'],
      plan: plan('edit', ['ATT1'], ['same'], [{ type: 'compress' }]),
    }),
    t('كمان', one({ t: 'png', ltLast: true }), {
      plan: plan('edit', ['FILE1'], ['same'], [{ type: 'compress' }]),
    }),
    t('jpg', one({ t: 'jpg' }), { plan: plan('convert', ['FILE1'], ['jpg']) }),
  ),
  c(
    'B02',
    'the other one',
    t('gray cat', chat, { in: ['cat.png'], plan: say }),
    t('dog', chat, { in: ['dog.png'], plan: say }),
    t('jpg', one({ t: 'jpg', w: 500, h: 400 }), { plan: plan('convert', ['FILE1'], ['jpg']) }),
    t('no, the other one', one({ t: 'jpg', w: 640, h: 480 }), {
      plan: plan('convert', ['FILE3'], ['jpg']),
    }),
  ),
  c(
    'B03',
    'resize, change of mind, then the edited one goes on',
    t('300 wide', one({ t: 'png', w: 300, h: 225 }), {
      in: ['photo.png'],
      plan: plan('edit', ['ATT1'], ['same'], [{ type: 'resize', width: 300 }]),
    }),
    t('لا 400', one({ t: 'png', w: 400, h: 300 }), {
      plan: plan('edit', ['FILE2'], ['same'], [{ type: 'resize', width: 400 }]),
    }),
    t('لفها', one({ t: 'png', w: 300, h: 400 }), {
      plan: plan('edit', ['FILE1'], ['same'], [{ type: 'rotate', degrees: 90 }]),
    }),
    t('pdf', one({ t: 'pdf', pages: 1 }), { plan: plan('convert', ['FILE1'], ['pdf']) }),
  ),
  c(
    'B04',
    'a question about the photo makes no file',
    t('what is this?', chat, { in: ['dog.png'], plan: say }),
    t('lol nice', chat, { plan: say }),
    t('webp', one({ t: 'webp', w: 500, h: 400 }), { plan: plan('convert', ['FILE1'], ['webp']) }),
    t('is webp good?', chat, { plan: say }),
  ),
  c(
    'B05',
    'sloppy model: the type is "JPEG", the source is missing',
    t('convert', none(/format|صيغة/iu), { in: ['photo.png'], plan: plan('convert', ['ATT1']) }),
    t('JPEG', one({ t: 'jpg', w: 800, h: 600 }), { plan: plan('convert', [], ['JPEG']) }),
    t('and this png', one({ t: 'png', w: 500, h: 400 }), {
      in: ['dog.jpg'],
      plan: plan('convert', ['ATT1'], ['png'], [], { ambiguity: null, refusal: null }),
    }),
  ),
  c(
    'B06',
    'two photos in one pdf, then a password, then without',
    t('كلهم في pdf واحد', one({ t: 'pdf', pages: 2 }), {
      in: ['cat.png', 'dog.png'],
      plan: plan('convert', ['ATT1', 'ATT2'], ['pdf'], [{ type: 'merge' }]),
    }),
    t('اقفله بباسورد Nour#12', one({ t: 'pdf', pages: 2, pw: 'Nour#12', locked: true }), {
      plan: relock,
    }),
    t('شيل الباسورد', one({ t: 'pdf', pages: 2, pw: null }), { plan: unlock }),
  ),

  // ---- PDF ---------------------------------------------------------------------------------------------------------
  c(
    'C01',
    'pages of a pdf, then fewer, from the edited one',
    t(
      'first 3 pages',
      one({ t: 'pdf', pages: 3, has: ['page one', 'page three'], not: ['page four'] }),
      {
        in: ['report.pdf'],
        plan: plan('edit', ['ATT1'], ['same'], [{ type: 'pages', ranges: [{ from: 1, to: 3 }] }]),
      },
    ),
    t(
      'drop the first',
      one({ t: 'pdf', pages: 2, has: ['page two', 'page three'], not: ['page one', 'page five'] }),
      {
        plan: plan(
          'edit',
          ['FILE1'],
          ['same'],
          [{ type: 'pages', ranges: [{ from: 1, to: 1 }], drop: true }],
        ),
      },
    ),
    t('word', one({ t: 'docx', has: ['page two'], not: ['page five'] }), {
      plan: plan('convert', ['FILE1'], ['docx']),
    }),
  ),
  c(
    'C02',
    'a locked pdf: wrong, then right, then locked again with a new one',
    t('open it', askPw, {
      in: ['locked.pdf'],
      plan: plan('edit', ['ATT1'], ['same'], [lock('remove')]),
    }),
    t('Door#5', none(/password/iu), { plan: say }),
    t('Door#55', one({ t: 'pdf', pw: null, pages: 5, has: ['DELTA'] }), { plan: say }),
    t(
      'lock it again with Gate#66',
      one({ t: 'pdf', pw: 'Gate#66', locked: true, wrong: 'Door#55', pages: 5 }),
      { plan: relock },
    ),
  ),
  c(
    'C03',
    'two pdfs joined, the order changed, then text',
    t('ادمجهم', one({ t: 'pdf', pages: 7, first: 'DELTA' }), {
      in: ['report.pdf', 'invoice.pdf'],
      plan: plan('edit', ['ATT1', 'ATT2'], ['pdf'], [{ type: 'merge' }]),
    }),
    t('لا الفاتورة الاول', one({ t: 'pdf', pages: 7, first: 'GAMMA' }), {
      plan: plan('edit', ['FILE3', 'FILE2'], ['pdf'], [{ type: 'merge' }]),
    }),
    t('txt', one({ t: 'txt', has: ['GAMMA', 'DELTA'] }), {
      plan: plan('convert', ['FILE1'], ['txt']),
    }),
  ),
  c(
    'C04',
    'ordinary questions about a pdf, then split',
    t('summarize', chat, { in: ['report.pdf'], plan: say }),
    t('كام صفحة؟', chat, { plan: say }),
    t('is it good?', chat, { plan: say }),
    t(
      'ok split it',
      { inside: 5 },
      { plan: plan('edit', ['FILE1'], ['same'], [{ type: 'split', every: 1 }]) },
    ),
  ),
  c(
    'C05',
    'lock without a password, refusal, back to it',
    t('lock it', askPw, { in: ['invoice.pdf'], plan: plan('edit', ['ATT1'], ['same'], [lock()]) }),
    t('never mind', { none: true, not: /password|locked/iu }, { plan: say }),
    t(
      'actually yes, password River#31',
      one({ t: 'pdf', pw: 'River#31', locked: true, pages: 2 }),
      { plan: relock },
    ),
    t('😂😂', chat, { plan: say }),
  ),

  // ---- Documents and tables ------------------------------------------------------------------------------------------
  c(
    'D01',
    'word to pdf, a change in the word file, pdf again has the change',
    t('pdf', one({ t: 'pdf', has: ['BETA', 'Omar'] }), {
      in: ['contract.docx'],
      plan: plan('convert', ['ATT1'], ['pdf']),
    }),
    t('change Omar to Youssef', one({ t: 'docx', has: ['Youssef', 'BETA'], not: ['Omar'] }), {
      plan: plan('edit', ['FILE2'], ['docx']),
    }),
    t('pdf again', one({ t: 'pdf', has: ['Youssef'], not: ['Omar'] }), {
      plan: plan('convert', ['FILE1'], ['pdf']),
    }),
    t('مين المستأجر؟', chat, { plan: say }),
  ),
  c(
    'D02',
    'excel to csv, sorted, and back to excel',
    t('csv', one({ t: 'csv', has: ['January', '250'] }), {
      in: ['sales.xlsx'],
      plan: plan('convert', ['ATT1'], ['csv']),
    }),
    t('sort by total desc', one({ t: 'csv', order: ['February', 'January', 'March'] }), {
      plan: plan('edit', ['FILE1'], ['same'], [{ type: 'sort', column: 2, descending: true }]),
    }),
    t('رجعها excel', one({ t: 'xlsx', order: ['February', 'January', 'March'] }), {
      plan: plan('convert', ['FILE1'], ['xlsx']),
    }),
  ),
  c(
    'D03',
    'a csv: duplicates out, then json, then json of the original',
    t('شيل المكرر', one({ t: 'csv', count: ['Omar', 1], has: ['Mona', 'Lina'] }), {
      in: ['people.csv'],
      plan: plan('edit', ['ATT1'], ['same'], [{ type: 'dedupe' }]),
    }),
    t('json', one({ t: 'json', count: ['Omar', 1] }), {
      plan: plan('convert', ['FILE1'], ['json']),
    }),
    t('how many people?', chat, { plan: say }),
    t('الاصلي json', one({ t: 'json', count: ['Omar', 2] }), {
      plan: plan('convert', ['FILE3'], ['json']),
    }),
  ),
  c(
    'D04',
    'an old file after a new topic',
    t('txt', one({ t: 'txt', has: ['KAPPA'] }), {
      in: ['cv.docx'],
      plan: plan('convert', ['ATT1'], ['txt']),
    }),
    t('عاصمة فرنسا ايه', chat, { plan: say }),
    t('tell me a joke', chat, { plan: say }),
    t('the cv as pdf', one({ t: 'pdf', has: ['KAPPA', 'Sara'] }), {
      plan: plan('convert', ['FILE2'], ['pdf']),
    }),
  ),
  c(
    'D05',
    'two word files, one after the other, then both',
    t('pdf', one({ t: 'pdf', has: ['BETA'] }), {
      in: ['contract.docx'],
      plan: plan('convert', ['ATT1'], ['pdf']),
    }),
    t('same', one({ t: 'pdf', has: ['KAPPA'], not: ['BETA'] }), {
      in: ['cv.docx'],
      plan: plan('convert', ['ATT1'], ['pdf']),
    }),
    t('merge both', one({ t: 'pdf', has: ['BETA', 'KAPPA'] }), {
      plan: plan('edit', ['FILE3', 'FILE1'], ['pdf'], [{ type: 'merge' }]),
    }),
  ),

  // ---- Written files -------------------------------------------------------------------------------------------------
  c(
    'E01',
    'a report, again in word, then shorter',
    t('make a pdf report about tea', one({ t: 'pdf', has: ['Scripted Report'] }), {
      plan: plan('create', [], ['pdf']),
    }),
    t('again but in word', one({ t: 'docx', has: ['Scripted Report'] }), {
      plan: plan('convert', ['FILE1'], ['docx']),
    }),
    t('add a line about sugar', one({ t: 'docx' }), { plan: plan('create', ['FILE1'], ['docx']) }),
  ),
  c(
    'E02',
    'the answer in the chat becomes a file, then another',
    t('اكتبلي نبذة عن النيل', chat, { plan: say }),
    t('حطها في ملف وورد', one({ t: 'docx', has: ['تجريبية'] }), {
      plan: plan('convert', ['THREAD'], ['docx']),
    }),
    t('و pdf', one({ t: 'pdf' }), { plan: plan('convert', ['FILE1'], ['pdf']) }),
  ),
  c(
    'E03',
    'asked for the topic, answered in two words',
    t('presentation', none(), {
      plan: plan('ask', [], ['pptx'], [], { ambiguity: { missing: 'content', choices: [] } }),
    }),
    t('about whales', one({ t: 'pptx' }), { plan: plan('create', [], ['pptx']) }),
    t('pdf', one({ t: 'pdf' }), { plan: plan('convert', ['FILE1'], ['pdf']) }),
  ),
  c(
    'E04',
    'a table pasted, first as excel, then no, csv',
    t('excel\nname,age\nMona,31\nOmar,27', one({ t: 'xlsx', has: ['Mona', '27'] }), {
      plan: plan('convert', ['PASTE'], ['xlsx']),
    }),
    t('لا csv', one({ t: 'csv', has: ['Mona', '27'] }), {
      plan: plan('convert', ['FILE1'], ['csv']),
    }),
    t('perfect thx', chat, { plan: say }),
  ),

  // ---- Sound and video -----------------------------------------------------------------------------------------------
  c(
    'F01',
    'a clip as mp3, cut, cut less',
    t('هاتها mp3', one({ t: 'mp3', dur: 6 }), {
      in: ['clip.mp4'],
      plan: plan('convert', ['ATT1'], ['mp3']),
    }),
    t('first 2 seconds', one({ t: 'mp3', dur: 2 }), {
      plan: plan('edit', ['FILE1'], ['same'], [{ type: 'trim', startSec: 0, endSec: 2 }]),
    }),
    t('لا 4', one({ t: 'mp3', dur: 4 }), {
      plan: plan('edit', ['FILE2'], ['same'], [{ type: 'trim', startSec: 0, endSec: 4 }]),
    }),
    t('😍', chat, { plan: say }),
  ),
  c(
    'F02',
    'a gif of the clip, then the clip itself muted, then smaller',
    t('gif', one({ t: 'gif' }), { in: ['clip.mp4'], plan: plan('convert', ['ATT1'], ['gif']) }),
    t('الفيديو نفسه من غير صوت', one({ t: 'mp4', silent: true, dur: 6 }), {
      plan: plan('edit', ['FILE2'], ['same'], [{ type: 'mute' }]),
    }),
    t('smaller', one({ t: 'mp4', ltLast: true, silent: true }), {
      plan: plan('edit', ['FILE1'], ['same'], [{ type: 'compress' }]),
    }),
  ),
  c(
    'F03',
    'a song to mp3 and m4a at once, both in a locked zip',
    t(
      'mp3 and m4a',
      {
        files: [
          { t: 'mp3', dur: 8 },
          { t: 'm4a', dur: 8 },
        ],
      },
      { in: ['song.wav'], plan: plan('convert', ['ATT1'], ['mp3', 'm4a']) },
    ),
    t('الاتنين في zip', one({ t: 'zip', pw: null, exts: ['mp3', 'm4a'] }), {
      plan: plan('archive', ['FILE1', 'FILE2'], ['zip']),
    }),
    t('with password Song#1', one({ t: 'zip', pw: 'Song#1', locked: true, exts: ['mp3', 'm4a'] }), {
      plan: relock,
      arc: arc('REPACKAGE', 'SECRET_1'),
    }),
  ),

  // ---- Edited, repeated and stopped messages --------------------------------------------------------------------------
  c(
    'G01',
    'the message is edited: the first file is not what counts',
    t('png', one({ t: 'png' }), { in: ['dog.jpg'], plan: plan('convert', ['ATT1'], ['png']) }),
    t('webp', one({ t: 'webp', w: 500, h: 400 }), {
      do: 'edit',
      plan: plan('convert', ['ATT1'], ['webp']),
    }),
    t('pdf', one({ t: 'pdf', pages: 1 }), { plan: plan('convert', ['FILE1'], ['pdf']) }),
  ),
  c(
    'G02',
    'the last answer is made again',
    t('300 wide', one({ t: 'png', w: 300, h: 225 }), {
      in: ['photo.png'],
      plan: plan('edit', ['ATT1'], ['same'], [{ type: 'resize', width: 300 }]),
    }),
    t('300 wide', one({ t: 'png', w: 300, h: 225 }), {
      do: 'regenerate',
      plan: plan('edit', ['ATT1'], ['same'], [{ type: 'resize', width: 300 }]),
    }),
    t('jpg', one({ t: 'jpg', w: 300, h: 225 }), { plan: plan('convert', ['FILE1'], ['jpg']) }),
  ),
  c(
    'G03',
    'an archive question made again, and the opened archive made again',
    t('unzip', askPw, { in: ['trip.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t('unzip', askPw, { do: 'regenerate', plan: unzip(), arc: arc('EXTRACT') }),
    t('Tiger#2024', loose, { plan: say, arc: arc('EXTRACT') }),
    t('Tiger#2024', loose, { do: 'regenerate', plan: say, arc: arc('EXTRACT') }),
  ),
  c(
    'G04',
    'stopped, then asked again',
    t(
      'make a pdf report about coffee',
      { none: true },
      { do: 'stop', plan: plan('create', [], ['pdf']) },
    ),
    t('go on, the pdf about coffee', one({ t: 'pdf', has: ['Scripted Report'] }), {
      plan: plan('create', [], ['pdf']),
    }),
    t('merci', chat, { plan: say }),
  ),
  c(
    'G05',
    'the password message is edited from wrong to right',
    t('unzip', askPw, { in: ['trip.7z'], plan: unzip(), arc: arc('EXTRACT') }),
    t('Falcn#11', none(/does not open/iu), { plan: say, arc: arc('EXTRACT') }),
    t('Falcon#11', loose, { do: 'edit', plan: say, arc: arc('EXTRACT') }),
  ),
  c(
    'G06',
    'stopped at once, then asked again',
    t(
      'make a pdf report about tea',
      { none: true },
      { do: 'stop', stopAt: 300, plan: plan('create', [], ['pdf']) },
    ),
    t('tea pdf', one({ t: 'pdf', has: ['Scripted Report'] }), {
      plan: plan('create', [], ['pdf']),
    }),
  ),
  c(
    'G07',
    'stopped a second in, then asked twice',
    t(
      'اعملي pdf عن الشاي',
      { none: true },
      { do: 'stop', stopAt: 1200, plan: plan('create', [], ['pdf']) },
    ),
    t('pdf el shay', one({ t: 'pdf', has: ['Scripted Report'] }), {
      plan: plan('create', [], ['pdf']),
    }),
    t('and a docx of it', one({ t: 'docx' }), { plan: plan('convert', ['FILE1'], ['docx']) }),
  ),
  c(
    'G08',
    'stopped late in the wait, then the same words again',
    t(
      'make a pdf report about sugar',
      { none: true },
      { do: 'stop', stopAt: 4500, plan: plan('create', [], ['pdf']) },
    ),
    t('make a pdf report about sugar', one({ t: 'pdf', has: ['Scripted Report'] }), {
      plan: plan('create', [], ['pdf']),
    }),
  ),
  c(
    'G09',
    'a Stop after the file is there does not touch the next message',
    t('make a pdf report about salt', one({ t: 'pdf', has: ['Scripted Report'] }), {
      stopAfter: true,
      plan: plan('create', [], ['pdf']),
    }),
    t('and a docx of it', one({ t: 'docx' }), { plan: plan('convert', ['FILE1'], ['docx']) }),
    t('merci', chat, { plan: say }),
  ),

  // ---- Delete, send, links, refusals ------------------------------------------------------------------------------------
  c(
    'H01',
    'delete: no, then yes',
    t('png', one({ t: 'png' }), { in: ['dog.jpg'], plan: plan('convert', ['ATT1'], ['png']) }),
    t('احذفها', none(/dog-.*png/u), { plan: plan('delete_files', ['FILE1']) }),
    t('لا', { none: true, not: /^تم الحذف|^حُذف/u }, { plan: say }),
    t('delete it', none(/Delete for good: dog-.*png/u), { plan: plan('delete_files', ['FILE1']) }),
    t('yes', none(/Deleted: dog-.*png/u), { plan: say }),
    t('pdf', one({ t: 'pdf', pages: 1 }), { plan: plan('convert', ['FILE2'], ['pdf']) }),
  ),
  c(
    'H02',
    'delete, but he asks something else: nothing is deleted',
    t('delete this', none(/yes/iu), { in: ['notes.txt'], plan: plan('delete_files', ['ATT1']) }),
    t('wait what does it say?', chat, { plan: say }),
    t('ok pdf', one({ t: 'pdf', has: ['ALPHA'] }), { plan: plan('convert', ['FILE1'], ['pdf']) }),
  ),
  c(
    'H03',
    'to my email, no, to drive, no',
    t('pdf', one({ t: 'pdf', has: ['ALPHA'] }), {
      in: ['notes.txt'],
      plan: plan('convert', ['ATT1'], ['pdf']),
    }),
    t('ابعتهولي ايميل', none(/notes-.*pdf/iu), {
      plan: plan('send_file', ['FILE1'], [], [], { destination: 'EMAIL' }),
    }),
    t('لا مش الايميل، درايف', none(/notes-.*pdf.*Drive/iu), {
      plan: plan('send_file', ['FILE1'], [], [], { destination: 'DRIVE' }),
    }),
    t('خلاص مش مهم', chat, { plan: say }),
  ),
  c(
    'H04',
    'a video link: asked, refused, then a new topic',
    t('https://www.youtube.com/watch?v=aaaaaaaaaaa mp3', none(/yes/iu), {
      plan: plan('fetch', ['LINK1'], ['mp3']),
    }),
    t('no', none(/nothing/iu), { plan: say }),
    t('what is the capital of Japan', chat, { plan: say }),
  ),
  c(
    'H05',
    'a type nobody makes, then one that works, then another of the original',
    t('exe', none(/EXE/u), { in: ['notes.txt'], plan: plan('convert', ['ATT1'], ['exe']) }),
    t('ok word', one({ t: 'docx', has: ['ALPHA'] }), {
      plan: plan('convert', ['FILE1'], ['docx']),
    }),
    t('مش ده قصدي، html', one({ t: 'html', has: ['ALPHA'] }), {
      plan: plan('convert', ['FILE2'], ['html']),
    }),
  ),
  c(
    'H06',
    'archive and pdf in one chat: each password belongs to its own file',
    t('unzip Tiger#2024', loose, { in: ['trip.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t(
      'and lock this with password Key#90',
      one({ t: 'pdf', pw: 'Key#90', locked: true, pages: 2 }),
      { in: ['invoice.pdf'], plan: plan('edit', ['ATT1'], ['same'], [lock()]) },
    ),
    t('now the zip as 7z', open('7z'), {
      plan: plan('archive', ['FILE5'], ['7z']),
      arc: arc('REPACKAGE', null, '7Z'),
    }),
  ),

  // ---- Added after the first run, for what the fixes changed; not counted among the hundred -----------------------------
  c(
    'N01',
    'a pdf locked, the password changed, then converted: opened with what this chat knows',
    t('lock with password Nile#21', one({ t: 'pdf', pw: 'Nile#21', locked: true, pages: 2 }), {
      in: ['invoice.pdf'],
      plan: plan('edit', ['ATT1'], ['same'], [lock()]),
    }),
    t(
      'change it to password Desert#4',
      one({ t: 'pdf', pw: 'Desert#4', locked: true, wrong: 'Nile#21', pages: 2 }),
      { plan: relock },
    ),
    t('word', one({ t: 'docx', has: ['GAMMA'] }), { plan: plan('convert', ['FILE1'], ['docx']) }),
  ),
  c(
    'N02',
    'the locked archive made here is unpacked, locked again with the same one, and the pdf too',
    t('zip with password Moon#66', locked('zip', 'Moon#66'), {
      in: ['notes.txt', 'photo.png'],
      plan: plan('archive', ['ATT1', 'ATT2'], ['zip'], [lock()]),
    }),
    t('طلعهم تاني', loose, { plan: unzip('FILE1'), arc: arc('EXTRACT') }),
    t('اقفلها بنفس الباسورد', locked('zip', 'Moon#66'), {
      plan: pack('zip', lock()),
      arc: arc('REPACKAGE', 'SAME'),
    }),
    t('and this pdf same password', one({ t: 'pdf', pw: 'Moon#66', locked: true, pages: 2 }), {
      in: ['invoice.pdf'],
      plan: plan('edit', ['ATT1'], ['same'], [lock()]),
    }),
  ),
  c(
    'N03',
    'two locked archives, each with its own password, the first one again',
    t('unzip Tiger#2024', loose, { in: ['trip.zip'], plan: unzip(), arc: arc('EXTRACT') }),
    t('and this one', askPw, { in: ['arabic.7z'], plan: unzip(), arc: arc('EXTRACT') }),
    t('make the first one 7z', open('7z'), {
      plan: plan('archive', ['FILE4'], ['7z']),
      arc: arc('REPACKAGE', null, '7Z'),
    }),
  ),
  c(
    'N04',
    'a wrong password for a pdf typed with Arabic digits and the right one after it',
    t('اقفله بباسورد 77123', one({ t: 'pdf', pw: '77123', locked: true, pages: 2 }), {
      in: ['invoice.pdf'],
      plan: plan('edit', ['ATT1'], ['same'], [lock()]),
    }),
    t('first page only', one({ t: 'pdf', pw: '77123', locked: true, pages: 1, has: ['GAMMA'] }), {
      plan: plan('edit', ['FILE1'], ['same'], [{ type: 'pages', ranges: [{ from: 1, to: 1 }] }]),
    }),
  ),
];
