import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import {
  isCostClassOpen,
  isModelAllowedForUsage,
  isModelHiddenByPlan,
  isModelRefusedByPlanRow,
  planModelKey,
  planRefusedRows,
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

describe('a plan row that refuses a model under another provider name', () => {
  const NAMES = ['IMAGE_GEMINI', 'GEMINI'];
  const row = (extra: object): UserEntitlements['allowedModels'] =>
    [
      { provider: 'GEMINI', model: 'models/Nano', isAllowed: true, allowAsPrimary: true, ...extra },
    ] as UserEntitlements['allowedModels'];
  const refused = (extra: object, plan: Partial<UserEntitlements> = {}): boolean =>
    isModelRefusedByPlanRow(
      ent({
        modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
        allowedModels: row(extra),
        ...plan,
      }),
      NAMES,
      'nano',
    );

  it('refuses for a row that is off or not for the main model', () => {
    expect(refused({ isAllowed: false })).toBe(true);
    expect(refused({ allowAsPrimary: false })).toBe(true);
    expect(refused({ isAllowed: false }, { modelAccessMode: PlanModelAccessMode.ALLOW_LIST })).toBe(
      true,
    );
  });

  it('lists the refusing rows, never the allowing ones', () => {
    const rows = [...row({}), ...row({ isAllowed: false }), ...row({ allowAsPrimary: false })];
    const plan = { modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES, allowedModels: rows };
    expect(planRefusedRows(ent(plan))).toEqual(rows.slice(1));
    expect(planRefusedRows(ent({ ...plan, isAdmin: true }))).toEqual([]);
  });

  it('says nothing for an allowing row, no row, an open plan or an administrator', () => {
    expect(refused({})).toBe(false);
    expect(refused({}, { allowedModels: [] })).toBe(false);
    expect(refused({ isAllowed: false }, { modelAccessMode: PlanModelAccessMode.ALLOW_ALL })).toBe(
      false,
    );
    expect(refused({ isAllowed: false }, { isAdmin: true })).toBe(false);
  });
});
