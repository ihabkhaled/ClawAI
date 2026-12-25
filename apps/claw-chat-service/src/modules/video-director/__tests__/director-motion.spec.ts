import { describe, expect, it } from 'vitest';

import {
  MOTION_FPS,
  MOTION_HEIGHTS,
  MOTION_MOVES,
  MOTION_SHAPES,
  MOTION_STYLES,
} from '../constants/video-director.constants';
import { StoryboardKind } from '../enums/storyboard-kind.enum';
import { motionSpecSchema } from '../types/motion-spec.port';
import { buildWritePrompt } from '../utilities/director-prompt.utility';
import { contextOf, parseStoryboard } from '../utilities/parse-storyboard.utility';
import { betterStoryboard } from '../utilities/storyboard-gaps.utility';
import { writeStoryboard } from '../utilities/write-storyboard.utility';
import type { Storyboard } from '../types/video-director.types';
import { FILMED_REQUEST, LIMITS, reply } from './support/director-fixtures';

const request = {
  ...FILMED_REQUEST,
  kind: StoryboardKind.MOTION,
  motion: { height: 720 as const, fps: 30 as const, style: 'clean' },
  captions: true,
};
const context = contextOf(request, LIMITS);

const spec = (scenes: Record<string, unknown>[]) => ({
  version: 1,
  shape: '16:9',
  height: 720,
  fps: 30,
  style: 'clean',
  language: 'en',
  scenes,
  captions: true,
});

const title = { id: 's1', seconds: 4, kind: 'title', heading: 'Coffee', move: 'fade' };

describe('reading a motion storyboard', () => {
  it('accepts a good one', () => {
    const outcome = parseStoryboard(
      StoryboardKind.MOTION,
      reply(spec([title, { id: 's2', seconds: 4, kind: 'end', heading: 'Thanks', move: 'none' }])),
      context,
    );
    expect(outcome.ok).toBe(true);
  });

  it('refuses a picture that is not one of the given files, and a link in the text', () => {
    const picture = { id: 's2', seconds: 4, kind: 'picture', assetId: 'not-mine', move: 'zoom' };
    expect(parseStoryboard(StoryboardKind.MOTION, reply(spec([title, picture])), context).ok).toBe(
      false,
    );
    const link = { ...title, body: 'see https://evil.example' };
    expect(parseStoryboard(StoryboardKind.MOTION, reply(spec([link])), context).ok).toBe(false);
  });

  it('refuses too many scenes and too many seconds', () => {
    const many = Array.from({ length: LIMITS.maxScenes + 1 }, (_, index) => ({
      ...title,
      id: `s${index + 1}`,
      seconds: 3,
    }));
    expect(parseStoryboard(StoryboardKind.MOTION, reply(spec(many)), context).ok).toBe(false);
    const long = [title, { ...title, id: 's2', seconds: 59 }];
    expect(parseStoryboard(StoryboardKind.MOTION, reply(spec(long)), context).ok).toBe(false);
  });

  it('keeps the lists in the prompt inside what the shared MotionSpec accepts', () => {
    for (const style of MOTION_STYLES) {
      expect(motionSpecSchema.safeParse({ ...spec([title]), style }).success).toBe(true);
    }
    for (const move of MOTION_MOVES) {
      expect(motionSpecSchema.safeParse(spec([{ ...title, move }])).success).toBe(true);
    }
    for (const shape of MOTION_SHAPES) {
      expect(motionSpecSchema.safeParse({ ...spec([title]), shape }).success).toBe(true);
    }
    for (const height of MOTION_HEIGHTS) {
      expect(motionSpecSchema.safeParse({ ...spec([title]), height }).success).toBe(true);
    }
    for (const fps of MOTION_FPS) {
      expect(motionSpecSchema.safeParse({ ...spec([title]), fps }).success).toBe(true);
    }
  });

  it('offers picture kinds only when a picture was given, and never a chart', () => {
    const none = buildWritePrompt({ ...request, assets: [] }, LIMITS).system;
    expect(none).not.toContain('picture-text:');
    expect(none).not.toContain('chart');
    expect(buildWritePrompt(request, LIMITS).system).toContain('picture-text:');
  });
});

describe('the drawn-video prompt', () => {
  const prompt = (style: string) =>
    buildWritePrompt({ ...request, motion: { ...request.motion, style } }, LIMITS).system;

  it('asks to show the subject, and to vary the movement', () => {
    expect(prompt('clean')).toContain('name the concrete thing in each heading');
    expect(prompt('clean')).toContain('differs from the one before');
  });

  it('lets the writer pick the look only when none was asked', () => {
    expect(prompt('clean')).toContain('Change "style" to the look that fits');
    expect(prompt('neon')).not.toContain('Change "style"');
  });

  it('asks for one emoji per scene, never the same for two subjects', () => {
    expect(prompt('clean')).toContain('ONE emoji');
    expect(prompt('clean')).toContain('Scenes about different things use different emoji');
  });

  it('asks for a spoken line on every scene only when a voice was asked', () => {
    expect(prompt('clean')).toContain('every scene has "say"');
    expect(buildWritePrompt({ ...request, voice: false }, LIMITS).system).toContain(
      '"say" must be left out',
    );
  });
});

const SUBJECTS = [
  {
    language: 'en',
    ask: 'how bread is baked',
    scenes: ['Mixing flour', 'Kneading', 'Oven'],
    icons: ['🌾', '👐', '🔥'],
  },
  {
    language: 'en',
    ask: 'how a bee makes honey',
    scenes: ['Flowers', 'Hive', 'Jar'],
    icons: ['🌼', '🐝', '🍯'],
  },
  {
    language: 'en',
    ask: 'how paper is recycled',
    scenes: ['Old paper', 'Pulp', 'New sheets'],
    icons: ['🗞️', '🌀', '📄'],
  },
  {
    language: 'de',
    ask: 'wie Glas entsteht',
    scenes: ['Sand', 'Schmelzen', 'Flasche'],
    icons: ['🏖️', '🔥', '🍾'],
  },
  {
    language: 'ar',
    ask: 'كيف تنمو الشجرة',
    scenes: ['البذرة', 'الجذور', 'الأغصان'],
    icons: ['🌰', '🪴', '🌳'],
  },
] as const;

describe.each(SUBJECTS)('a drawn video asked with a voice: $ask', (subject) => {
  const voiced = { ...request, language: subject.language, request: subject.ask };
  const scenes = (say: boolean, icons: readonly string[] = subject.icons) =>
    subject.scenes.map((heading, index) => ({
      id: `s${index + 1}`,
      seconds: 4,
      kind: 'text',
      heading,
      body: heading,
      move: 'fade',
      icon: icons[index],
      ...(say ? { say: heading } : {}),
    }));
  const board = (say: boolean, icons?: readonly string[]) =>
    reply({ ...spec(scenes(say, icons)), language: subject.language });
  const replies = (...texts: string[]) => {
    const calls: string[] = [];
    const complete = (call: { user: string }) => {
      calls.push(call.user);
      return Promise.resolve(texts[calls.length - 1] ?? 'nothing more');
    };
    return { calls, complete };
  };
  const spoken = (result: Awaited<ReturnType<typeof writeStoryboard>>): number =>
    result.ok && 'scenes' in result.storyboard
      ? result.storyboard.scenes.filter((scene) => scene.say !== undefined).length
      : -1;

  it('rejects a storyboard without spoken lines once, with the reason', async () => {
    const { calls, complete } = replies(board(false), board(true));
    const result = await writeStoryboard(voiced, LIMITS, complete);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('no spoken line');
    expect(spoken(result)).toBe(subject.scenes.length);
  });

  it('still delivers the storyboard when the second answer has no voice either, or is broken', async () => {
    for (const second of [board(false), 'not json']) {
      const { calls, complete } = replies(board(false), second);
      const result = await writeStoryboard(voiced, LIMITS, complete);
      expect(calls).toHaveLength(2);
      expect(spoken(result)).toBe(0);
    }
  });

  it('drops a repeated picture without paying for a second call', async () => {
    const same = subject.icons.map(() => subject.icons[0]);
    const { calls, complete } = replies(board(true, same), board(true));
    const result = await writeStoryboard(voiced, LIMITS, complete);
    expect(calls).toHaveLength(1);
    const kept =
      result.ok && 'scenes' in result.storyboard
        ? result.storyboard.scenes.map((scene) => scene.icon)
        : [];
    expect(kept.filter((icon) => icon !== undefined)).toEqual([subject.icons[0]]);
  });

  it('does not pay for a second call because a picture is missing', async () => {
    const { calls, complete } = replies(board(true, []), board(true));
    expect((await writeStoryboard(voiced, LIMITS, complete)).ok).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('keeps the first answer when the repaired one is no better', async () => {
    const { complete } = replies(board(false), board(false, []));
    const result = await writeStoryboard(voiced, LIMITS, complete);
    expect(result.ok && result.repaired).toBe(false);
    expect(
      result.ok && 'scenes' in result.storyboard ? result.storyboard.scenes[0]?.icon : undefined,
    ).toBe(subject.icons[0]);
  });

  it('takes a good first answer with one call', async () => {
    const { calls, complete } = replies(board(true));
    expect((await writeStoryboard(voiced, LIMITS, complete)).ok).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe('betterStoryboard', () => {
  const board = (say: boolean, icons: readonly string[]) =>
    ({
      scenes: [0, 1].map((index) => ({
        id: `s${index}`,
        ...(say ? { say: 'words' } : {}),
        ...(icons[index] === undefined ? {} : { icon: icons[index] }),
      })),
    }) as unknown as Storyboard;

  it('puts spoken lines first, then pictures, and takes the newer one on a tie', () => {
    const spoken = board(true, []);
    const drawn = board(false, ['🌾', '🔥']);
    expect(betterStoryboard(spoken, drawn)).toBe(spoken);
    expect(betterStoryboard(drawn, spoken)).toBe(spoken);
    const one = board(false, ['🌾']);
    expect(betterStoryboard(one, drawn)).toBe(drawn);
    expect(betterStoryboard(drawn, one)).toBe(drawn);
    const newer = board(true, []);
    expect(betterStoryboard(spoken, newer)).toBe(newer);
  });
});
