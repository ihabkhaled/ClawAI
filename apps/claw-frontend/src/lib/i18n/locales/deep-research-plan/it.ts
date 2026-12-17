import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanIt: DeepResearchPlanTranslation = {
  line: {
    limited: 'Ricerche approfondite al mese: {count}',
    limitedWithPrice: 'Ricerche approfondite al mese: {count}, poi {price} ciascuna',
    unlimited: 'Ricerca approfondita illimitata',
  },
  admin: {
    jobsPerMonth: 'Ricerche approfondite al mese',
    jobSize: 'Dimensione di una ricerca approfondita',
    sizeStandard: 'Standard',
    sizeLarge: 'Grande',
    help: 'Vuoto significa nessun limite; 0 significa nessuna. Le ricerche grandi leggono e studiano più pagine.',
    jobsInvalid: 'Inserisci un numero intero da 0 a 100000, oppure lascia vuoto per nessun limite.',
  },
};
