import { type UserEntitlements } from '@claw/shared-entitlements';
import { PlanModelAccessMode } from '@claw/shared-types';

import { RoutingMode } from '../../../../generated/prisma';
import {
  creditModelAccessFields,
  isAutoRouteSentinel,
  resolveRuntimeRouting,
  runtimeV2AutoPlanFields,
} from '../runtime-v2-routing.utility';

describe('runtime-v2 routing selection', () => {
  it('recognises the automatic-routing sentinel regardless of case or padding', () => {
    expect(isAutoRouteSentinel('AUTO')).toBe(true);
    expect(isAutoRouteSentinel('auto')).toBe(true);
    expect(isAutoRouteSentinel('  Auto  ')).toBe(true);
    expect(isAutoRouteSentinel('OPENAI')).toBe(false);
    expect(isAutoRouteSentinel('automatic')).toBe(false);
  });

  it('routes automatically instead of pinning a connector named AUTO', () => {
    // The regression: AUTO/AUTO was published as MANUAL_MODEL, so the executor
    // asked the connector service for a provider named "AUTO" and every
    // auto-routed Runtime V2 run failed before the model was called.
    expect(resolveRuntimeRouting('AUTO', 'AUTO')).toEqual({
      routingMode: RoutingMode.AUTO,
    });
  });

  it('routes automatically when only one half is the sentinel', () => {
    expect(resolveRuntimeRouting('AUTO', 'gpt-4o-mini')).toEqual({
      routingMode: RoutingMode.AUTO,
    });
    expect(resolveRuntimeRouting('OPENAI', 'AUTO')).toEqual({
      routingMode: RoutingMode.AUTO,
    });
  });

  it('keeps an explicit manual selection pinned', () => {
    expect(resolveRuntimeRouting('OPENAI', 'gpt-4o-mini')).toEqual({
      routingMode: RoutingMode.MANUAL_MODEL,
      provider: 'OPENAI',
      model: 'gpt-4o-mini',
      allowedModels: ['OPENAI/gpt-4o-mini'],
    });
  });
});

describe('the models a plan row refuses, as routing reads them', () => {
  const row = (model: string, extra: object = {}): object => ({
    provider: 'GEMINI',
    model,
    isAllowed: true,
    allowAsPrimary: true,
    ...extra,
  });
  const plan = (extra: object): UserEntitlements =>
    ({
      isAdmin: false,
      modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
      hiddenModels: ['OPENAI/dear'],
      allowedModels: [
        row('on'),
        row('models/Off', { isAllowed: false }),
        row('second', { allowAsPrimary: false }),
      ],
      ...extra,
    }) as unknown as UserEntitlements;

  it.each([PlanModelAccessMode.ALLOW_COST_CLASSES, PlanModelAccessMode.ALLOW_LIST])(
    '%s: every publisher denies them under each provider name, beside the hidden ones',
    (modelAccessMode) => {
      const ent = plan({ modelAccessMode });
      for (const { deniedModels } of [creditModelAccessFields(ent), runtimeV2AutoPlanFields(ent)]) {
        expect(deniedModels).toEqual(
          expect.arrayContaining([
            'OPENAI/dear',
            'GEMINI/off',
            'IMAGE_GEMINI/off',
            'GEMINI/second',
            'IMAGE_GEMINI/second',
          ]),
        );
        expect(deniedModels.some((key) => key.endsWith('/on'))).toBe(false);
      }
    },
  );

  it('reads no rows for an open plan or an administrator, and nothing without a plan', () => {
    const open = plan({ modelAccessMode: PlanModelAccessMode.ALLOW_ALL });
    expect(creditModelAccessFields(open).deniedModels).toEqual(['OPENAI/dear']);
    expect(creditModelAccessFields(plan({ isAdmin: true, hiddenModels: [] })).deniedModels).toEqual(
      [],
    );
    expect(creditModelAccessFields(null).deniedModels).toEqual([]);
  });
});
