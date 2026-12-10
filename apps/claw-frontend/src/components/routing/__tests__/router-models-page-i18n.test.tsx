import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RouterModelsPage from '@/app/(portal)/routing/models/page';
import {
  CostClass,
  CostConfidence,
  PrivacyClass,
  QualityTier,
  RouterModelLifecycle,
} from '@/enums/router-models.enum';
import { useRouterModelsPage } from '@/hooks/routing/use-router-models-page';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/routing/use-router-models-page', () => ({ useRouterModelsPage: vi.fn() }));
vi.mock('@/hooks/routing/use-router-provider-names', async () => {
  const { routerProviderName } = await import('@/utilities/code-label.utility');
  return { useRouterProviderNames: () => routerProviderName };
});
vi.mock('@/components/routing/router-model-detail-drawer', () => ({
  RouterModelDetailDrawer: () => null,
}));

const model = {
  id: 'model-1',
  provider: 'PROVIDER',
  modelKey: 'provider/model',
  displayName: 'Model',
  isLocal: true,
  isRouterOnly: true,
  lifecycle: RouterModelLifecycle.ACTIVE,
  qualityTier: QualityTier.A,
  costClass: CostClass.STANDARD,
  costConfidence: CostConfidence.ESTIMATED,
  privacySupport: PrivacyClass.CLOUD_PERMITTED,
  latencyP95Ms: 250,
};

function stub(overrides: Record<string, unknown>): void {
  vi.mocked(useRouterModelsPage).mockReturnValue({
    models: [model],
    meta: { total: 1, page: 1, totalPages: 1 },
    isLoading: false,
    isError: false,
    filters: { search: '', provider: 'ALL', lifecycle: 'ALL', isRouterOnly: 'ALL' },
    setFilter: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useRouterModelsPage>);
}

describe('model registry wording', () => {
  beforeEach(() => stub({}));

  it('translates every column header and the card label of the privacy cell', () => {
    const { container } = render(<RouterModelsPage />);

    expect(Array.from(container.querySelectorAll('th'), (th) => th.textContent)).toEqual([
      'routing.models.columnModelKey',
      'routing.models.columnProvider',
      'routing.models.columnLifecycle',
      'routing.models.columnQuality',
      'routing.models.columnCost',
      'routing.models.columnLatency',
      'routingPlayground.result.privacy',
    ]);
    expect(container.querySelector('td:last-child')).toHaveAttribute(
      'data-label',
      'routingPlayground.result.privacy',
    );
  });

  it('translates the badges, the cost confidence and the footer', () => {
    render(<RouterModelsPage />);

    expect(screen.getByText('routing.models.routerOnlyRouter')).toBeInTheDocument();
    expect(screen.getByText('routing.models.localBadge')).toBeInTheDocument();
    expect(screen.getByText(/routing\.models\.confidenceEstimated/u)).toBeInTheDocument();
    expect(screen.getByText('routing.models.totalAndPage')).toBeInTheDocument();
  });

  it('translates the failed state', () => {
    stub({ isError: true });
    render(<RouterModelsPage />);

    expect(screen.getByText('routing.models.loadFailedTitle')).toBeInTheDocument();
    expect(screen.getByText('routing.models.loadFailedDescription')).toBeInTheDocument();
  });

  it('translates the empty state', () => {
    stub({ models: [] });
    render(<RouterModelsPage />);

    expect(screen.getByText('routing.models.emptyTitle')).toBeInTheDocument();
    expect(screen.getByText('routing.models.emptyDescription')).toBeInTheDocument();
  });
});
