import { describe, expect, it } from 'vitest';

import { cleanFileQuery, matchesFileQuery } from '../utilities/file-manage-query.utility';

const ZWNJ = '\u200C';
const ZWJ = '\u200D';

describe('cleanFileQuery', () => {
  it.each([
    ['Persian ZWNJ', `می${ZWNJ}خواهم.pdf`],
    ['Hindi ZWJ conjunct', `क्${ZWJ}ष.txt`],
    ['joined emoji', `👨${ZWJ}👩${ZWJ}👧.png`],
  ])('keeps the joiners of a stored name (%s)', (_label, name) => {
    const query = cleanFileQuery(`  "${name}" `);
    expect(query).toBe(name);
    expect(matchesFileQuery(name, query)).toBe(true);
  });

  it('still removes control and direction-override characters', () => {
    expect(cleanFileQuery('\u202Ere\u0000port\u2066.pdf\u200F')).toBe('report.pdf');
  });

  it('treats a query made only of invisible joiners as empty', () => {
    expect(cleanFileQuery(` ${ZWNJ}${ZWJ} "${ZWJ}" `)).toBe('');
  });
});

describe('matchesFileQuery', () => {
  const NNBSP = '\u202F';

  it.each([
    ['macOS space before PM', `Screenshot 2026-12-22 at 3.04.05${NNBSP}PM.png`],
    ['two spaces', 'budget  final.xlsx'],
    ['no-break space', 'my\u00A0file.pdf'],
    ['Persian ZWNJ', `گزارش${ZWNJ}ها.pdf`],
    ['direction mark inside', 'تقرير\u200F (1).pdf'],
    ['decomposed accents', 'Résumé.docx'.normalize('NFD')],
  ])('finds a stored name typed exactly or with plain spaces (%s)', (_label, stored) => {
    expect(matchesFileQuery(stored, cleanFileQuery(stored))).toBe(true);
    const plain = stored
      .replaceAll(/\s+/gu, ' ')
      .replaceAll(/\p{Cf}/gu, '')
      .normalize('NFC');
    expect(matchesFileQuery(stored, cleanFileQuery(plain))).toBe(true);
  });

  it('still refuses another name, and never joins words a space keeps apart', () => {
    expect(matchesFileQuery('budget  final.xlsx', cleanFileQuery('budgetfinal'))).toBe(false);
    expect(matchesFileQuery('budget  final.xlsx', cleanFileQuery('budget old'))).toBe(false);
  });

  it('stays fast on a long run of invisible characters', () => {
    const started = performance.now();
    expect(cleanFileQuery(`${ZWJ.repeat(100_000)}a${ZWJ.repeat(100_000)}`)).toBe('a');
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
