import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import SettingsPage from '@/app/(portal)/settings/page';
import { UserAppearancePreference, UserLanguagePreference } from '@/enums';

const mockSettingsPage = vi.fn();

vi.mock('@/components/settings/deep-research-settings-card', () => ({
  DeepResearchSettingsCard: () => null,
}));
vi.mock('@/components/settings/platform-connections-card', () => ({
  PlatformConnectionsCard: () => null,
}));
vi.mock('@/components/settings/notification-preferences-card', () => ({
  NotificationPreferencesCard: () => <div />,
}));
vi.mock('@/hooks/settings/use-settings-page', () => ({
  useSettingsPage: () => mockSettingsPage(),
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

function formState() {
  return {
    register: vi.fn(() => ({})),
    formState: { errors: {} },
    handleSubmit: vi.fn((handler) => handler),
  };
}

function hookValue() {
  return {
    user: { role: 'USER' },
    isLoading: false,
    isPending: false,
    currentLanguage: UserLanguagePreference.EN,
    currentAppearance: UserAppearancePreference.SYSTEM,
    handleLanguageChange: vi.fn(),
    handleAppearanceChange: vi.fn(),
    currentTtsVoice: 'Puck',
    handleTtsVoiceChange: vi.fn(),
    passwordForm: formState(),
    handlePasswordSubmit: vi.fn(),
    isPasswordPending: false,
    profileForm: formState(),
    deleteForm: formState(),
    updateProfile: vi.fn(),
    deleteAccount: vi.fn(),
    isProfilePending: false,
    isDeletePending: false,
    emailChange: {
      pendingState: null,
      requestForm: formState(),
      otpForm: formState(),
      submitRequest: vi.fn(),
      submitOtp: vi.fn(),
      resendOtp: vi.fn(),
      cancelChange: vi.fn(),
      resendCooldownSeconds: 0,
      t: (key: string) => key,
      loading: false,
      isRequesting: false,
      isVerifying: false,
      isResending: false,
      isCancelling: false,
    },
  };
}

describe('SettingsPage mobile layout', () => {
  it('allows appearance choices to wrap within narrow cards', () => {
    mockSettingsPage.mockReturnValue(hookValue());

    render(<SettingsPage />);

    const systemChoice = screen.getByRole('button', { name: 'settings.appearanceSystem' });
    expect(systemChoice.parentElement).toHaveClass('flex-wrap');
    // The read-aloud voice card renders the saved voice in a labelled picker.
    expect(screen.getByRole('combobox', { name: 'settings.ttsVoiceLabel' })).toHaveTextContent(
      'Puck',
    );
  });
});

describe('SettingsPage delete account', () => {
  it('says why nothing happened when the password is empty', () => {
    const value = hookValue();
    mockSettingsPage.mockReturnValue({
      ...value,
      deleteForm: {
        ...value.deleteForm,
        formState: { errors: { currentPassword: { type: 'too_small' } } },
      },
    });
    render(<SettingsPage />);
    expect(screen.getByText('settings.currentPasswordRequired')).toBeInTheDocument();
  });
});
