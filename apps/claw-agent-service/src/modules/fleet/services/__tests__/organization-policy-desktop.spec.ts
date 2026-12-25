import { vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { extensionTransportSchema } from '../../__fixtures__/extension-organization-policy.contract';
import { UNCONSTRAINED_POLICY } from '../../constants/organization-policy.constants';
import { OrganizationAccessService } from '../organization-access.service';
import { OrganizationPolicyService } from '../organization-policy.service';

import type { OrganizationRepository } from '../../repositories/organization.repository';

function service(get: () => unknown): OrganizationPolicyService {
  const repo = {
    listPoliciesForUser: vi.fn().mockResolvedValue([]),
  } as unknown as OrganizationRepository;
  return new OrganizationPolicyService(repo, new OrganizationAccessService(repo), {
    get,
  } as unknown as CachedSettingsReader);
}

describe('desktopUse in the effective policy', () => {
  it('is absent while the admin setting is off', async () => {
    const policy = await service(() => false).effectiveForUser('u', { desktopScreen: true });

    expect(policy).toEqual(UNCONSTRAINED_POLICY);
    expect(policy).not.toHaveProperty('desktopUse');
  });

  it('says allow when the admin turned it on and the client asked', async () => {
    const policy = await service(() => true).effectiveForUser('u', { desktopScreen: true });

    expect(policy.desktopUse).toBe('allow');
    expect(extensionTransportSchema.safeParse(policy).success).toBe(true);
  });

  // A released client from before the field parses strictly: an unknown key would make it drop
  // the whole organization policy, which loosens it. So the field goes only to a client that asks.
  it('never sends the field to a client that did not ask', async () => {
    const policy = await service(() => true).effectiveForUser('u');

    expect(policy).not.toHaveProperty('desktopUse');
  });

  it('stays off, and still answers the policy, when the setting cannot be read', async () => {
    const policy = await service(() => {
      throw new Error('not loaded');
    }).effectiveForUser('u', { desktopScreen: true });

    expect(policy).toEqual(UNCONSTRAINED_POLICY);
  });
});
