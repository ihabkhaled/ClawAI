import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansEs: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} trabajo de clips al mes',
    other: '{count} trabajos de clips al mes',
  }),
  unlimitedJobsPerMonth: 'Trabajos de clips ilimitados al mes',
  pricingLine: '{jobs}, vídeos de hasta {duration}',
  marketing: {
    title: 'Límites de Highlight Studio en cada plan',
    intro:
      'Lo que puede hacer cada plan en Highlight Studio. Estas cifras se leen en directo de la configuración actual de ClawAI, así que son siempre las que valen hoy.',
    note: 'Cada cifra es un tope, no una promesa: un vídeo puede tener menos momentos fuertes que el límite de clips. Aquí no se listan precios: ves una estimación antes de que empiece cada trabajo.',
    pricingCta: 'Ver planes y precios',
    jobsPerMonth: 'Trabajos al mes',
    jobsPerDay: 'Trabajos al día',
    longestVideo: 'Vídeo más largo',
    clipsPerJob: 'Clips por trabajo',
    outputQuality: 'Calidad del clip hasta',
    unlimited: 'Ilimitado',
  },
  app: {
    title: 'Tus límites de clips',
    jobsUsed: fillPluralForms({
      one: '{used} de {count} trabajo de clips usado este mes',
      other: '{used} de {count} trabajos de clips usados este mes',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} trabajo de clips usado este mes, sin límite mensual',
      other: '{count} trabajos de clips usados este mes, sin límite mensual',
    }),
    longestVideo: 'Vídeo más largo: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'Hasta {count} clip por trabajo',
      other: 'Hasta {count} clips por trabajo',
    }),
    jobsPerDay: fillPluralForms({
      one: 'Hasta {count} trabajo al día',
      other: 'Hasta {count} trabajos al día',
    }),
    comparedToggle: 'Comparar planes',
    comparedIntro: 'Los límites de clips de cada plan. Tu plan está marcado.',
    comparedCaption: 'Límites de clips por plan',
    columnPlan: 'Plan',
    columnJobs: 'Trabajos al mes',
    columnVideo: 'Vídeo más largo',
    columnClips: 'Clips por trabajo',
    unlimited: 'Ilimitado',
    yourPlan: 'Tu plan',
    loading: 'Cargando los planes…',
    error: 'No se pudo cargar la comparación de planes ahora.',
    planLink: 'Ver tu plan y las opciones para mejorarlo',
  },
};
