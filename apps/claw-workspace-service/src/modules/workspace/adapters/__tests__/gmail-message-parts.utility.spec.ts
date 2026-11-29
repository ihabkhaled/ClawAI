import { extractAttachmentNames, extractBodyText } from '../gmail-message-parts.utility';
import type { GmailMessagePart } from '../../types/gmail-api.types';

function htmlPart(html: string): GmailMessagePart {
  return { mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64url') } };
}

describe('extractBodyText', () => {
  // Expected values are what the former tag pattern produced (recorded 2026-11-29).
  it.each([
    [
      '<html><body><p>Hello <b>World</b></p>\n\n<div>Second   line</div></body></html>',
      'Hello World Second line',
    ],
    ['<p>a</p><>b<<c>', 'a <>b'],
    ['<style>p { color: red }</style><p>Text</p>', 'p { color: red } Text'],
    ['<p>1 < 2</p>', '1'],
  ])('reads %j as %j', (html, expected) => {
    expect(extractBodyText(htmlPart(html))).toBe(expected);
  });

  it('reads the first part that has text and caps it at 30,000 characters', () => {
    const message: GmailMessagePart = {
      mimeType: 'multipart/alternative',
      parts: [{ mimeType: 'text/html' }, htmlPart(`<p>${'x'.repeat(40_000)}</p>`)],
    };
    expect(extractBodyText(message)).toHaveLength(30_000);
  });

  // A sender controls the HTML. The former pattern took 15 seconds on 200,000 "<" (2026-11-29);
  // the sync worker shares the service's only thread.
  it.each([
    ['unclosed <', '<'.repeat(200_000)],
    ['unclosed tags', '<div '.repeat(40_000)],
    ['tags then an open <', `${'<p>x</p>'.repeat(20_000)}${'<'.repeat(40_000)}`],
  ])('reads 200,000 characters of %s in under 500 ms', (_name, html) => {
    const part = htmlPart(html);
    const started = performance.now();
    extractBodyText(part);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('extractAttachmentNames', () => {
  it('lists named parts that carry an attachment id, depth first', () => {
    const message: GmailMessagePart = {
      parts: [
        { filename: 'a.pdf', body: { attachmentId: 'x1' } },
        { filename: '', body: { attachmentId: 'x2' } },
        { filename: 'inline.png', body: {} },
        { parts: [{ filename: 'b.txt', body: { attachmentId: 'x3' } }] },
      ],
    };
    expect(extractAttachmentNames(message)).toEqual(['a.pdf', 'b.txt']);
  });
});
