import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ResearchProviderTryPanel } from '@/components/research/research-provider-try-panel';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${Object.values(params).join(',')}`,
  }),
}));

describe('ResearchProviderTryPanel', () => {
  it('says it is trying while pending and nothing when there is no result', () => {
    const { rerender, container } = render(<ResearchProviderTryPanel result={null} isPending />);
    expect(screen.getByRole('status').textContent).toBe('researchProviderTemplates.trying');
    rerender(<ResearchProviderTryPanel result={null} isPending={false} />);
    expect(container.textContent).toBe('');
  });

  it("shows the failure line and the server's fixed sentence (status and kind, never the vendor text)", () => {
    render(
      <ResearchProviderTryPanel
        isPending={false}
        result={{
          ok: false,
          latencyMs: 5,
          query: 'q',
          results: [],
          errorMessage: 'raw vendor text',
          reason: 'The vendor does not know this sample (HTTP 404, not_found)',
        }}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('researchProviderTemplates.tryFail');
    expect(
      screen.getByText('The vendor does not know this sample (HTTP 404, not_found)'),
    ).toBeTruthy();
  });

  it('says so when a good try returned no rows, and shows a snippet when there is one', () => {
    const { rerender } = render(
      <ResearchProviderTryPanel
        isPending={false}
        result={{ ok: true, latencyMs: 5, query: 'q', results: [] }}
      />,
    );
    expect(screen.getByText('researchProviderTemplates.tryEmpty')).toBeTruthy();
    rerender(
      <ResearchProviderTryPanel
        isPending={false}
        result={{
          ok: true,
          latencyMs: 5,
          query: 'q',
          results: [{ title: 'T', url: 'https://t.example', snippet: 'Snippet text' }],
        }}
      />,
    );
    expect(screen.getByText('Snippet text')).toBeTruthy();
  });

  it('shows the sample box only when a change handler is given, and caps its length', () => {
    const result = { ok: true, latencyMs: 5, query: 'q', results: [] };
    const onChange = vi.fn();
    const { rerender } = render(<ResearchProviderTryPanel isPending={false} result={result} />);
    expect(screen.queryByLabelText('researchProviderTemplates.trySampleLabel')).toBeNull();
    rerender(
      <ResearchProviderTryPanel
        isPending={false}
        result={result}
        sample="abc"
        onSampleChange={onChange}
      />,
    );
    const box = screen.getByLabelText(
      'researchProviderTemplates.trySampleLabel',
    ) as HTMLInputElement;
    expect(box.value).toBe('abc');
    expect(box.maxLength).toBe(300);
  });

  it('shows an item with no link (a transcript) without an empty address line', () => {
    render(
      <ResearchProviderTryPanel
        isPending={false}
        result={{
          ok: true,
          latencyMs: 5,
          query: 'q',
          results: [{ title: 'Transcript', url: '', snippet: 'Full text' }],
        }}
      />,
    );
    expect(screen.getByText('Transcript')).toBeTruthy();
    expect(document.querySelector('[dir="ltr"]')).toBeNull();
  });
});
