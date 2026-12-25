import { ClientSurface } from '@claw/shared-types';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ClientSplitTable } from '@/components/common/client-split-table';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key} ${JSON.stringify(params)}`;

const lines = [
  {
    client: ClientSurface.WEB,
    requests: 3,
    inputTokens: 300,
    outputTokens: 30,
    costMicroUsd: '1000000',
  },
  {
    client: ClientSurface.VSCODE,
    requests: 1,
    inputTokens: 100,
    outputTokens: 10,
    costMicroUsd: '0',
  },
];

describe('ClientSplitTable', () => {
  it('answers how much came from the coding agent, then lists every app', () => {
    render(<ClientSplitTable locale="en" lines={lines} t={t} />);

    expect(screen.getByTestId('client-split-share')).toHaveTextContent(
      'clientSurface.splitAgentShare {"requests":"1","total":"4","percent":25}',
    );
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(
      within(rows[1] as HTMLElement).getByText('clientSurface.labels.WEB'),
    ).toBeInTheDocument();
    expect(screen.getByText('clientSurface.splitColCost')).toBeInTheDocument();
  });

  it('hides the cost column when the rows carry no cost (the user own page)', () => {
    render(
      <ClientSplitTable
        locale="en"
        lines={[{ client: ClientSurface.CLI, requests: 2, inputTokens: 5, outputTokens: 5 }]}
        t={t}
      />,
    );

    expect(screen.queryByText('clientSurface.splitColCost')).not.toBeInTheDocument();
  });

  it('explains the unknown app only when there is one', () => {
    const { rerender } = render(<ClientSplitTable locale="en" lines={lines} t={t} />);
    expect(screen.queryByText('clientSurface.splitUnknownNote')).not.toBeInTheDocument();

    rerender(
      <ClientSplitTable
        locale="en"
        lines={[{ client: ClientSurface.UNKNOWN, requests: 1, inputTokens: 1, outputTokens: 1 }]}
        t={t}
      />,
    );
    expect(screen.getByText('clientSurface.splitUnknownNote')).toBeInTheDocument();
  });

  it('says so when nothing was recorded', () => {
    render(<ClientSplitTable locale="en" lines={[]} t={t} />);

    expect(screen.getByText('clientSurface.splitEmpty')).toBeInTheDocument();
  });
});
