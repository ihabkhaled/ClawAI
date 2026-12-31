import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanIt: DeepResearchPlanTranslation = {
  line: {
    credit: 'Ricerca approfondita: paghi a consumo con il tuo credito',
    creditKept:
      'Ricerca approfondita: paghi a consumo con il tuo credito. Giorni di conservazione dei rapporti: {days}',
    creditKeptForever:
      'Ricerca approfondita: paghi a consumo con il tuo credito. Nessuna scadenza automatica',
    limited: 'Lavori di ricerca approfondita al mese: {count}',
    limitedWithPrice: 'Lavori di ricerca approfondita al mese: {count}, poi {price} ciascuno',
    unlimited: 'Ricerca approfondita illimitata',
  },
  admin: {
    startAllowed: 'Può avviare la ricerca approfondita (pagata dal credito)',
    startAllowedHelp:
      'Vale quando la ricerca approfondita si paga dal credito. I piani gratuiti e di prova non possono mai avviarla.',
    retentionDays: 'Giorni di conservazione di un rapporto',
    retentionHelp:
      'Vuoto usa il valore predefinito del piano; 0 significa nessuna scadenza automatica. Una modifica vale solo per i lavori successivi.',
    retentionForever: 'Nessuna scadenza automatica.',
    retentionInvalid: 'Inserisci un numero intero da 0 a 3650 o lascia vuoto.',
    jobsPerMonth: 'Lavori di ricerca approfondita al mese',
    maxCostPerJob: 'Budget di ricerca per lavoro (USD)',
    maxCostHelp:
      'Il massimo che un lavoro incluso può spendere, in dollari USA. Il lavoro si ferma lì e scrive comunque il rapporto. Vuoto usa il valore predefinito della piattaforma.',
    maxCostInvalid: 'Inserisci un importo da 0,10 a 50 dollari o lascia vuoto.',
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
