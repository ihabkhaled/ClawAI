import { describe, expect, it } from 'vitest';
import { FileAction, FileMissing } from '@claw/shared-types';
import type { FileManifest, FileUnderstandingLimits } from '../types/file-understanding.types';
import type { TurnIntentAnswer } from '../types/turn-intent.types';
import { fallbackFileIntent } from '../utilities/file-fallback.utility';
import { detectFileIntent } from '../utilities/file-intent.utility';
import { parseFileManifest } from '../utilities/file-manifest.utility';
import { applyFileIntent, modelTurnIntentPayload } from '../utilities/turn-intent.utility';

const limits: FileUnderstandingLimits = {
  enabled: true,
  maxOps: 3,
  maxSources: 10,
  askConfidence: 0.6,
  fallbackMaxChars: 160,
  fallbackMaxWords: 8,
  fallbackMaxCreateWords: 30,
};

const manifestOf = (...names: string[]): FileManifest =>
  parseFileManifest({
    items: names.map((name, index) => ({ handle: `ATT${String(index + 1)}`, name })),
  }) as FileManifest;

const read = (message: string, manifest = manifestOf(), previousTurnKind?: string) =>
  fallbackFileIntent({ message, manifest, previousTurnKind }, limits);

describe('a question word inside a request does not cancel it', () => {
  it.each([
    'make a pdf guide on how to bake bread',
    'Create a PDF report which lists all employees',
    'exporta la tabla como excel',
    'salva isso como pdf',
    'сохрани это как pdf',
    'create an excel that shows OK if the cell is empty',
    'write a guide on how to bake bread as a pdf',
    'give me instructions on how to bake bread in a word document',
    'haz una guía de cómo hornear pan en pdf',
    'crea un pdf que explique qué es el agua',
    'اعمل ملف pdf يشرح كيف تخبز الخبز',
    'یک pdf بساز که چطور نان بپزیم',
    'चाय कैसे बनाएं इस पर PDF बनाओ',
    '做一个pdf介绍如何烤面包',
    'сделай pdf о том, как печь хлеб',
    'erstelle ein pdf, warum der Himmel blau ist',
    'make a zip with main.py and error.js',
    'convert the pdf you sent to word',
    'the pdf is broken, make it again',
    'Sales dropped, why is unclear. Create a PDF report on it',
  ])('request: %s', (message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(true);
  });

  it.each([
    'can you explain how to save as pdf',
    'explain how to convert a photo to pdf',
    'give me the steps to create a zip in Linux',
    'tell me which pdf is best',
    'wie kann ich ein pdf machen',
    'cómo convertir a pdf',
    'como converter para pdf',
    'как сделать pdf',
    'объясни, как сохранить pdf',
    'چطور pdf بسازم',
    'كيف اعمل ملف PDF؟',
    '如何转成pdf',
    'PDFを作成する方法を教えて',
    'PDF और Word में दो अंतर बताओ',
    'the report.pdf you sent is wrong',
    'fix the bug in app.ts',
    'give me a fix for the error in app.py',
    'write about the difference between pdf and docx',
  ])('mention: %s', (message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(false);
  });

  it('reads "as" words in the strict fallback too', () => {
    for (const message of ['guárdalo como pdf', 'сохрани как pdf', 'сохрани это как pdf']) {
      expect(read(message, manifestOf(), 'TEXT')).toMatchObject({
        action: FileAction.CONVERT,
        sources: ['THREAD'],
        outputFormats: ['pdf'],
      });
    }
    expect(read('cómo convertir a pdf', manifestOf('a.docx'))).toBeNull();
  });

  it('stays linear on a hostile message', () => {
    const started = performance.now();
    for (const piece of ['how to make pdf ', 'make pdf ', 'как pdf ', 'pdf is empty. ']) {
      detectFileIntent(piece.repeat(4000));
    }
    expect(performance.now() - started).toBeLessThan(8000);
  });
});

describe('naming the attached file is not asking for a format', () => {
  it.each([
    ['summarize this pdf', 'report.pdf'],
    ['summarize this pdf', 'notes.md'],
    ['read the excel and tell me the total', 'data.csv'],
    ['check the grammar in the word document', 'letter.pdf'],
    ['give me a summary of the pdf', 'notes.md'],
    ['give me the total of this excel', 'data.csv'],
    ['what does the excel say', 'data.csv'],
    ['translate the pdf', 'notes.md'],
    ['لخص ملف pdf', 'notes.md'],
    ['لخص هذا ال pdf', 'notes.md'],
    ['resume este pdf', 'notes.md'],
    ['résume le pdf', 'notes.md'],
    ['fasse das pdf zusammen', 'notes.md'],
    ['总结这个pdf', 'notes.md'],
    ['PDF में क्या लिखा है', 'notes.md'],
    ['open pdf', 'notes.md'],
    ['اقطع من الدقيقة ونصف حتى النهاية واحفظه mp3', 'voice.ogg'],
    ['pdf', 'report.pdf'],
  ])('%s with %s stays in chat', (message, name) => {
    expect(read(message, manifestOf(name))).toBeNull();
  });

  it.each([
    'thanks, the pdf looks great',
    'who made the pdf format',
    'nice pdf',
    'the text in pdf is blurry',
    'this is a pdf',
  ])('%s after an answer stays in chat', (message) => {
    expect(read(message, manifestOf(), 'TEXT')).toBeNull();
  });

  it.each([
    ['png', 'photo.heic', 'png'],
    ['pdf pls', 'notes.md', 'pdf'],
    ['pdf version please', 'notes.md', 'pdf'],
    ['i want pdf', 'notes.md', 'pdf'],
    ['can i get it in pdf', 'notes.md', 'pdf'],
    ['make it a pdf', 'notes.md', 'pdf'],
    ['turn this into a pdf', 'notes.md', 'pdf'],
    ['send as pdf', 'notes.md', 'pdf'],
    ['pásalo a pdf', 'notes.md', 'pdf'],
    ['mettilo in pdf', 'notes.md', 'pdf'],
    ['mets en pdf', 'notes.md', 'pdf'],
    ['passa pra pdf', 'notes.md', 'pdf'],
    ['عايزها pdf', 'notes.md', 'pdf'],
    ['خليها pdf', 'notes.md', 'pdf'],
    ['هاتها pdf', 'notes.md', 'pdf'],
    ['pdf में बदलो', 'notes.md', 'pdf'],
    ['pdfにして', 'notes.md', 'pdf'],
    ['pdfでお願いします', 'notes.md', 'pdf'],
    ['ขอเป็น pdf', 'notes.md', 'pdf'],
    ['转成pdf', 'notes.md', 'pdf'],
    ['要pdf', 'notes.md', 'pdf'],
    ['convert the pdf to word', 'a.pdf', 'docx'],
  ])('%s with %s converts', (message, name, format) => {
    expect(read(message, manifestOf(name))).toMatchObject({
      action: FileAction.CONVERT,
      sources: ['ATT1'],
      outputFormats: [format],
    });
  });

  it.each([
    ['my resume to pdf', 'notes.md'],
    ['make this pdf', 'notes.md'],
    ['can u do pdf', 'notes.md'],
    ['make this pdf shorter', null],
    ['nice pdf, make the title bigger', null],
  ])('reads %s by what is left around the format', (message, name) => {
    const out = read(message, name === null ? manifestOf() : manifestOf(name), 'TEXT');
    if (name === null) expect(out).toBeNull();
    else expect(out).toMatchObject({ outputFormats: ['pdf'], sources: ['ATT1'] });
  });

  it('creates new content with a question word in the topic', () => {
    expect(read('write a guide on how to make bread as a pdf')).toMatchObject({
      action: FileAction.CREATE,
      outputFormats: ['pdf'],
    });
  });

  it('gives the last answer as a file when only the file is named', () => {
    expect(read('give me the pdf', manifestOf(), 'TEXT')).toMatchObject({ sources: ['THREAD'] });
  });
});

describe('a rejected file part never falls through to the model writer', () => {
  const photo = manifestOf('photo.jpg');
  const badOps = {
    action: 'edit',
    sources: ['ATT1'],
    outputFormats: ['same'],
    ops: [{ type: 'resize', width: 50, unit: '%' }],
    language: 'en',
  };
  const answer = (file: unknown, confidence = 0.9): TurnIntentAnswer => ({
    intent: 'FILE',
    fileFormat: 'jpg',
    confidence,
    file,
  });
  const apply = (given: TurnIntentAnswer, message: string, fileManifest?: FileManifest) =>
    applyFileIntent(given, { message, fileManifest }, limits);

  it.each([
    ['an unknown op key', answer(badOps)],
    ['a low confidence', answer({ ...badOps, ops: [] }, 0.55)],
    ['no file part at all', answer(undefined)],
  ])('asks on %s', (_name, given) => {
    const out = apply(given, 'make this photo 50% smaller', photo);
    expect(out).toMatchObject({
      intent: 'TEXT',
      fileFormat: null,
      fileIntent: {
        action: FileAction.ASK,
        sources: ['ATT1'],
        ambiguity: { missing: FileMissing.VALUE },
      },
    });
    expect(modelTurnIntentPayload(out, true)).toMatchObject({
      kind: 'TEXT',
      file: { action: FileAction.ASK },
    });
  });

  it('never asks a second time', () => {
    const pending = { ...photo, pendingQuestion: 'How small?' };
    expect(apply(answer(badOps), 'half', pending)).toMatchObject({
      intent: 'TEXT',
      fileIntent: { action: FileAction.ANSWER_ONLY },
    });
  });

  it('uses the plain reading of a short request when the model part is broken', () => {
    expect(apply(answer(badOps), 'png please', photo)).toMatchObject({
      intent: 'FILE',
      fileFormat: 'png',
      fileIntent: { action: FileAction.CONVERT, sources: ['ATT1'] },
    });
  });

  it('leaves new content and old publishers alone', () => {
    expect(apply(answer(undefined), 'make a pdf about rome', manifestOf()).intent).toBe('FILE');
    expect(apply(answer(undefined), 'make a pdf about rome').intent).toBe('FILE');
  });
});
