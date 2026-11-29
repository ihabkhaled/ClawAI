import { PLUGIN_MARKETPLACE_LIMITS } from '../../constants/plugin-marketplace.constants';
import { updateOrganizationPolicySchema } from '../organization-policy.dto';

/** Generous for a slow CI machine; the quadratic version needed several seconds. */
const HOSTILE_INPUT_BUDGET_MS = 500;

describe('updateOrganizationPolicySchema: allowedPluginMarketplaces (F081)', () => {
  it('defaults to null (no opinion) so an older admin client changes nothing', () => {
    expect(updateOrganizationPolicySchema.parse({}).allowedPluginMarketplaces).toBeNull();
  });

  it('accepts a list, including the empty list that means none allowed', () => {
    expect(
      updateOrganizationPolicySchema.parse({ allowedPluginMarketplaces: [] })
        .allowedPluginMarketplaces,
    ).toEqual([]);
    expect(
      updateOrganizationPolicySchema.parse({ allowedPluginMarketplaces: ['https://m.example'] })
        .allowedPluginMarketplaces,
    ).toEqual(['https://m.example']);
  });

  it('rejects empty entries, oversized lists and non-arrays', () => {
    const parse = (value: unknown): boolean =>
      updateOrganizationPolicySchema.safeParse({ allowedPluginMarketplaces: value }).success;
    expect(parse([''])).toBe(false);
    expect(parse(Array.from({ length: 101 }, (_, i) => `https://m${i}.example`))).toBe(false);
    expect(parse('https://m.example')).toBe(false);
    expect(parse({ 0: 'https://m.example' })).toBe(false);
    expect(parse([null])).toBe(false);
    expect(parse([42])).toBe(false);
    expect(parse([['https://m.example']])).toBe(false);
  });

  const parseList = (value: unknown): ReturnType<typeof updateOrganizationPolicySchema.safeParse> =>
    updateOrganizationPolicySchema.safeParse({ allowedPluginMarketplaces: value });

  it('accepts exactly the entry cap and refuses one more, counted before de-duplication', () => {
    const at = PLUGIN_MARKETPLACE_LIMITS.entries;
    const list = (count: number): string[] =>
      Array.from({ length: count }, (_, i) => `https://m${i}.example`);
    expect(parseList(list(at)).success).toBe(true);
    expect(parseList(list(at + 1)).success).toBe(false);
    // A flood of repeats is refused, not quietly collapsed to one entry.
    expect(parseList(Array.from({ length: at + 1 }, () => 'https://m.example')).success).toBe(
      false,
    );
  });

  it('refuses an entry longer than the length cap, even if it is otherwise a valid URL', () => {
    const suffix = 'a'.repeat(PLUGIN_MARKETPLACE_LIMITS.entryLength);
    expect(parseList([`https://m.example/${suffix}`]).success).toBe(false);
    const fits = `https://m.example/${'a'.repeat(PLUGIN_MARKETPLACE_LIMITS.entryLength - 'https://m.example/'.length)}`;
    expect(fits).toHaveLength(PLUGIN_MARKETPLACE_LIMITS.entryLength);
    expect(parseList([fits]).success).toBe(true);
  });

  it('refuses http, credentials, hidden characters and non-marketplace schemes', () => {
    for (const bad of [
      'http://m.example',
      'https://user:pw@m.example',
      'https://m.example/\u202e',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'git+ssh://git@github.com/acme/p.git',
      'https://m.example/<script>',
      '$(id)',
    ]) {
      expect(parseList([bad]).success).toBe(false);
    }
  });

  // The body pipe runs before the organization role check, so any signed-in user
  // reaches this validation. A backtracking pattern over an entry the length cap
  // already refused would stall the event loop for seconds (ADR-235 Security).
  it('refuses a hostile entry as large as the JSON limit without stalling', () => {
    const hostile = `${'/'.repeat(90_000)}a`;
    const started = performance.now();

    const result = parseList([hostile, `https://m.example/${'\\'.repeat(5_000)}a`]);

    expect(performance.now() - started).toBeLessThan(HOSTILE_INPUT_BUDGET_MS);
    expect(result.success).toBe(false);
  });

  it('reports the code of the rule an entry broke, under the entry index', () => {
    const result = parseList(['https://ok.example', 'http://m.example']);
    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['allowedPluginMarketplaces', 1],
        message: 'PLUGIN_MARKETPLACE_UNSUPPORTED_SCHEME',
      }),
    ]);
  });

  it('stores entries trimmed, without trailing separators, and unique', () => {
    expect(
      parseList([
        '  https://a.example/ ',
        'https://b.example',
        'https://a.example',
        'C:\\Acme\\Plugins\\',
        'C:\\Acme\\Plugins',
      ]).data?.allowedPluginMarketplaces,
    ).toEqual(['https://a.example', 'https://b.example', 'C:\\Acme\\Plugins']);
  });

  it('does not re-read the other policy fields when only the list is wrong', () => {
    expect(
      updateOrganizationPolicySchema.safeParse({
        maximumRisk: 'R2',
        allowedPluginMarketplaces: ['http://m.example'],
      }).success,
    ).toBe(false);
  });

  // Mass assignment: the body names exactly the policy fields, nothing else.
  it('refuses a body that carries a field it does not own', () => {
    for (const extra of [
      { organizationId: 'other-org' },
      { id: 'policy-id' },
      { createdAt: '2026-01-01T00:00:00.000Z' },
      { trustedPluginPublishers: { evil: 'key' } },
    ]) {
      expect(
        updateOrganizationPolicySchema.safeParse({
          allowedPluginMarketplaces: ['https://m.example'],
          ...extra,
        }).success,
      ).toBe(false);
    }
  });

  it('is not polluted by a prototype key inside the list body', () => {
    const body = JSON.parse(
      '{"allowedPluginMarketplaces":["https://m.example"],"__proto__":{"polluted":true}}',
    ) as unknown;
    expect(updateOrganizationPolicySchema.safeParse(body).success).toBe(false);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});

describe('updateOrganizationPolicySchema: runner policy (F100)', () => {
  it('defaults to inert: off, no minimum, no platforms, no report requirement', () => {
    const parsed = updateOrganizationPolicySchema.parse({});
    expect(parsed.runnerPolicyMode).toBe('off');
    expect(parsed.minRunnerVersion).toBeNull();
    expect(parsed.allowedRunnerPlatforms).toBeNull();
    expect(parsed.requireVersionReport).toBe(false);
  });

  it('accepts a semver minimum, with or without a v prefix or prerelease', () => {
    for (const value of ['1.92.0', 'v1.92.0', '1.93.0-beta.1']) {
      expect(
        updateOrganizationPolicySchema.parse({ minRunnerVersion: value }).minRunnerVersion,
      ).toBe(value);
    }
  });

  it.each(['', 'latest', '1.2', '1.x.0', 'a'.repeat(60)])(
    'refuses a non-semver minimum %j',
    (value) => {
      expect(updateOrganizationPolicySchema.safeParse({ minRunnerVersion: value }).success).toBe(
        false,
      );
    },
  );

  it('accepts only known normalized platforms, and refuses win32 and the empty list', () => {
    expect(
      updateOrganizationPolicySchema.parse({ allowedRunnerPlatforms: ['linux', 'windows'] })
        .allowedRunnerPlatforms,
    ).toEqual(['linux', 'windows']);
    for (const bad of [['win32'], [], ['plan9'], 'linux']) {
      expect(
        updateOrganizationPolicySchema.safeParse({ allowedRunnerPlatforms: bad }).success,
      ).toBe(false);
    }
  });

  it('accepts the three modes and nothing else', () => {
    for (const mode of ['off', 'report', 'enforce']) {
      expect(
        updateOrganizationPolicySchema.parse({ runnerPolicyMode: mode }).runnerPolicyMode,
      ).toBe(mode);
    }
    expect(updateOrganizationPolicySchema.safeParse({ runnerPolicyMode: 'block' }).success).toBe(
      false,
    );
  });
});
