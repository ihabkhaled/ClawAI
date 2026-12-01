import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsIt: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Costi vocali' },
  title: 'Costi della trascrizione vocale',
  description:
    "Quanto la piattaforma ha pagato per la trascrizione vocale senza addebitarlo a nessun utente. L'audio di Live Intelligence e Highlight Studio è conteggiato nelle rispettive pagine di amministrazione, salvo quando la risposta non è mai arrivata.",
  periodLabel: 'Periodo',
  periodDays: 'Ultimi {days} giorni',
  periodNote: 'I giorni sono calcolati in UTC.',
  loading: 'Caricamento dei costi…',
  error: 'Impossibile caricare i costi.',
  empty: 'In questo periodo non ci sono costi di trascrizione per la piattaforma.',
  help: 'Troncate, bloccate, risposta mai ricevuta e altri errori formano insieme tutte le chiamate. Una chiamata stimata non ha mai risposto: il suo costo è il massimo possibile ed è contata anche in una di quelle colonne.',
  totals: {
    cost: 'Costo piattaforma',
    calls: 'Chiamate',
    failed: 'Altri errori',
    cutOff: 'Troncate',
    blocked: 'Bloccate',
    undelivered: 'Risposta mai ricevuta',
    estimated: 'Stimate',
    estimatedCost: '{cost} del totale è stimato',
    unknownCalls: 'Chiamate senza costo noto: {count}',
  },
  tables: {
    byDay: 'Per giorno',
    bySource: 'Per origine',
    byProvider: 'Per fornitore',
    byModel: 'Per modello',
    day: 'Giorno',
    source: 'Origine',
    provider: 'Fornitore',
    model: 'Fornitore e modello',
  },
  sources: {
    TRANSCRIPTION: 'File caricati e audio dei video',
    TRANSCRIPTION_READ: 'Letture di contenuti multimediali',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Registrazioni di ricerca',
  },
};
