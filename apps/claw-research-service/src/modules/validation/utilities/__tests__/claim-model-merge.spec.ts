import { describe, expect, it } from 'vitest';

import { ClaimAssessor } from '../../enums/claim-assessor.enum';
import { EvidenceRelation } from '../../enums/evidence-relation.enum';
import { EvidenceStatus } from '../../enums/evidence-status.enum';
import { modelCappedStatus } from '../claim-assessment.utility';
import { toResearchClaimRows } from '../claim-rows.utility';
import { validateEvidence } from '../validate-evidence.utility';
import type {
  AssessedClaim,
  ClaimStanding,
  ModelClaimPair,
  ValidationItem,
} from '../../types/validation.types';

const page = (id: string, url: string, snippet: string): ValidationItem => ({
  id,
  url,
  snippet,
  source: 'fetch',
  publishedAt: null,
});

const EN = 'The city library now lends musical instruments to every cardholder.';
const FR = 'La bibliothèque municipale prête désormais des instruments de musique aux abonnés.';
const DE = 'Die Stadtbibliothek verleiht jetzt Musikinstrumente an alle Ausweisinhaber.';
const ES = 'La biblioteca municipal no presta instrumentos musicales a nadie.';

const ITEMS = [
  page('gov', 'https://library.city.gov/news', EN),
  page('fr', 'https://journal.example.fr/a', FR),
  page('de', 'https://zeitung.example.de/b', DE),
  page('es', 'https://diario.example.es/c', ES),
];
const TOPIC = 'Does the city library lend musical instruments?';

const pair = (
  left: [string, string],
  right: [string, string],
  relation = EvidenceRelation.SUPPORTS,
): ModelClaimPair => ({
  left: { itemId: left[0], text: left[1] },
  right: { itemId: right[0], text: right[1] },
  relation,
});

const claimsOf = (modelPairs: ModelClaimPair[]): AssessedClaim[] =>
  validateEvidence({ items: ITEMS, topic: TOPIC, modelPairs })?.claims ?? [];

describe('claims without a figure, matched by a model', () => {
  it('stay unassessed without a model: no claim, no status', () => {
    expect(claimsOf([])).toEqual([]);
  });

  it('are listed with verbatim, checked quotes and say a model compared them', () => {
    const [claim, ...others] = claimsOf([
      pair(['gov', EN], ['fr', FR]),
      pair(['gov', EN], ['de', DE]),
    ]);

    expect(others).toEqual([]);
    expect(claim?.text).toBe(EN);
    expect(claim?.assessedBy).toBe(ClaimAssessor.MODEL);
    expect(claim?.params.modelMatches).toBe(2);
    expect(claim?.explanation).toContain('compared by a model, never counted as verified');
    expect(claim?.explanation).not.toContain('figure');
    expect(claim?.evidence.map((edge) => [edge.quote, edge.quoteVerified, edge.matchedBy])).toEqual(
      [
        [EN, true, ClaimAssessor.CODE],
        [FR, true, ClaimAssessor.MODEL],
        [DE, true, ClaimAssessor.MODEL],
      ],
    );
  });

  it('two sources a model matched are only partially supported', () => {
    const [claim] = claimsOf([pair(['gov', EN], ['fr', FR])]);

    expect(claim?.status).toBe(EvidenceStatus.PARTIALLY_SUPPORTED);
  });

  it('are never VERIFIED, even with an official source and two more', () => {
    const [claim] = claimsOf([pair(['gov', EN], ['fr', FR]), pair(['gov', EN], ['de', DE])]);

    expect(claim?.params.hasHighCredibility).toBe(true);
    expect(claim?.params.independentSupport).toBe(3);
    expect(claim?.status).toBe(EvidenceStatus.STRONGLY_SUPPORTED);
  });

  it('are never CONTRADICTED: a model-seen disagreement is DISPUTED', () => {
    const [claim] = claimsOf([
      pair(['es', ES], ['gov', EN], EvidenceRelation.CONTRADICTS),
      pair(['es', ES], ['fr', FR], EvidenceRelation.CONTRADICTS),
    ]);

    expect(claim?.status).toBe(EvidenceStatus.DISPUTED);
    expect(claim?.params.independentContradict).toBe(2);
  });

  it('take no sentence through a chain: every quote is a direct partner of the claim', () => {
    const direct = [
      pair(['gov', EN], ['fr', FR]),
      pair(['fr', FR], ['de', DE]),
      pair(['de', DE], ['es', ES]),
    ];

    const claims = claimsOf(direct);

    for (const claim of claims) {
      for (const edge of claim.evidence.slice(1)) {
        const named = direct.some(
          (each) =>
            [each.left.text, each.right.text].includes(claim.text) &&
            [each.left.text, each.right.text].includes(edge.quote),
        );
        expect(named).toBe(true);
      }
    }
  });

  it('drop a quote that is not in the source, and a pair inside one story', () => {
    expect(claimsOf([pair(['gov', EN], ['fr', 'A sentence the page never had.'])])).toEqual([]);
    expect(claimsOf([pair(['gov', EN], ['unknown', FR])])).toEqual([]);
    expect(claimsOf([pair(['gov', EN], ['gov', EN])])).toEqual([]);
  });

  it('store who matched each claim and sentence', () => {
    const validation = validateEvidence({
      items: ITEMS,
      topic: TOPIC,
      modelPairs: [pair(['gov', EN], ['fr', FR])],
    });

    const [row] = toResearchClaimRows({
      runId: 'r',
      userId: 'u',
      threadId: null,
      items: ITEMS.map((item) => ({ id: item.id, url: item.url })),
      validation,
      now: new Date(0),
    } as never);

    expect(row?.assessedBy).toBe('MODEL');
    expect(JSON.stringify(row?.evidence)).toContain('"matchedBy":"MODEL"');
  });
});

describe('a figure claim with a model-matched source in another language', () => {
  const figure = 'The old tunnel under the harbour is 1850 m long.';
  const other = 'Der alte Hafentunnel ist 1850 Meter lang.';
  const items = [
    page('gov', 'https://ports.city.gov/tunnel', figure),
    page('de', 'https://zeitung.example.de/tunnel', other),
  ];
  const topic = 'How long is the old harbour tunnel?';
  const run = (modelPairs: ModelClaimPair[]): AssessedClaim[] =>
    validateEvidence({ items, topic, modelPairs })?.claims ?? [];

  it('stays unsupported by code alone: other languages were never compared', () => {
    expect(run([])[0]?.params.independentSupport).toBe(1);
  });

  it('gains the source once a model matches it, as one claim', () => {
    const claims = run([pair(['de', other], ['gov', figure])]);

    expect(claims).toHaveLength(1);
    expect(claims[0]?.params.independentSupport).toBe(2);
    expect(claims[0]?.status).toBe(EvidenceStatus.PARTIALLY_SUPPORTED);
    expect(claims[0]?.assessedBy).toBe(ClaimAssessor.MODEL);
  });
});

describe('modelCappedStatus', () => {
  const standing = (support: number, contradict = 0, high = true): ClaimStanding => ({
    support,
    contradict,
    supportHasHigh: high,
    strongestSupport: 0.9,
    strongestContradict: contradict > 0 ? 0.9 : 0,
    originWeak: false,
  });

  it.each<[string, ClaimStanding, EvidenceStatus, EvidenceStatus]>([
    ['three with an official one', standing(3), 'UNVERIFIED', 'STRONGLY_SUPPORTED'],
    ['two with an official one', standing(2), 'UNVERIFIED', 'PARTIALLY_SUPPORTED'],
    ['a majority against', standing(1, 2), 'UNVERIFIED', 'DISPUTED'],
    ['what code verified alone', standing(4), 'VERIFIED', 'VERIFIED'],
    ['a code-verified claim now disputed', standing(3, 1), 'VERIFIED', 'DISPUTED'],
    ['what code contradicted alone', standing(1, 2), 'CONTRADICTED', 'CONTRADICTED'],
  ] as never)('caps %s', (_why, counts, byCode, expected) => {
    expect(modelCappedStatus(counts, byCode)).toBe(expected);
  });
});
