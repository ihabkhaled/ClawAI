import {
  CreditFallbackMode,
  UserAppearancePreference,
  UserLanguagePreference,
} from '../../../../generated/prisma';
import { updatePreferencesSchema } from '../update-preferences.dto';

describe('updatePreferencesSchema', () => {
  it('should validate when both fields are provided', () => {
    const result = updatePreferencesSchema.safeParse({
      languagePreference: UserLanguagePreference.EN,
      appearancePreference: UserAppearancePreference.DARK,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.languagePreference).toBe(UserLanguagePreference.EN);
      expect(result.data.appearancePreference).toBe(UserAppearancePreference.DARK);
    }
  });

  it('should validate when only languagePreference is provided', () => {
    const result = updatePreferencesSchema.safeParse({
      languagePreference: UserLanguagePreference.FR,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.languagePreference).toBe(UserLanguagePreference.FR);
      expect(result.data.appearancePreference).toBeUndefined();
    }
  });

  it('should accept HI (Hindi) — regression: the frontend offered Hindi but the backend enum lacked it, 400ing the save', () => {
    const result = updatePreferencesSchema.safeParse({
      languagePreference: UserLanguagePreference.HI,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.languagePreference).toBe(UserLanguagePreference.HI);
    }
  });

  it('should validate when only appearancePreference is provided', () => {
    const result = updatePreferencesSchema.safeParse({
      appearancePreference: UserAppearancePreference.LIGHT,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.appearancePreference).toBe(UserAppearancePreference.LIGHT);
      expect(result.data.languagePreference).toBeUndefined();
    }
  });

  it('should reject an empty object (refine fails)', () => {
    const result = updatePreferencesSchema.safeParse({});

    expect(result.success).toBe(false);
  });

  it('should reject an unsupported language value', () => {
    const result = updatePreferencesSchema.safeParse({
      languagePreference: 'KLINGON',
    });

    expect(result.success).toBe(false);
  });

  it('should reject an unsupported appearance value', () => {
    const result = updatePreferencesSchema.safeParse({
      appearancePreference: 'NEON',
    });

    expect(result.success).toBe(false);
  });

  it.each(Object.values(UserLanguagePreference))(
    'should accept language preference %s',
    (language) => {
      const result = updatePreferencesSchema.safeParse({
        languagePreference: language,
      });

      expect(result.success).toBe(true);
    },
  );

  it.each(Object.values(UserAppearancePreference))(
    'should accept appearance preference %s',
    (appearance) => {
      const result = updatePreferencesSchema.safeParse({
        appearancePreference: appearance,
      });

      expect(result.success).toBe(true);
    },
  );

  it('should strip unknown fields', () => {
    const result = updatePreferencesSchema.safeParse({
      languagePreference: UserLanguagePreference.EN,
      unknownField: 'value',
    });

    expect(result.success).toBe(true);
  });
  describe('ttsVoice', () => {
    it.each(['Kore', 'Puck', 'Zubenelgenubi', 'alloy', 'shimmer'])(
      'accepts the catalog voice %s',
      (voice) => {
        const result = updatePreferencesSchema.safeParse({ ttsVoice: voice });
        expect(result.success).toBe(true);
      },
    );

    it('accepts null to go back to the default voices', () => {
      const result = updatePreferencesSchema.safeParse({ ttsVoice: null });
      expect(result.success).toBe(true);
      expect(result.data?.ttsVoice).toBeNull();
    });

    it.each(['kore', 'Robot', '', 'x'.repeat(200)])('refuses %s', (voice) => {
      expect(updatePreferencesSchema.safeParse({ ttsVoice: voice }).success).toBe(false);
    });

    it('trims before checking the catalog', () => {
      const result = updatePreferencesSchema.safeParse({ ttsVoice: '  nova ' });
      expect(result.data?.ttsVoice).toBe('nova');
    });
  });

  describe('creditFallbackMode (ADR-161)', () => {
    it.each([CreditFallbackMode.ASK, CreditFallbackMode.FALLBACK, CreditFallbackMode.STOP])(
      'accepts %s alone',
      (mode) => {
        const result = updatePreferencesSchema.safeParse({ creditFallbackMode: mode });
        expect(result.success).toBe(true);
        expect(result.data?.creditFallbackMode).toBe(mode);
      },
    );

    it.each(['stop', 'NONE', '', null, 1])('refuses %s', (mode) => {
      expect(updatePreferencesSchema.safeParse({ creditFallbackMode: mode }).success).toBe(false);
    });

    it('is not required: other preferences pass without it', () => {
      const result = updatePreferencesSchema.safeParse({
        languagePreference: UserLanguagePreference.EN,
      });
      expect(result.success).toBe(true);
      expect(result.data?.creditFallbackMode).toBeUndefined();
    });
  });
});
