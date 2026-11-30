import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { FeatureAccessState, ProductFeature } from '@claw/shared-types';

import { accessFor, adapterReturning, adapterThatThrows, entitlementsWith } from './access.fixture';

const refusalOf = async (promise: Promise<unknown>): Promise<ForbiddenException> => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ForbiddenException);
  return error as ForbiddenException;
};

const planState = (state: FeatureAccessState) =>
  entitlementsWith({ featureAccess: { [ProductFeature.THREAD_GENERATION]: state } });

describe('ThreadGenerationAccessService.assertCanGenerate', () => {
  it('allows a role with the permission on a plan that enables it, and returns the entitlements', async () => {
    const entitlements = entitlementsWith();
    const adapter = adapterReturning(entitlements);

    await expect(accessFor(adapter).assertCanGenerate('owner-1')).resolves.toBe(entitlements);
    // Role and plan access are not billing state: an ended trial must not read as "no access".
    expect(adapter.getEntitlements).toHaveBeenCalledWith('owner-1', { enforceTrial: false });
  });

  it('always allows an administrator, whatever the role and plan say', async () => {
    const access = accessFor(
      adapterReturning(entitlementsWith({ isAdmin: true, permissions: [], featureAccess: {} })),
    );

    await expect(access.assertCanGenerate('admin-1')).resolves.toBeDefined();
  });

  it('refuses a role without the permission as FEATURE_NOT_PERMITTED, always hidden', async () => {
    const access = accessFor(adapterReturning(entitlementsWith({ permissions: [] })));

    const refused = await refusalOf(access.assertCanGenerate('owner-1'));

    expect(refused.getResponse()).toMatchObject({
      statusCode: 403,
      code: 'FEATURE_NOT_PERMITTED',
      feature: 'THREAD_GENERATION',
      reason: 'ROLE',
      featureState: 'HIDDEN',
    });
  });

  it.each([
    [FeatureAccessState.LOCKED, 'PLAN_LOCKED'],
    [FeatureAccessState.HIDDEN, 'PLAN_HIDDEN'],
  ])('refuses a plan that says %s as FEATURE_NOT_IN_PLAN and says which', async (state, reason) => {
    const access = accessFor(adapterReturning(planState(state)));

    const refused = await refusalOf(access.assertCanGenerate('owner-1'));

    expect(refused.getResponse()).toMatchObject({
      statusCode: 403,
      code: 'FEATURE_NOT_IN_PLAN',
      reason,
      featureState: state,
    });
    // Never the allowance sentence: nothing was used up.
    expect(JSON.stringify(refused.getResponse())).not.toMatch(/allowance|used up/i);
  });

  it('reads a missing featureAccess map (an older auth-service) as hidden and denies', async () => {
    const access = accessFor(adapterReturning(entitlementsWith({ featureAccess: undefined })));

    const refused = await refusalOf(access.assertCanGenerate('owner-1'));

    expect(refused.getResponse()).toMatchObject({
      code: 'FEATURE_NOT_IN_PLAN',
      featureState: 'HIDDEN',
    });
  });

  it('answers 503 FEATURE_ACCESS_UNAVAILABLE, never 403, when auth cannot be reached', async () => {
    const error = await accessFor(adapterThatThrows())
      .assertCanGenerate('owner-1')
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
      statusCode: 503,
      code: 'FEATURE_ACCESS_UNAVAILABLE',
      feature: 'THREAD_GENERATION',
    });
    expect(JSON.stringify((error as ServiceUnavailableException).getResponse())).not.toContain(
      'auth is unreachable',
    );
  });
});
