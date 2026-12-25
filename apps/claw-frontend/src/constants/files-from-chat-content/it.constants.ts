import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const IT_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary:
    'Chiedi in poche parole di scrivere, convertire, tagliare, unire, tradurre o confrontare file e ricevi un file vero in chat.',
  page: {
    seo: {
      title: 'Crea, converti e modifica file in chat',
      description:
        'Bastano poche parole per ricevere un file vero: nuovi documenti, conversioni, tagli, unioni, testo dalle scansioni, traduzione di documenti interi e invii che confermi tu.',
      keywords: [
        'convertire file in chat',
        'convertitore di file AI',
        'modificare documenti con AI',
      ],
    },
    eyebrow: 'Funzione',
    title: 'Crea, converti e modifica file in chat',
    summary:
      'Allega un file o parti da zero, di’ in poche parole che cosa ti serve e un file vero torna nella conversazione. ClawAI scrive file nuovi, converte e modifica quelli che hai e ti dice chiaramente quando non può.',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: 'Bastano poche parole',
        paragraphs: [
          'Non serve una richiesta lunga. ClawAI legge le tue parole insieme a ciò che hai allegato e a quanto già detto in chat, capisce il file, il lavoro e il formato e ti dice che cosa ha scelto per te, per esempio un formato che non hai indicato.',
          'Se manca qualcosa di necessario ti fa una sola domanda breve. Se chiedi un tipo che non può creare, lo dice e elenca quelli possibili, invece di darti un file con il nome cambiato.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: 'Scrivi un file nuovo',
        paragraphs: [
          'Descrivi il contenuto e un modello lo scrive. Poi è il codice di ClawAI a costruire il file, così un foglio ha celle vere e una presentazione ha diapositive vere, e il modello gli dà un nome nella tua lingua.',
          'Ogni singola risposta si può anche esportare con un clic in Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX o ZIP. Un’esportazione non conta mai nei tuoi file giornalieri.',
        ],
        items: [
          {
            title: 'Documenti e dati',
            body: 'PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF ed EPUB.',
          },
          {
            title: 'Calendari, contatti e sottotitoli',
            body: 'ICS, VCF, SRT e VTT, oltre a notebook (IPYNB), LaTeX (TEX) e semplici forme 3D (STL).',
          },
          {
            title: 'Diagrammi e grafici',
            body: 'Diagrammi di flusso, mappe mentali, linee del tempo e grafici dai tuoi numeri, in PNG o SVG.',
          },
          {
            title: 'Siti web e piccoli progetti',
            body: 'Più file in un solo ZIP. I link e la sintassi vengono controllati, ma nulla viene installato o eseguito.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: 'Converti un file che hai già',
        paragraphs: [
          'Questo lavoro lo fanno i convertitori, non un modello che riscrive il tuo file. Righe, immagine e suono vengono dal tuo file, e ogni risultato viene riaperto e controllato prima di arrivarti.',
        ],
        items: [
          {
            title: 'Dati e fogli',
            body: 'CSV, TSV, JSON, YAML, XML, TOML, XLSX, ODS e Parquet, dall’uno all’altro, oppure in uscita come SQL.',
          },
          {
            title: 'Immagini',
            body: 'Da PNG, JPG, WEBP, GIF, TIFF, BMP, HEIC o SVG a PNG, JPG, WEBP, GIF, TIFF, BMP, ICO o un unico PDF.',
          },
          {
            title: 'Audio e video brevi',
            body: 'MP3, WAV, M4A, OGG, OPUS e FLAC; MP4, MOV, WEBM e MKV. Un video può diventare anche una GIF, immagini fisse o solo il suo audio.',
          },
          {
            title: 'Pagine PDF',
            body: 'Le pagine come immagini PNG o JPG, oppure il testo come TXT.',
          },
          {
            title: 'Scansioni e foto di testo',
            body: 'TXT, Markdown, DOCX, un PDF in cui cercare, oppure una tabella in XLSX o CSV. Ti viene detto quanto è sicura la lettura e quali parti controllare.',
          },
          {
            title: 'Archivi',
            body: 'Raccogli i file in ZIP, 7Z, TAR o TAR.GZ. Un RAR si può aprire, non creare.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: 'Modifica il file stesso',
        paragraphs: [
          'Una modifica cambia ciò che hai chiesto e lascia stare il resto. Se non corrisponde a nulla nel file, o potrebbe riferirsi a più punti, non viene creato alcun file e vieni avvisato.',
        ],
        items: [
          {
            title: 'PDF',
            body: 'Unisci, dividi, scegli, riordina o ruota le pagine, comprimi, compila un modulo, aggiungi una password o togline una che conosci.',
          },
          {
            title: 'Word, Excel e PowerPoint',
            body: 'Cambia testo, celle, righe o diapositive sul posto. Stili, immagini e grafici che non hai nominato restano com’erano.',
          },
          {
            title: 'Immagini',
            body: 'Ridimensiona, ritaglia, ruota o comprimi, anche fino al peso che indichi.',
          },
          {
            title: 'Audio e video',
            body: 'Taglia, unisci, togli l’audio, ridimensiona, comprimi, oppure cambia velocità e volume.',
          },
          {
            title: 'Tabelle',
            body: 'Filtra, ordina, elimina i duplicati, scegli le colonne, unisci o dividi.',
          },
          {
            title: 'Archivi',
            body: 'Estrai solo i file che nomini, oppure proteggi uno ZIP o un 7Z con una password.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: 'Traduci, confronta o compila in serie',
        paragraphs: [
          'Alcuni lavori sono più grandi di una conversione. Questi leggono tutto il file e ti restituiscono un file, non un lungo testo da copiare.',
        ],
        items: [
          {
            title: 'Tradurre un documento intero',
            body: 'DOCX, XLSX, PPTX, SRT, VTT, TXT e Markdown mantengono formato e grafica. Un PDF tradotto non mantiene l’impaginazione.',
          },
          {
            title: 'Confrontare due versioni',
            body: 'Un rapporto su che cosa è cambiato tra due documenti, tabelle o file di testo.',
          },
          {
            title: 'Compilare un modello da una tabella',
            body: 'Un documento Word o di testo per riga, oppure uno ZIP con tutti. Le righe che non è stato possibile compilare vengono elencate.',
          },
          {
            title: 'Da immagini a un video breve',
            body: 'Le tue immagini in ordine, con un file audio se lo aggiungi.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: 'La consegna, e i file che hai già',
        paragraphs: [
          'I file pronti compaiono in chat con un pulsante per scaricarli, e più risultati si scaricano con un solo pulsante. Solo tu puoi scaricarli.',
          'Puoi chiedere a ClawAI di mandarti un file per email o di salvarlo nel tuo Google Drive. Può andare solo all’indirizzo del tuo account o al tuo Drive collegato, la scheda mostra la destinazione e nulla parte finché non premi il pulsante. L’email funziona solo dove l’invio è stato configurato.',
          'Chiedi «il PDF della settimana scorsa» e ClawAI cerca tra i tuoi file per nome, tipo e data. Può anche eliminare file, ma solo quelli che elenca e solo dopo il tuo sì.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: 'Controllato prima di arrivarti',
        paragraphs: [
          'Ciò che carichi viene analizzato contro il malware prima che qualcosa lo apra, e i file pronti vengono analizzati di nuovo prima di essere salvati. Se lo scanner non riesce a rispondere, il lavoro viene rifiutato.',
          'Le conversioni girano in un servizio separato senza accesso a internet, senza database e senza segreti. I dati su luogo e dispositivo vengono tolti da immagini, video e PDF convertiti, a meno che tu non chieda di tenerli.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: 'I limiti, detti chiaramente',
        paragraphs: [
          'Oltre un limite il lavoro viene rifiutato e vedi il numero. Nulla viene tagliato senza dirtelo. Questi sono i limiti di partenza, e chi gestisce ClawAI può cambiarli.',
          'Convertire, tagliare, unire e comprimere in ZIP di per sé non consuma token. Ogni piano ha per questo un suo numero giornaliero. I file scritti da un modello hanno un numero giornaliero separato e usano anche il tuo normale limite di utilizzo. Un lavoro fallito non toglie nulla da nessuno dei due.',
        ],
        items: [
          { title: 'Un lavoro', body: 'Fino a 50 MB di file. Un PDF può avere fino a 500 pagine.' },
          {
            title: 'Video',
            body: 'Fino a 60 secondi, 25 MB e 720p. Una GIF dura fino a 15 secondi.',
          },
          { title: 'Audio', body: 'Fino a 5 minuti e 15 MB.' },
          {
            title: 'Scansioni',
            body: 'Fino a 20 pagine, in inglese, arabo, persiano, francese, tedesco, spagnolo, portoghese, italiano, russo, cinese, giapponese, hindi, thailandese, urdu, ebraico, bengalese, coreano o vietnamita.',
          },
          { title: 'Email e Drive', body: 'Fino a 10 MB per email e 15 MB verso Google Drive.' },
          {
            title: 'Non disponibile',
            body: 'Non esiste una conversione da Word, Excel o PowerPoint a PDF che mantenga l’impaginazione. ClawAI non crea programmi né archivi RAR e non forza password o protezioni contro la copia. Non può cambiare grassetto, caratteri, colori, bordi, formati numerici o altra formattazione in un file Office che hai già. Eliminare una riga di una cartella di lavoro non lascia una riga vuota: le righe sotto salgono e le formule le seguono. Se non si può fare in sicurezza non viene cambiato nulla, per esempio quando una formula legge da sola una cella di quella riga, o il foglio contiene una tabella di Excel, commenti o una tabella pivot.',
          },
        ],
      },
    ],
    requestExamples: {
      heading: 'Che cosa scrivono le persone, e che cosa ricevono',
      intro:
        'Un esempio in ogni lingua di questo sito. Puoi chiedere nella lingua in cui scrivi di solito.',
      givenLabel: 'Allegato',
      madeLabel: 'Ricevi',
      note: 'Sono esempi, non un elenco fisso di comandi. Un modello legge la tua richiesta e può fraintenderla, quindi controlla il file prima di farci affidamento.',
      outcomes: {
        [Locale.EN]: {
          given: 'una foto di iPhone (HEIC)',
          made: 'la stessa immagine in PNG, senza la posizione',
        },
        [Locale.AR]: { given: 'un video breve', made: 'il suo audio in MP3' },
        [Locale.DE]: { given: 'un PDF', made: 'un PDF con le sole pagine da 3 a 5' },
        [Locale.ES]: { given: 'un file CSV', made: 'un foglio XLSX con le stesse righe' },
        [Locale.FA]: { given: 'una foto grande', made: 'un file più piccolo della stessa foto' },
        [Locale.FR]: {
          given: 'due file PDF',
          made: 'un solo PDF, nell’ordine in cui li hai inviati',
        },
        [Locale.HI]: {
          given: 'una pagina scansionata',
          made: 'un file TXT con ciò che c’è scritto',
        },
        [Locale.IT]: { given: 'un video breve', made: 'i suoi primi 20 secondi come nuovo video' },
        [Locale.JA]: {
          given: 'due versioni di un contratto',
          made: 'un rapporto su che cosa è cambiato',
        },
        [Locale.PT]: { given: 'più file', made: 'uno ZIP con tutti' },
        [Locale.RU]: {
          given: 'un documento di testo',
          made: 'una presentazione PPTX scritta a partire da esso',
        },
        [Locale.TH]: {
          given: 'un documento Word',
          made: 'lo stesso documento in inglese, con la sua grafica',
        },
        [Locale.ZH]: {
          given: 'una foto di una tabella stampata',
          made: 'un foglio XLSX, con l’elenco delle celle da controllare',
        },
      },
    },
    faq: [
      {
        question: 'Quali tipi di file può creare ClawAI?',
        answer:
          'Documenti e dati in PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF ed EPUB; calendari, contatti e sottotitoli in ICS, VCF, SRT e VTT; diagrammi in PNG o SVG; progetti in ZIP. Se chiedi altro, ti dice che cosa può creare al suo posto.',
      },
      {
        question: 'Può trasformare il mio documento Word in PDF?',
        answer:
          'Non con la stessa impaginazione. Il testo si può impaginare di nuovo in un PDF nuovo, e ClawAI ti avvisa che la grafica non è stata mantenuta. Per una copia esatta, esporta il PDF dal programma con cui hai fatto il documento.',
      },
      {
        question: 'Devo scrivere in inglese?',
        answer:
          'No. Chiedi nella lingua in cui scrivi di solito, in breve o per esteso. Il sito e i messaggi sui tuoi file sono disponibili in tredici lingue.',
      },
      {
        question: 'Convertire un file consuma i miei token?',
        answer:
          'La conversione in sé no. Convertire, tagliare, unire e comprimere in ZIP avviene senza modello e conta in un numero giornaliero a parte, che dipende dal tuo piano. Scrivere, tradurre o riformulare un file richiede un modello, quindi usa il tuo normale limite di utilizzo.',
      },
      {
        question: 'Per quanto tempo posso scaricare un file?',
        answer:
          'Un file scritto da un modello si può scaricare per un’ora. Dopo, apri la sua scheda in chat per ricostruirlo. I file convertiti e modificati restano in File come quelli che carichi tu.',
      },
      {
        question: 'Che cosa succede quando un lavoro non riesce?',
        answer:
          'Non viene creato alcun file, il tuo numero giornaliero di file non cambia e il messaggio spiega il motivo: il file è bloccato, troppo lungo, danneggiato o di un tipo che non si può convertire.',
      },
    ],
    productNote:
      'Ogni richiesta viene confrontata con un’unica tabella dei lavori supportati, quindi il modello non può promettere un formato che non esiste.',
  },
};
