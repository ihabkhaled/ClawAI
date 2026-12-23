import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../../common/enums/tool-permission.enum';
import { effectivePermission } from '../effective-permission.utility';

describe('effectivePermission', () => {
  it('is ASK with no rules', () => {
    expect(effectivePermission(undefined, 'a', RiskLevel.WRITE)).toBe(ToolPermission.ASK);
    expect(effectivePermission([], 'a', RiskLevel.WRITE)).toBe(ToolPermission.ASK);
  });

  it('uses the rule for the tool, then the rule for its risk class', () => {
    const rules = [
      { toolName: null, risk: RiskLevel.WRITE, permission: ToolPermission.NEVER },
      { toolName: 'ok', risk: null, permission: ToolPermission.ALWAYS },
    ];

    expect(effectivePermission(rules, 'ok', RiskLevel.WRITE)).toBe(ToolPermission.ALWAYS);
    expect(effectivePermission(rules, 'other', RiskLevel.WRITE)).toBe(ToolPermission.NEVER);
    expect(effectivePermission(rules, 'other', RiskLevel.READ)).toBe(ToolPermission.ASK);
  });

  it('never lets a whole-class always reach DESTRUCTIVE', () => {
    const rules = [
      { toolName: null, risk: RiskLevel.DESTRUCTIVE, permission: ToolPermission.ALWAYS },
    ];

    expect(effectivePermission(rules, 'drop', RiskLevel.DESTRUCTIVE)).toBe(ToolPermission.ASK);
  });

  it('never lets a rule for the tool itself reach DESTRUCTIVE (kg item 3)', () => {
    const rules = [{ toolName: 'drop', risk: null, permission: ToolPermission.ALWAYS }];

    expect(effectivePermission(rules, 'drop', RiskLevel.DESTRUCTIVE)).toBe(ToolPermission.ASK);
    expect(effectivePermission(rules, 'drop', RiskLevel.WRITE)).toBe(ToolPermission.ALWAYS);
  });

  it('lets a class-wide never apply to destructive tools', () => {
    const rules = [
      { toolName: null, risk: RiskLevel.DESTRUCTIVE, permission: ToolPermission.NEVER },
    ];

    expect(effectivePermission(rules, 'drop', RiskLevel.DESTRUCTIVE)).toBe(ToolPermission.NEVER);
  });
});
