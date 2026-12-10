import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RouterModelsPage from '@/app/(portal)/routing/models/page';
import { Permission } from '@/enums';
import {
  CostClass,
  CostConfidence,
  PrivacyClass,
  QualityTier,
  RouterModelLifecycle,
} from '@/enums/router-models.enum';
import { useRouterModelsPage } from '@/hooks/routing/use-router-models-page';
import { providerDefinitionRepository } from '@/repositories/connectors/provider-definition.repository';

const permissions = vi.hoisted(() => ({ held: new Set<string>() }));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/hooks/routing/use-router-models-page', () => ({ useRouterModelsPage: vi.fn() }));
vi.mock('@/components/routing/router-model-detail-drawer', () => ({
  RouterModelDetailDrawer: () => null,
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ can: (permission: string) => permissions.held.has(permission) }),
}));
vi.mock('@/repositories/connectors/provider-definition.repository', () => ({
  providerDefinitionRepository: { list: vi.fn() },
}));

const row = (id: string, provider: string): Record<string, unknown> => ({
  id,
  provider,
  modelKey: `${id}/model`,
  displayName: id,
  isLocal: false,
  isRouterOnly: false,
  lifecycle: RouterModelLifecycle.ACTIVE,
  qualityTier: QualityTier.B,
  costClass: CostClass.STANDARD,
  costConfidence: CostConfidence.ESTIMATED,
  privacySupport: PrivacyClass.CLOUD_PERMITTED,
  latencyP95Ms: null,
});

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterModelsPage />
    </QueryClientProvider>,
  );
}

describe('model registry provider names', () => {
  beforeEach(() => {
    vi.mocked(providerDefinitionRepository.list).mockReset();
    permissions.held = new Set();
    vi.mocked(useRouterModelsPage).mockReturnValue({
      models: [row('horde', 'AI_HORDE'), row('nim', 'NVIDIA_NIM'), row('claude', 'ANTHROPIC')],
      meta: null,
      isLoading: false,
      isError: false,
      filters: { search: '', provider: 'ALL', lifecycle: 'ALL', isRouterOnly: 'ALL' },
      setFilter: vi.fn(),
    } as unknown as ReturnType<typeof useRouterModelsPage>);
  });

  it('names a data-defined provider the way its definition does', async () => {
    permissions.held = new Set([Permission.ADMIN_CONNECTORS_MANAGE]);
    vi.mocked(providerDefinitionRepository.list).mockResolvedValue({
      data: [
        { key: 'AI_HORDE', displayName: 'AI Horde' },
        { key: 'NVIDIA_NIM', displayName: 'NVIDIA NIM' },
      ],
    } as unknown as Awaited<ReturnType<typeof providerDefinitionRepository.list>>);
    renderPage();

    expect(await screen.findByText('AI Horde')).toBeInTheDocument();
    expect(screen.getByText('NVIDIA NIM')).toBeInTheDocument();
    expect(screen.getByText('Anthropic')).toBeInTheDocument();
    expect(screen.queryByText(/AI_HORDE|NVIDIA_NIM/u)).not.toBeInTheDocument();
  });

  it('never prints the stored code, and asks nothing, without the connectors permission', () => {
    renderPage();

    expect(screen.getByText('AI HORDE')).toBeInTheDocument();
    expect(screen.queryByText(/AI_HORDE|NVIDIA_NIM/u)).not.toBeInTheDocument();
    expect(providerDefinitionRepository.list).not.toHaveBeenCalled();
  });
});
