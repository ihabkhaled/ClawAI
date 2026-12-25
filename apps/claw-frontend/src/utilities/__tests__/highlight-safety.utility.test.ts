import {
  HighlightEventType,
  HighlightJobStatus,
  HighlightStage,
  HighlightStageStatus,
} from '@claw/shared-types';
import type { HighlightStreamEvent } from '@claw/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { HIGHLIGHT_EMPTY_FORM } from '@/constants/highlight-wizard.constants';
import { HighlightOauthCallbackState } from '@/enums/highlight.enum';
import { countUtf8Bytes, validateHighlightClipCopy } from '@/utilities/highlight-clip.utility';
import { loadHighlightDraft, saveHighlightDraft } from '@/utilities/highlight-draft.utility';
import {
  isGoogleAuthorizationUrl,
  highlightYoutubeWatchUrl,
  resolveHighlightMediaUrl,
  safeHighlightWebUrl,
} from '@/utilities/highlight-link.utility';
import { readHighlightOauthCallback } from '@/utilities/highlight-oauth.utility';
import {
  applyHighlightEventToJob,
  isFreshHighlightEvent,
  parseHighlightStreamEvent,
} from '@/utilities/highlight-stream.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

import { cpuMs } from './cpu-time.fixtures';
import { highlightJob } from './highlight-ui.fixture';

function frame(seq: number, type: HighlightEventType, data: unknown): HighlightStreamEvent {
  return {
    id: `job-1:${String(seq)}`,
    seq,
    jobId: 'job-1',
    type,
    at: '2026-11-29T00:00:00.000Z',
    data,
  } as HighlightStreamEvent;
}

describe('highlight stream frames', () => {
  it('drops broken frames, unknown types and frames of another job', () => {
    const good = JSON.stringify(frame(1, HighlightEventType.BILLING_UPDATED, {}));
    expect(parseHighlightStreamEvent(good, 'job-1')).not.toBeNull();
    expect(parseHighlightStreamEvent(good, 'job-2')).toBeNull();
    expect(parseHighlightStreamEvent('{', 'job-1')).toBeNull();
    expect(parseHighlightStreamEvent('null', 'job-1')).toBeNull();
    expect(
      parseHighlightStreamEvent(good.replace('billing.updated', 'job.hacked'), 'job-1'),
    ).toBeNull();
  });

  it('ignores a frame that is not newer, but always takes a snapshot', () => {
    expect(isFreshHighlightEvent(frame(4, HighlightEventType.JOB_STATUS, {}), 4)).toBe(false);
    expect(isFreshHighlightEvent(frame(5, HighlightEventType.JOB_STATUS, {}), 4)).toBe(true);
    expect(isFreshHighlightEvent(frame(1, HighlightEventType.JOB_SNAPSHOT, {}), 4)).toBe(true);
  });

  it('updates one stage and never moves progress backwards', () => {
    const next = applyHighlightEventToJob(
      highlightJob(),
      frame(2, HighlightEventType.STAGE_PROGRESS, {
        stage: HighlightStage.SCAN,
        status: HighlightStageStatus.RUNNING,
        unitsDone: 3,
        unitsTotal: 4,
        progressPercent: 5,
        fraction: null,
      }),
    );
    expect(next?.progressPercent).toBe(20);
    expect(next?.stages).toHaveLength(1);
    expect(next?.stages[0]?.unitsDone).toBe(3);
  });

  it('applies status frames and leaves the job alone for clip frames', () => {
    const job = highlightJob();
    const status = applyHighlightEventToJob(
      job,
      frame(3, HighlightEventType.JOB_STATUS, {
        status: HighlightJobStatus.FAILED,
        progressPercent: 40,
        pauseReason: null,
        failureCode: null,
      }),
    );
    expect(status?.status).toBe(HighlightJobStatus.FAILED);
    expect(applyHighlightEventToJob(job, frame(4, HighlightEventType.CLIP_UPDATED, {}))).toBe(job);
  });
});

describe('highlight links', () => {
  it('accepts only the server media path, with no way out of it', () => {
    expect(resolveHighlightMediaUrl('/api/v1/highlights/media/abc')).toBe(
      '/api/v1/highlights/media/abc',
    );
    for (const url of [
      'https://evil.example/api/v1/highlights/media/abc',
      '//evil.example/x',
      '/api/v1/highlights/media/../../auth/me',
      'javascript:alert(1)',
    ]) {
      expect(resolveHighlightMediaUrl(url)).toBeNull();
    }
  });

  it('follows only the Google consent origin', () => {
    expect(isGoogleAuthorizationUrl('https://accounts.google.com/o/oauth2/v2/auth?x=1')).toBe(true);
    for (const url of [
      'https://accounts.google.com.evil.example/o',
      'http://accounts.google.com/o',
      'https://evil.example/?https://accounts.google.com/',
      'not a url',
    ]) {
      expect(isGoogleAuthorizationUrl(url)).toBe(false);
    }
  });

  it('links research results only over http or https', () => {
    expect(safeHighlightWebUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeHighlightWebUrl('javascript:alert(1)')).toBeNull();
    expect(safeHighlightWebUrl('data:text/html,x')).toBeNull();
    expect(safeHighlightWebUrl(null)).toBeNull();
  });

  it('builds a watch link only from a well-formed video id', () => {
    expect(highlightYoutubeWatchUrl('abc_DEF-123')).toContain('watch?v=abc_DEF-123');
    expect(highlightYoutubeWatchUrl('a"><script>')).toBeNull();
    expect(highlightYoutubeWatchUrl(null)).toBeNull();
  });

  it('reads the OAuth redirect without accepting half of it', () => {
    const read = (query: string) => readHighlightOauthCallback(new URLSearchParams(query));
    expect(read('code=c&state=s').request).toEqual({ code: 'c', state: 's' });
    expect(read('error=access_denied').state).toBe(HighlightOauthCallbackState.DENIED);
    expect(read('error=other&code=c&state=s').request).toBeNull();
    expect(read('code=c').state).toBe(HighlightOauthCallbackState.INVALID);
  });
});

describe('highlight clip text limits', () => {
  const good = { title: 'ok', description: '', tags: '' };

  it('counts the description in UTF-8 bytes', () => {
    expect(countUtf8Bytes('ب')).toBe(2);
    expect(validateHighlightClipCopy({ ...good, description: 'ب'.repeat(2500) }).description).toBe(
      null,
    );
    expect(validateHighlightClipCopy({ ...good, description: 'ب'.repeat(2501) }).description).toBe(
      'highlights.clips.descriptionTooLong',
    );
  });

  it('counts the title in code points and refuses angle brackets', () => {
    expect(validateHighlightClipCopy({ ...good, title: '🎬'.repeat(100) }).title).toBeNull();
    expect(validateHighlightClipCopy({ ...good, title: '🎬'.repeat(101) }).title).toBe(
      'highlights.clips.titleTooLong',
    );
    expect(validateHighlightClipCopy({ ...good, tags: '<b>' }).tags).toBe(
      'highlights.clips.noAngleBrackets',
    );
    expect(validateHighlightClipCopy({ ...good, title: '  ' }).title).toBe(
      'highlights.clips.titleRequired',
    );
  });
});

describe('highlight draft', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('is kept per user', () => {
    saveHighlightDraft('u1', { ...HIGHLIGHT_EMPTY_FORM, url: 'https://a.example' });
    expect(loadHighlightDraft('u1', HIGHLIGHT_EMPTY_FORM).url).toBe('https://a.example');
    expect(loadHighlightDraft('u2', HIGHLIGHT_EMPTY_FORM).url).toBe('');
  });

  it('drops fields of the wrong shape and survives broken storage text', () => {
    window.sessionStorage.setItem(
      'claw.highlights.draft.u1',
      JSON.stringify({ url: 7, models: 'nope', clipCount: '4', publish: null }),
    );
    const loaded = loadHighlightDraft('u1', HIGHLIGHT_EMPTY_FORM);
    expect(loaded.url).toBe('');
    expect(loaded.models).toEqual([]);
    expect(loaded.clipCount).toBe('4');
    expect(loaded.publish).toEqual(HIGHLIGHT_EMPTY_FORM.publish);
    window.sessionStorage.setItem('claw.highlights.draft.u1', '{');
    expect(loadHighlightDraft('u1', HIGHLIGHT_EMPTY_FORM)).toBe(HIGHLIGHT_EMPTY_FORM);
  });
});

describe('hostile input stays fast', () => {
  const pumps = [
    '<a'.repeat(500_000),
    '['.repeat(1_000_000),
    `https://${'a'.repeat(1_000_000)}`,
    `javascript:${'/'.repeat(1_000_000)}`,
    `/api/v1/highlights/media/${'.'.repeat(1_000_000)}`,
    `a@${'a.'.repeat(500_000)}`,
    '🎬ب'.repeat(300_000),
    `{"a":"${'\\'.repeat(1_000_000)}`,
  ];

  it('reads a megabyte of each pump through every parser in under two seconds', () => {
    const started = cpuMs();
    for (const pump of pumps) {
      parseHighlightStreamEvent(pump, 'job-1');
      resolveHighlightMediaUrl(pump);
      safeHighlightWebUrl(pump);
      isGoogleAuthorizationUrl(pump);
      highlightYoutubeWatchUrl(pump);
      validateHighlightClipCopy({ title: pump, description: pump, tags: pump });
      readHighlightOauthCallback(new URLSearchParams([['code', pump]]));
    }
    expect(cpuMs() - started).toBeLessThan(2000);
  });

  it('resolves the direction of a very long model text quickly', () => {
    const started = cpuMs();
    for (const pump of pumps) {
      resolveTextDirection(pump.slice(0, 200_000));
    }
    expect(cpuMs() - started).toBeLessThan(2000);
  });
});
