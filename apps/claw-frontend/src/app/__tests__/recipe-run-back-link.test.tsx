import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import RecipeRunDetailPage from '@/app/(portal)/agent/recipe-runs/[runId]/page';

/** A run's page opens with AGENT_USE; the recipe list behind its "Back" link needs more. */
let mayOpenRecipes = false;

vi.mock('next/navigation', () => ({ useParams: () => ({ runId: 'r1' }) }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/auth/use-can-open-route', () => ({
  useCanOpenRoute: () => () => mayOpenRecipes,
}));
vi.mock('@/hooks/agent/use-recipe-run-detail-page', () => ({
  useRecipeRunDetailPage: () => ({
    run: { id: 'r1', status: 'SUCCEEDED', steps: [] },
    isLoading: false,
    isError: false,
    error: null,
    handleCancel: vi.fn(),
    isCancelling: false,
  }),
}));

describe('the back link of a recipe run', () => {
  it.each([
    [false, '/agent'],
    [true, '/agent/recipes'],
  ])('with access to recipes: %s, goes to %s', (allowed, href) => {
    mayOpenRecipes = allowed;
    render(<RecipeRunDetailPage />);

    expect(screen.getByRole('link', { name: 'common.back' })).toHaveAttribute('href', href);
  });
});
