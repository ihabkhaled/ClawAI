import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatIt: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'Ricerca approfondita',
    tooltip: 'Un lungo rapporto con fonti citate, da molte fonti. Funziona in background.',
  },
  blocked: {
    planOff: 'Non è nel tuo piano',
    noCreditOrLimit: 'Non hai credito né limite mensile',
    emailNotVerified: 'Prima verifica la tua email',
    accountTooNew: 'Disponibile quando l’account ha un giorno',
    planUnreadable: 'Al momento non disponibile',
  },
  gate: {
    paidTitle: 'Questo lavoro costa {price}, addebitati sul tuo credito',
    paidBody:
      'Hai usato i lavori di ricerca approfondita del mese. Questo lavoro viene addebitato {price} sul tuo credito, e solo se parte.',
    warnTitle: 'Prima di iniziare',
    warnBody: 'Questo lavoro usa uno dei tuoi lavori di ricerca approfondita mensili.',
    noCreditTitle: 'Non hai credito né limite mensile',
    noCreditBody:
      'Hai usato i lavori di ricerca approfondita del mese e non hai credito. Aggiungi credito per eseguirne un altro.',
    blockedTitle: 'La ricerca approfondita non è disponibile',
    weakModel:
      'Questo modello potrebbe essere troppo piccolo per un rapporto lungo (finestra di contesto piccola, limite di output basso o lento). Un modello più forte scrive un rapporto più completo.',
    allowanceShort:
      'La quota di IA rimasta potrebbe non coprire l’intero rapporto. Scegli un rapporto più breve o un altro modello, o riprova più tardi.',
    weakModelName: 'Potrebbe scrivere un rapporto breve: {model}',
    smallerReport: 'Scrivi un rapporto più breve',
    slowStreaming:
      'Questo modello scrive lentamente, quindi un rapporto lungo richiederà molto tempo.',
    reportWords: 'Il rapporto sarà di circa {words} parole.',
    smallerReportWords: 'Scrivi un rapporto più breve (circa {words} parole)',
    useModel: 'Scrivilo con {model}',
    topUp: 'Aggiungi credito',
    payAndStart: 'Paga {price} e avvia',
    startAnyway: 'Avvia comunque',
    smallOutput:
      'Questo modello ha un limite di output piccolo, quindi il rapporto può risultare breve.',
    unknownLimits:
      'I limiti di questo modello non sono noti, quindi il rapporto può risultare breve.',
  },
  suggestion: {
    title: 'Eseguire una ricerca approfondita su questo?',
    usesOne: 'Usa uno dei tuoi lavori di ricerca approfondita mensili.',
    run: 'Esegui ricerca approfondita',
  },
  card: {
    title: 'Ricerca approfondita',
    queuePosition: 'In coda: posizione {position}',
    counters: '{searches} ricerche, {pages} pagine lette, {sources} fonti',
    canLeave: 'Puoi lasciare questa pagina. Ti avviseremo al termine.',
    openPage: 'Apri la ricerca approfondita',
    cancelled: 'Questo lavoro è stato annullato.',
    failed: 'Non è stato possibile completare questo lavoro.',
    loadFailed: 'Impossibile caricare l’avanzamento.',
    missing: 'Questo lavoro non è più disponibile.',
    stopWriting: 'Interrompi la scrittura',
    stopHint: 'Le sezioni finite vengono mantenute e il rapporto è segnato come parziale.',
    stopFailed: 'Impossibile fermare il rapporto.',
    sections: '{done} sezioni su {total} scritte',
  },
  stage: {
    planning: 'Pianificazione delle domande',
    searching: 'Ricerca',
    reading: 'Lettura delle pagine',
    notes: 'Presa di appunti',
    gaps: 'Colmare le lacune',
    writing: 'Scrittura del rapporto',
    done: 'Fatto',
  },
  cancel: {
    button: 'Annulla',
    title: 'Annullare questo lavoro?',
    body: 'Il lavoro si interrompe ora. Se ha già effettuato ricerche, annullare non elimina l’addebito: un lavoro a pagamento viene addebitato e uno incluso viene conteggiato. Non compensiamo un lavoro che scegli di interrompere. Se non ha ancora cercato, non viene consumato nulla.',
    confirm: 'Annulla lavoro',
    keep: 'Lascia in esecuzione',
    failed: 'Impossibile annullare il lavoro.',
  },
  report: {
    title: 'Rapporto di ricerca approfondita',
    partial: 'Questo rapporto è più breve del previsto. Include le fonti trovate.',
    coverage:
      '{searches} ricerche eseguite, {links} link visti, {pages} pagine lette ({notOpened} non aperte). Lingue: {languages}.',
    coverageReplaced:
      '{replaced} delle pagine lette sono state lette in un altro modo: un feed, un’API aperta, un servizio di lettura o una copia d’archivio.',
    notOpened: 'Impossibile aprire',
    sourcesOnly:
      'Nessun modello ha potuto scrivere il rapporto. Le fonti raccolte sono qui sotto. Questo lavoro non è stato conteggiato e non ti è stato addebitato nulla.',
    noLanguages: 'non registrate',
    summarize: 'Riassumi',
    sources: 'Fonti ({count})',
    showAll: 'Mostra tutte ({count})',
    summaryFailed: 'Impossibile scrivere il riassunto.',
  },
  ownership: {
    state: 'Statale',
    mainstream: 'Media tradizionali',
    independent: 'Indipendente',
    unknown: 'Senza etichetta',
  },
  route: {
    live: 'Letta in diretta',
    feed: 'Da un feed',
    api: 'Da un’API aperta',
    vendor: 'Tramite un servizio di lettura',
    archive: 'Da una copia d’archivio',
    snippet: 'Solo estratto',
  },
  errors: {
    disclosureConsent:
      'Questa domanda contiene dati sensibili. Inviala di nuovo e conferma che possono essere inviati.',
    disclosureCredential:
      'Questa domanda contiene una password o una chiave. Rimuovila e invia di nuovo.',
    consentRequired:
      'Il prezzo o il tuo conteggio mensile è cambiato. Scegli ricerca approfondita e invia di nuovo.',
    refused: 'La ricerca approfondita non ha potuto avviare questo lavoro.',
    unavailable:
      'Non abbiamo potuto confermare se il lavoro è partito. Premi di nuovo: la stessa richiesta non viene mai addebitata due volte.',
    modelRequired: 'Scegli un modello per scrivere il rapporto, poi invia di nuovo.',
    modelNotAllowed: 'Questo modello non è disponibile per te nella ricerca approfondita.',
    allowanceTooSmall:
      'La quota di IA rimasta è troppo piccola per scrivere un rapporto. Scegli un altro modello o riprova più tardi.',
    writerAllowanceExhausted:
      'La tua quota di IA per questo modello è esaurita, quindi non è stato possibile scrivere il rapporto. Scegli un modello incluso, aggiungi credito o attendi il ripristino del limite. Non è stato speso nulla.',
    notAvailableHere: 'La ricerca approfondita può partire solo da un normale messaggio di chat.',
    rerunNotSupported:
      'Un messaggio di ricerca approfondita non può essere rigenerato né modificato. Invia un nuovo messaggio.',
    reportNotFinished: 'Il rapporto non è ancora finito.',
    admissionUnavailable:
      'La ricerca approfondita non ha potuto verificare il tuo piano. Non è stato addebitato nulla. Riprova tra poco.',
    requestKeyTaken:
      'Questa richiesta è già stata usata per un altro lavoro. Inviala di nuovo come nuovo messaggio.',
  },
  summarizePrompt: 'Riassumi brevemente il rapporto di ricerca approfondita qui sopra.',
};
