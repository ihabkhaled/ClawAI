import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernanceIt: ResearchGovernanceLocaleTranslation = {
  title: 'Budget di ricerca',
  description:
    'Quanto può andare in profondità la ricerca, quanto può spendere ogni piano, quanto è costata e come stanno i fornitori di ricerca.',
  loadFailed: 'Impossibile caricare le impostazioni di ricerca.',
  saved: 'Salvato.',
  saving: 'Salvataggio…',
  saveSettings: 'Salva profondità e prezzi',
  levelName: 'Livello {level}',
  errors: {
    invalid:
      'Controlla i numeri. Un livello più profondo non può avere meno query o pagine del precedente.',
    saveFailed: 'Impossibile salvare la modifica. Riprova.',
  },
  depth: {
    title: 'Livelli di profondità',
    description:
      'Cosa può fare una esecuzione di ricerca a ogni livello. I livelli 4 e 5 sono quelli profondi: ognuna conta tra le esecuzioni profonde mensili del piano.',
    level5: 'Consenti il livello 5',
    level5Hint:
      'Disattivato per impostazione predefinita. Finché è disattivato, il livello 5 viene eseguito come livello 4 per tutti, amministratori compresi.',
    speech: 'Trascrivi audio e video collegati',
    speechHint:
      'Quando un utente inserisce il link di un file audio o video, la ricerca può leggerlo con il riconoscimento vocale. Il costo è a tuo carico, all’utente non viene addebitato nulla. Limiti: 10 minuti e 20 MB per file, 0,15 $ per file e 1 $ al giorno per tutti insieme, più i minuti del piano qui sopra.',
    platformContent: 'Leggi le pagine pubbliche delle piattaforme note',
    platformContentHint:
      "Quando un utente collega una pagina pubblica di una piattaforma supportata, o la ricerca ne trova una, viene letta con l'adattatore proprio della piattaforma. Disattivato: queste pagine sono lette come qualsiasi altra pagina.",
    fallback: 'Livello massimo per un piano senza limiti propri',
    queries: 'Query',
    pages: 'Pagine',
    reset: 'Ripristina i livelli integrati',
  },
  prices: {
    title: 'Prezzi stimati',
    description:
      'La tua stima del costo di una chiamata, in dollari USA. I costi e i budget usano questi valori; non sono fatture dei fornitori. Vuoto significa gratis.',
    search: 'Chiamata di ricerca {provider} (USD)',
    platform: 'Chiamata API di una piattaforma (USD)',
    fetch: 'Recupero di una pagina (USD)',
    extract: 'Estrazione di una pagina (USD)',
    claimCheckDailyCap:
      'Modello di confronto delle fonti: limite giornaliero della piattaforma (USD, 0 = disattivato)',
  },
  plans: {
    title: 'Limiti per piano',
    description:
      'Livello massimo, esecuzioni profonde per utente al mese e un budget mensile facoltativo per utente. Esaurito il budget, quell’utente ha solo ricerche rapide fino al mese successivo. Un messaggio con ricerca può usare una esecuzione per ciclo.',
    maxDepth: 'Livello massimo',
    deepRuns: 'Esecuzioni profonde al mese',
    mediaMinutes: 'Minuti di contenuti collegati al mese',
    budget: 'Budget mensile (USD, vuoto = nessuno)',
    remove: 'Rimuovi i limiti di {plan}',
    add: 'Aggiungi un piano',
    empty: 'Nessun piano ha ancora limiti propri.',
    needsPlanAccess: 'Per aggiungere un piano serve il permesso di gestire i piani.',
  },
  costs: {
    title: 'Costo della ricerca',
    description:
      'Chiamate andate a buon fine e il loro costo stimato. Mesi e giorni sono contati in UTC.',
    byUser: 'Per utente',
    byThread: 'Per Thread',
    window: 'Periodo',
    lastDays: 'Giorni: {days}',
    loadFailed: 'Impossibile caricare il costo della ricerca.',
    empty: 'Nessuna ricerca in questo periodo.',
    noPrices:
      'Non è impostato alcun prezzo, quindi ogni stima è zero. I conteggi delle chiamate sono comunque esatti.',
    totals:
      'Esecuzioni: {runs} · Profonde: {deepRuns} · Chiamate di ricerca: {searches} · Pagine lette: {pages} · Costo stimato: {estimate}',
    owner: 'Utente {user}',
    jobRef: 'Attività in background {ref}',
    col: {
      user: 'Utente',
      thread: 'Thread o attività',
      runs: 'Esecuzioni',
      deepRuns: 'Profonde',
      searches: 'Ricerche',
      pages: 'Pagine',
      estimate: 'Costo stimato',
    },
  },
  health: {
    title: 'Stato dei fornitori di ricerca',
    description:
      'Conteggi dall’ultimo avvio del servizio di ricerca. Lo storico è nella dashboard di ricerca in Grafana.',
    refresh: 'Aggiorna',
    loadFailed: 'Impossibile caricare lo stato dei fornitori.',
    empty: 'Nessun fornitore di ricerca configurato.',
    breakerOpen: 'In pausa dopo errori',
    on: 'Attivo',
    off: 'Spento',
    noCalls: 'Ancora nessuna chiamata',
    col: {
      name: 'Fornitore',
      state: 'Stato',
      ok: 'Riuscite',
      failed: 'Fallite',
      timeout: 'Scadute',
      skipped: 'Saltate',
      failureRate: 'Tasso di errore',
    },
  },
};
