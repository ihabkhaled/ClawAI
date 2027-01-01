import { describe, expect, it, vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { ResearchClaimRepository } from '../research-claim.repository';

describe('ResearchClaimRepository', () => {
  it('writes a claim without edges with no nested create, which would throw on no rows', async () => {
    const create = vi.fn((args: { data: object }) => Promise.resolve(args.data));
    const repository = new ResearchClaimRepository(prismaDouble({ researchClaim: { create } }));

    expect(await repository.createClaims([{ claimKey: 'c1', evidence: [] } as never])).toBe(1);

    expect(create.mock.calls[0]?.[0].data).toEqual({ claimKey: 'c1' });
  });
});
