import { describe, expect, it } from 'vitest';

import {
  buildPlatformNeedPrompt,
  capPlatformTools,
  guardPlatformVerdict,
  latestTurnTexts,
  mightNeedPlatform,
  parsePlatformVerdict,
  platformNoticeInstruction,
} from '../utilities/platform-need.utility';
import type { ResolvedPluginTool } from '../types/plugin-tools.types';
import { CALENDAR, GITHUB } from './helpers/platform-fixtures.helper';

describe('mightNeedPlatform', () => {
  it('asks nothing when the user has no platform to offer', () => {
    expect(mightNeedPlatform('what is on my calendar tomorrow', [])).toBe(false);
  });

  it.each(['hi', 'ok', 'thanks!', '👍👍👍👍👍👍', '   '])('spares a call for %j', (text) => {
    expect(mightNeedPlatform(text, [GITHUB, CALENDAR])).toBe(false);
  });

  it('spares a call for a message with no cue and no platform name', () => {
    expect(mightNeedPlatform('write me a short poem about the sea', [GITHUB, CALENDAR])).toBe(
      false,
    );
    expect(mightNeedPlatform('explain how a binary tree rotates', [GITHUB, CALENDAR])).toBe(false);
  });

  it.each([
    'open an issue for this bug in my repo',
    'what is on my calendar tomorrow',
    'ما هي اجتماعاتي في التقويم غدا',
    'qué tengo en mi calendario mañana',
    'пришли мои задачи на сегодня',
    '我的日历明天有什么',
  ])('lets a message about own data through: %s', (text) => {
    expect(mightNeedPlatform(text, [GITHUB, CALENDAR])).toBe(true);
  });

  it('lets a message through when it names the platform itself', () => {
    expect(mightNeedPlatform('summarise the open github stuff', [GITHUB])).toBe(true);
  });

  it('does not treat "my" inside a longer word as a cue', () => {
    expect(mightNeedPlatform('the economy improves slowly', [GITHUB])).toBe(false);
  });
});

describe('parsePlatformVerdict', () => {
  it('reads a plain or fenced JSON verdict', () => {
    expect(parsePlatformVerdict('{"use":["github"],"connect":null}')).toEqual({
      use: ['github'],
      connect: null,
    });
    expect(parsePlatformVerdict('```json\n{"use":[],"connect":"google-calendar"}\n```')).toEqual({
      use: [],
      connect: 'google-calendar',
    });
  });

  it('fills the missing fields and rejects junk', () => {
    expect(parsePlatformVerdict('{}')).toEqual({ use: [], connect: null });
    expect(parsePlatformVerdict('no json here')).toBeNull();
    expect(parsePlatformVerdict('{"use": "github"}')).toBeNull();
  });
});

describe('guardPlatformVerdict', () => {
  it('keeps only connected slugs to use and an unconnected one to connect', () => {
    const verdict = { use: ['github', 'google-calendar', 'invented'], connect: 'github' };

    const guarded = guardPlatformVerdict(verdict, [GITHUB, CALENDAR], 3);

    expect(guarded.use.map((candidate) => candidate.slug)).toEqual(['github']);
    expect(guarded.connect).toBeNull();
  });

  it('never accepts a platform that was not in the list it was given', () => {
    const guarded = guardPlatformVerdict({ use: ['evil'], connect: 'evil' }, [GITHUB, CALENDAR], 3);

    expect(guarded).toEqual({ use: [], connect: null });
  });

  it('names the one platform to connect, and caps the platforms to use', () => {
    const many = ['a', 'b', 'c', 'd'].map((slug) => ({
      ...GITHUB,
      slug,
      installId: `install-${slug}`,
    }));

    const guarded = guardPlatformVerdict(
      { use: ['a', 'b', 'c', 'd', 'a'], connect: 'google-calendar' },
      [...many, CALENDAR],
      3,
    );

    expect(guarded.use.map((candidate) => candidate.slug)).toEqual(['a', 'b', 'c']);
    expect(guarded.connect?.slug).toBe('google-calendar');
  });
});

describe('capPlatformTools', () => {
  const tool = (name: string, riskLevel: 'READ' | 'WRITE' | 'DESTRUCTIVE'): ResolvedPluginTool => ({
    nativeName: `plugin_x_${name}`,
    installId: 'i',
    pluginSlug: 'x',
    toolName: name,
    title: name,
    description: name,
    inputSchema: {},
    riskLevel,
  });

  it('keeps read-only tools first and stops at the cap', () => {
    const tools = [
      tool('delete', 'DESTRUCTIVE'),
      tool('list', 'READ'),
      tool('create', 'WRITE'),
      tool('get', 'READ'),
    ];

    expect(capPlatformTools(tools, 3).map((entry) => entry.toolName)).toEqual([
      'list',
      'get',
      'create',
    ]);
    expect(capPlatformTools(tools, 1)).toHaveLength(1);
  });
});

describe('prompts and notices', () => {
  it('puts the platform list and the message in the prompt and cuts a huge message', () => {
    const prompt = buildPlatformNeedPrompt({
      text: `open an issue ${'x'.repeat(5_000)}`,
      previousText: 'earlier answer',
      previousPlatforms: [],
      candidates: [GITHUB, CALENDAR],
    });

    expect(prompt).toContain('github | GitHub | connected');
    expect(prompt).toContain('google-calendar | Google Calendar | not connected');
    expect(prompt).toContain('earlier answer');
    expect(prompt.length).toBeLessThan(4_000);
  });

  it('tells the model plainly when a platform was not connected, from a code and a slug only', () => {
    const text = platformNoticeInstruction([
      { code: 'PLUGIN_CONNECT_DECLINED', pluginSlug: 'github' },
      { code: 'PLUGIN_CONNECTED', pluginSlug: 'github' },
    ]);

    expect(text).toContain('"github"');
    expect(text).toContain('chose not to connect');
    expect(text).toContain('Never claim you read or changed anything there');
    expect(platformNoticeInstruction([{ code: 'PLUGIN_CONNECTED', pluginSlug: 'github' }])).toBe(
      '',
    );
  });

  it('finds the latest user message and the turn before it', () => {
    const turn = latestTurnTexts([
      { id: 'a', role: 'USER', content: 'first' },
      {
        id: 'b',
        role: 'ASSISTANT',
        content: 'answer',
        metadata: { pluginCalls: [{ pluginSlug: 'github' }, { pluginSlug: 'github' }, {}] },
      },
      { id: 'c', role: 'USER', content: 'do that in my repo' },
    ]);

    expect(turn).toEqual({
      id: 'c',
      text: 'do that in my repo',
      previousText: 'answer',
      previousPlatforms: ['github'],
    });
    expect(latestTurnTexts([])).toEqual({
      id: undefined,
      text: '',
      previousText: '',
      previousPlatforms: [],
    });
  });
});
