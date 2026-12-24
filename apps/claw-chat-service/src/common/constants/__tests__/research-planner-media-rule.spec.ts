import { describe, expect, it } from 'vitest';

import {
  RESEARCH_PLANNER_MEDIA_RULE,
  RESEARCH_PLANNER_SYSTEM_PROMPT,
} from '../research-gate.constants';

// 2026-12-24, live: the clip was being filmed while the shown thinking said "I cannot directly generate or render video files".
describe('research planner prompt: what the platform can make', () => {
  it('carries the rule that images, videos, voice, music and files can be made', () => {
    expect(RESEARCH_PLANNER_SYSTEM_PROMPT).toContain(RESEARCH_PLANNER_MEDIA_RULE);
    expect(RESEARCH_PLANNER_MEDIA_RULE).toContain(
      'images, videos, voice, music and downloadable files',
    );
    expect(RESEARCH_PLANNER_MEDIA_RULE).toContain('Never say or think that you cannot make');
  });
});
