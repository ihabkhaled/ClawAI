import { isModelAllowedForUsage, isModelHiddenByPlan, planModelKey } from '../helpers';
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

  it('hides nothing from an administrator or from an older payload', () => {
    expect(isModelHiddenByPlan(ent({ isAdmin: true }), 'gemini', 'big')).toBe(false);
    expect(isModelHiddenByPlan(ent({ hiddenModels: undefined }), 'gemini', 'big')).toBe(false);
  });
});
