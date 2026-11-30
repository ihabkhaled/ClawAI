import type { UserEntitlements } from '@claw/shared-entitlements';
import {
  FeatureAccessState,
  Permission,
  PlanModelAccessMode,
  ProductFeature,
} from '@claw/shared-types';
import type { Mock } from 'vitest';

import { ThreadGenerationAccessService } from '../services/thread-generation-access.service';

/** A caller's entitlements; allowed to generate unless the test says otherwise. */
export function entitlementsWith(overrides: Partial<UserEntitlements> = {}): UserEntitlements {
  return {
    userId: 'owner-1',
    role: 'USER',
    isAdmin: false,
    permissions: [Permission.THREAD_GENERATION_USE],
    featureAccess: { [ProductFeature.THREAD_GENERATION]: FeatureAccessState.ENABLED },
    plan: { name: 'Free', slug: 'free' },
    modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
    allowedModels: [],
    ...overrides,
  } as unknown as UserEntitlements;
}

/** The role keeps nothing and every product feature is hidden. */
export function nothingAllowed(): UserEntitlements {
  return entitlementsWith({
    permissions: [],
    featureAccess: {
      [ProductFeature.LIVE_VIDEOS]: FeatureAccessState.HIDDEN,
      [ProductFeature.HIGHLIGHTS]: FeatureAccessState.HIDDEN,
      [ProductFeature.THREAD_GENERATION]: FeatureAccessState.HIDDEN,
    },
  });
}

export function adapterReturning(entitlements: UserEntitlements): { getEntitlements: Mock } {
  return { getEntitlements: vi.fn().mockResolvedValue(entitlements) };
}

export function adapterThatThrows(): { getEntitlements: Mock } {
  return { getEntitlements: vi.fn().mockRejectedValue(new Error('auth is unreachable')) };
}

export function accessFor(adapter: { getEntitlements: Mock }): ThreadGenerationAccessService {
  return new ThreadGenerationAccessService(adapter as never);
}

/** The real gate over a caller who may generate: for specs about everything else. */
export function allowedAccess(): ThreadGenerationAccessService {
  return accessFor(adapterReturning(entitlementsWith()));
}
