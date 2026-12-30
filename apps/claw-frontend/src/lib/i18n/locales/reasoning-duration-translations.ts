import { Locale } from '@/enums/locale.enum';
import type {
  RawReasoningDurationTranslation,
  ReasoningDurationTranslation,
} from '@/types/reasoning-duration-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

/** "Thought for N seconds" on the collapsed reasoning panel; `{count}` is whole seconds. */
const RAW_TRANSLATIONS: Record<Locale, RawReasoningDurationTranslation> = {
  [Locale.EN]: {
    thoughtFor: {
      one: 'Thought for {count} second',
      other: 'Thought for {count} seconds',
    },
  },
  [Locale.AR]: {
    thoughtFor: {
      zero: 'فكّر لمدة {count} ثانية',
      one: 'فكّر لمدة {count} ثانية',
      two: 'فكّر لمدة {count} ثانية',
      few: 'فكّر لمدة {count} ثوانٍ',
      many: 'فكّر لمدة {count} ثانية',
      other: 'فكّر لمدة {count} ثانية',
    },
  },
  [Locale.DE]: {
    thoughtFor: {
      one: '{count} Sekunde nachgedacht',
      other: '{count} Sekunden nachgedacht',
    },
  },
  [Locale.ES]: {
    thoughtFor: {
      one: 'Pensó durante {count} segundo',
      other: 'Pensó durante {count} segundos',
    },
  },
  [Locale.FA]: {
    thoughtFor: {
      other: '{count} ثانیه فکر کرد',
    },
  },
  [Locale.FR]: {
    thoughtFor: {
      one: 'Réflexion pendant {count} seconde',
      other: 'Réflexion pendant {count} secondes',
    },
  },
  [Locale.HI]: {
    thoughtFor: {
      one: '{count} सेकंड तक सोचा',
      other: '{count} सेकंड तक सोचा',
    },
  },
  [Locale.IT]: {
    thoughtFor: {
      one: 'Ha ragionato per {count} secondo',
      other: 'Ha ragionato per {count} secondi',
    },
  },
  [Locale.JA]: {
    thoughtFor: {
      other: '{count}秒間思考しました',
    },
  },
  [Locale.PT]: {
    thoughtFor: {
      one: 'Pensou por {count} segundo',
      other: 'Pensou por {count} segundos',
    },
  },
  [Locale.RU]: {
    thoughtFor: {
      one: 'Думал {count} секунду',
      few: 'Думал {count} секунды',
      many: 'Думал {count} секунд',
      other: 'Думал {count} секунды',
    },
  },
  [Locale.TH]: {
    thoughtFor: {
      other: 'ใช้เวลาคิด {count} วินาที',
    },
  },
  [Locale.ZH]: {
    thoughtFor: {
      other: '思考了 {count} 秒',
    },
  },
};

export const REASONING_DURATION_TRANSLATIONS = Object.fromEntries(
  Object.entries(RAW_TRANSLATIONS).map(([locale, raw]) => [
    locale,
    { thoughtFor: fillPluralForms(raw.thoughtFor) },
  ]),
) as Record<Locale, ReasoningDurationTranslation>;
