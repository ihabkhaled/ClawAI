import { HighlightRenditionAspect, HighlightTiktokPrivacy } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_TIKTOK_EMPTY_FORM } from '@/constants/highlight-tiktok.constants';
import {
  HighlightPublishTiming,
  HighlightScheduleProblem,
  HighlightTiktokBlocker,
} from '@/enums/highlight.enum';
import { tiktokCreator } from '@/utilities/__tests__/highlight-tiktok.fixture';
import { highlightClip } from '@/utilities/__tests__/highlight-ui.fixture';
import { toHighlightLocalInput } from '@/utilities/highlight-schedule.utility';
import {
  buildHighlightTiktokSchedulePlan,
  defaultHighlightTiktokStart,
} from '@/utilities/highlight-tiktok-schedule.utility';
import {
  buildHighlightTiktokRequest,
  highlightTiktokBlocker,
  highlightTiktokFailReasonKey,
  highlightTiktokPrivacyChoices,
  isTiktokAuthorizationUrl,
} from '@/utilities/highlight-tiktok.utility';

const NOW = new Date(2026, 11, 22, 10, 0, 0).getTime();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LIMITS = {
  maxGapMinutes: 60,
  maxHoldHours: 72,
  dailyPostLimit: 15,
  usedToday: 0,
  latestPendingAt: null,
};
const CLIPS = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
];
const noDisclosure = HIGHLIGHT_TIKTOK_EMPTY_FORM.disclosure;

function plan(
  start: number,
  gap: string,
  limits: Parameters<typeof buildHighlightTiktokSchedulePlan>[2] = LIMITS,
): ReturnType<typeof buildHighlightTiktokSchedulePlan> {
  return buildHighlightTiktokSchedulePlan(
    {
      timing: HighlightPublishTiming.SCHEDULE,
      start: toHighlightLocalInput(start),
      gap,
      edits: {},
      now: NOW,
    },
    CLIPS,
    limits,
    NOW,
  );
}

describe('TikTok schedule', () => {
  it('spaces the clips and sends them', () => {
    const result = plan(NOW + 30 * MINUTE, '20');
    expect(result.problem).toBeNull();
    expect(result.slots.map((slot) => slot.at)).toEqual([NOW + 30 * MINUTE, NOW + 50 * MINUTE]);
    expect(result.request).not.toBeNull();
  });

  it('refuses a first video later than the hold, and a gap above the server maximum', () => {
    expect(plan(NOW + 90 * MINUTE, '20').problem).toBe(HighlightScheduleProblem.FIRST_TOO_LATE);
    expect(plan(NOW + 30 * MINUTE, '90').problem).toBe(HighlightScheduleProblem.GAP_TOO_LARGE);
  });

  it('marks the videos the daily limit moves to the next day', () => {
    const result = plan(NOW + 30 * MINUTE, '20', { ...LIMITS, usedToday: 14 });
    expect(result.slots.map((slot) => slot.rolledAt)).toEqual([null, NOW + 50 * MINUTE + DAY]);
  });

  it('suggests a start one gap after the last waiting post', () => {
    const pending = new Date(NOW + 100 * MINUTE).toISOString();
    expect(defaultHighlightTiktokStart(pending, 30, 60, NOW)).toBe(
      toHighlightLocalInput(NOW + 130 * MINUTE),
    );
  });
});

describe('TikTok rules of the form', () => {
  it('offers only what TikTok returned, with no default, and blocks the forbidden pairs', () => {
    expect(highlightTiktokPrivacyChoices(null, noDisclosure)).toEqual([]);
    const unaudited = highlightTiktokPrivacyChoices(
      tiktokCreator({ onlyPrivateAllowed: true }),
      noDisclosure,
    );
    expect(unaudited.filter((choice) => !choice.isDisabled).map((choice) => choice.value)).toEqual([
      HighlightTiktokPrivacy.SELF_ONLY,
    ]);
    const branded = highlightTiktokPrivacyChoices(tiktokCreator(), {
      isOn: true,
      yourBrand: false,
      brandedContent: true,
    });
    expect(
      branded.find((choice) => choice.value === HighlightTiktokPrivacy.SELF_ONLY)?.isDisabled,
    ).toBe(true);
  });

  it('names the first missing answer', () => {
    const complete = {
      accountId: 'acc',
      clipCount: 1,
      privacy: HighlightTiktokPrivacy.SELF_ONLY,
      disclosure: noDisclosure,
      rightsAccepted: true,
      consentAccepted: true,
    };
    expect(highlightTiktokBlocker(complete)).toBeNull();
    expect(highlightTiktokBlocker({ ...complete, privacy: null })).toBe(
      HighlightTiktokBlocker.NEEDS_PRIVACY,
    );
    expect(highlightTiktokBlocker({ ...complete, consentAccepted: false })).toBe(
      HighlightTiktokBlocker.NEEDS_CONSENT,
    );
    expect(
      highlightTiktokBlocker({
        ...complete,
        disclosure: { isOn: true, yourBrand: false, brandedContent: false },
      }),
    ).toBe(HighlightTiktokBlocker.NEEDS_DISCLOSURE);
  });

  it('never sends a switch the creator has off, a clip too long, or a request without privacy', () => {
    const input = {
      accountId: 'acc',
      aspect: HighlightRenditionAspect.PORTRAIT,
      rows: [
        { clip: highlightClip(), title: 'Typed', isTooLong: false },
        { clip: highlightClip({ id: 'clip-2' }), title: 'Long', isTooLong: true },
      ],
      schedule: { startAt: '2026-12-22T10:30:00.000Z', gapMinutes: 30, times: [] },
      form: {
        privacy: HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE,
        interactions: { allowComment: true, allowDuet: true, allowStitch: false },
        disclosure: { isOn: false, yourBrand: true, brandedContent: true },
      },
      creator: tiktokCreator(),
    };
    const request = buildHighlightTiktokRequest(input);
    expect(request).toMatchObject({
      clips: [{ clipId: 'clip-1', title: 'Typed' }],
      allowComment: true,
      allowDuet: false,
      commercialDisclosure: false,
      yourBrand: false,
      brandedContent: false,
      consentAccepted: true,
    });
    expect(
      buildHighlightTiktokRequest({ ...input, form: { ...input.form, privacy: null } }),
    ).toBeNull();
  });

  it('follows only TikTok sign-in addresses', () => {
    expect(isTiktokAuthorizationUrl('https://www.tiktok.com/v2/auth/authorize/?x=1')).toBe(true);
    expect(isTiktokAuthorizationUrl('https://www.tiktok.com.evil.example/')).toBe(false);
    expect(isTiktokAuthorizationUrl('not a url')).toBe(false);
  });

  it('gives the audit refusal and the other known TikTok reasons a sentence, and no other word', () => {
    expect(highlightTiktokFailReasonKey('unaudited_client_can_only_post_to_private_accounts')).toBe(
      'highlights.tiktok.failReasons.unaudited',
    );
    expect(highlightTiktokFailReasonKey('url_ownership_unverified')).toBe(
      'highlights.tiktok.failReasons.domainNotVerified',
    );
    expect(highlightTiktokFailReasonKey('duration_check_failed')).toBe(
      'highlights.tiktok.failReasons.videoRejected',
    );
    expect(highlightTiktokFailReasonKey('something_new')).toBeNull();
    expect(highlightTiktokFailReasonKey(null)).toBeNull();
  });
});
