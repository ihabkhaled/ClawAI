import {
  HighlightAspect,
  HighlightCategory,
  HighlightSourceKind,
  HighlightVisibility,
  Locale,
} from '@claw/shared-types';
import type { HighlightRetryDraftResponse } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HighlightDeclarationAnswer, HighlightWizardStep } from '@/enums/highlight.enum';
import type { HighlightRetryStepInput } from '@/types/highlight.types';
import {
  highlightFormFromRetryDraft,
  highlightRetryStep,
  withConnectedHighlightAccount,
} from '@/utilities/highlight-retry.utility';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

import { highlightConfig } from './highlight-ui.fixture';

const config = highlightConfig();
const defaults = createHighlightForm(config, 'en');

const draft: HighlightRetryDraftResponse = {
  sourceKind: HighlightSourceKind.LINK,
  link: 'https://vimeo.com/1',
  upload: null,
  settings: {
    outputLanguage: Locale.AR,
    aspect: HighlightAspect.BOTH,
    clipCount: 7,
    clipMinMs: 25_000,
    clipMaxMs: 90_000,
    categories: [HighlightCategory.FUNNY],
    userNote: null,
  },
  models: ['a', 'b', 'c'].map((model) => ({ provider: 'GEMINI', model })),
  publish: null,
};

describe('highlightFormFromRetryDraft', () => {
  it('restores every choice and reads absent texts as empty', () => {
    expect(highlightFormFromRetryDraft(draft, defaults)).toEqual({
      url: 'https://vimeo.com/1',
      models: draft.models,
      clipCount: '7',
      clipMinSeconds: '25',
      clipMaxSeconds: '90',
      categories: [HighlightCategory.FUNNY],
      aspect: HighlightAspect.BOTH,
      outputLanguage: Locale.AR,
      userNote: '',
      styleInstructions: '',
      publish: defaults.publish,
    });
  });

  it('restores the publishing choices, never inventing a declaration', () => {
    const form = highlightFormFromRetryDraft(
      {
        ...draft,
        publish: {
          visibility: HighlightVisibility.PUBLIC,
          autoUpload: true,
          youtubeAccountId: 'acc',
          madeForKids: true,
          paidPromotion: false,
          syntheticMedia: null,
        },
      },
      defaults,
    );
    expect(form.publish).toEqual({
      autoUpload: true,
      visibility: HighlightVisibility.PUBLIC,
      accountId: 'acc',
      madeForKids: HighlightDeclarationAnswer.YES,
      paidPromotion: HighlightDeclarationAnswer.NO,
      syntheticMedia: null,
      notifySubscribers: false,
    });
  });
});

describe('highlightRetryStep', () => {
  const form = highlightFormFromRetryDraft(draft, defaults);
  const models = (
    overrides: Partial<HighlightRetryStepInput['models']> = {},
  ): HighlightRetryStepInput['models'] =>
    ({
      isError: false,
      groups: [{ provider: 'GEMINI', label: 'G', models: [] }],
      selected: [],
      ...overrides,
    }) as unknown as HighlightRetryStepInput['models'];

  it('stops at the price when nothing needs the user', () => {
    expect(highlightRetryStep({ form, limits: config.limits, models: models() })).toBe(
      HighlightWizardStep.PUBLISH,
    );
  });

  it('stops at the judges when one is gone or the list could not be read', () => {
    const gone = models({
      selected: [{ isUnavailable: true }] as HighlightRetryStepInput['models']['selected'],
    });
    for (const judged of [gone, models({ isError: true }), models({ groups: [] })]) {
      expect(highlightRetryStep({ form, limits: config.limits, models: judged })).toBe(
        HighlightWizardStep.MODELS,
      );
    }
  });

  it('stops at the clips step when the plan no longer allows the settings', () => {
    const limits = { ...config.limits, maxClips: 3 };
    expect(highlightRetryStep({ form, limits, models: models() })).toBe(HighlightWizardStep.OUTPUT);
  });
});

describe('withConnectedHighlightAccount', () => {
  const form = { ...defaults, publish: { ...defaults.publish, accountId: 'old' } };

  it('clears a channel that is no longer connected', () => {
    expect(withConnectedHighlightAccount(form, [{ id: 'new' }]).publish.accountId).toBe('');
  });

  it('keeps it while the channels are unknown, and when it is still connected', () => {
    expect(withConnectedHighlightAccount(form, null)).toBe(form);
    expect(withConnectedHighlightAccount(form, [{ id: 'old' }])).toBe(form);
  });
});
