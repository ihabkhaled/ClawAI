import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ConnectorsPage from '@/app/(portal)/connectors/page';
import { ConnectorProvider, ConnectorStatus } from '@/enums';

const deleteConnector = vi.fn();

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/hooks/connectors/use-skipped-providers', () => ({
  useSkippedProviders: () => ({ isVisible: false }),
}));
vi.mock('@/components/connectors/connector-form', () => ({ ConnectorForm: () => null }));
vi.mock('@/components/connectors/connector-card', () => ({
  ConnectorCard: ({ onDelete }: { onDelete: (id: string) => void }) => (
    <button type="button" onClick={() => onDelete('c1')}>
      card-delete
    </button>
  ),
}));
vi.mock('@/hooks/connectors/use-connectors-page', () => ({
  useConnectorsPage: () => ({
    connectors: [
      {
        id: 'c1',
        name: 'Main',
        provider: ConnectorProvider.OPENAI,
        status: ConnectorStatus.HEALTHY,
      },
    ],
    isLoading: false,
    isError: false,
    isFormOpen: false,
    deleteConnector,
  }),
}));

describe('deleting a connector', () => {
  it('asks first and deletes only on confirm', () => {
    render(<ConnectorsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'card-delete' }));
    expect(deleteConnector).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.delete' }));
    expect(deleteConnector).toHaveBeenCalledExactlyOnceWith('c1');
  });
});
