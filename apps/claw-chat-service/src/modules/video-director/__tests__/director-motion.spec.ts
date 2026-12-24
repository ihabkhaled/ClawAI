import { describe, expect, it } from 'vitest';

import {
  MOTION_FPS,
  MOTION_HEIGHTS,
  MOTION_ICONS,
  MOTION_MOVES,
  MOTION_SHAPES,
  MOTION_STYLES,
} from '../constants/video-director.constants';
import { StoryboardKind } from '../enums/storyboard-kind.enum';
import { motionSceneSchema, motionSpecSchema } from '../types/motion-spec.port';
import { buildWritePrompt } from '../utilities/director-prompt.utility';
import { contextOf, parseStoryboard } from '../utilities/parse-storyboard.utility';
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

  it('offers icons only when the shared storyboard form takes them', () => {
    const offered = prompt('clean').includes(MOTION_ICONS.join(', '));
    expect(offered).toBe('icon' in motionSceneSchema.shape);
  });
});
