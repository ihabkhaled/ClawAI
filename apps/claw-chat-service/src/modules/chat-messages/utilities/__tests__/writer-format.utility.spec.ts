import { describe, expect, it } from 'vitest';

import { decideWriterFormat, writerRefusalReason } from '../writer-format.utility';
import { parseLinkPlan } from '../link-file-planner.utility';

describe('decideWriterFormat: a named type is written or refused, never swapped for .txt silently', () => {
  it.each([
    ['routed pdf', 'PDF', undefined, 'x', 'PDF'],
    ['model says word', undefined, 'word', 'x', 'DOCX'],
    ['model says jpg-less xls', undefined, 'xls', 'x', 'XLSX'],
    ['model says .md', undefined, '.md', 'x', 'MD'],
    ['model says markdown', undefined, 'markdown', 'x', 'MD'],
    ['model says txt', undefined, 'txt', 'x', 'TXT'],
    ['keyword excel', undefined, undefined, 'make an excel of my costs', 'XLSX'],
    ['keyword Arabic', undefined, undefined, 'اعمل عرض تقديمي عن القمر', 'PPTX'],
    ['keyword pdf in Chinese text', undefined, undefined, '做一个 PDF 报告', 'PDF'],
    ['asked as txt', undefined, undefined, 'give me the list as txt', 'TXT'],
  ])('%s', (_label, chosen, named, prompt, expected) => {
    expect(decideWriterFormat({ chosen, named, prompt, targetMaxWords: 5 })).toEqual({
      refused: false,
      format: expected,
    });
  });

  it.each(['png', 'jpg', 'webp', 'gif', 'mp3', 'mp4', 'exe', 'apk', 'iso', 'epub', 'rar', 'odt'])(
    'refuses the binary type %s the model named',
    (named) => {
      expect(
        decideWriterFormat({ chosen: undefined, named, prompt: 'x', targetMaxWords: 5 }),
      ).toEqual({
        refused: true,
        named,
      });
    },
  );

  it.each([
    ['give me this image as png', 'png'],
    ['save it to mp3', 'mp3'],
    ['send me a .apk', 'apk'],
  ])('refuses a binary type written in the message: %s', (prompt, named) => {
    expect(
      decideWriterFormat({ chosen: undefined, named: undefined, prompt, targetMaxWords: 5 }),
    ).toEqual({
      refused: true,
      named,
    });
  });

  it.each(['py', 'ts', 'sql', 'yaml', 'xml', 'sh'])(
    'writes the text type %s as .txt and says so',
    (named) => {
      expect(
        decideWriterFormat({ chosen: undefined, named, prompt: 'x', targetMaxWords: 5 }),
      ).toEqual({
        refused: false,
        format: 'TXT',
        note: 'NAMED_AS_TEXT',
        named,
      });
    },
  );

  it('says it chose .txt when no type was named', () => {
    expect(
      decideWriterFormat({
        chosen: undefined,
        named: undefined,
        prompt: 'make me a file',
        targetMaxWords: 5,
      }),
    ).toEqual({ refused: false, format: 'TXT', note: 'DEFAULT_AS_TEXT' });
  });
});

describe('writerRefusalReason', () => {
  it.each([
    ['NO_FILE_CONTENT: I was not given the page.', 'I was not given the page.'],
    ['  NO_FILE_CONTENT - لا يمكنني فتح الرابط', 'لا يمكنني فتح الرابط'],
    ['NO_FILE_CONTENT', ''],
  ])('reads %s', (content, reason) => {
    expect(writerRefusalReason(content)).toBe(reason);
  });

  it('leaves real content alone', () => {
    expect(writerRefusalReason('# Report\nNO_FILE_CONTENT is a marker we use.')).toBeNull();
  });
});

describe('parseLinkPlan', () => {
  it.each([
    ['not json', 'sure!'],
    ['unknown action', '{"action":"FETCH"}'],
    ['broken json', '{"action":"DELIVER",'],
    ['an array', '[1]'],
  ])('%s is no answer', (_label, raw) => {
    expect(parseLinkPlan(raw)).toBeNull();
  });

  it('an unknown type keeps its name and has no format', () => {
    expect(
      parseLinkPlan('{"action":"DELIVER","source":"LINK","format":"other","formatName":"mp3"}'),
    ).toMatchObject({ format: null, formatName: 'mp3' });
  });
});

describe('a type named inside the subject is not the target', () => {
  const decide = (prompt: string) =>
    decideWriterFormat({ chosen: undefined, named: undefined, prompt, targetMaxWords: 5 });

  it.each([
    'write a .gitignore that ignores *.exe',
    'a .gitignore that ignores .exe',
    'write a script that converts mp4 to mp3',
    'a script that converts videos to mp3',
    'write an article about how to convert videos to mp3',
    'what is in a .dll and why does windows need it',
    'explain the steps to turn a folder into .iso on linux',
    'اكتب سكريبت يحول الفيديو mp4 إلى mp3',
  ])('writes %s', (prompt) => {
    expect(decide(prompt).refused).toBe(false);
  });

  it.each([
    ['give me this image as png', 'png'],
    ['save it to mp3', 'mp3'],
    ['send me a .apk', 'apk'],
    ['turn it into mp4 please', 'mp4'],
    ['https://a.com/photo.jpg as png', 'png'],
    ['save report.docx as epub', 'epub'],
  ])('still refuses %s', (prompt, named) => {
    expect(decide(prompt)).toEqual({ refused: true, named });
  });
});
