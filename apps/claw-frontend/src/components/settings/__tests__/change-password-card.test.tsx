import { zodResolver } from '@hookform/resolvers/zod';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';

import { ChangePasswordCard } from '@/components/settings/change-password-card';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import {
  changePasswordSchema,
  type ChangePasswordFormValues,
} from '@/lib/validation/change-password.schema';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const arabic = (key: string): string => getTranslation(Locale.AR, key);

function ArabicCard(): React.ReactElement {
  const form = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  return <ChangePasswordCard form={form} onSubmit={vi.fn()} isPending={false} t={arabic} />;
}

const MESSAGE_CASES: Array<[string, Partial<ChangePasswordFormValues>, string]> = [
  ['current password empty', {}, 'settings.currentPasswordRequired'],
  ['current too long', { currentPassword: 'a'.repeat(129) }, 'auth.signup.passwordTooLong'],
  ['new too short', { newPassword: 'Ab1' }, 'auth.signup.passwordTooShort'],
  ['new too long', { newPassword: `Ab1${'a'.repeat(126)}` }, 'auth.signup.passwordTooLong'],
  ['no uppercase', { newPassword: 'abcdefg1' }, 'auth.signup.passwordNeedsUppercase'],
  ['no lowercase', { newPassword: 'ABCDEFG1' }, 'auth.signup.passwordNeedsLowercase'],
  ['no number', { newPassword: 'Abcdefgh' }, 'auth.signup.passwordNeedsNumber'],
  ['confirm empty', {}, 'auth.signup.confirmPasswordRequired'],
  [
    'mismatch',
    { newPassword: 'Abcdefg1', confirmPassword: 'Abcdefg2' },
    'auth.signup.passwordsDoNotMatch',
  ],
];

describe('change-password validation messages', () => {
  it.each(MESSAGE_CASES)('names a translation key when %s', (_name, values, key) => {
    const result = changePasswordSchema.safeParse({
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
      ...values,
    });

    expect(result.error?.issues.map((issue) => issue.message)).toContain(key);
  });

  it.each(MESSAGE_CASES)('has a real sentence in every language when %s', (_name, _v, key) => {
    const english = getTranslation(Locale.EN, key);
    for (const locale of Object.values(Locale)) {
      const text = getTranslation(locale, key);
      expect(text).not.toBe(key);
      if (locale !== Locale.EN) {
        expect(text).not.toBe(english);
      }
    }
  });

  it('shows the messages in the reader language, never the key', async () => {
    const { container } = render(<ArabicCard />);
    const form = container.querySelector('form');
    expect(form).not.toBeNull();

    fireEvent.submit(form as HTMLFormElement);

    await waitFor(() => {
      expect(screen.getByText(arabic('settings.currentPasswordRequired'))).toBeDefined();
    });
    expect(screen.getByText(arabic('auth.signup.passwordTooShort'))).toBeDefined();
    expect(screen.getByText(arabic('auth.signup.confirmPasswordRequired'))).toBeDefined();
    expect(container.textContent).not.toContain('auth.signup.');
    expect(container.textContent).not.toContain('Current password is required');
  });
});
