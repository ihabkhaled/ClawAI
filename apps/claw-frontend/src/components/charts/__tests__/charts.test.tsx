import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AreaLineChart } from '@/components/charts/area-line-chart';
import { DonutChart } from '@/components/charts/donut-chart';
import { HorizontalBarChart } from '@/components/charts/horizontal-bar-chart';
import { StackedBarChart } from '@/components/charts/stacked-bar-chart';
import { placeAxisTicks } from '@/utilities/chart.utility';

const format = (value: number): string => `${value} units`;

describe('AreaLineChart', () => {
  it('shows the empty label and no svg when there is nothing to draw', () => {
    render(
      <AreaLineChart
        points={[]}
        ariaLabel="Requests"
        emptyLabel="Nothing yet"
        formatValue={format}
      />,
    );
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Requests' })).not.toBeInTheDocument();
  });

  it('is an image with a summary label and a focusable, labelled element per point', () => {
    render(
      <AreaLineChart
        points={[
          { label: '10-05', value: 3 },
          { label: '10-06', value: 9 },
        ]}
        ariaLabel="Requests"
        emptyLabel="Nothing yet"
        formatValue={format}
      />,
    );
    expect(screen.getByRole('img', { name: 'Requests' })).toBeInTheDocument();
    const point = screen.getByRole('img', { name: '10-06: 9 units' });
    expect(point).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('img', { name: '10-05: 3 units' })).toBeInTheDocument();
  });

  it('keeps time left to right inside a right-to-left page', () => {
    const { container } = render(
      <AreaLineChart
        points={[{ label: 'a', value: 1 }]}
        ariaLabel="r"
        emptyLabel="e"
        formatValue={format}
      />,
    );
    expect(container.firstElementChild).toHaveAttribute('dir', 'ltr');
  });

  it('colours only through theme tokens, so dark mode follows the theme', () => {
    const { container } = render(
      <AreaLineChart
        points={[{ label: 'a', value: 1 }]}
        ariaLabel="r"
        emptyLabel="e"
        formatValue={format}
      />,
    );
    expect(container.innerHTML).toContain('hsl(var(--primary))');
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,6}/iu);
  });
});

describe('readable chart text', () => {
  it('keeps axis text out of the scaled drawing, at a real text size', () => {
    const { container } = render(
      <>
        <AreaLineChart
          points={[
            { label: 'Q1', value: 3 },
            { label: 'Q2', value: 9 },
          ]}
          ariaLabel="r"
          emptyLabel="e"
          formatValue={format}
        />
        <StackedBarChart
          labels={['Cairo']}
          series={[{ key: 'a', label: 'orders', colorIndex: 0, values: [40] }]}
          ariaLabel="s"
          emptyLabel="e"
          formatValue={format}
        />
      </>,
    );
    expect(container.querySelector('svg text')).toBeNull();
    expect(screen.getByText('9 units').closest('p')).toHaveClass('text-xs');
    for (const label of ['Q1', 'Q2', 'Cairo']) {
      expect(screen.getByText(label)).toHaveAttribute('title', label);
      expect(screen.getByText(label).parentElement).toHaveClass('text-xs');
    }
  });

  it('never lets two axis labels overlap or leave the picture', () => {
    const placed = placeAxisTicks(
      [0, 1, 3, 4, 6, 7].map((i) => ({
        key: String(i),
        label: String(i),
        percent: 4.375 + (i / 7) * 91.25,
      })),
    );
    for (const [index, tick] of placed.entries()) {
      expect(tick.left).toBeGreaterThanOrEqual(0);
      expect(tick.left + tick.width).toBeLessThanOrEqual(100 + 1e-9);
      const next = placed[index + 1];
      if (next !== undefined) {
        expect(tick.left + tick.width).toBeLessThanOrEqual(next.left + 1e-9);
      }
    }
    expect(placeAxisTicks([{ key: 'a', label: 'a', percent: 50 }])[0]?.align).toBe('center');
  });
});

describe('HorizontalBarChart', () => {
  it('lists label and value as text', () => {
    render(
      <HorizontalBarChart
        data={[
          { key: 'a', label: 'Gemini', value: 10 },
          { key: 'b', label: 'Claude', value: 5 },
        ]}
        ariaLabel="By provider"
        emptyLabel="none"
        formatValue={format}
      />,
    );
    const list = screen.getByRole('list', { name: 'By provider' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('Gemini')).toBeInTheDocument();
    expect(within(list).getByText('10 units')).toBeInTheDocument();
  });

  it('shows the empty label for no data', () => {
    render(<HorizontalBarChart data={[]} ariaLabel="x" emptyLabel="none" formatValue={format} />);
    expect(screen.getByText('none')).toBeInTheDocument();
  });
});

describe('StackedBarChart', () => {
  it('labels each column with every series value and names the colours in a legend', () => {
    render(
      <StackedBarChart
        labels={['10-05', '10-06']}
        series={[
          { key: 'in', label: 'Input', colorIndex: 0, values: [10, 20] },
          { key: 'out', label: 'Output', colorIndex: 1, values: [5, 0] },
        ]}
        ariaLabel="Tokens"
        emptyLabel="none"
        formatValue={format}
      />,
    );
    expect(screen.getByRole('img', { name: 'Tokens' })).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: '10-05: Input 10 units, Output 5 units' }),
    ).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Input')).toBeInTheDocument();
    expect(screen.getByText('Output')).toBeInTheDocument();
  });

  it('shows the empty label when there are no buckets', () => {
    render(
      <StackedBarChart
        labels={[]}
        series={[]}
        ariaLabel="x"
        emptyLabel="none"
        formatValue={format}
      />,
    );
    expect(screen.getByText('none')).toBeInTheDocument();
  });
});

describe('DonutChart', () => {
  it('lets the legend drop under the ring rather than squeeze words apart', () => {
    render(
      <DonutChart
        slices={[{ key: 'a', label: 'Cash on delivery', value: 1 }]}
        ariaLabel="b"
        emptyLabel="none"
        formatValue={format}
      />,
    );
    expect(screen.getByRole('list')).toHaveClass('flex-[1_1_14rem]');
  });

  it('prints value and percent for every positive slice in a text legend', () => {
    render(
      <DonutChart
        slices={[
          { key: 'a', label: 'Credit', value: 3 },
          { key: 'b', label: 'Free', value: 1 },
          { key: 'c', label: 'Zero', value: 0 },
        ]}
        ariaLabel="Billing"
        emptyLabel="none"
        formatValue={format}
      />,
    );
    expect(screen.getByRole('img', { name: 'Billing' })).toBeInTheDocument();
    expect(screen.getByText('3 units').closest('li')).toHaveTextContent('3 units (75%)');
    expect(screen.getByText('1 units').closest('li')).toHaveTextContent('1 units (25%)');
    expect(screen.queryByText('Zero')).not.toBeInTheDocument();
  });

  it('shows the empty label when every slice is zero', () => {
    render(
      <DonutChart
        slices={[{ key: 'a', label: 'A', value: 0 }]}
        ariaLabel="x"
        emptyLabel="none"
        formatValue={format}
      />,
    );
    expect(screen.getByText('none')).toBeInTheDocument();
  });
});
