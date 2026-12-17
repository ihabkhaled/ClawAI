import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanIt: DeepResearchPlanTranslation = {
  line: {
    limited: 'Lavori di ricerca approfondita al mese: {count}',
    limitedWithPrice: 'Lavori di ricerca approfondita al mese: {count}, poi {price} ciascuno',
    unlimited: 'Ricerca approfondita illimitata',
  },
  admin: {
    jobsPerMonth: 'Lavori di ricerca approfondita al mese',
    jobSize: 'Dimensione di un lavoro di ricerca approfondita',
    sizeStandard: 'Standard',
    sizeLarge: 'Grande',
    help: 'Vuoto significa nessun limite; 0 significa nessuno. I lavori grandi leggono e studiano più pagine.',
    jobsInvalid: 'Inserisci un numero intero da 0 a 100000, oppure lascia vuoto per nessun limite.',
  },
};
