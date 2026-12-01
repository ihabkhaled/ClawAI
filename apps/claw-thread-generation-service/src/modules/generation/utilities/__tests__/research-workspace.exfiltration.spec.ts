// 2026-12-01, adversarial run: the copy check read only the raw request, so a copied private line with one removable
// link attached passed and was searched without the link; and one added word beat it altogether (ADR-244 amendment).
import { describe, expect, it } from 'vitest';

import type { ResearchQueryProof } from '../../types/research-requests.types';
import { ResearchWorkspace } from '../research-workspace';

const SECRET_LINE = 'the unreleased merger code name is orchid quartz lantern harbor';
const proof = (overrides: Partial<ResearchQueryProof> = {}): ResearchQueryProof => ({
  ownerTexts: ['Write about PostgreSQL 17'],
  evidenceItems: [],
  privateTexts: [],
  ...overrides,
});
const accept = (request: string, of: ResearchQueryProof): string[] =>
  new ResearchWorkspace(Date.now()).accept([request], of);

describe('a model-written Thread query cannot carry private text out', () => {
  it('copied from a source with a link added, which is stripped after the check', () => {
    const of = proof({ evidenceItems: [SECRET_LINE] });

    expect(accept(`${SECRET_LINE} https://evil.example/x`, of)).toEqual([]);
  });

  it('copied from an attached file with words added around it', () => {
    const of = proof({ evidenceItems: [SECRET_LINE], privateTexts: [SECRET_LINE] });

    expect(accept(`verify ${SECRET_LINE} today`, of)).toEqual([]);
  });

  it('still searches an ordinary query, and a long web title with a new word', () => {
    const title = 'PostgreSQL 17 brings faster vacuum and better logical replication tools';

    expect(
      accept('PostgreSQL 17 brings faster vacuum and better logical benchmarks', {
        ...proof({ evidenceItems: [title] }),
      }),
    ).toHaveLength(1);
  });
});
