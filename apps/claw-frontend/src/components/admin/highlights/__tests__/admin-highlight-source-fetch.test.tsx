import { HighlightSourceFetchTestStatus } from '@claw/shared-types';
import type { HighlightAdminSourceFetchView } from '@claw/shared-types';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AdminHighlightSourceFetch } from '@/components/admin/highlights/admin-highlight-source-fetch';
import type { UseAdminHighlightSourceFetchResult } from '@/types/highlight-source-fetch.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';
import {
  highlightSourceFetchForm,
  highlightSourceFetchProblems,
} from '@/utilities/highlight-source-fetch.utility';

vi.mock('@/lib/i18n/use-translation', () => ({ useTranslation: () => ({ t: englishT }) }));

const SECRET = 'fake-fetch-key-SHOULD-NEVER-BE-RENDERED';

const VIEW: HighlightAdminSourceFetchView = {
  enabled: true,
  hasToken: true,
  encryptionReady: true,
  quality: 720,
  maxAttemptsPerJob: 2,
  maxCallsPerDay: 300,
  requestTimeoutSeconds: 120,
  callsToday: 12,
  maxSourceHeight: 1080,
  updatedAt: null,
};

function controller(
  over: Partial<UseAdminHighlightSourceFetchResult> = {},
  view: HighlightAdminSourceFetchView | null = VIEW,
): UseAdminHighlightSourceFetchResult {
  const form = highlightSourceFetchForm(view);
  return {
    view,
    isLoading: false,
    isError: false,
    form,
    problems: highlightSourceFetchProblems(form),
    apiToken: '',
    isRemovingToken: false,
    isLocked: view !== null && !view.encryptionReady,
    qualityInForce: 720,
    canSave: true,
    isSaving: false,
    canTest: true,
    isTesting: false,
    testResult: null,
    testFailed: false,
    setEnabled: vi.fn(),
    setQuality: vi.fn(),
    setNumber: vi.fn(),
    setApiToken: vi.fn(),
    toggleRemoveToken: vi.fn(),
    save: vi.fn(),
    test: vi.fn(),
    ...over,
  };
}

function mount(sourceFetch: UseAdminHighlightSourceFetchResult): void {
  render(<AdminHighlightSourceFetch sourceFetch={sourceFetch} t={englishT} />);
}

describe('the paid fetch card', () => {
  it('shows the stored settings, the cap note and the calls of today', () => {
    mount(controller());

    expect(screen.getByRole('switch')).toBeChecked();
    expect(screen.getByLabelText('Download attempts per job')).toHaveValue('2');
    expect(screen.getByLabelText('Paid calls per day (all jobs)')).toHaveValue('300');
    expect(screen.getByLabelText('Wait for the service (seconds)')).toHaveValue('120');
    expect(screen.getByTestId('admin-source-fetch-calls-today')).toHaveTextContent(
      'Paid calls today (UTC): 12',
    );
    expect(screen.getByTestId('admin-source-fetch-cap')).toHaveTextContent(
      'highest source height (1080p)',
    );
    expect(screen.getByText(/charges the same at every quality/)).toBeInTheDocument();
  });

  it('says which quality is really used when the policy is lower', () => {
    mount(controller({ qualityInForce: 480 }, { ...VIEW, maxSourceHeight: 480 }));

    expect(screen.getByTestId('admin-source-fetch-cap')).toHaveTextContent(
      'Right now 480p is used.',
    );
  });

  it('never renders a stored token, and says one is stored', () => {
    mount(controller());

    const field = screen.getByLabelText('Apify API token');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('placeholder', 'A token is stored (hidden)');
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it('shows no placeholder about a stored token when none is stored and offers no removal', () => {
    mount(controller({}, { ...VIEW, hasToken: false }));

    expect(screen.getByLabelText('Apify API token')).toHaveAttribute(
      'placeholder',
      'Paste the API token',
    );
    expect(screen.queryByRole('button', { name: 'Remove stored token' })).toBeNull();
  });

  it('passes a typed token to the controller', () => {
    const sourceFetch = controller();
    mount(sourceFetch);

    fireEvent.change(screen.getByLabelText('Apify API token'), { target: { value: SECRET } });

    expect(sourceFetch.setApiToken).toHaveBeenCalledWith(SECRET);
  });

  it('asks to remove the stored token, then offers to keep it', () => {
    const sourceFetch = controller();
    const { unmount } = render(
      <AdminHighlightSourceFetch sourceFetch={sourceFetch} t={englishT} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove stored token' }));
    expect(sourceFetch.toggleRemoveToken).toHaveBeenCalledTimes(1);
    unmount();

    mount(controller({ isRemovingToken: true }));
    expect(screen.getByText('The stored token will be removed when you save.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep stored token' })).toBeInTheDocument();
  });

  it('is locked and says why while the server has no encryption key', () => {
    mount(controller({}, { ...VIEW, encryptionReady: false }));

    expect(screen.getByTestId('admin-source-fetch-locked')).toHaveTextContent('no encryption key');
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByLabelText('Apify API token')).toBeDisabled();
    expect(screen.getByLabelText('Download attempts per job')).toBeDisabled();
  });

  it('shows the validation message of a number and blocks saving', () => {
    const form = { ...highlightSourceFetchForm(VIEW), requestTimeoutSeconds: '10' };
    mount(controller({ form, problems: highlightSourceFetchProblems(form), canSave: false }));

    expect(screen.getByText('Enter a number from 30 to 300.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('saves through the form', () => {
    const sourceFetch = controller();
    mount(sourceFetch);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(sourceFetch.save).toHaveBeenCalledTimes(1);
  });

  it('runs the test and shows a fixed set of answers', () => {
    const sourceFetch = controller();
    const { unmount } = render(
      <AdminHighlightSourceFetch sourceFetch={sourceFetch} t={englishT} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Test the token' }));
    expect(sourceFetch.test).toHaveBeenCalledTimes(1);
    unmount();

    mount(
      controller({
        testResult: {
          status: HighlightSourceFetchTestStatus.OK,
          plan: 'Starter',
          creditLeftUsd: 4.5,
        },
      }),
    );
    const result = screen.getByTestId('admin-source-fetch-result');
    expect(result).toHaveTextContent('The token works.');
    expect(result).toHaveTextContent('Plan: Starter');
    expect(result).toHaveTextContent('Credit left this month: 4.50 USD');
  });

  it.each([
    [HighlightSourceFetchTestStatus.NO_TOKEN, 'No token is stored'],
    [HighlightSourceFetchTestStatus.REJECTED, 'The service refused this token.'],
    [HighlightSourceFetchTestStatus.UNREACHABLE, 'The service did not answer.'],
  ])('shows the %s answer', (status, text) => {
    mount(controller({ testResult: { status, plan: null, creditLeftUsd: null } }));

    expect(screen.getByTestId('admin-source-fetch-result')).toHaveTextContent(text);
  });

  it('shows a failed test call', () => {
    mount(controller({ testFailed: true }));

    expect(screen.getByTestId('admin-source-fetch-result')).toHaveTextContent(
      'The test could not be run.',
    );
  });

  it('disables the test button without a stored token', () => {
    mount(controller({ canTest: false }));

    expect(screen.getByRole('button', { name: 'Test the token' })).toBeDisabled();
  });

  it('shows loading and error states without a form', () => {
    mount(controller({ isLoading: true, isError: true }, null));

    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('This information could not be loaded.');
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
