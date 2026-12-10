import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import RouterModelsPage from '@/app/(portal)/routing/models/page';
import { RouterModelDetailDrawer } from '@/components/routing/router-model-detail-drawer';
import { Locale } from '@/enums/locale.enum';
import {
  CostClass,
  CostConfidence,
  DomainTag,
  LatencyClass,
  ModalityKind,
  PrivacyClass,
  QualityTier,
  RouterModelLifecycle,
} from '@/enums/router-models.enum';
import { useRouterModelsPage } from '@/hooks/routing/use-router-models-page';
import { getTranslation } from '@/lib/i18n/translations';
import type { RouterModel } from '@/types/router-models.types';

const detail = vi.hoisted(() => ({ model: undefined as unknown }));

// The real Arabic dictionary: a code or an English literal left on screen is the bug.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(Locale.AR, key, params),
    locale: Locale.AR,
  }),
}));
vi.mock('@/hooks/routing/use-router-models-page', () => ({ useRouterModelsPage: vi.fn() }));
vi.mock('@/hooks/routing/use-router-provider-names', async () => {
  const { routerProviderName } = await import('@/utilities/code-label.utility');
  return { useRouterProviderNames: () => routerProviderName };
});
vi.mock('@/hooks/routing/use-router-model-detail', () => ({
  useRouterModelDetail: () => ({ data: detail.model, isLoading: false, isError: false }),
}));
vi.mock('@/hooks/routing/use-router-model-overrides', () => ({
  useRouterModelOverrides: () => ({
    data: [{ id: 'o-1', fieldName: 'qualityTier', setBy: 'user-1' }],
    isLoading: false,
  }),
}));

const model = {
  id: 'model-1',
  provider: 'BEDROCK',
  modelKey: 'provider/model',
  displayName: 'Model',
  family: null,
  isLocal: false,
  isRouterOnly: true,
  lifecycle: RouterModelLifecycle.ACTIVE,
  qualityTier: QualityTier.A,
  costClass: CostClass.STANDARD,
  costConfidence: CostConfidence.UNKNOWN,
  privacySupport: PrivacyClass.CLOUD_PERMITTED,
  modalitiesIn: [ModalityKind.TEXT, ModalityKind.IMAGE_INPUT],
  modalitiesOut: [ModalityKind.TEXT],
  domainTags: [DomainTag.GENERAL, DomainTag.CODING],
  contextWindowTokens: 65_536,
  parameterCountBillions: null,
  activeParameterCountBillions: null,
  inputCostPer1M: '2.50',
  outputCostPer1M: null,
  latencyP95Ms: 250,
  latencyClass: LatencyClass.FAST,
} as unknown as RouterModel;

const RAW_CODES = [
  'ALL',
  'ACTIVE',
  'CLOUD_PERMITTED',
  'STANDARD',
  'UNKNOWN',
  'GENERAL',
  'CODING',
  'TEXT',
  'IMAGE_INPUT',
  'FAST',
  'BEDROCK',
];

const rawCodesIn = (text: string): string[] => {
  const tokens = new Set(text.split(/[^A-Za-z_]+/u));
  return RAW_CODES.filter((code) => tokens.has(code));
};

const wordsOf = (element: Element): string =>
  Array.from(element.querySelectorAll('*'), (node) =>
    node.children.length === 0 ? (node.textContent ?? '') : '',
  ).join(' | ');

function stubPage(row: RouterModel): void {
  vi.mocked(useRouterModelsPage).mockReturnValue({
    models: [row],
    meta: { total: 1, page: 1, totalPages: 1 },
    isLoading: false,
    isError: false,
    filters: { search: '', provider: 'ALL', lifecycle: 'ALL', isRouterOnly: 'ALL' },
    setFilter: vi.fn(),
  } as unknown as ReturnType<typeof useRouterModelsPage>);
}

describe('model registry shows words, not codes', () => {
  it('translates the filters and every cell of a row', () => {
    detail.model = undefined;
    stubPage(model);

    const { container } = render(<RouterModelsPage />);

    expect(rawCodesIn(wordsOf(container))).toEqual([]);
    expect(screen.getByText('AWS Bedrock')).toBeInTheDocument();
  });

  it('shows a code it does not know as it came, never a translation key', () => {
    stubPage({
      ...model,
      provider: 'toString',
      lifecycle: 'constructor' as RouterModelLifecycle,
      privacySupport: '<img src=x onerror=1>' as PrivacyClass,
    });

    const { container } = render(<RouterModelsPage />);

    expect(screen.getByText('constructor')).toBeInTheDocument();
    expect(screen.getByText('toString')).toBeInTheDocument();
    expect(screen.getByText('<img src=x onerror=1>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).not.toContain('codeLabels.');
  });

  it('translates the whole detail drawer and keeps it on the reading end', () => {
    detail.model = model;

    const { container } = render(
      <RouterModelDetailDrawer modelId="model-1" onClose={() => undefined} />,
    );

    expect(rawCodesIn(wordsOf(container))).toEqual([]);
    const text = container.textContent ?? '';
    for (const english of [
      'Identity',
      'Economics',
      'Capabilities',
      'Admin overrides',
      'Cost class',
      'Quality tier',
      'Context window',
      'Latency p95',
      'router-only',
      'set by',
      'tokens',
    ]) {
      expect(text).not.toContain(english);
    }
    expect(screen.getByRole('button')).not.toHaveAccessibleName('Close');
    expect(container.firstElementChild).toHaveClass('end-0', 'border-s');
    expect(container.firstElementChild).not.toHaveClass('right-0', 'border-l');
  });
});
