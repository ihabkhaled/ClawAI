import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

export const researchCatalogToolsIt: ResearchCatalogToolsTranslation = {
  importer: {
    title: 'Importa i risultati del sondaggio',
    hint: 'Incolla i risultati dello strumento di sondaggio o scegli un file: un oggetto JSON per riga, oppure un documento con un elenco "sites". Fino a 500 siti. Il contenuto passa una scansione di sicurezza prima di leggere o salvare qualsiasi cosa, e l’importazione viene registrata nel log di audit.',
    pasteLabel: 'Risultati',
    pastePlaceholder: '{"domain":"example.com","verdict":"READ_FEED"}',
    fileLabel: 'Oppure scegli un file',
    preview: 'Anteprima',
    importNow: 'Importa',
    clear: 'Cancella',
    working: 'Controllo in corso…',
    summary: '{count} siti controllati: {known} sono nel catalogo, {unknown} no.',
    errorsFound: '{count} righe hanno un problema. Correggile e rifai l’anteprima.',
    lineProblem: 'Riga {line}: {problem}',
    nothingToRead: 'Non c’è ancora nulla da leggere.',
    done: '{updated} siti aggiornati. {unknown} non erano nel catalogo e sono stati esclusi.',
    unknownList: 'Non nel catalogo: {domains}',
    problems: {
      INVALID_JSON: 'Questa riga non è JSON valido.',
      NOT_AN_OBJECT: 'Questa riga non è un oggetto sito.',
      DOMAIN_MISSING: 'Il dominio manca o non è un nome di dominio.',
      VERDICT_INVALID: 'Il verdetto manca o il catalogo non lo conosce.',
      DUPLICATE_DOMAIN: 'Questo dominio compare già in una riga precedente.',
      TOO_MANY_LINES: 'Più di 500 siti. Invia il resto in una seconda importazione.',
    },
    failures: {
      REFUSED:
        'La scansione di sicurezza ha rifiutato questo contenuto. Non è stato salvato nulla.',
      SCANNER_DOWN:
        'La scansione di sicurezza non ha potuto rispondere, quindi non è stato salvato nulla. Riprova più tardi.',
      TOO_LARGE: 'È troppo grande. Dividilo in importazioni più piccole.',
      FAILED: 'L’importazione non è riuscita. Non è stato salvato nulla.',
    },
  },
  probeRun: {
    title: 'Sonda l’intero catalogo',
    description:
      'Il worker visita i siti sondati da più tempo, pochi alla volta e con garbo, e registra ciò che riesce a leggere. I limiti e l’opzione notturna sono nelle impostazioni, gruppo "Source catalogue".',
    countryLabel: 'Solo questo paese (facoltativo)',
    start: 'Avvia un sondaggio',
    starting: 'Avvio…',
    cancel: 'Annulla il sondaggio',
    progress: '{done} siti visitati su {total}: {readable} leggibili, {failed} non leggibili.',
    noRuns: 'Nessun sondaggio è ancora stato eseguito.',
    startFailed:
      'Il sondaggio non è stato avviato. Potrebbe essercene già uno in corso, o nessun sito corrisponde.',
    nightly: 'Avviato dal sondaggio notturno',
    stopping: 'Si ferma dopo il lotto in corso…',
    statuses: {
      QUEUED: 'In attesa del worker',
      RUNNING: 'In corso',
      COMPLETED: 'Concluso',
      CANCELLED: 'Annullato',
      FAILED: 'Non riuscito',
    },
  },
  block: {
    title: 'Bloccato da ogni lettura',
    description:
      'Un dominio aggiunto qui, con tutti i suoi sottodomini, viene rifiutato subito da ogni lettore. Da usare per le richieste di rimozione. Le sue righe del catalogo vengono disattivate e le pagine salvate eliminate.',
    domainLabel: 'Dominio',
    reasonLabel: 'Motivo',
    referenceLabel: 'Riferimento della richiesta (facoltativo)',
    add: 'Blocca questo dominio',
    remove: 'Rimuovi il blocco',
    empty: 'Nessun dominio è bloccato.',
    loadFailed: 'Impossibile caricare l’elenco dei blocchi.',
    exists: 'Questo dominio è già bloccato.',
    failed: 'La modifica non è stata salvata.',
    columns: {
      domain: 'Dominio',
      reason: 'Motivo',
      reference: 'Riferimento',
      added: 'Aggiunto',
      actions: 'Azioni',
    },
  },
};
