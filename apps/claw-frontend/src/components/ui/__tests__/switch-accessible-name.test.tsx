import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Switch } from '@/components/ui/switch';

describe('Switch accessible name and description', () => {
  it('is named by the element aria-labelledby points to', () => {
    render(
      <div>
        <p id="level5-label">Level 5 research</p>
        <Switch aria-labelledby="level5-label" checked={false} onCheckedChange={vi.fn()} />
      </div>,
    );

    expect(screen.getByRole('switch', { name: 'Level 5 research' })).toBeInTheDocument();
  });

  it('is described by the element aria-describedby points to', () => {
    render(
      <div>
        <p id="level5-hint">Costs more per question</p>
        <Switch
          aria-label="Level 5"
          aria-describedby="level5-hint"
          checked
          onCheckedChange={vi.fn()}
        />
      </div>,
    );

    expect(screen.getByRole('switch', { name: 'Level 5' })).toHaveAccessibleDescription(
      'Costs more per question',
    );
  });

  it('keeps aria-label working on its own and adds no attributes when none are passed', () => {
    render(<Switch aria-label="Plain" checked={false} onCheckedChange={vi.fn()} />);
    const control = screen.getByRole('switch', { name: 'Plain' });

    expect(control).not.toHaveAttribute('aria-labelledby');
    expect(control).not.toHaveAttribute('aria-describedby');
  });
});
