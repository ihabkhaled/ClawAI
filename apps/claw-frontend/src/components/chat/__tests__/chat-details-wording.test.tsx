import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RoutingTransparency } from '@/components/chat/routing-transparency';
import { HfDetailsPanel } from '@/components/local-frontier/hf-details-panel';
import { HF_SORT_OPTIONS } from '@/constants/hf-search.constants';
import { RoutingMode } from '@/enums';
import { HfCategoryChoice, HfQualityTierChoice } from '@/enums/hf-search.enum';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { RoutingTransparencyProps } from '@/types';
import type { HfDetailsPanelProps } from '@/types/hf-search.types';

const t = (key: string, params?: Record<string, string | number>): string =>
  getTranslation(Locale.AR, key, params);

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(Locale.AR, key, params),
    locale: Locale.AR,
  }),
}));

const decision = {
  id: 'decision-1',
  selectedProvider: 'GEMINI',
  selectedModel: 'gemini-3',
  routingMode: RoutingMode.AUTO,
  confidence: null,
  reasonTags: [],
  privacyClass: 'CLOUD_PERMITTED',
  costClass: null,
  fallbackProvider: null,
  fallbackModel: null,
} as unknown as RoutingTransparencyProps['decision'];

const panel: HfDetailsPanelProps = {
  details: undefined,
  isLoading: false,
  selectedRepo: null,
  quantization: 'Q4_K_M',
  setQuantization: () => undefined,
  category: HfCategoryChoice.GENERAL,
  setCategory: () => undefined,
  qualityTier: HfQualityTierChoice.BALANCED,
  setQualityTier: () => undefined,
};

describe('the other English left beside these screens', () => {
  it('translates the routing details of an answer', () => {
    const { container } = render(<RoutingTransparency decision={decision} />);
    fireEvent.click(screen.getByRole('button'));

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/Privacy|Cost class|Fallback|Decision|None|N\/A|CLOUD_PERMITTED/u);
    expect(text).toContain('Google Gemini');
    expect(text).toContain(t('codeLabels.messageDetails.decisionId'));
  });

  it('translates the HuggingFace import panel', () => {
    const { container, rerender } = render(<HfDetailsPanel {...panel} />);
    expect(container).toHaveTextContent(t('codeLabels.huggingFace.pickModel'));

    rerender(
      <HfDetailsPanel
        {...panel}
        selectedRepo="org/model"
        details={
          {
            id: 'org/model',
            ggufFiles: [],
            recommendedFile: null,
          } as unknown as HfDetailsPanelProps['details']
        }
      />,
    );
    expect(container.textContent).not.toMatch(
      /View on|Quantization|Category|Quality tier|Recommended|No recommendation|GGUF files|General|Balanced/u,
    );
  });

  it('carries translation keys, not words, for the sort list', () => {
    for (const option of HF_SORT_OPTIONS) {
      expect(option.labelKey).toMatch(/^codeLabels\./u);
      expect(t(option.labelKey)).not.toBe(option.labelKey);
    }
  });
});
