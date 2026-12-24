import { describe, expect, it } from 'vitest';

import { VisibleProgressStageStatus } from '@/enums';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { StreamEventType } from '@/enums/stream-event-type.enum';
import type { VisibleProgressStage } from '@/types/chat.types';
import type { NarrationEntry } from '@/types/narration.types';
import { hasFileTurnStage, withoutPlannerLine } from '@/utilities/narration.utility';

function stage(id: string): VisibleProgressStage {
  return {
    id,
    type: StreamEventType.RESPONSE_STREAMING,
    label: 'Reading your file',
    status: VisibleProgressStageStatus.ACTIVE,
    timestamp: 1,
  };
}

function entry(id: string, kind: NarrationKind): NarrationEntry {
  return { id, kind, at: '2026-12-23T10:00:00.000Z', text: 'I can answer directly' };
}

describe('hasFileTurnStage', () => {
  it('is true once a file step is on the progress panel', () => {
    expect(hasFileTurnStage([stage('router'), stage('file-turn:read')])).toBe(true);
    expect(hasFileTurnStage([stage('file-turn:make')])).toBe(true);
  });

  it('is false for any other turn', () => {
    expect(hasFileTurnStage([stage('router'), stage('response-streaming:model')])).toBe(false);
    expect(hasFileTurnStage([])).toBe(false);
    expect(hasFileTurnStage(undefined)).toBe(false);
  });
});

describe('withoutPlannerLine', () => {
  it('drops the research planner line and keeps every other line', () => {
    const entries = [
      entry('n1', NarrationKind.PLANNED),
      entry('n2', NarrationKind.CRAWL_STARTED),
      entry('n3', NarrationKind.BACK_TO_AI),
    ];
    expect(withoutPlannerLine(entries).map((line) => line.id)).toEqual(['n2', 'n3']);
  });
});
