import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TourOffer } from '@/components/tour/tour-offer';

vi.mock('@/hooks/tour/use-tour-offer', () => ({
  useTourOffer: () => ({ offeredTourId: 'x', accept: vi.fn(), decline: vi.fn(), never: vi.fn() }),
}));
vi.mock('@/hooks/tour/use-tour-content', () => ({
  useTourContent: () => ({ ui: {}, tours: { x: { title: 't', description: 'd' } } }),
}));

describe('TourOffer placement', () => {
  it('stays under drawers and dialogs and steps aside for the questions panel', () => {
    render(<TourOffer />);
    const classes = screen.getByTestId('tour-offer').className.split(' ');
    expect(classes).toContain('z-40');
    expect(classes).toContain('[body:has([data-testid=question-panel])_&]:hidden');
  });
});
