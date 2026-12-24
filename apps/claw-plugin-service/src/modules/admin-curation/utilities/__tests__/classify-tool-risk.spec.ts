import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { extractToolHints } from '../extract-tool-hints.utility';
import { classifyToolRisk, maxRisk, toolNameWords } from '../classify-tool-risk.utility';

describe('classifyToolRisk', () => {
  it('is WRITE by default, so nothing is READ until a person read the tool', () => {
    expect(classifyToolRisk({ name: 'search_issues' })).toBe(RiskLevel.WRITE);
    expect(classifyToolRisk({ name: 'list_repos', hints: { readOnlyHint: true } })).toBe(
      RiskLevel.WRITE,
    );
  });

  it('is READ only for a tool a person curated as READ', () => {
    expect(classifyToolRisk({ name: 'search_issues', curatedReadTools: ['search_issues'] })).toBe(
      RiskLevel.READ,
    );
    expect(classifyToolRisk({ name: 'other', curatedReadTools: ['search_issues'] })).toBe(
      RiskLevel.WRITE,
    );
  });

  it.each(['delete_issue', 'remove-member', 'purgeCache', 'drop_table', 'destroy', 'wipe_all'])(
    'maps a delete-like name (%s) to DESTRUCTIVE, even when curated as READ',
    (name) => {
      expect(classifyToolRisk({ name, curatedReadTools: [name] })).toBe(RiskLevel.DESTRUCTIVE);
    },
  );

  it.each(['send_message', 'transfer_funds', 'pay_invoice', 'sendEmail'])(
    'never lets a name that suggests sending or paying (%s) be READ',
    (name) => {
      expect(classifyToolRisk({ name, curatedReadTools: [name] })).toBe(RiskLevel.WRITE);
    },
  );

  it('lets a server hint raise a risk but never lower it', () => {
    expect(classifyToolRisk({ name: 'run', hints: { destructiveHint: true } })).toBe(
      RiskLevel.DESTRUCTIVE,
    );
    expect(
      classifyToolRisk({
        name: 'delete_all',
        hints: { readOnlyHint: true, destructiveHint: false },
      }),
    ).toBe(RiskLevel.DESTRUCTIVE);
  });

  it('does not match a delete word inside another word', () => {
    expect(
      classifyToolRisk({ name: 'undeleted_items', curatedReadTools: ['undeleted_items'] }),
    ).toBe(RiskLevel.READ);
  });

  it('splits names into words', () => {
    expect(toolNameWords('createPullRequest_v2-draft')).toEqual([
      'create',
      'pull',
      'request',
      'v2',
      'draft',
    ]);
  });

  it('keeps the higher of two risks', () => {
    expect(maxRisk(RiskLevel.READ, RiskLevel.WRITE)).toBe(RiskLevel.WRITE);
    expect(maxRisk(RiskLevel.DESTRUCTIVE, RiskLevel.WRITE)).toBe(RiskLevel.DESTRUCTIVE);
  });
});

describe('extractToolHints', () => {
  it('reads annotations by tool name and ignores anything malformed', () => {
    const hints = extractToolHints([
      { name: 'a', annotations: { destructiveHint: true, readOnlyHint: false } },
      { name: 'b', annotations: 'nope' },
      { name: 7, annotations: {} },
      null,
      { name: 'c' },
    ]);

    expect([...hints.keys()]).toEqual(['a']);
    expect(hints.get('a')).toEqual({ destructiveHint: true, readOnlyHint: false });
  });
});
