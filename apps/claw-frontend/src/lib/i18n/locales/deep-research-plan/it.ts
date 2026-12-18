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
    priceLabel: 'Prezzo di un lavoro oltre la quota mensile (USD)',
    pricePlaceholder: 'Uguale al prezzo globale',
    priceHelp:
      'Lascia vuoto per usare il prezzo globale delle Impostazioni. Un prezzo qui vale solo per questo piano e l’utente lo vede prima di accettare.',
    priceInvalid: 'Inserisci un prezzo da 0,10 a 50, oppure lascia vuoto per il prezzo globale.',
    sizeMeans:
      'Oggi questa dimensione consente fino a {searches} ricerche, {pages} pagine e {minutes} minuti per lavoro.',
    sizeMeansUnknown:
      'Cosa consente ogni dimensione si imposta in Impostazioni, Ricerca (limiti di dimensione del lavoro).',
  },
};
