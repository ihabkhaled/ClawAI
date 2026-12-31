import {
  type DeepResearchEvidence,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchSourceType,
} from '@claw/shared-types';

import {
  DEEP_RESEARCH_REPORT_TEXT,
  reportTextFor,
} from '../../constants/deep-research-sources-only-text.constants';
import {
  assembleReport,
  countWords,
  coverageLine,
  joinContinuedSections,
  sourceListMarkdown,
  sourcesOnlyMarkdown,
} from '../deep-research-report.utility';

const evidence: DeepResearchEvidence = {
  jobId: 'j',
  topic: 'T',
  focus: null,
  language: 'en',
  subQuestions: ['Q'],
  sources: [
    {
      index: 1,
      url: 'https://a.example.test/x?y=(z) [w]',
      host: 'a.example.test',
      title: 'Title [with] brackets\nand a break',
      note: null,
      excerpt: null,
      sourceType: DeepResearchSourceType.NEWS,
      language: 'en',
      country: null,
      readRoute: DeepResearchReadRoute.ARCHIVE,
      ownershipLabel: DeepResearchOwnershipLabel.STATE,
      publishedAt: null,
    },
  ],
  coverage: {
    searches: 12,
    linksSeen: 300,
    pagesRead: 80,
    pagesNotOpened: 9,
    languages: ['en', 'ar'],
  },
  model: null,
  threadId: null,
  assistantMessageId: null,
};

describe('Deep research report assembly', () => {
  it('lists each source with its label and how it was read, built by code, on one line', () => {
    const list = sourceListMarkdown(evidence.sources);
    expect(list).toContain(
      '- [1] Title with brackets and a break - a.example.test (state-run; archived copy)',
    );
    expect(list.split('\n')).toHaveLength(1);
  });

  it('cannot be broken out of by a hostile URL', () => {
    const list = sourceListMarkdown(evidence.sources);
    expect(list).toMatch(/<https:\/\/a\.example\.test\/x\?y=%28z%29%20%5Bw%5D>/u);
  });

  it('writes one coverage line from the job counters', () => {
    expect(coverageLine(evidence.coverage)).toBe(
      'Coverage: 12 searches, 300 links seen, 80 pages read, 9 not opened. Languages: en, ar.',
    );
  });

  it('orders the report: summary, sections, disagreements, unverified, sources, coverage', () => {
    const markdown = assembleReport({
      summary: 'S',
      sections: [{ title: 'Q', markdown: 'Body [1]' }],
      disagreements: 'D',
      unverified: 'U',
      evidence,
      partialNote: null,
    });
    const order = [
      '## Summary',
      '## Q',
      '## Where sources disagree',
      '## What could not be verified',
      '## Sources',
      'Coverage:',
    ].map((marker) => markdown.indexOf(marker));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('says so at the top when the report is partial and leaves out parts it has not got', () => {
    const markdown = assembleReport({
      summary: null,
      sections: [{ title: 'Q', markdown: 'Body' }],
      disagreements: null,
      unverified: null,
      evidence,
      partialNote: 'Partial.',
    });
    expect(markdown.startsWith('> Partial.')).toBe(true);
    expect(markdown).not.toContain('## Summary');
    expect(countWords('one two  three\nfour')).toBe(4);
  });
});

describe('the sources-only message in the report language', () => {
  const first = evidence.sources[0]!;
  const official = {
    ...evidence,
    sources: [{ ...first, sourceType: DeepResearchSourceType.OFFICIAL, note: 'a short note' }],
  };

  it.each([
    ['ar', 'ملاحظة', 'مصادر رسمية'],
    ['fr', 'Note', 'Sources officielles'],
    ['zh', '笔记', '官方来源'],
    ['en', 'Note', 'Official sources'],
  ])('writes the notice, the note label and the headings in %s', (language, label, heading) => {
    const text = sourcesOnlyMarkdown(official, language);

    expect(text).toContain(heading);
    expect(text).toContain(`${label}: `);
  });

  it('falls back to English for a language it has no words for', () => {
    expect(sourcesOnlyMarkdown(official, 'ko')).toContain('Official sources');
  });
});

describe('the fixed text of a report in the report language', () => {
  const inLanguage = (language: string | null) =>
    ({ ...evidence, language }) as unknown as DeepResearchEvidence;
  const assembly = (language: string | null, partial: boolean, withNote = false) => ({
    summary: 'S',
    sections: [{ title: 'T', markdown: 'body [1]', plan: null }] as never,
    disagreements: 'D',
    unverified: 'U',
    evidence: {
      ...inLanguage(language),
      sources: [
        {
          ...evidence.sources[0]!,
          note: withNote ? 'see https://x.example.test/a now' : null,
        },
      ],
    },
    partialNote: partial ? reportTextFor(language).partial : null,
  });

  it.each([
    ['ar', 'الملخص', 'المصادر', 'التغطية', 'هذا التقرير جزئي'],
    ['fr', 'Résumé', 'Sources', 'Couverture', 'Ce rapport est partiel'],
    ['zh', '摘要', '来源', '覆盖范围', '此报告不完整'],
    ['en', 'Summary', 'Sources', 'Coverage', 'This report is partial'],
    ['xx', 'Summary', 'Sources', 'Coverage', 'This report is partial'],
  ])(
    'writes a full and a partial report in %s',
    (language, summary, sources, coverage, partial) => {
      const full = assembleReport(assembly(language, false));
      const part = assembleReport(assembly(language, true));

      expect(full).toContain(`## ${summary}`);
      expect(full).toContain(`## ${sources}`);
      expect(full).toContain(coverage);
      expect(full).not.toContain(partial);
      expect(part).toContain(partial);
    },
  );

  it('counts, and keeps the unlisted language and the old behaviour for a report with no language', () => {
    expect(coverageLine(evidence.coverage, 'fr')).toContain('12 recherches');
    expect(coverageLine(evidence.coverage, 'pt-BR')).toContain('12 buscas');
    expect(coverageLine(evidence.coverage)).toContain('12 searches');
    expect(assembleReport(assembly(null, false))).toContain('## Summary');
  });

  it('writes the how-it-was-read and ownership words, and the removed address, in the language', () => {
    const text = assembleReport(assembly('fr', false));

    expect(text).toContain("d'État");
    expect(text).toContain('copie archivée');
    expect(
      sourcesOnlyMarkdown(
        { ...inLanguage('fr'), sources: assembly('fr', false, true).evidence.sources },
        'fr',
      ),
    ).toContain('(adresse supprimée)');
  });

  it('says the job was not counted and refunded on the sources-only notice and the refused card, in all 13 languages', () => {
    const english = reportTextFor('en').notCounted;
    for (const [tag, text] of DEEP_RESEARCH_REPORT_TEXT) {
      expect(text.notice.endsWith(text.notCounted), tag).toBe(true);
      expect(text.cardRunRefused.endsWith(text.notCounted), tag).toBe(true);
      if (tag !== 'en') {
        expect(text.notCounted, tag).not.toBe(english);
      }
    }
  });

  it('holds every key, filled, in all 13 languages', () => {
    const tags = ['en', 'ar', 'fr', 'it', 'de', 'es', 'ru', 'pt', 'hi', 'ja', 'th', 'fa', 'zh'];
    expect([...DEEP_RESEARCH_REPORT_TEXT.keys()].sort()).toEqual([...tags].sort());
    for (const text of DEEP_RESEARCH_REPORT_TEXT.values()) {
      for (const [key, value] of Object.entries(text)) {
        const values =
          typeof value === 'string' ? [value] : [...(value as Map<string, string>).values()];
        expect(values.length, key).toBeGreaterThan(0);
        expect(
          values.every((entry) => entry.trim() !== ''),
          key,
        ).toBe(true);
      }
      expect(text.headings.size).toBe(10);
      expect(text.readHow.size).toBe(6);
      expect(text.ownership.size).toBe(4);
      for (const placeholder of ['{searches}', '{links}', '{read}', '{notOpened}']) {
        expect(text.coverage).toContain(placeholder);
      }
      expect(text.coverageLanguages).toContain('{languages}');
    }
  });
});

describe('the languages that gave nothing', () => {
  const coverage = {
    searches: 4,
    linksSeen: 9,
    pagesRead: 2,
    pagesNotOpened: 0,
    languages: ['en', 'de'],
    languageOutcomes: [
      { language: 'en', outcome: 'USEFUL' as const },
      { language: 'de', outcome: 'NOTHING_FOUND' as const },
      { language: 'ar', outcome: 'SEARCH_FAILED' as const },
      { language: 'fa', outcome: 'NOT_SEARCHED' as const },
    ],
  };

  it('says why, never calling a failed search "nothing found"', () => {
    const line = coverageLine(coverage);
    expect(line).toContain(
      'Languages: en, de. No relevant result: de. Search failed: ar. Not searched: fa.',
    );
  });

  it('says it in every report language and adds nothing without outcomes', () => {
    for (const text of DEEP_RESEARCH_REPORT_TEXT.values()) {
      for (const key of ['languagesNothing', 'languagesFailed', 'languagesSkipped'] as const) {
        expect(text[key]).toContain('{languages}');
      }
    }
    const plain = coverageLine({ ...coverage, languageOutcomes: undefined });
    expect(plain.endsWith('Languages: en, de.')).toBe(true);
  });
});

describe('joinContinuedSections', () => {
  it('joins the passes of one sub-question under its first heading', () => {
    const joined = joinContinuedSections([
      { title: 'Strikes', markdown: 'one' },
      { title: 'Strikes (continued)', markdown: 'two' },
      { title: 'Strikes (continued) (continued)', markdown: 'three' },
      { title: 'Diplomacy', markdown: 'four' },
    ]);
    expect(joined).toEqual([
      { title: 'Strikes', markdown: 'one\n\ntwo\n\nthree' },
      { title: 'Diplomacy', markdown: 'four' },
    ]);
  });
});
