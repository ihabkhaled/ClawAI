import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { PlatformModelChoiceService } from '../../../model-choice/services/platform-model-choice.service';
import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { HighlightPolicyAdminService } from '../services/highlight-policy-admin.service';
import { HighlightPolicyService } from '../services/highlight-policy.service';

function row(version: number, config: unknown = seededPolicy()) {
  return { version, config, note: null, createdBy: null, createdAt: new Date('2026-11-29') };
}

/** `null` is a catalog outage; a list names what it offers (default: whatever is asked about). */
type FakeCatalog = { offered?: string[] | null; vision?: string[] | null };

const SEEING_MODELS = ['GEMINI/gemini-3.1-flash-lite', 'GEMINI/gemini-9', 'GEMINI/typo-model'];

function choiceService(catalog: FakeCatalog): PlatformModelChoiceService {
  return new PlatformModelChoiceService({
    exposedKeys: async (picks: { provider: string; model: string }[]) =>
      catalog.offered === null
        ? null
        : new Set(
            picks
              .filter((pick) => catalog.offered?.includes(pick.model) ?? true)
              .map((pick) => JSON.stringify([pick.provider, pick.model])),
          ),
    visionKeys: async () =>
      catalog.vision === null ? null : new Set(catalog.vision ?? SEEING_MODELS),
  } as never);
}

function build(active: ReturnType<typeof row> | null = row(1), catalog: FakeCatalog = {}) {
  const repository = {
    findActive: vi.fn().mockResolvedValue(active),
    findVersion: vi.fn().mockResolvedValue(active),
    createAndActivate: vi.fn(async (input: { config: unknown }) => row(2, input.config)),
  };
  const policy = new HighlightPolicyService(repository as never);
  const admin = new HighlightPolicyAdminService(
    repository as never,
    policy,
    choiceService(catalog),
  );
  return { repository, policy, admin };
}

describe('HighlightPolicyService', () => {
  it('fails closed on a missing and on an invalid row', async () => {
    await expect(build(null).policy.active()).rejects.toThrow('HIGHLIGHT_POLICY_UNAVAILABLE');
    await expect(build(row(1, { featureEnabled: true })).policy.active()).rejects.toThrow(
      'HIGHLIGHT_POLICY_INVALID',
    );
  });

  it('caches the active version until it is invalidated, and pinned versions for good', async () => {
    const { policy, repository } = build();
    await policy.active();
    await policy.active();
    expect(repository.findActive).toHaveBeenCalledTimes(1);
    policy.invalidate();
    await policy.active();
    expect(repository.findActive).toHaveBeenCalledTimes(2);
    await policy.byVersion(1);
    await policy.byVersion(1);
    expect(repository.findVersion).toHaveBeenCalledTimes(1);
  });

  it.each([null, 'nope', 'constructor', 'toString', '__proto__'])(
    'gives the disabled default plan to the slug %s',
    (slug) => {
      const { policy } = build();
      expect(policy.planPolicy(seededPolicy(), slug).enabled).toBe(false);
    },
  );
});

describe('HighlightPolicyAdminService', () => {
  it('writes a new version from the one the editor started from', async () => {
    const { admin, repository } = build();
    const view = await admin.update({
      adminId: 'admin1',
      baseVersion: 1,
      config: seededPolicy({ killSwitch: true }),
      note: 'stop',
    });
    expect(view.config.killSwitch).toBe(true);
    expect(repository.createAndActivate).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: 'admin1', expectedActiveVersion: 1 }),
    );
  });

  it('refuses a stale base version', async () => {
    const { admin, repository } = build();
    repository.createAndActivate.mockResolvedValue(null as never);
    await expect(
      admin.update({ adminId: 'a', baseVersion: 1, config: seededPolicy(), note: null }),
    ).rejects.toThrow('HIGHLIGHT_POLICY_CHANGED');
  });

  it('names the failing fields of an invalid config and writes nothing', async () => {
    const { admin, repository } = build();
    const failure = await admin
      .update({ adminId: 'a', baseVersion: 1, config: { killSwitch: 1 }, note: null })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BadRequestException);
    expect((failure as BadRequestException).getResponse()).toMatchObject({
      errorCode: 'HIGHLIGHT_POLICY_INVALID',
    });
    expect(repository.createAndActivate).not.toHaveBeenCalled();
  });

  it('rolls back by writing a copy as a new version, and 404s an unknown one', async () => {
    const { admin, repository } = build();
    await admin.rollback({ adminId: 'a', version: 1 });
    expect(repository.createAndActivate).toHaveBeenCalledWith(
      expect.objectContaining({ note: 'Rollback to version 1', expectedActiveVersion: null }),
    );
    repository.findVersion.mockResolvedValue(null);
    await expect(admin.rollback({ adminId: 'a', version: 9 })).rejects.toThrow(
      'HIGHLIGHT_NOT_FOUND',
    );
  });

  it('shows the active version, and says so when there is none', async () => {
    await expect(build().admin.current()).resolves.toMatchObject({ version: 1 });
    await expect(build(null).admin.current()).rejects.toThrow('HIGHLIGHT_POLICY_UNAVAILABLE');
  });
});

describe('HighlightPolicyAdminService and the model chains', () => {
  const visionChain = (style: string, model = 'gemini-3.1-flash-lite') => ({
    ...seededPolicy(),
    platformModelChains: {
      vision: [{ connector: 'GEMINI', model, style }],
      text: seededPolicy().platformModelChains.text,
    },
  });
  const save = (admin: HighlightPolicyAdminService, config: unknown) =>
    admin.update({
      adminId: 'a',
      baseVersion: 1,
      config: config as Record<string, unknown>,
      note: null,
    });
  const refusalOf = async (work: Promise<unknown>): Promise<string> => {
    const error = await work.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BadRequestException);
    return JSON.stringify((error as BadRequestException).getResponse());
  };

  it('refuses a request style its connector does not take, and writes nothing', async () => {
    const { admin, repository } = build();
    const body = await refusalOf(save(admin, visionChain('OLLAMA')));
    expect(body).toContain('HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH');
    expect(body).toContain('platformModelChains.vision.0.style');
    expect(repository.createAndActivate).not.toHaveBeenCalled();
  });

  it('refuses a new model the catalog does not offer', async () => {
    const { admin, repository } = build(row(1), { offered: [] });
    const body = await refusalOf(save(admin, visionChain('OPENAI_COMPAT', 'typo-model')));
    expect(body).toContain('HIGHLIGHT_POLICY_MODEL_UNKNOWN');
    expect(repository.createAndActivate).not.toHaveBeenCalled();
  });

  it('refuses a new frame model without image input', async () => {
    const { admin } = build(row(1), { vision: [] });
    const body = await refusalOf(save(admin, visionChain('OPENAI_COMPAT', 'gemini-text-only')));
    expect(body).toContain('HIGHLIGHT_POLICY_MODEL_NOT_VISION');
  });

  it('answers a named code for a changed entry while the catalog is down', async () => {
    const { admin, repository } = build(row(1), { offered: null });
    await expect(save(admin, visionChain('OPENAI_COMPAT', 'gemini-9'))).rejects.toThrow(
      'HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE',
    );
    expect(repository.createAndActivate).not.toHaveBeenCalled();
  });

  it('saves other settings while the catalog is down when no chain entry changed', async () => {
    const { admin, repository } = build(row(1), { offered: null, vision: null });
    await save(admin, seededPolicy({ killSwitch: true }));
    expect(repository.createAndActivate).toHaveBeenCalledTimes(1);
  });

  it('still reads a stored version with a wrong style, so work does not stop', async () => {
    const { policy, admin } = build(row(1, visionChain('OLLAMA')));
    await expect(policy.active()).resolves.toMatchObject({ version: 1 });
    await expect(admin.current()).resolves.toMatchObject({ version: 1 });
  });

  it('lets the admin repair a stored wrong style while the catalog is down', async () => {
    const { admin, repository } = build(row(1, visionChain('OLLAMA')), { offered: null });
    await save(admin, visionChain('OPENAI_COMPAT'));
    expect(repository.createAndActivate).toHaveBeenCalledTimes(1);
  });

  it('does not roll back to a version with a wrong style', async () => {
    const { admin, repository } = build(row(1, visionChain('OLLAMA')), { offered: null });
    const body = await refusalOf(admin.rollback({ adminId: 'a', version: 1 }));
    expect(body).toContain('HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH');
    expect(repository.createAndActivate).not.toHaveBeenCalled();
  });
});
