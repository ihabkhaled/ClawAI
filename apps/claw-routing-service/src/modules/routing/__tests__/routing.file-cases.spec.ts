import { describe, expect, it } from 'vitest';
import { fallbackFileIntent } from '../utilities/file-fallback.utility';
import cases from './fixtures/file-request-cases.json';
import { contextOf, type FileCase, limits, read } from './support/file-case';

describe('the reading without a model, against what users mean', () => {
  const groups = Object.entries(cases as unknown as Record<string, FileCase[]>);
  const all = groups.flatMap(([, rows]) => rows);

  it('covers over 30 languages and dialects, half of it plain chat', () => {
    expect(all.length).toBeGreaterThanOrEqual(1_300);
    expect(all.filter(([, , wanted]) => wanted === 'chat').length * 2).toBeGreaterThanOrEqual(
      all.length,
    );
  });

  describe.each(groups)('%s', (_language, rows) => {
    it.each(rows)('%s (%s) means %s', (...row) => {
      expect(read(row as unknown as FileCase)).toBe(row[2]);
    });
  });
});

describe('the reading without a model: requests with a topic, and code', () => {
  it.each([
    ['make a pdf about sleep', 'new>pdf'],
    ['write a report about cats in word', 'new>docx'],
    ['create an excel budget for my wedding', 'new>xlsx'],
    ['اعمل ملف وورد عن النوم', 'new>docx'],
  ])('%s is new content, whatever the chat holds', (message, wanted) => {
    for (const chat of ['none', 'text', 'old:photo.jpg']) {
      expect(read([message, chat, wanted])).toBe(wanted);
    }
  });

  it.each([
    'create a csv parser in python',
    'make a python script that reads a pdf',
    'generate a json schema for a user',
    'build an html page with a button',
    'write a function to export excel',
    'اكتب كود html لصفحة',
    'write a poem in plain text',
  ])('%s is chat, whatever the chat holds', (message) => {
    for (const chat of ['none', 'text', 'old:photo.jpg', 'made:a.docx']) {
      expect(read([message, chat, 'chat'])).toBe('chat');
    }
  });

  it('takes "send text" as talk unless a file came just now', () => {
    expect(read(['send text', 'text', 'chat'])).toBe('chat');
    expect(read(['send text', 'old:photo.jpg', 'chat'])).toBe('chat');
    expect(read(['send text', 'att:a.docx', 'ATT1>txt'])).toBe('ATT1>txt');
  });

  it('leaves an address the chat does not list to a model', () => {
    const wanted = 'LINK1>pdf';
    const listed = 'link:https://example.com/page';
    expect(read(['https://example.com/page pdf', listed, wanted])).toBe(wanted);
    expect(read(['save file:///etc/passwd as pdf', listed, 'chat'])).toBe('chat');
    expect(read(['http://169.254.169.254/latest as pdf', listed, 'chat'])).toBe('chat');
  });

  it.each([
    ['one letter', 'a'.repeat(1_000)],
    ['one format', 'pdf '.repeat(250)],
    ['separators', ' -.,'.repeat(250)],
    ['known words', 'make it a '.repeat(100)],
    ['joined scripts', '转成'.repeat(500)],
    ['glued letters', 'وبال'.repeat(250)],
    ['addresses', 'http://a/'.repeat(110)],
  ])('reads the longest message an admin can allow quickly: %s', (_name, message) => {
    const open = { ...limits, fallbackMaxChars: 1_000, fallbackMaxWords: 40 };
    const startedAt = performance.now();
    fallbackFileIntent({ message, ...contextOf('att:a.docx') }, open);
    // A quarter of a second on a CI machine that counts coverage; code whose time doubles with a few letters needs hours.
    expect(performance.now() - startedAt).toBeLessThan(2_000);
  });
});
