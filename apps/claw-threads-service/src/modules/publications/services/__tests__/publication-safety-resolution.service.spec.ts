import { ConflictException, NotFoundException } from '@nestjs/common';

import { hashSensitiveValue } from '../../utilities/publication-sensitive-spans.utility';
import { PublicationSafetyResolutionService } from '../publication-safety-resolution.service';
import { allowedAccess } from '../../../generation-access/__tests__/access.fixture';

// Owner 2026-11-29: a blocked draft with a public bank account is published after an explicit
// consent, or with only that part hidden and auto-approved.
const IBAN = 'GB82WEST12345698765432';
const blocked = {
  id: 'r1',
  safetyApproved: false,
  judgeScore: 88,
  criticScore: 78,
  markdown: `# Appeal\n\nDonate to ${IBAN}.`,
  citations: [{ evidenceId: 'e1', url: 'https://example.com/a' }],
  gapsDisclosed: false,
};
const base = { idempotencyKey: 'k1', correlationId: 'c1', capMicroUsd: 1_000_000 };

function setup(latest: object | null = blocked) {
  const safety = {
    findResolvableRevision: vi.fn().mockResolvedValue(latest),
    findConsentHashes: vi.fn().mockResolvedValue(new Set<string>()),
    createResolvedRevision: vi.fn().mockResolvedValue({ revisionId: 'r2' }),
    addConsents: vi.fn().mockResolvedValue(undefined),
  };
  const lifecycle = {
    editRevision: vi
      .fn()
      .mockResolvedValue({ revisionId: 'r2', status: 'QUEUED', reviewJobId: 'j' }),
    syncBoard: vi.fn(),
  };
  const service = new PublicationSafetyResolutionService(
    safety as never,
    lifecycle as never,
    allowedAccess(),
  );
  return { service, safety, lifecycle };
}

describe('hiding the flagged details', () => {
  it('changes only them and approves a draft that had already passed review, at no cost', async () => {
    const { service, safety, lifecycle } = setup();

    await expect(service.resolve('p1', 'o1', { ...base, action: 'REDACT' })).resolves.toMatchObject(
      { revisionId: 'r2', status: 'READY_FOR_REVIEW', reviewJobId: null },
    );

    expect(safety.createResolvedRevision).toHaveBeenCalledWith(
      'p1',
      'o1',
      expect.objectContaining({
        baseRevisionId: 'r1',
        content: { markdown: '# Appeal\n\nDonate to GB••••5432.', citations: blocked.citations },
        judgeScore: 88,
        criticScore: 78,
        consents: [],
      }),
    );
    expect(lifecycle.editRevision).not.toHaveBeenCalled();
  });

  it('sends an edit that was never reviewed through the ordinary review', async () => {
    const { service, safety, lifecycle } = setup({
      ...blocked,
      judgeScore: null,
      criticScore: null,
    });

    await service.resolve('p1', 'o1', { ...base, action: 'REDACT' });

    expect(safety.createResolvedRevision).not.toHaveBeenCalled();
    expect(lifecycle.editRevision).toHaveBeenCalledWith('p1', 'o1', {
      markdown: '# Appeal\n\nDonate to GB••••5432.',
      citations: blocked.citations,
      ...base,
    });
  });
});

describe('consenting to publish the details', () => {
  it('keeps the text, records exactly the values consented to, and approves', async () => {
    const { service, safety } = setup();

    await service.resolve('p1', 'o1', { ...base, action: 'CONSENT', acknowledged: true });

    expect(safety.createResolvedRevision).toHaveBeenCalledWith(
      'p1',
      'o1',
      expect.objectContaining({
        content: { markdown: blocked.markdown, citations: blocked.citations },
        consents: [expect.objectContaining({ kind: 'IBAN', hash: hashSensitiveValue(IBAN) })],
      }),
    );
  });

  it('refuses when a card number or a secret is among them, and records nothing', async () => {
    const { service, safety } = setup({
      ...blocked,
      markdown: `${blocked.markdown} Card 4111 1111 1111 1111.`,
    });

    const refused = await service
      .resolve('p1', 'o1', { ...base, action: 'CONSENT', acknowledged: true })
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'THREAD_SAFETY_NOT_CONSENTABLE',
    });
    expect(safety.createResolvedRevision).not.toHaveBeenCalled();
    expect(safety.addConsents).not.toHaveBeenCalled();
  });
});

describe('a grouped IBAN (ADR-236 addendum)', () => {
  const grouped = 'DE89 3704 0044 0532 0130 00';
  const withGrouped = { ...blocked, markdown: `# Appeal\n\nDonate to ${grouped} today.` };

  it('hides the whole grouped number and nothing else', async () => {
    const { service, safety } = setup(withGrouped);

    await service.resolve('p1', 'o1', { ...base, action: 'REDACT' });

    expect(safety.createResolvedRevision).toHaveBeenCalledWith(
      'p1',
      'o1',
      expect.objectContaining({
        content: {
          markdown: '# Appeal\n\nDonate to DE••••3000 today.',
          citations: blocked.citations,
        },
      }),
    );
  });

  it('records a consent that matches the number however it is written', async () => {
    const { service, safety } = setup(withGrouped);

    await service.resolve('p1', 'o1', { ...base, action: 'CONSENT', acknowledged: true });

    expect(safety.createResolvedRevision).toHaveBeenCalledWith(
      'p1',
      'o1',
      expect.objectContaining({
        content: { markdown: withGrouped.markdown, citations: blocked.citations },
        consents: [
          expect.objectContaining({
            kind: 'IBAN',
            hash: hashSensitiveValue('DE89370400440532013000'),
          }),
        ],
      }),
    );
  });
});

describe('guards', () => {
  it('answers 404 for a Thread the caller does not own', async () => {
    const { service } = setup(null);

    await expect(service.resolve('p1', 'o2', { ...base, action: 'REDACT' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses when nothing is blocked', async () => {
    const { service } = setup({ ...blocked, safetyApproved: true });

    const refused = await service
      .resolve('p1', 'o1', { ...base, action: 'REDACT' })
      .catch((error: unknown) => error);

    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'THREAD_SAFETY_NOT_BLOCKED',
    });
  });

  it('refuses when a flagged value sits in a citation link, which hiding cannot reach', async () => {
    const { service, safety } = setup({
      ...blocked,
      citations: [{ evidenceId: 'e1', url: 'https://example.com/?m=person@example.com' }],
    });

    const refused = await service
      .resolve('p1', 'o1', { ...base, action: 'REDACT' })
      .catch((error: unknown) => error);

    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'THREAD_SAFETY_UNRESOLVABLE',
    });
    expect(safety.createResolvedRevision).not.toHaveBeenCalled();
  });
});
