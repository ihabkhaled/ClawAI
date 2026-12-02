import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansIt: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} lavoro di clip al mese',
    other: '{count} lavori di clip al mese',
  }),
  unlimitedJobsPerMonth: 'Lavori di clip illimitati al mese',
  pricingLine: '{jobs}, video fino a {duration}',
  marketing: {
    title: 'I limiti di Highlight Studio in ogni piano',
    intro:
      'Cosa può fare ogni piano in Highlight Studio. Questi numeri sono letti in tempo reale dalle impostazioni attuali di ClawAI, quindi sono sempre quelli validi oggi.',
    note: 'Ogni numero è un tetto, non una promessa: un video può contenere meno momenti forti del limite di clip. Qui non ci sono prezzi: vedi una stima prima dell’inizio di ogni lavoro.',
    pricingCta: 'Vedi piani e prezzi',
    jobsPerMonth: 'Lavori al mese',
    jobsPerDay: 'Lavori al giorno',
    longestVideo: 'Video più lungo',
    clipsPerJob: 'Clip per lavoro',
    outputQuality: 'Qualità della clip fino a',
    unlimited: 'Illimitato',
  },
  app: {
    title: 'I tuoi limiti Highlight',
    jobsUsed: fillPluralForms({
      one: '{used} di {count} lavoro di clip usato questo mese',
      other: '{used} di {count} lavori di clip usati questo mese',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} lavoro di clip usato questo mese, senza limite mensile',
      other: '{count} lavori di clip usati questo mese, senza limite mensile',
    }),
    longestVideo: 'Video più lungo: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'Fino a {count} clip per lavoro',
      other: 'Fino a {count} clip per lavoro',
    }),
    jobsPerDay: fillPluralForms({
      one: 'Fino a {count} lavoro al giorno',
      other: 'Fino a {count} lavori al giorno',
    }),
    comparedToggle: 'Confronta i piani',
    comparedIntro: 'I limiti Highlight di ogni piano. Il tuo piano è segnato.',
    comparedCaption: 'Limiti Highlight per piano',
    columnPlan: 'Piano',
    columnJobs: 'Lavori al mese',
    columnVideo: 'Video più lungo',
    columnClips: 'Clip per lavoro',
    unlimited: 'Illimitato',
    yourPlan: 'Il tuo piano',
    loading: 'Caricamento dei piani…',
    error: 'Al momento non è stato possibile caricare il confronto dei piani.',
    planLink: 'Vedi il tuo piano e le opzioni di upgrade',
  },
};
