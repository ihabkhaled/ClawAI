import type { FeatureAccessTranslation } from '@/types/feature-access-i18n.types';

export const featureAccessIt: FeatureAccessTranslation = {
  names: {
    LIVE_VIDEOS: 'Dirette e video',
    HIGHLIGHTS: 'Studio dei momenti migliori',
    THREAD_GENERATION: 'Creazione di Thread',
  },
  state: { ENABLED: 'Inclusa', LOCKED: 'Bloccata (offerta di upgrade)', HIDDEN: 'Nascosta' },
  reason: {
    ROLE: 'Il ruolo del tuo account non la include.',
    PLAN_LOCKED: 'Il tuo piano non la include.',
    PLAN_HIDDEN: 'Non è disponibile nel tuo piano.',
    PLATFORM_CLOSED: 'Al momento è disattivata.',
  },
  locked: {
    navHint: 'Bloccata nel tuo piano',
    title: '{feature} è bloccata nel tuo piano',
    description:
      'Passa a un piano superiore per avviare nuovi lavori. Quello che hai già creato resta tuo.',
    upgrade: 'Vedi i piani',
    dialogTitle: 'Cambia piano per usare {feature}',
    later: 'Non ora',
  },
  hidden: {
    keepTitle: 'Non puoi avviare nuovi lavori in {feature}',
    keepDescription:
      'Quello che hai già creato resta qui: puoi aprirlo, scaricarlo, ritirarlo ed eliminarlo.',
    pageTitle: 'Questa pagina non è disponibile',
    pageDescription: '{feature} non è disponibile per questo account.',
    back: 'Torna alla dashboard',
  },
  unknown: {
    title: 'Non è stato possibile verificare il tuo accesso',
    description: 'Riprova tra un momento. Non è cambiato nulla.',
  },
  plan: {
    included: 'inclusa',
    notIncluded: 'non inclusa',
    threadsUnlimited: 'illimitati',
    threadsNone: 'non inclusa',
    threadsPerMonth: '{count} al mese',
    threadsTotal: '{total} in totale',
    threadsPerMonthAndTotal: '{count} al mese, {total} in totale',
  },
  usage: {
    title: 'Funzioni del prodotto',
    liveMinutes: '{used} di {total} minuti gratuiti usati questo mese',
    jobsOfLimit: '{used} di {limit} video questo mese',
    jobsUnlimited: '{used} video questo mese, senza limite mensile',
    threadsOfLimit: '{used} di {limit} Thread questo mese',
    threadsOfTotal: '{used} di {limit} Thread in totale',
    threadsUnlimited: '{used} Thread, senza limite',
    locked: 'Bloccata nel tuo piano: vedi i piani',
    unavailable: 'Caricamento non riuscito. Riprova più tardi.',
    manageLive: 'Gestisci le dirette precedenti',
    manageHighlights: 'Gestisci le clip create in precedenza',
  },
  threads: {
    revisionUnavailable:
      'Creare una nuova versione non è disponibile per il tuo account, quindi il suggerimento non può essere applicato. Puoi comunque rifiutarlo.',
  },
  chat: {
    localOnlyPicker:
      'Questa conversazione è solo locale, quindi vengono proposti solo i modelli di questo server.',
  },
  admin: {
    planSection: 'Funzioni del prodotto',
    planSectionHelp:
      'Attiva, bloccata con offerta di upgrade o nascosta. Anche il ruolo deve consentirla; gli amministratori possono sempre.',
    threadsPerMonth: 'Thread al mese',
    threadsLifetime: 'Thread in totale (per tutta la vita dell’account)',
    threadsHelp:
      'Solo questi due numeri limitano la creazione di Thread. Vuoto: nessun tetto; 0: nessuno.',
    noCap: 'Nessun tetto',
    threadAllowanceInvalid: 'Inserisci un numero intero da 0 a 100000 o lascia vuoto.',
    byPlanTitle: 'Accesso per piano',
    byPlanHelp: 'Cosa offre ogni piano attivo. Quanto già creato resta gestibile.',
    needsPlanPermission:
      'Modificare l’accesso dei piani richiede il permesso di gestione dei piani.',
    loadError: 'Impossibile caricare questo elenco.',
    planSaved: 'Accesso del piano salvato.',
    planSaveError: 'Impossibile salvare l’accesso del piano.',
    ownLimits: 'Ha limiti propri qui sotto',
    sharedLimits: 'Usa i limiti predefiniti',
    addLimits: 'Aggiungi limiti propri',
    stateFor: '{feature} in {plan}',
    byRoleTitle: 'Accesso per ruolo',
    byRoleHelp:
      'Sola lettura. Il ruolo deve concedere la funzione oltre al piano; modificalo nell’editor dei ruoli.',
    needsRolePermission: 'Vedere i ruoli richiede il permesso di gestione dei permessi.',
    alwaysAllowed: 'Sempre consentito',
    roleAllowed: 'Consentito',
    roleDenied: 'Non consentito',
  },
  lookup: {
    title: 'Cerca un utente',
    help: 'Incolla l’id utente dalla pagina Utenti.',
    userId: 'Id utente',
    search: 'Cerca',
    invalidId: 'Un id utente ha solo lettere, numeri, trattini e trattini bassi.',
    error: 'Impossibile caricare l’utilizzo. Controlla l’id.',
    planUnknown:
      'Il servizio account non ha indicato il piano, quindi i suoi numeri non sono mostrati.',
    unknown: 'Sconosciuto',
    allowed: 'Consentito',
    denied: 'Non consentito',
    minutes: '{count} min',
    months: 'Mesi recenti',
    monthRow: '{month}: {free} min gratuiti, {paid} min a pagamento',
    recentJobs: 'Lavori recenti',
    jobRow: '{id}: {status}, {charged} addebitati',
    fields: {
      plan: 'Piano',
      access: 'Accesso',
      freeMinutesPerMonth: 'Minuti gratuiti al mese',
      paidPerMinute: 'Prezzo per minuto a pagamento',
      recordedVideoMax: 'Video registrato più lungo',
      concurrentSessions: 'Sessioni contemporanee',
      openSessions: 'Sessioni aperte ora',
      chargedThisMonth: 'Addebitato a {month}',
      jobsThisMonth: 'Video questo mese',
      jobsDay: 'Video nelle ultime 24 ore',
      activeJobs: 'Lavori in corso',
      probesToday: 'Controlli sorgente oggi',
      storedClips: 'Clip archiviate',
      platformCost: 'Costo piattaforma questo mese',
    },
  },
  liveAdmin: {
    planLimitsHelp:
      'Gli ultimi due campi di ogni piano sono facoltativi: vuoti usano i valori di piattaforma qui sotto.',
    planRecordedVideo: 'Video registrato più lungo (minuti)',
    planConcurrentSessions: 'Dirette contemporanee',
    platformValue: 'Valore di piattaforma',
    recordedVideoMax: 'Video registrato più lungo, piattaforma (minuti, 0 = disattivato)',
    visionBilling: 'Fatturazione della visione',
    visionActualCost: 'Addebita il costo effettivo',
    visionIncluded: 'Inclusa nel prezzo al minuto',
    twitchClientId: 'Id client Twitch',
    twitchHelp: 'Solo lettere e numeri. Vuoto usa il valore impostato sul server.',
    contextTitle: 'Scheda di contesto con ricerca',
    contextHelp: 'ClawAI paga queste chiamate ai modelli, quindi i budget si impostano qui.',
    contextEnabled: 'Mostra la scheda di contesto',
    context: {
      maxKeywords: 'Parole chiave (da {min} a {max})',
      maxQueries: 'Ricerche (da {min} a {max})',
      researchDepth: 'Profondità della ricerca (da {min} a {max})',
      refreshSeconds: 'Aggiorna ogni, secondi (da {min} a {max})',
      minTranscriptChars: 'Caratteri di trascrizione prima della prima scheda (da {min} a {max})',
    },
    conflictTitle: 'Qualcuno ha salvato prima una versione più recente',
    conflictDescription:
      'Le tue modifiche sono ancora qui ma non sono state salvate. Annotale e carica l’ultima versione.',
    reload: 'Carica l’ultima versione',
  },
  highlightAdmin: {
    freeAndProbesTitle: 'Lavori gratuiti e controlli sorgente',
    rollbackWarning:
      'Vuoto usa il valore predefinito del server in grigio. Impostali solo quando non dovrai più tornare a un server precedente: un server più vecchio rifiuta una versione che li contiene.',
    freeDailyBudget: 'Spesa della piattaforma per lavori gratuiti al giorno (USD)',
    probesPerDay: 'Controlli sorgente per utente al giorno',
    freeCostToday: 'Costo dei lavori gratuiti oggi',
  },
  youtubeSetup: {
    notConfigured: 'Non configurata: in attesa di id client e segreto Google',
    configuredOff: 'Configurata, disattivata',
    ready: 'Configurata e attivata',
    missingEncryption:
      'Il server non ha una chiave di cifratura, quindi non può salvare un segreto.',
    missingClientId: 'Manca l’id client OAuth.',
    missingSecret: 'Il segreto client manca o va inserito di nuovo.',
    missingRedirect:
      'L’indirizzo del server è cambiato: salva di nuovo l’app e aggiorna l’URI di reindirizzamento in Google.',
    policyUploadsOff:
      'I caricamenti sono ancora disattivati nella policy sopra: attivali quando l’app è pronta.',
    stepsTitle: 'Configurazione in Google Cloud',
    step1: 'Crea o scegli un progetto nella console Google Cloud e attiva YouTube Data API v3.',
    step2:
      'Configura la schermata di consenso OAuth e aggiungi i due ambiti youtube.upload e youtube.readonly.',
    step3: 'Crea un client OAuth di tipo applicazione web.',
    step4: 'Aggiungi l’indirizzo di reindirizzamento qui sotto tra gli URI autorizzati.',
    step5: 'Incolla qui id e segreto del client, attiva l’app e salva.',
    step6:
      'Attiva i caricamenti YouTube nella policy. Google potrebbe dover verificare l’app prima che la colleghino molti utenti.',
  },
  rbac: {
    signOutWarning:
      'Salvare un nuovo ruolo disconnette l’utente da tutti i dispositivi. Rientrerà con i nuovi permessi.',
    rolePickerUnavailable: 'Cambiare ruoli richiede il permesso di gestione dei permessi.',
    changeRoleTitle: 'Cambiare il ruolo di {user}?',
    changeRoleConfirm: 'Cambia ruolo',
    copyFromUser: 'Copia dal ruolo User',
  },
  longContext: {
    title: 'Prezzo per prompt lunghi',
    help: 'Oltre la soglia l’intera richiesta è addebitata a queste tariffe. Lascia vuoto se non esiste un prezzo a parte.',
    threshold: 'Soglia (token del prompt)',
    input: 'Input per milione di token (USD)',
    cachedInput: 'Input in cache per milione (USD, facoltativo)',
    output: 'Output per milione di token (USD)',
    thresholdInvalid: 'Inserisci un numero intero di token, almeno 1.',
    allThree: 'Il prezzo per prompt lunghi richiede soglia, tariffa di input e di output.',
  },
  errors: {
    FEATURE_NOT_PERMITTED: 'Il ruolo del tuo account non lo consente.',
    FEATURE_NOT_IN_PLAN: 'Il tuo piano non lo include. Cambia piano per usarlo.',
    FEATURE_PLATFORM_CLOSED: 'Questa funzione è disattivata al momento.',
    FEATURE_ACCESS_UNAVAILABLE:
      'Non è stato possibile verificare il tuo accesso. Riprova tra un momento.',
    sessionDetached: 'L’analisi IA si è fermata',
    LIVE_SESSION_LIMIT:
      'Hai già il massimo di dirette contemporanee del tuo piano. Chiudine una e riprova.',
    ROLE_NOT_ASSIGNABLE: 'Questo ruolo non può essere assegnato agli utenti.',
    ROLE_HAS_USERS: 'Ci sono ancora utenti con questo ruolo. Assegnane prima un altro.',
    ROLE_SLUG_TAKEN: 'Un altro ruolo usa già questo identificativo.',
    ROLE_SYSTEM_PROTECTED: 'Un ruolo predefinito non si può modificare così.',
    ROLE_ADMIN_LOCKOUT:
      'Dopo questa modifica nessuno potrebbe più gestire i ruoli, quindi è stata rifiutata.',
  },
};
