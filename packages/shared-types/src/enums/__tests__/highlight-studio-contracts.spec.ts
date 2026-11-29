import { EventPattern } from '../../events/event-patterns';
import { HighlightCategory } from '../highlight-category.enum';
import { HighlightErrorCode } from '../highlight-error-code.enum';
import { HighlightEventType } from '../highlight-event-type.enum';
import { HighlightJobStatus } from '../highlight-job-status.enum';
import { HighlightPublicationStatus } from '../highlight-publication-status.enum';
import { HighlightStage } from '../highlight-stage.enum';
import { PaygSurface } from '../payg-surface.enum';
import { Permission } from '../permission.enum';
import { UserNotificationKind } from '../user-notification-kind.enum';

describe('Highlight Studio shared contracts', () => {
  it('adds the two PAYG surfaces, one fixed-price and one token-priced', () => {
    expect(PaygSurface.HIGHLIGHT_STUDIO).toBe('HIGHLIGHT_STUDIO');
    expect(PaygSurface.HIGHLIGHT_MODELS).toBe('HIGHLIGHT_MODELS');
  });

  it('adds the user and admin permissions', () => {
    expect(Permission.HIGHLIGHTS_USE).toBe('HIGHLIGHTS_USE');
    expect(Permission.ADMIN_HIGHLIGHTS_MANAGE).toBe('ADMIN_HIGHLIGHTS_MANAGE');
  });

  it('adds the event patterns and notification kinds', () => {
    expect(EventPattern.HIGHLIGHT_JOB_FINISHED).toBe('highlight.job_finished');
    expect(EventPattern.HIGHLIGHT_PUBLICATION_FINISHED).toBe('highlight.publication_finished');
    expect(UserNotificationKind.HIGHLIGHTS_READY).toBe('HIGHLIGHTS_READY');
    expect(UserNotificationKind.HIGHLIGHTS_FAILED).toBe('HIGHLIGHTS_FAILED');
    expect(UserNotificationKind.YOUTUBE_REAUTH_REQUIRED).toBe('YOUTUBE_REAUTH_REQUIRED');
  });

  it('runs the stages in the contract order', () => {
    expect(Object.values(HighlightStage)).toEqual([
      'PREFLIGHT',
      'ACQUIRE',
      'SCAN',
      'TRANSCRIBE',
      'RESEARCH',
      'OBSERVE',
      'CANDIDATES',
      'JUDGE',
      'COPY',
      'RENDER',
      'FINALIZE',
    ]);
  });

  it('keeps the job and publication state machines', () => {
    expect(Object.values(HighlightJobStatus)).toHaveLength(9);
    expect(Object.values(HighlightPublicationStatus)).toContain('OUTCOME_UNKNOWN');
  });

  it('uses the wire names of the SSE frames', () => {
    expect(Object.values(HighlightEventType)).toEqual([
      'job.snapshot',
      'job.status',
      'stage.progress',
      'activity',
      'clip.updated',
      'billing.updated',
      'publication.updated',
    ]);
  });

  it('gives every error code a unique HIGHLIGHT_ value equal to its name', () => {
    for (const [name, value] of Object.entries(HighlightErrorCode)) {
      expect(value).toBe(name);
      expect(value.startsWith('HIGHLIGHT_')).toBe(true);
    }
  });

  it('keeps every category value equal to its name', () => {
    for (const [name, value] of Object.entries(HighlightCategory)) expect(value).toBe(name);
  });
});
