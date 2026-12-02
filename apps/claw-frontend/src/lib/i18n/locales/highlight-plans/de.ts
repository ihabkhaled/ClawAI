import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansDe: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} Highlight-Auftrag im Monat',
    other: '{count} Highlight-Aufträge im Monat',
  }),
  unlimitedJobsPerMonth: 'Unbegrenzt viele Highlight-Aufträge im Monat',
  pricingLine: '{jobs}, Videos bis {duration}',
  marketing: {
    title: 'Grenzen von Highlight Studio in jedem Tarif',
    intro:
      'Was jeder Tarif in Highlight Studio leisten kann. Diese Werte werden live aus den aktuellen Einstellungen von ClawAI gelesen, es sind also immer die, die heute gelten.',
    note: 'Jeder Wert ist eine Obergrenze, kein Versprechen: Ein Video kann weniger starke Momente enthalten als die Clip-Grenze erlaubt. Preise stehen hier nicht: Vor jedem Start siehst du eine Schätzung.',
    pricingCta: 'Tarife und Preise ansehen',
    jobsPerMonth: 'Aufträge pro Monat',
    jobsPerDay: 'Aufträge pro Tag',
    longestVideo: 'Längstes Video',
    clipsPerJob: 'Clips pro Auftrag',
    outputQuality: 'Clip-Qualität bis',
    unlimited: 'Unbegrenzt',
  },
  app: {
    title: 'Deine Highlight-Grenzen',
    jobsUsed: fillPluralForms({
      one: '{used} von {count} Highlight-Auftrag in diesem Monat genutzt',
      other: '{used} von {count} Highlight-Aufträgen in diesem Monat genutzt',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} Highlight-Auftrag in diesem Monat genutzt, ohne Monatsgrenze',
      other: '{count} Highlight-Aufträge in diesem Monat genutzt, ohne Monatsgrenze',
    }),
    longestVideo: 'Längstes Video: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'Bis zu {count} Clip pro Auftrag',
      other: 'Bis zu {count} Clips pro Auftrag',
    }),
    jobsPerDay: fillPluralForms({
      one: 'Bis zu {count} Auftrag pro Tag',
      other: 'Bis zu {count} Aufträge pro Tag',
    }),
    comparedToggle: 'Tarife vergleichen',
    comparedIntro: 'Die Highlight-Grenzen jedes Tarifs. Dein Tarif ist markiert.',
    comparedCaption: 'Highlight-Grenzen nach Tarif',
    columnPlan: 'Tarif',
    columnJobs: 'Aufträge pro Monat',
    columnVideo: 'Längstes Video',
    columnClips: 'Clips pro Auftrag',
    unlimited: 'Unbegrenzt',
    yourPlan: 'Dein Tarif',
    loading: 'Tarife werden geladen…',
    error: 'Der Tarifvergleich konnte gerade nicht geladen werden.',
    planLink: 'Deinen Tarif und die Upgrade-Optionen ansehen',
  },
};
