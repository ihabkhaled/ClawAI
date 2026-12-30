import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { DEEP_RESEARCH_SURFACE_SEND_ONLY_FIELDS } from '../constants/deep-research-surface-spec.constants';
import { createMessageSchema } from '../dto/create-message.dto';
import { deepResearchFields } from '../dto/deep-research-fields.dto';
import { editMessageSchema } from '../dto/edit-message.dto';
import { DeepResearchStartKind } from '../enums/deep-research-start-kind.enum';
import { DeepResearchStartManager } from '../managers/deep-research-start.manager';

const CONSENT = { revision: 'a'.repeat(64), locale: 'fr' };

const build = (result: unknown = { kind: DeepResearchStartKind.STARTED, jobId: 'job-1' }) => {
  const client = { startJob: vi.fn(async () => result), cancelJob: vi.fn() };
  const manager = new DeepResearchStartManager(
    client as never,
    { assertCanWrite: vi.fn(async () => ({ reportLength: 'FULL' })) } as never,
    { create: vi.fn(async () => ({})), findById: vi.fn(async () => null) } as never,
    { emitCompletion: vi.fn() } as never,
    { isUsable: vi.fn(), resolve: vi.fn() } as never,
  );
  const start = () =>
    manager.start({
      userId: 'u1',
      threadId: 't1',
      topic: 'Who owns this address?',
      provider: 'GEMINI',
      model: 'm',
      confirmedPaid: false,
      disclosureConsent: CONSENT,
      recentTurns: [],
      storeUserMessage: async (id) => ({ id }) as never,
    });
  return { client, start };
};

describe('the privacy consent of a chat send', () => {
  it('is accepted by every send shape', () => {
    expect(deepResearchFields.disclosureConsent.safeParse(CONSENT).success).toBe(true);
    expect(
      createMessageSchema.parse({ threadId: 't1', content: 'hi', disclosureConsent: CONSENT }),
    ).toMatchObject({ disclosureConsent: CONSENT });
    expect(editMessageSchema.parse({ content: 'hi', disclosureConsent: CONSENT })).toMatchObject({
      disclosureConsent: CONSENT,
    });
  });

  it('refuses a revision that is not the hash the check returns', () => {
    const bad = { revision: 'yes', locale: 'en' };
    expect(deepResearchFields.disclosureConsent.safeParse(bad).success).toBe(false);
  });

  it('goes to research-service with the job', async () => {
    const { client, start } = build();
    await start();
    expect(client.startJob).toHaveBeenCalledWith(
      expect.objectContaining({ disclosureConsent: CONSENT }),
      expect.any(Number),
    );
  });

  it('is never replayed into the models of a surface', () => {
    expect(DEEP_RESEARCH_SURFACE_SEND_ONLY_FIELDS).toContain('disclosureConsent');
  });

  it.each([
    ['DEEP_DISCLOSURE_CONSENT_REQUIRED', 'DEEP_RESEARCH_DISCLOSURE_CONSENT'],
    ['DEEP_DISCLOSURE_CREDENTIAL', 'DEEP_RESEARCH_DISCLOSURE_CREDENTIAL'],
  ])('says why when research-service refuses with %s', async (code, shown) => {
    const { start } = build({ kind: DeepResearchStartKind.REFUSED, code, status: 409 });
    const error = await start().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).code).toBe(shown);
    expect((error as BusinessException).getStatus()).toBe(HttpStatus.CONFLICT);
  });
});
