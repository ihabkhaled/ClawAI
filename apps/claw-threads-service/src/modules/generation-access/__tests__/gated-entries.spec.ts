import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';

import { PublicationFormatService } from '../../publication-format/services/publication-format.service';
import { GenerationStartGate } from '../../publications/services/generation-start-gate.service';
import { PublicationCommunityService } from '../../publications/services/publication-community.service';
import { PublicationGenerationOwnerService } from '../../publications/services/publication-generation-owner.service';
import { PublicationGenerationStartService } from '../../publications/services/publication-generation-start.service';
import { PublicationLifecycleService } from '../../publications/services/publication-lifecycle.service';
import { PublicationSafetyResolutionService } from '../../publications/services/publication-safety-resolution.service';
import { RecommendedTeamService } from '../../publications/services/recommended-team.service';
import type { ThreadGenerationAccessService } from '../services/thread-generation-access.service';
import {
  accessFor,
  adapterReturning,
  adapterThatThrows,
  entitlementsWith,
  nothingAllowed,
} from './access.fixture';
import { createRecorder } from './call-recorder.fixture';

type Refusal = {
  name: string;
  access: () => ThreadGenerationAccessService;
  error: typeof ForbiddenException | typeof ServiceUnavailableException;
  code: string;
};

const refusals: Refusal[] = [
  {
    name: 'a role and plan that allow nothing',
    access: () => accessFor(adapterReturning(nothingAllowed())),
    error: ForbiddenException,
    code: 'FEATURE_NOT_PERMITTED',
  },
  {
    name: 'a plan that locks Thread generation',
    access: () =>
      accessFor(
        adapterReturning(
          entitlementsWith({ featureAccess: { THREAD_GENERATION: 'LOCKED' as never } }),
        ),
      ),
    error: ForbiddenException,
    code: 'FEATURE_NOT_IN_PLAN',
  },
  {
    name: 'an unreachable auth-service',
    access: () => accessFor(adapterThatThrows()),
    error: ServiceUnavailableException,
    code: 'FEATURE_ACCESS_UNAVAILABLE',
  },
];

const edit = {
  markdown: '# Edited\n\nA new paragraph.',
  citations: [{ evidenceId: 'e1', url: 'https://example.com/a' }],
  capMicroUsd: 1_000_000,
  idempotencyKey: 'k1',
  correlationId: 'c1',
};
const startInput = { idempotencyKey: 'request-1', capMicroUsd: 2_000_000 } as never;
const retryInput = { idempotencyKey: 'retry-1' } as never;
const blockedDraft = {
  id: 'r1',
  safetyApproved: false,
  judgeScore: null,
  criticScore: null,
  markdown: '# Appeal\n\nDonate to GB82WEST12345698765432.',
  citations: [{ evidenceId: 'e1', url: 'https://example.com/a' }],
  gapsDisclosed: false,
};
const reviewedDraft = { ...blockedDraft, judgeScore: 88, criticScore: 78 };

function lifecycleWith(
  recorder: ReturnType<typeof createRecorder>,
  access: ThreadGenerationAccessService,
) {
  return new PublicationLifecycleService(
    recorder.fake('publications') as never,
    recorder.fake('generation') as never,
    recorder.fake('notifications') as never,
    new GenerationStartGate(),
    access,
    recorder.fake('boardIndex') as never,
    undefined,
    undefined,
    undefined,
    recorder.fake('safety') as never,
  );
}

async function expectRefused(promise: Promise<unknown>, refusal: Refusal): Promise<void> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(refusal.error);
  expect((error as ForbiddenException).getResponse()).toMatchObject({ code: refusal.code });
}

describe.each(refusals)('every generation entry with $name', (refusal) => {
  it('start: no preflight, no cap check, no job and no publication', async () => {
    const recorder = createRecorder({ 'publications.findStartByKey': null });
    const service = new PublicationGenerationStartService(
      recorder.fake('preflight') as never,
      recorder.fake('lifecycle') as never,
      new GenerationStartGate(),
      recorder.fake('activeCap') as never,
      recorder.fake('publications') as never,
      recorder.fake('generation') as never,
      refusal.access(),
    );

    await expectRefused(service.start('owner-1', startInput), refusal);

    expect(recorder.calls).toEqual(['publications.findStartByKey']);
  });

  it('retry: nothing upstream is read, queued or attached', async () => {
    const recorder = createRecorder({
      'publications.findOwnedGeneration': { id: 'p1', generationJobId: 'j1', status: 'DRAFT' },
    });
    const service = new PublicationGenerationOwnerService(
      recorder.fake('publications') as never,
      recorder.fake('generation') as never,
      recorder.fake('preflight') as never,
      recorder.fake('activeCap') as never,
      new GenerationStartGate(),
      refusal.access(),
    );

    await expectRefused(service.retry('p1', 'owner-1', retryInput), refusal);

    expect(recorder.calls).toEqual(['publications.findOwnedGeneration']);
  });

  it('edit revision: refused before any read or write', async () => {
    const recorder = createRecorder();

    await expectRefused(
      lifecycleWith(recorder, refusal.access()).editRevision('p1', 'owner-1', edit),
      refusal,
    );

    expect(recorder.calls).toEqual([]);
  });

  it('AI accept of a change request: the request stays pending and nobody is told', async () => {
    const recorder = createRecorder({
      'publications.findOwnedChangeRequest': { status: 'PENDING', ownerResponse: null },
    });
    const community = new PublicationCommunityService(
      recorder.fake('publications') as never,
      lifecycleWith(recorder, refusal.access()),
      undefined,
      recorder.fake('notifier') as never,
    );

    await expectRefused(
      community.resolveOwnerChangeRequest('p1', 'owner-1', 'cr1', {
        status: 'ACCEPTED',
        revision: edit,
      }),
      refusal,
    );

    expect(recorder.calls).toEqual(['publications.findOwnedChangeRequest']);
  });

  it.each([
    ['REDACT', { action: 'REDACT' }],
    ['CONSENT', { action: 'CONSENT', acknowledged: true }],
  ])('safety %s of a never-reviewed draft: no consent is saved', async (_name, action) => {
    const recorder = createRecorder({
      'safety.findResolvableRevision': blockedDraft,
      'safety.findConsentHashes': new Set<string>(),
    });
    const service = new PublicationSafetyResolutionService(
      recorder.fake('safety') as never,
      recorder.fake('lifecycle') as never,
      refusal.access(),
    );

    await expectRefused(
      service.resolve('p1', 'owner-1', {
        ...action,
        idempotencyKey: 'k1',
        correlationId: 'c1',
        capMicroUsd: 1_000_000,
      } as never),
      refusal,
    );

    expect(recorder.calls).toEqual(['safety.findResolvableRevision', 'safety.findConsentHashes']);
  });

  it('format preview: no daily pass is reserved and no model is called', async () => {
    const recorder = createRecorder({
      'passes.findOwnedTarget': { revisionId: 'r1', generationJobId: 'j1', citations: [] },
    });
    const service = new PublicationFormatService(
      recorder.fake('passes') as never,
      recorder.fake('generation') as never,
      refusal.access(),
    );

    await expectRefused(
      service.preview('p1', 'owner-1', { idempotencyKey: 'key-12345678', correlationId: 'c' }),
      refusal,
    );

    expect(recorder.calls).toEqual(['passes.findOwnedTarget']);
  });

  it('recommended team: refused without reading the catalog', async () => {
    const recorder = createRecorder();
    const service = new RecommendedTeamService(
      refusal.access(),
      recorder.fake('catalog') as never,
      recorder.fake('costClasses') as never,
    );

    await expectRefused(service.get('owner-1'), refusal);

    expect(recorder.calls).toEqual([]);
  });
});

describe('recommended team cache', () => {
  it('is checked after access, so a cached team is not served once access is gone', async () => {
    const adapter = adapterReturning(entitlementsWith());
    const recorder = createRecorder({
      'catalog.listModels': [],
      'costClasses.forPlan': new Map(),
    });
    const service = new RecommendedTeamService(
      accessFor(adapter),
      recorder.fake('catalog') as never,
      recorder.fake('costClasses') as never,
    );
    await service.get('owner-1');

    adapter.getEntitlements.mockResolvedValue(nothingAllowed());

    await expect(service.get('owner-1')).rejects.toBeInstanceOf(ForbiddenException);
    adapter.getEntitlements.mockRejectedValue(new Error('down'));
    await expect(service.get('owner-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('what stays open when generation is off', () => {
  const off = () => accessFor(adapterThatThrows());

  it('answers an idempotent replay of an existing start with its job', async () => {
    const recorder = createRecorder({
      'publications.findStartByKey': { id: 'p1', generationJobId: 'j1', requestHash: null },
      'generation.getPrivateState': { status: 'RUNNING' },
    });
    const service = new PublicationGenerationStartService(
      recorder.fake('preflight') as never,
      recorder.fake('lifecycle') as never,
      new GenerationStartGate(),
      recorder.fake('activeCap') as never,
      recorder.fake('publications') as never,
      recorder.fake('generation') as never,
      off(),
    );

    await expect(service.start('owner-1', startInput)).resolves.toEqual({
      publicationId: 'p1',
      jobId: 'j1',
      status: 'RUNNING',
    });
  });

  it('keeps the 404 for a retry of a Thread the caller does not own', async () => {
    const recorder = createRecorder({ 'publications.findOwnedGeneration': null });
    const service = new PublicationGenerationOwnerService(
      recorder.fake('publications') as never,
      recorder.fake('generation') as never,
      recorder.fake('preflight') as never,
      recorder.fake('activeCap') as never,
      new GenerationStartGate(),
      off(),
    );

    await expect(service.retry('p1', 'stranger', retryInput)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([
    ['declining a suggestion', { status: 'REJECTED' as const }],
    ['accepting one to edit by hand later', { status: 'ACCEPTED' as const }],
  ])('keeps %s working without reading access', async (_name, decision) => {
    const adapter = adapterThatThrows();
    const recorder = createRecorder({
      'publications.findOwnedChangeRequest': { status: 'PENDING', ownerResponse: null },
      'publications.resolveOwnedChangeRequest': true,
    });
    const community = new PublicationCommunityService(
      recorder.fake('publications') as never,
      lifecycleWith(recorder, accessFor(adapter)),
    );

    await expect(
      community.resolveOwnerChangeRequest('p1', 'owner-1', 'cr1', decision),
    ).resolves.toEqual({ resolved: true, edit: null });
    expect(adapter.getEntitlements).not.toHaveBeenCalled();
  });

  it.each([
    ['REDACT', { action: 'REDACT' }],
    ['CONSENT', { action: 'CONSENT', acknowledged: true }],
  ])('keeps safety %s of an already-reviewed draft working: no model runs', async (_n, action) => {
    const adapter = adapterThatThrows();
    const recorder = createRecorder({
      'safety.findResolvableRevision': reviewedDraft,
      'safety.findConsentHashes': new Set<string>(),
      'safety.createResolvedRevision': { revisionId: 'r2' },
    });
    const service = new PublicationSafetyResolutionService(
      recorder.fake('safety') as never,
      recorder.fake('lifecycle') as never,
      accessFor(adapter),
    );

    await expect(
      service.resolve('p1', 'owner-1', {
        ...action,
        idempotencyKey: 'k1',
        correlationId: 'c1',
        capMicroUsd: 1_000_000,
      } as never),
    ).resolves.toMatchObject({ revisionId: 'r2', status: 'READY_FOR_REVIEW' });
    expect(adapter.getEntitlements).not.toHaveBeenCalled();
  });
});
