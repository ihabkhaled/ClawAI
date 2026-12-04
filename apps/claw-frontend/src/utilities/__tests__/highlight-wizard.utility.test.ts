import {
  HighlightCategory,
  HighlightVisibility,
  HighlightYoutubeAvailability,
  Locale,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HighlightDeclarationAnswer, HighlightPublishBlocker } from '@/enums/highlight.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import {
  buildHighlightPublicationRequest,
  publishableHighlightAspects,
} from '@/utilities/highlight-publication.utility';
import {
  buildHighlightCreateRequest,
  buildHighlightPublishSettings,
  buildHighlightSettings,
  countHighlightVisionPicks,
  createHighlightForm,
  eligibleHighlightModelGroups,
  highlightEstimateProblems,
  highlightPublishBlocker,
  isHighlightClipCountValid,
  isHighlightClipLengthValid,
  isHighlightModelCountValid,
  isHighlightOutputValid,
  suggestHighlightApproval,
} from '@/utilities/highlight-wizard.utility';

import { highlightClip, highlightConfig, highlightEstimate } from './highlight-ui.fixture';

const config = highlightConfig();
const { limits } = config;
const form = createHighlightForm(config, 'ar');
const answered = {
  ...form,
  publish: {
    ...form.publish,
    autoUpload: true,
    accountId: 'acc',
    madeForKids: HighlightDeclarationAnswer.NO,
    paidPromotion: HighlightDeclarationAnswer.YES,
    syntheticMedia: HighlightDeclarationAnswer.NO,
  },
};

describe('highlight wizard form', () => {
  it('starts private, with nothing declared and the interface language', () => {
    expect(form.publish.visibility).toBe(HighlightVisibility.PRIVATE);
    expect(form.publish.autoUpload).toBe(false);
    expect(form.publish.madeForKids).toBeNull();
    expect(form.publish.paidPromotion).toBeNull();
    expect(form.publish.syntheticMedia).toBeNull();
    expect(form.outputLanguage).toBe(Locale.AR);
    expect(form.clipMinSeconds).toBe('20');
  });

  it('caps the default clip count at the plan limit', () => {
    const small = highlightConfig({ limits: { ...limits, maxClips: 3 } });
    expect(createHighlightForm(small, 'en').clipCount).toBe('3');
  });

  it('accepts three to five picks and nothing else', () => {
    expect([2, 3, 5, 6].map((count) => isHighlightModelCountValid(count, limits))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('checks the clip count, the length range and the order of the two lengths', () => {
    expect(isHighlightClipCountValid('10', limits)).toBe(true);
    expect(isHighlightClipCountValid('11', limits)).toBe(false);
    expect(isHighlightClipCountValid('2.5', limits)).toBe(false);
    expect(isHighlightClipCountValid('', limits)).toBe(false);
    expect(isHighlightClipLengthValid('15', '180', limits)).toBe(true);
    expect(isHighlightClipLengthValid('14', '60', limits)).toBe(false);
    expect(isHighlightClipLengthValid('60', '20', limits)).toBe(false);
    expect(isHighlightClipLengthValid('20', '181', limits)).toBe(false);
  });

  it('needs at least one category', () => {
    expect(isHighlightOutputValid(form, limits)).toBe(false);
  });

  it('sends milliseconds and omits an empty note', () => {
    const settings = buildHighlightSettings({ ...form, userNote: '   ' });
    expect(settings.clipMinMs).toBe(20_000);
    expect(settings).not.toHaveProperty('userNote');
  });

  it('sends the instructions for the AI trimmed, and omits empty ones', () => {
    expect(buildHighlightSettings({ ...form, styleInstructions: '  ' })).not.toHaveProperty(
      'styleInstructions',
    );
    expect(
      buildHighlightSettings({ ...form, styleInstructions: ' Egyptian slang ' }).styleInstructions,
    ).toBe('Egyptian slang');
  });

  it('refuses instructions longer than 500 characters', () => {
    const ready = { ...form, categories: [HighlightCategory.FUNNY] };
    expect(isHighlightOutputValid({ ...ready, styleInstructions: 'a'.repeat(500) }, limits)).toBe(
      true,
    );
    expect(isHighlightOutputValid({ ...ready, styleInstructions: 'a'.repeat(501) }, limits)).toBe(
      false,
    );
  });
});

describe('highlight publishing', () => {
  const declarations = [HighlightDeclarationAnswer.NO, HighlightDeclarationAnswer.NO, null];

  it('never offers upload for a YouTube source, whatever else is filled in', () => {
    expect(
      highlightPublishBlocker({
        availability: HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE,
        accountId: 'acc',
        rightsAccepted: true,
        declarations: [HighlightDeclarationAnswer.NO],
      }),
    ).toBe(HighlightPublishBlocker.SOURCE_IS_YOUTUBE);
  });

  it('names each missing condition in turn', () => {
    const available = HighlightYoutubeAvailability.AVAILABLE;
    const base = { availability: available, accountId: 'a', rightsAccepted: true, declarations };
    expect(highlightPublishBlocker({ ...base, accountId: '' })).toBe(
      HighlightPublishBlocker.NO_ACCOUNT,
    );
    expect(highlightPublishBlocker({ ...base, rightsAccepted: false })).toBe(
      HighlightPublishBlocker.NO_RIGHTS,
    );
    expect(highlightPublishBlocker(base)).toBe(HighlightPublishBlocker.NO_DECLARATIONS);
    expect(
      highlightPublishBlocker({ ...base, declarations: [HighlightDeclarationAnswer.YES] }),
    ).toBeNull();
  });

  it('sends autoUpload false unless every condition holds', () => {
    expect(buildHighlightPublishSettings(answered, false)).toEqual({
      visibility: HighlightVisibility.PRIVATE,
      autoUpload: false,
    });
    expect(buildHighlightPublishSettings(answered, true)).toMatchObject({
      autoUpload: true,
      youtubeAccountId: 'acc',
      madeForKids: false,
      paidPromotion: true,
      syntheticMedia: false,
    });
  });

  it.each(Object.values(HighlightVisibility))(
    'sends the chosen visibility %s with an automatic upload',
    (visibility) => {
      const chosen = { ...answered, publish: { ...answered.publish, visibility } };
      expect(buildHighlightPublishSettings(chosen, true).visibility).toBe(visibility);
    },
  );

  it('asks for private when nothing is uploaded automatically', () => {
    const publicChoice = {
      ...answered,
      publish: { ...answered.publish, visibility: HighlightVisibility.PUBLIC },
    };
    expect(buildHighlightPublishSettings(publicChoice, false).visibility).toBe(
      HighlightVisibility.PRIVATE,
    );
  });

  it('adds the rights attestation only when it was ticked', () => {
    const base = {
      probeToken: 'probe',
      form,
      estimate: highlightEstimate(),
      approvedMaxMicroUsd: 3_000_000,
      rightsVersion: 'v1',
      canAutoUpload: false,
    };
    expect(buildHighlightCreateRequest({ ...base, rightsAccepted: false })).not.toHaveProperty(
      'rights',
    );
    expect(buildHighlightCreateRequest({ ...base, rightsAccepted: true })).toMatchObject({
      rights: { accepted: true, rightsVersion: 'v1' },
      policyVersion: 3,
    });
  });

  it('builds an upload request only once all three declarations are answered', () => {
    const portrait = publishableHighlightAspects([highlightClip()], null)[0] ?? null;
    expect(buildHighlightPublicationRequest(form.publish, portrait)).toBeNull();
    expect(buildHighlightPublicationRequest(answered.publish, null)).toBeNull();
    expect(buildHighlightPublicationRequest(answered.publish, portrait)).toMatchObject({
      accountId: 'acc',
      aspect: 'PORTRAIT',
      paidPromotion: true,
    });
  });
});

describe('highlight estimate', () => {
  it('suggests the default cap, raised to the high estimate and kept under the maximum', () => {
    expect(suggestHighlightApproval(highlightEstimate())).toBe(50_000_000);
    expect(suggestHighlightApproval(highlightEstimate({ highMicroUsd: 70_000_000 }))).toBe(
      70_000_000,
    );
    expect(suggestHighlightApproval(highlightEstimate({ highMicroUsd: 200_000_000 }))).toBe(
      100_000_000,
    );
  });

  it('reports refused picks and too few vision picks from the server answer', () => {
    const estimate = highlightEstimate();
    expect(highlightEstimateProblems(estimate, limits)).toEqual({
      refused: [],
      needsVision: false,
    });
    const blind = highlightEstimate({
      models: estimate.models.map((model) => ({ ...model, supportsVision: false })),
    });
    expect(highlightEstimateProblems(blind, limits).needsVision).toBe(true);
  });
});

describe('eligible models', () => {
  const groups = [
    { provider: 'local-ollama', label: 'Local', models: [] },
    {
      provider: 'GEMINI',
      label: 'Gemini',
      models: [
        {
          provider: 'GEMINI',
          model: 'chat',
          displayName: 'Chat',
          capabilities: [ModelCapabilityBadge.Vision],
        },
        {
          provider: 'GEMINI',
          model: 'veo',
          displayName: 'Video maker',
          capabilities: [ModelCapabilityBadge.VideoOutput],
        },
      ],
    },
  ];

  it('drops local runtimes and media generators', () => {
    const eligible = eligibleHighlightModelGroups(groups);
    expect(eligible.map((group) => group.provider)).toEqual(['GEMINI']);
    expect(eligible[0]?.models.map((model) => model.model)).toEqual(['chat']);
  });

  it('counts the picks that can see images', () => {
    expect(countHighlightVisionPicks(groups, [{ provider: 'GEMINI', model: 'chat' }])).toBe(1);
    expect(countHighlightVisionPicks(groups, [{ provider: 'X', model: 'chat' }])).toBe(0);
  });
});
