import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import {
  isCostClassOpen,
  isModelAllowedForUsage,
  isModelHiddenByPlan,
  planModelKey,
} from '../helpers';
import { ModelUsageType, type UserEntitlements } from '../types';

const ent = (extra: Partial<UserEntitlements>): UserEntitlements =>
  ({
    isAdmin: false,
    modelAccessMode: 'ALLOW_ALL',
    allowedModels: [],
    hiddenModels: ['GEMINI/big'],
    ...extra,
  }) as UserEntitlements;

describe('models a plan cannot afford', () => {
  it('spells a model the same way modelMatchKey does', () => {
    // The same answers `modelMatchKey` of @claw/shared-utilities gives.
    expect(planModelKey('gemini', 'models/Big')).toBe('GEMINI/big');
    expect(planModelKey(' Ollama ', 'x:cloud')).toBe('OLLAMA/x');
  });

  it('refuses a hidden model in every mode and for every usage', () => {
    for (const usage of Object.values(ModelUsageType)) {
      expect(isModelAllowedForUsage(ent({}), 'gemini', 'models/big', usage)).toBe(false);
    }
    expect(isModelAllowedForUsage(ent({}), 'gemini', 'small', ModelUsageType.PRIMARY)).toBe(true);
  });

  it('refuses every model for the hide-everything key, but never to an administrator', () => {
    const all = ent({ hiddenModels: ['*'] });
    expect(isModelAllowedForUsage(all, 'gemini', 'small', ModelUsageType.PRIMARY)).toBe(false);
    expect(isModelHiddenByPlan({ ...all, isAdmin: true }, 'gemini', 'small')).toBe(false);
  });

  it('opens one model outside the classes when bought credit pays, and nothing else', () => {
    const starter = ent({
      modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
      allowedCostClasses: [ModelCostClass.CHEAP],
      hiddenModels: [],
      creditUnlockedModels: ['OPENAI/astra'],
    });
    const allowed = (extra: Partial<UserEntitlements>, model: string, costClass?: ModelCostClass) =>
      isModelAllowedForUsage(
        { ...starter, ...extra },
        'openai',
        model,
        ModelUsageType.PRIMARY,
        costClass,
        { honourBoughtCredit: true },
      );
    expect(allowed({}, 'astra', ModelCostClass.ULTRA)).toBe(true);
    expect(allowed({}, 'other', ModelCostClass.ULTRA)).toBe(false);
    expect(allowed({}, 'astra')).toBe(false);
    expect(allowed({ creditUnlockedModels: [] }, 'astra', ModelCostClass.ULTRA)).toBe(false);
    // An allow-list is the administrator's own and is never widened; a hidden model stays hidden.
    expect(
      allowed({ modelAccessMode: PlanModelAccessMode.ALLOW_LIST }, 'astra', ModelCostClass.ULTRA),
    ).toBe(false);
    expect(allowed({ hiddenModels: ['OPENAI/astra'] }, 'astra', ModelCostClass.ULTRA)).toBe(false);
  });

  it('opens nothing unless the caller says a wallet hold pays for the call', () => {
    const starter = ent({
      modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
      allowedCostClasses: [ModelCostClass.CHEAP],
      creditUnlockedModels: ['OPENAI/astra'],
    });
    const { ULTRA } = ModelCostClass;
    expect(isCostClassOpen(starter, 'openai', 'astra', ULTRA)).toBe(false);
    expect(isCostClassOpen(starter, 'openai', 'astra', ULTRA, { honourBoughtCredit: true })).toBe(
      true,
    );
    expect(isModelAllowedForUsage(starter, 'openai', 'astra', ModelUsageType.PRIMARY, ULTRA)).toBe(
      false,
    );
  });

  it('hides nothing from an administrator or from an older payload', () => {
    expect(isModelHiddenByPlan(ent({ isAdmin: true }), 'gemini', 'big')).toBe(false);
    expect(isModelHiddenByPlan(ent({ hiddenModels: undefined }), 'gemini', 'big')).toBe(false);
  });
});

describe('a model open only because of bought credit', () => {
  it.each(Object.values(PlanModelAccessMode).filter((mode) => mode !== 'DENY_ALL'))(
    '%s: allowed only where the wallet hold pays',
    (modelAccessMode) => {
      const opened = ent({
        modelAccessMode,
        hiddenModels: [],
        allowedCostClasses: [ModelCostClass.ULTRA],
        allowedModels: [
          {
            provider: 'openai',
            model: 'astra',
            isAllowed: true,
            allowAsPrimary: true,
            allowAsFallback: true,
            allowAsJudge: true,
            allowInCompare: true,
            dailyTokenLimitOverride: null,
          },
        ],
        creditUnlockedModels: ['OPENAI/astra'],
      });
      const allowed = (honourBoughtCredit: boolean): boolean =>
        isModelAllowedForUsage(
          opened,
          'openai',
          'astra',
          ModelUsageType.PRIMARY,
          ModelCostClass.ULTRA,
          { honourBoughtCredit },
        );
      expect(allowed(true)).toBe(true);
      expect(allowed(false)).toBe(false);
    },
  );
});
