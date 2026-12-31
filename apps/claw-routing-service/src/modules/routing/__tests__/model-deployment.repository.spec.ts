import { type Mock, vi } from 'vitest';
import { DeploymentActivationState, PrivacyClass, RouterProvider } from '../../../generated/prisma';
import { ModelDeploymentRepository } from '../repositories/model-deployment.repository';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const buildRepo = (
  findMany: Mock = vi.fn().mockResolvedValue([]),
): { repository: ModelDeploymentRepository; findMany: Mock } => {
  const prisma = { modelDeployment: { findMany } };
  return {
    repository: new ModelDeploymentRepository(prismaDouble(prisma)),
    findMany,
  };
};

describe('ModelDeploymentRepository.findEligibleForCloudRouting', () => {
  it('queries with the hard privacy-class and activation-state filter', async () => {
    const { repository, findMany } = buildRepo();

    await repository.findEligibleForCloudRouting();

    expect(findMany).toHaveBeenCalledWith({
      where: {
        privacyClass: { in: [PrivacyClass.PUBLIC_OK, PrivacyClass.CLOUD_PERMITTED] },
        activationState: DeploymentActivationState.ACTIVE,
      },
      select: { id: true, provider: true, providerModelId: true, runtimeProviderKey: true },
    });
  });

  it('never queries for LOCAL_ONLY or LOCAL_PREFERRED', async () => {
    const { repository, findMany } = buildRepo();

    await repository.findEligibleForCloudRouting();

    const where = findMany.mock.calls[0]?.[0]?.where as { privacyClass: { in: PrivacyClass[] } };
    expect(where.privacyClass.in).not.toContain(PrivacyClass.LOCAL_ONLY);
    expect(where.privacyClass.in).not.toContain(PrivacyClass.LOCAL_PREFERRED);
  });

  it('returns the rows the query resolves, unmodified', async () => {
    const rows = [
      { id: 'dep_1', provider: RouterProvider.GEMINI, providerModelId: 'gemini-2.5-flash' },
    ];
    const { repository } = buildRepo(vi.fn().mockResolvedValue(rows));

    const result = await repository.findEligibleForCloudRouting();

    expect(result).toEqual(rows);
  });
});
