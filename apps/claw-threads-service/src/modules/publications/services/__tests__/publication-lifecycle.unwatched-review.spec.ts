import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';

import { PublicationLifecycleService } from '../publication-lifecycle.service';
import { GenerationStartGate } from '../generation-start-gate.service';
import { allowedAccess } from '../../../generation-access/__tests__/access.fixture';

// Production 2026-11-29: an edit review passed at 02:25:38, but the owner's page had stopped polling
// at 02:25:02. The verdict was saved only by that poll, so the edit stayed PENDING for good and
// every later submit answered 409 "already in progress".

const edit = {
  markdown: '# edited again',
  citations: [],
  idempotencyKey: 'k2',
  correlationId: 'c2',
  capMicroUsd: 100_000,
} as never;

const passed = {
  jobId: 'rj',
  status: 'WAITING_FOR_REVIEW',
  stage: 'READY_FOR_REVIEW',
  round: 1,
  safeErrorCode: null,
  draft: { markdown: '# edited', citations: [], judgeScore: 90, criticScore: 82 },
  review: { draftHash: 'h2', ready: true, authorConsensus: true, reasons: [] },
};

const draftState = { ...passed, jobId: 'j1', review: undefined };

function setup(reviewState: () => Promise<unknown>) {
  let pending = true;
  const publications = {
    findPendingRevisionReview: vi.fn(() =>
      Promise.resolve(pending ? { id: 'r2', contentHash: 'h2' } : null),
    ),
    findOwnedRevisionReview: vi.fn().mockResolvedValue({
      contentHash: 'h2',
      reviewStatus: 'PENDING',
      safetyApproved: true,
      safetyReasons: [],
      revalidationJobId: 'rj',
    }),
    completeRevisionReview: vi.fn(() => {
      pending = false;
      return Promise.resolve();
    }),
    createEditedRevision: vi.fn(() =>
      Promise.resolve({
        id: pending ? 'r2' : 'r3',
        generationJobId: 'j1',
        revalidationJobId: null,
        editInProgress: pending,
        requestMatches: !pending,
        safetyApproved: true,
        safetyReasons: [],
        reviewStatus: 'PENDING',
        revision: 3,
      }),
    ),
    attachRevalidationJob: vi.fn().mockResolvedValue(true),
    discardUnadmittedRevision: vi.fn(),
    findOwnedGeneration: vi
      .fn()
      .mockResolvedValue({ id: 'p1', generationJobId: 'j1', status: 'DRAFT' }),
    savePrivateDraft: vi.fn().mockResolvedValue(undefined),
    findLatestPublishableRevision: vi.fn().mockResolvedValue(null),
    findLatestRevisionSafety: vi.fn().mockResolvedValue(null),
    hasPublishableRevision: vi.fn().mockResolvedValue(true),
    publishReadyRevision: vi.fn().mockResolvedValue({
      kind: 'PUBLISHED',
      newlyPublished: false,
      publication: { id: 'p1' },
    }),
  };
  const generation = {
    getPrivateState: vi.fn((jobId: string) =>
      jobId === 'rj' ? reviewState() : Promise.resolve(draftState),
    ),
    enqueueRevisionReview: vi.fn().mockResolvedValue({ jobId: 'rj3', status: 'QUEUED' }),
  };
  const service = new PublicationLifecycleService(
    publications as never,
    generation as never,
    { notifyPublished: vi.fn() } as never,
    new GenerationStartGate(),
    allowedAccess(),
  );
  return { service, publications, generation };
}

describe('an edit review that nobody watched', () => {
  it('is recorded before the next edit, which then goes through', async () => {
    const { service, publications } = setup(() => Promise.resolve(passed));

    await expect(service.editRevision('p1', 'o1', edit)).resolves.toMatchObject({
      revisionId: 'r3',
      reviewJobId: 'rj3',
    });

    expect(publications.completeRevisionReview).toHaveBeenCalledWith('p1', 'o1', 'r2', {
      contentHash: 'h2',
      ready: true,
      judgeScore: 90,
      criticScore: 82,
    });
  });

  it('is recorded when the owner page loads, with nothing left pending', async () => {
    const { service, publications } = setup(() => Promise.resolve(passed));

    await expect(service.getGenerationState('p1', 'o1')).resolves.toMatchObject({
      pendingRevisionId: null,
    });
    expect(publications.completeRevisionReview).toHaveBeenCalledTimes(1);
  });

  it('is recorded before publishing', async () => {
    const { service, publications } = setup(() => Promise.resolve(passed));

    await service.approveAndPublish('p1', 'o1');

    const recorded = publications.completeRevisionReview.mock.invocationCallOrder[0] ?? Infinity;
    expect(recorded).toBeLessThan(
      publications.publishReadyRevision.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('while still running, is named so the page can follow it, and a new edit says why', async () => {
    const { service, publications } = setup(() =>
      Promise.resolve({ ...passed, status: 'RUNNING', draft: null, review: undefined }),
    );

    await expect(service.getGenerationState('p1', 'o1')).resolves.toMatchObject({
      pendingRevisionId: 'r2',
    });
    const refused = await service.editRevision('p1', 'o1', edit).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'THREAD_REVISION_REVIEW_IN_PROGRESS',
    });
    expect(publications.completeRevisionReview).not.toHaveBeenCalled();
  });

  it('is closed as failed when its job no longer exists, so editing works again', async () => {
    const { service, publications } = setup(() => Promise.reject(new NotFoundException('gone')));

    await expect(service.editRevision('p1', 'o1', edit)).resolves.toMatchObject({
      revisionId: 'r3',
    });
    expect(publications.completeRevisionReview).toHaveBeenCalledWith('p1', 'o1', 'r2', {
      contentHash: 'h2',
      ready: false,
      judgeScore: null,
      criticScore: null,
    });
  });

  it('answers the stored verdict, not 404, for a closed review whose job is gone', async () => {
    const { service, publications } = setup(() => Promise.reject(new NotFoundException('gone')));
    publications.findOwnedRevisionReview.mockResolvedValue({
      contentHash: 'h2',
      reviewStatus: 'STALE',
      safetyApproved: true,
      safetyReasons: [],
      revalidationJobId: 'rj',
    });

    await expect(service.getRevisionReviewState('p1', 'r2', 'o1')).resolves.toMatchObject({
      status: 'STALE',
      ready: false,
    });
    expect(publications.completeRevisionReview).not.toHaveBeenCalled();
  });

  it('stays pending, and the page still loads, while the generation service is down', async () => {
    const { service, publications } = setup(() =>
      Promise.reject(new ServiceUnavailableException('down')),
    );

    await expect(service.getGenerationState('p1', 'o1')).resolves.toMatchObject({
      pendingRevisionId: 'r2',
    });
    expect(publications.completeRevisionReview).not.toHaveBeenCalled();
  });
});
