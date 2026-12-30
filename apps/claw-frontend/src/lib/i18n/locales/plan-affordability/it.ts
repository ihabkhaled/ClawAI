import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityIt: PlanAffordabilityTranslation = {
  title: 'Modelli che ogni piano può permettersi',
  description:
    'Un piano mostra un modello solo se il suo credito mensile per i modelli ne compra abbastanza token. Il piano più caro mostra tutti i modelli. Le tue eccezioni prevalgono. Anche il credito acquistato e non ancora speso da un utente conta per lui.',
  link: 'Modelli accessibili',
  ruleOff: 'La regola è spenta: per ora nessun piano perde modelli. Attivala nelle Impostazioni.',
  ruleOn: 'La regola è attiva. Questi modelli ora sono nascosti.',
  tokensLabel: 'Token che il credito deve comprare',
  inputShareLabel: 'Quota di input nel prezzo combinato (%)',
  periodLabel: 'Periodo (giorni)',
  preview: 'Anteprima',
  settingsLink: 'Apri le impostazioni',
  pricesUnavailable:
    'Impossibile leggere il listino, quindi i modelli nascosti non si possono elencare. Finché la regola è attiva e mancano i prezzi, i piani con un limite di spesa non hanno alcun modello.',
  topPlan: 'Piano più caro: mostra tutti i modelli.',
  budget: 'Credito modelli al mese: {amount}',
  noLimit: 'Nessun limite di spesa: mostra tutti i modelli.',
  hiddenTitle: 'Modelli nascosti ({count})',
  noneHidden: 'Nessun modello è nascosto.',
  buys: 'compra {tokens} di {needed} token',
  hiddenByAdmin: 'nascosto da te',
  alwaysShow: 'Mostra sempre',
  alwaysHide: 'Nascondi sempre un modello',
  overridesTitle: 'Le tue eccezioni',
  remove: 'Rimuovi',
  automatic: 'Automatico',
  show: 'Mostra sempre',
  hide: 'Nascondi sempre',
  saved: 'Salvato',
  error: 'Qualcosa è andato storto',
  loading: 'Caricamento…',
};
