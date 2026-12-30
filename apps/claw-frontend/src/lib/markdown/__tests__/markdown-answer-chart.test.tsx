import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { MarkdownRenderer } from '@/lib/markdown';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

// The lazy chunk, transformed once so a test does not wait for the compiler.
beforeAll(async () => {
  await import('@/components/markdown/answer-chart/answer-chart-block');
}, 60_000);

const SERIES = [
  { label: 'Cairo', value: 12 },
  { label: 'Giza', value: 7.5 },
];

function fence(body: unknown, close = true): string {
  const source = typeof body === 'string' ? body : JSON.stringify(body);
  return `Before\n\n\`\`\`chart\n${source}\n${close ? '```\n\nAfter' : ''}`;
}

describe('a ```chart block in answer text', () => {
  it.each(['bar', 'hbar', 'line', 'donut'])(
    'draws a %s chart with its values',
    async (chartType) => {
      render(
        <MarkdownRenderer
          content={fence({
            chartType,
            title: 'Orders',
            unit: '%',
            note: 'From you',
            series: SERIES,
          })}
        />,
      );
      const figure = await screen.findByTestId('answer-chart');
      expect(figure).toHaveTextContent('Orders');
      expect(figure).toHaveTextContent('Cairo');
      expect(figure).toHaveTextContent('7.5%');
      expect(figure).toHaveTextContent('From you');
    },
  );

  it.each([
    ['broken JSON', '{"chartType":'],
    ['an unknown type', { chartType: 'pie', series: SERIES }],
    ['a negative value', { chartType: 'bar', series: [{ label: 'a', value: -1 }] }],
    ['a huge value', { chartType: 'bar', series: [{ label: 'a', value: 1e16 }] }],
    ['a text value', { chartType: 'bar', series: [{ label: 'a', value: '4' }] }],
    ['no points', { chartType: 'bar', series: [] }],
    ['61 points', { chartType: 'bar', series: Array.from({ length: 61 }, () => SERIES[0]) }],
    ['a long label', { chartType: 'bar', series: [{ label: 'a'.repeat(61), value: 1 }] }],
    ['a long title', { chartType: 'bar', title: 'a'.repeat(201), series: SERIES }],
    ['a long unit', { chartType: 'bar', unit: 'a'.repeat(13), series: SERIES }],
    ['an all-zero ring', { chartType: 'donut', series: [{ label: 'a', value: 0 }] }],
  ])('keeps %s as the code that was written', async (_name, body) => {
    const { container } = render(<MarkdownRenderer content={fence(body)} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('answer-chart')).toBeNull();
    expect(container.querySelector('pre code.language-chart')).not.toBeNull();
  });

  it('shows an unfinished block as code while the answer is still arriving', () => {
    const { container, rerender } = render(
      <MarkdownRenderer content={fence('{"chartType":"bar","series":[{"la', false)} />,
    );
    expect(container.querySelector('pre')).toHaveTextContent('"chartType":"bar"');
    rerender(<MarkdownRenderer content={fence({ chartType: 'bar', series: SERIES })} />);
    return screen.findByTestId('answer-chart');
  });

  it('writes markup in a label as text, never as elements', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const { container } = render(
      <MarkdownRenderer
        content={fence({ chartType: 'hbar', series: [{ label: hostile, value: 1 }] })}
      />,
    );
    expect(await screen.findByTestId('answer-chart')).toHaveTextContent(hostile);
    expect(container.querySelector('img')).toBeNull();
  });

  it('reads right to left for Arabic labels and keeps Latin digits', async () => {
    render(
      <MarkdownRenderer
        content={fence({ chartType: 'hbar', series: [{ label: 'القاهرة', value: 1234 }] })}
      />,
    );
    const figure = await screen.findByTestId('answer-chart');
    expect(figure).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('القاهرة')).toHaveAttribute('dir', 'auto');
    expect(figure).toHaveTextContent('1234');
  });

  it('draws 60 points with repeated labels without a key clash', async () => {
    const errors = vi.spyOn(console, 'error');
    const series = Array.from({ length: 60 }, () => ({ label: 'x'.repeat(60), value: 1e15 }));
    render(<MarkdownRenderer content={fence({ chartType: 'line', series })} />);
    await screen.findByTestId('answer-chart');
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('leaves another language alone', () => {
    const { container } = render(
      <MarkdownRenderer content={'```json\n{"chartType":"bar"}\n```'} />,
    );
    expect(container.querySelector('pre')).not.toBeNull();
    expect(screen.queryByTestId('answer-chart')).toBeNull();
  });
});
