import { type Mock, vi } from 'vitest';

import { ContentSafetyVerdictKind } from '../../enums/content-safety.enums';
import { MEDIA_SETTING_KEYS } from '../../../tunable-settings/constants/media-setting-keys.constants';
import type { MediaSettingsService } from '../../../tunable-settings/services/media-settings.service';
import type {
  ContentJudgeAnswer,
  ContentJudgeInput,
  ContentJudgePort,
  ContentSafetyPort,
} from '../../types/content-safety.types';

/** A content gate that allows everything, with the calls kept so a spec can look at them. */
export type ContentSafetyStub = ContentSafetyPort & { assertAllowed: Mock; check: Mock };

/** The content gate of a hand-built picture service: allows every request unless told otherwise. */
export const contentSafetyStub = (): ContentSafetyStub => ({
  assertAllowed: vi.fn().mockResolvedValue(undefined),
  check: vi.fn().mockResolvedValue({ kind: ContentSafetyVerdictKind.ALLOWED }),
});

/** The registry defaults of the content check. */
const SAFETY_DEFAULTS: Readonly<Record<string, number | boolean | string>> = {
  [MEDIA_SETTING_KEYS.safetyTimeoutSeconds]: 20,
  [MEDIA_SETTING_KEYS.safetyModel]: 'decision-model-1',
  [MEDIA_SETTING_KEYS.safetyRefuseAtPercent]: 50,
  [MEDIA_SETTING_KEYS.safetyConnectorTimeoutSeconds]: 10,
  [MEDIA_SETTING_KEYS.safetyStartCheckSeconds]: 20,
  [MEDIA_SETTING_KEYS.safetyStartDeadlineSeconds]: 27,
  [MEDIA_SETTING_KEYS.safetyCacheMaxEntries]: 2_000,
  [MEDIA_SETTING_KEYS.safetyCacheTtlMinutes]: 60,
};

/** A settings reader with the content check at its defaults; any key can be overridden. */
export const safetySettingsStub = (
  overrides: Readonly<Record<string, number | boolean | string>> = {},
): MediaSettingsService => {
  const values = { ...SAFETY_DEFAULTS, ...overrides };
  const read = (key: string): number | boolean | string => {
    const value = Object.entries(values).find(([name]) => name === key)?.[1];
    if (value === undefined) throw new Error(`safetySettingsStub: no value for ${key}`);
    return value;
  };
  return {
    readMediaNumber: vi.fn(read),
    readMediaFlag: vi.fn(read),
    readMediaText: vi.fn(read),
  } as unknown as MediaSettingsService;
};

/** A judge that answers with whatever the spec hands it, and remembers what it was asked. */
export type FakeJudge = ContentJudgePort & {
  judge: Mock<(input: ContentJudgeInput) => Promise<ContentJudgeAnswer>>;
};

export type AnsweredJudge = Extract<ContentJudgeAnswer, { answered: true }>;

export const NEUTRAL_ANSWER: AnsweredJudge = {
  answered: true,
  minor: 0,
  realPersonSexual: 0,
  costMicroUsd: 120,
};

export const fakeJudge = (answer: ContentJudgeAnswer = NEUTRAL_ANSWER): FakeJudge => ({
  judge: vi
    .fn<(input: ContentJudgeInput) => Promise<ContentJudgeAnswer>>()
    .mockResolvedValue(answer),
});
