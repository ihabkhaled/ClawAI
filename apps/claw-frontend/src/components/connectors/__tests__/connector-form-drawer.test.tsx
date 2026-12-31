import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConnectorForm } from '@/components/connectors/connector-form';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/ui/use-media-query', () => ({ useMediaQuery: () => true }));
vi.mock('@/hooks/connectors/use-connector-form-state', () => ({
  useConnectorFormState: () => ({ handleSubmit: vi.fn(), handleOpenChange: vi.fn() }),
}));
vi.mock('@/components/connectors/connector-form-fields', () => ({
  ConnectorFormFields: () => null,
}));

describe('ConnectorForm drawer', () => {
  it('pads the scroll area by what its full-width footer pulls out', () => {
    // Without the padding the footer's negative margin made the form scroll sideways and cut labels.
    render(<ConnectorForm open onOpenChange={vi.fn()} onSubmit={vi.fn()} isPending={false} />);
    const form = document.querySelector('form');
    expect(form).toHaveClass('-mx-6', 'px-6');
    expect(form?.lastElementChild).toHaveClass('-mx-6');
  });
});
