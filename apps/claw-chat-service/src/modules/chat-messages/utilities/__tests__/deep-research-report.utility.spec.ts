import {
  type DeepResearchEvidence,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchSourceType,
} from '@claw/shared-types';

import {
  assembleReport,
  countWords,
  coverageLine,
  sourceListMarkdown,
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
