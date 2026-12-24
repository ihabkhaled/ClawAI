import { FileAction, FileFormat, FileMissing } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { ConfirmQuestion } from '../enums/confirm-question.enum';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import type { FilePending, FileRef } from '../types/file-turn.types';
import { completePending, readConfirmation } from '../utilities/file-confirm.utility';
import { pastedText } from '../utilities/pasted-material.utility';
import { reading } from './support/file-turn.harness';

const RIGHTS = ConfirmQuestion.RIGHTS;
const DELETE = ConfirmQuestion.DELETE;

describe('a plain yes', () => {
  it.each([
    ...['yes', 'Yes.', 'yesss', 'ok', 'OK!', 'sure, thanks', 'yes please', 'yep 👍', '👍🏽', '✅'],
    ...[
      'yes, it is my own video',
      'yes it’s mine',
      'it is mine',
      'I have permission',
      'yes i made it',
    ],
    ...[
      'نعم',
      'أيوه',
      'ايووووه',
      'اه ملكي',
      'نعم، الفيديو بتاعي',
      'تمام',
      'aywa',
      'ايوه انا عندي اذن',
    ],
    ...['ja', 'ja bitte', 'Ja, das ist mein Video', 'sí', 'sí, es mío', 'بله', 'بله مال خودمه'],
    ...['oui', 'Oui, c’est à moi', 'oui, c’est ma vidéo', 'हाँ', 'जी हाँ', 'हाँ यह मेरा वीडियो है'],
    ...[
      'sì',
      'sì, è mio',
      'はい',
      'はい、私の動画です',
      'sim',
      'sim, é meu',
      'да',
      'да, это моё видео',
    ],
    ...['ใช่', 'ใช่ครับ', '是', '是的', '是我的', '好的，谢谢'],
  ])('confirms the rights: "%s"', (text) => {
    expect(readConfirmation(text, RIGHTS)).toBe(true);
  });

  it.each(['yes mp3', 'yes, the mp3 please', 'نعم mp3'])(
    'may repeat the type that was asked about: "%s"',
    (text) => {
      expect(readConfirmation(text, RIGHTS, ['mp3'])).toBe(true);
      expect(readConfirmation(text, RIGHTS, ['mp4'])).toBeNull();
    },
  );

  it.each([
    ...['yes', 'yes delete it', 'delete it', 'احذفه', 'نعم احذفها', 'sim, pode apagar', 'удали'],
    ...['削除して', '删除吧', 'ja, löschen', 'ลบเลย', 'हटा दो'],
  ])('confirms a delete: "%s"', (text) => {
    expect(readConfirmation(text, DELETE)).toBe(true);
  });
});

describe('everything that is not a plain yes', () => {
  it.each([
    // The review's five, and the same kinds of sentence in other languages.
    ...[
      'yes but it is not mine',
      'نعم بس مش ملكي',
      'ok never mind',
      'ok, just summarize it instead',
    ],
    ...['ok what is the capital of France?', 'yes?', 'sure?', 'ok but only the first minute'],
    ...['yes if it is free', 'yes and also translate it', 'yes my friend sent it', 'yes, as a gif'],
    ...[
      'ja, aber nicht meins',
      'ja aber von einem Freund',
      'sí, pero no es mío',
      'oui mais pas à moi',
    ],
    ...[
      'oui si c’est gratuit',
      'sì ma non è mio',
      'sim, mas não é meu',
      'да, но не моё',
      'да если можно',
    ],
    ...[
      'はい、でも私のではない',
      '是的，但是不是我的',
      '好不好',
      'ใช่ แต่ไม่ใช่ของฉัน',
      'हाँ लेकिन मेरा नहीं',
    ],
    ...['بله ولی مال من نیست', 'ايوه لو مش مشكلة', 'اه بس هو بتاع صاحبي', 'لا اعرف', 'ok ازاي؟'],
    ...[
      'i am not sure',
      'yes delete it',
      'yes 2',
      'okra soup',
      'yesterday',
      'ok google',
      'okay so',
    ],
    ...['i do not own it', 'not mine', 'i have no permission', 'it belongs to a company', ''],
  ])('is no yes about rights: "%s"', (text) => {
    const answer = readConfirmation(text, RIGHTS);
    // "okay so" says yes and nothing more.
    expect(answer === true).toBe(text === 'okay so');
  });

  it.each([
    ...[
      'yes but tell me what is in it first',
      'yes, the other one',
      'delete all my files',
      'it is mine',
    ],
    ...[
      'delete it tomorrow',
      'not that one',
      'do not delete it',
      'لا تحذفه',
      'اه بس مش ده',
      'keep it',
    ],
    ...['yes, but keep the pdf', 'why delete it?', 'delete the first one', 'no, delete the csv'],
  ])('is no yes about deleting: "%s"', (text) => {
    expect(readConfirmation(text, DELETE)).not.toBe(true);
  });

  it.each([
    ...[
      'no',
      'No.',
      'no thanks',
      'nope',
      'cancel',
      'لا',
      'لأ شكرا',
      'لا مش ملكي',
      'بلاش',
      'nein danke',
    ],
    ...[
      'no gracias',
      'نه ممنون',
      'non merci',
      'नहीं',
      'no grazie',
      'いいえ',
      '結構です',
      'não',
      'нет',
    ],
    ...[
      'ไม่',
      '不用',
      '不是我的',
      'ok never mind',
      'yes but it is not mine',
      'نعم بس مش ملكي',
      '❌',
    ],
  ])('is a no: "%s"', (text) => {
    expect(readConfirmation(text, RIGHTS)).toBe(false);
  });
});

const ref = (handle: string, name: string, origin = FileRefOrigin.EARLIER): FileRef => ({
  handle: handle as FileRef['handle'],
  name,
  fileId: `id-${handle}-${name}`,
  mimeType: '',
  sizeBytes: 1,
  format: null,
  origin,
});
const waiting = (
  missing: FileMissing,
  more: Partial<FilePending['intent']> = {},
  refs: FileRef[] = [],
  choices: string[] = [],
): FilePending => ({
  kind: FilePendingKind.QUESTION,
  question: '?',
  request: 'convert it',
  intent: reading({ action: FileAction.CONVERT, ...more, ambiguity: { missing, choices } }),
  refs,
});

describe('the answer to "which format?"', () => {
  const old = ref('FILE1', 'a.docx');
  const pending = waiting(FileMissing.FORMAT, { sources: ['FILE1'] }, [old], ['pdf', 'txt']);

  it.each([
    ['pdf', ['pdf']],
    ['.PDF!', ['pdf']],
    ['as a pdf please', ['pdf']],
    ['pdf من فضلك', ['pdf']],
    ['خليها وورد', ['docx']],
    ['بي دي اف', ['pdf']],
    ['word', ['docx']],
    ['pdf and excel', ['pdf', 'xlsx']],
    ['pdfにしてください', ['pdf']],
    ['pdfで', ['pdf']],
    ['pdf格式', ['pdf']],
    ['tar.gz', ['tar.gz']],
    ['2', ['txt']],
    ['٢', ['txt']],
    ['the second one', ['txt']],
    ['التاني', ['txt']],
    // Not an answer: routing reads these.
    ['not pdf', null],
    ['anything but pdf', null],
    ['what is pdf?', null],
    ['pdf or word', null],
    ['مش pdf', null],
    ['kein pdf', null],
    ['不要pdf', null],
    ['only pdf if it is small', null],
    ['7', null],
    ['never mind', null],
    ['make me a poem', null],
  ])('"%s"', (text, formats) => {
    const answer = completePending(pending, text, [old]);

    expect(answer?.intent.outputFormats ?? null).toEqual(formats);
    if (formats !== null) {
      expect(answer?.sources).toEqual([old]);
    }
  });

  it('is about the file that came with it, not the older one', () => {
    const brought = ref('ATT1', 'new.csv', FileRefOrigin.NOW);

    expect(completePending(pending, 'xlsx', [brought, old])?.sources).toEqual([brought]);
  });
});

describe('the answer to "which file?"', () => {
  const pending = waiting(FileMissing.SOURCE, { outputFormats: ['pdf'] });
  const dog = ref('ATT1', 'dog.jpg', FileRefOrigin.NOW);

  it.each(['', 'this one', 'here it is', 'اهو', 'ده', 'pdf please', 'これ', '👍'])(
    'takes the attached file with "%s"',
    (text) => {
      expect(completePending(pending, text, [dog])?.sources).toEqual([dog]);
    },
  );

  it.each([
    'what breed is this dog?',
    'ايه نوع الكلب ده؟',
    'describe it',
    'no',
    'not this one',
    'as png',
  ])('leaves the file alone with "%s"', (text) => {
    expect(completePending(pending, text, [dog])).toBeNull();
  });

  it('never offers to delete a file that came with the answer', () => {
    const listed = [ref('FILE1', 'report.pdf'), ref('FILE2', 'report.pdf')];
    const names = listed.map((item) => item.name);
    const which = waiting(
      FileMissing.SOURCE,
      { action: FileAction.DELETE_FILES },
      listed.map((item, index) => ({ ...item, fileId: `r${String(index + 1)}` })),
      names,
    );

    expect(completePending(which, '', [dog])).toBeNull();
    expect(completePending(which, 'this one', [dog])).toBeNull();
    // Two files with one name are told apart by their place.
    expect(completePending(which, 'number 2', [dog])?.sources[0]?.fileId).toBe('r2');
  });
});

describe('pasted text', () => {
  const { PDF, XLSX, DOCX } = FileFormat;

  it.each<[string, string[], string]>([
    // The review's four.
    [
      'Turn this into a PDF. Meeting is at 10:30 in room 4, bring laptops',
      [PDF],
      'Meeting is at 10:30 in room 4, bring laptops',
    ],
    [
      'make this a pdf Visit https://example.com for more',
      [PDF],
      'Visit https://example.com for more',
    ],
    [
      'Dear John,\nThank you for coming.\nBest, Ali\nmake it a pdf',
      [PDF],
      'Dear John,\nThank you for coming.\nBest, Ali',
    ],
    ['Shopping list: milk, eggs, bread. make it a pdf', [PDF], 'Shopping list: milk, eggs, bread.'],
    ['make pdf\nWifi name: Home\nWifi password: x', [PDF], 'Wifi name: Home\nWifi password: x'],
    ['make a pdf: one\ntwo', [PDF], 'one\ntwo'],
    [
      'Hi! Please turn this into a pdf:\n\n  - one\n  - two\n\nend',
      [PDF],
      '  - one\n  - two\n\nend',
    ],
    ['PDF please\n10:30 lunch\n12:00 talk', [PDF], '10:30 lunch\n12:00 talk'],
    ['make this a pdf Visit us\nMonday: closed', [PDF], 'Visit us\nMonday: closed'],
    ['turn this into a pdf 1. buy milk\n2. sleep', [PDF], '1. buy milk\n2. sleep'],
    ['make a pdf of my notes\nfirst line\nsecond', [PDF], 'first line\nsecond'],
    ['milk, eggs, bread, make it a pdf please', [PDF], 'milk, eggs, bread'],
    ['a,b\n1,2\nxlsx please', [XLSX], 'a,b\n1,2'],
    [
      'name\tage\nAli\t3\ncan you turn all of this into a nice excel for Ahmed',
      [XLSX],
      'name\tage\nAli\t3',
    ],
    ['حول النص ده الى pdf:\nمرحبا 10:30\nشكرا', [PDF], 'مرحبا 10:30\nشكرا'],
    ['مرحبا يا علي\nالاجتماع بكرة\nاعمله pdf', [PDF], 'مرحبا يا علي\nالاجتماع بكرة'],
    ['خليه وورد\nسطر اول\nسطر تاني', [DOCX], 'سطر اول\nسطر تاني'],
    ['把下面的内容做成pdf：\n第一行\n第二行', [PDF], '第一行\n第二行'],
    ['これをpdfにして\n会議は10:30です', [PDF], '会議は10:30です'],
    ['转成pdf 明天开会', [PDF], '明天开会'],
    ['mets ceci en pdf\nBonjour Luc,\nà demain', [PDF], 'Bonjour Luc,\nà demain'],
    ['Mach daraus ein PDF: Treffen um 10:30', [PDF], 'Treffen um 10:30'],
    ['сделай pdf\nПривет, Иван\nДо встречи', [PDF], 'Привет, Иван\nДо встречи'],
    ['put this in a file:\nDear Sara', [], 'Dear Sara'],
    // Nothing is an instruction: nothing is lost.
    ['The pdf is attached.\nBye, Ali', [PDF], 'The pdf is attached.\nBye, Ali'],
    ['PDF files are great\nBuy now', [PDF], 'PDF files are great\nBuy now'],
    [
      'I need you.\nPlease send the file to Ahmed.',
      [PDF],
      'I need you.\nPlease send the file to Ahmed.',
    ],
    [
      'Convert your pdf easily.\nBuy now.\nmake it docx',
      [DOCX],
      'Convert your pdf easily.\nBuy now.',
    ],
    ['Dear John,\nsee you', [PDF], 'Dear John,\nsee you'],
    // A fence is the material.
    ['make this csv an xlsx\n```csv\na,b\n1,2\n```', [XLSX], 'a,b\n1,2'],
    ['make it a pdf\n```\na\n```\nand\n```\nb\n```', [PDF], '```\na\n```\nand\n```\nb\n```'],
    ['make it a pdf', [PDF], ''],
  ])('%s', (content, formats, material) => {
    expect(pastedText(content, formats)).toBe(material);
  });

  it('reads a huge paste quickly', () => {
    const started = performance.now();
    pastedText(`make it a pdf\n${'word '.repeat(60_000)}`, [PDF]);
    pastedText(`${'x'.repeat(200_000)} make it a pdf`, [PDF]);
    pastedText('.'.repeat(200_000), [PDF]);

    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
