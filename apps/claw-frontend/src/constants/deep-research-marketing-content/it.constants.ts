import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (it). Shape and rules: `DeepResearchMarketingDictionary`. */
export const IT_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Ricerca approfondita',
  title: 'Lunghi report di ricerca con fonti, da molte fonti e lingue',
  intro:
    'Fai una grande domanda e ClawAI ci lavora in background: cerca ampiamente, legge ciò che riesce ad aprire e scrive un lungo report con le fonti elencate, mentre tu prosegui la giornata. Avviala da una chat o dalla sua pagina.',
  scopeNote:
    'Legge il web pubblico: notizie in molte lingue, forum, blog e post pubblici sui social. Non può aprire pagine private, pagine dietro un accesso o un paywall, né ciò che un sito non permette di leggere, e il report indica cosa non è riuscita ad aprire.',
  openCta: 'Apri la Ricerca approfondita',
  signUpCta: 'Crea un account gratuito',
  howWeReadCta: 'Come leggiamo il web',
  getsCta: 'Scopri cosa ottieni',
  teaserCta: 'Scopri come funziona la ricerca approfondita',
  teaserBody:
    'Fai una grande domanda e ottieni un lungo rapporto con l’elenco delle fonti, frutto di una ricerca in background tra molte fonti e lingue.',
  sectionNavLabel: 'In questa pagina',
  getsTitle: 'Cosa ottieni',
  getsIntro: 'Un assistente di ricerca che continua a lavorare quando guardi altrove.',
  gets: [
    {
      title: 'Un lungo report, con le fonti',
      body: 'Non una risposta breve: un report strutturato che passa in rassegna i risultati tema per tema. Ogni parte rimanda alle fonti da cui viene, così puoi verificare da solo.',
    },
    {
      title: 'Molte fonti, molte lingue',
      body: 'Guarda oltre la prima pagina di risultati e oltre l’inglese: testate, forum, blog e post pubblici, nelle lingue in cui se ne parla.',
    },
    {
      title: 'Lavora in background',
      body: 'Una ricerca può richiedere minuti. Continui a chattare o a lavorare, ne vedi l’avanzamento e ricevi un avviso quando il report è pronto.',
    },
    {
      title: 'Dalla chat o dalla sua pagina',
      body: 'Scegli la Ricerca approfondita nel menu della chat, oppure apri la sua pagina e vedi tutte le ricerche in un’unica tabella.',
    },
    {
      title: 'Conservato, consultabile ed esportabile',
      body: 'I report completati restano nella tua pagina di Ricerca approfondita. Cercali, filtrali, apri quello che ti serve ed esportalo.',
    },
    {
      title: 'Scritto dal modello di chat che scegli',
      body: 'Il report è scritto dal modello di chat che hai scelto, come scegli un modello per qualsiasi chat.',
    },
  ],
  anatomyTitle: 'Com’è fatto un report',
  anatomyIntro: 'Ogni report segue la stessa struttura, così sai sempre dove guardare.',
  anatomyLabel: 'Struttura di esempio, non un report reale',
  anatomy: [
    {
      title: 'Il report',
      body: 'Un testo lungo e suddiviso in sezioni che percorre l’argomento tema per tema, con le fonti dietro ogni parte.',
    },
    {
      title: 'Una riga di copertura',
      body: 'Quante fonti sono state cercate e lette, per valutare quanto terreno ha coperto la ricerca.',
    },
    {
      title: 'Fonti per tipo e lingua',
      body: 'Ogni fonte è elencata con il suo tipo e la sua lingua. Quando la proprietà di una fonte è nota da un registro pubblico citato, è etichettata, ad esempio statale o indipendente; quando non siamo sicuri, l’etichetta manca.',
    },
    {
      title: 'Cosa non si è potuto aprire',
      body: 'Le pagine bloccate, private o scomparse sono elencate, così una lacuna nel report non resta mai nascosta.',
    },
  ],
  sourcesTitle: 'Dove cerca',
  sourcesIntro: 'Il web pubblico, non una rete chiusa.',
  sources: [
    {
      title: 'Notizie in molte lingue',
      body: 'Testate e agenzie di molti paesi, comprese quelle indipendenti.',
    },
    {
      title: 'Forum e siti di discussione',
      body: 'Discussioni pubbliche in cui le persone si confrontano e discutono.',
    },
    {
      title: 'Blog e piccoli siti',
      body: 'Scritti personali e indipendenti che raramente arrivano alla prima pagina di una ricerca.',
    },
    {
      title: 'Post pubblici sui social',
      body: 'Post che chiunque può leggere senza accedere. Gli account privati e i gruppi chiusi non vengono mai letti.',
    },
  ],
  sourcesNote:
    'Non diciamo di leggere tutto. Alcuni siti rifiutano i lettori automatici e alcuni contenuti sono dietro un accesso. Il report elenca ciò che non si è potuto aprire.',
  honestTitle: 'Limiti onesti',
  honest: [
    {
      title: 'Solo contenuti pubblici',
      body: 'Nessun accesso, nessun messaggio privato, nessun gruppo chiuso e nessun modo di aggirare un paywall.',
    },
    {
      title: 'Alcune pagine non si aprono',
      body: 'Un sito può bloccare la lettura automatica o essere offline. Quelle pagine sono elencate nel report invece di essere saltate in silenzio.',
    },
    {
      title: 'Un report è un punto di partenza',
      body: 'Può contenere errori, come ogni testo. Apri le fonti prima di fidarti di un’affermazione importante.',
    },
  ],
  plansTitle: 'Il tuo piano e la ricerca approfondita',
  plansIntro: 'Quante ricerche include ogni piano al mese, lette in diretta dai nostri piani.',
  plansJobs: '{count} al mese',
  plansPerJobCap: 'Fino a {amount} di ricerca per lavoro',
  plansUnlimited: 'Nessun limite mensile',
  plansNone: 'Non inclusa',
  plansOverage:
    'Dopo le ricerche incluse, acquisti una ricerca in più con il budget che scegli; il prezzo di listino è {price} e ciò che non viene speso ti torna indietro.',
  plansPricingCta: 'Vedi piani e prezzi',
  faqTitle: 'Domande',
  faq: [
    {
      question: 'Che cos’è la ricerca approfondita?',
      answer:
        'Una modalità che indaga una domanda su molte fonti pubbliche, in background, e scrive un lungo report con l’elenco delle fonti.',
    },
    {
      question: 'Quanto dura una ricerca?',
      answer:
        'Di solito minuti, non secondi. Nel frattempo puoi continuare a usare ClawAI, e il report completato resta nella tua pagina di Ricerca approfondita.',
    },
    {
      question: 'Legge ogni sito web?',
      answer:
        'No. Legge il web pubblico: notizie in molte lingue, forum, blog e post pubblici. I contenuti privati o dietro accesso sono fuori portata, e il report elenca ciò che non è riuscita ad aprire.',
    },
    {
      question: 'Quale modello scrive il report?',
      answer: 'Il modello di chat che hai scelto. Lo scegli come per qualsiasi chat.',
    },
    {
      question: 'Posso ritrovare i vecchi report?',
      answer:
        'Sì. Restano nella pagina di Ricerca approfondita, dove puoi cercarli, filtrarli, aprirli ed esportarli.',
    },
    {
      question: 'Quanto costa?',
      answer:
        'Ogni piano include un numero di ricerche al mese, mostrato in diretta nella sezione piani di questa pagina e nella pagina dei prezzi. Il prezzo ti viene comunicato prima di ogni ricerca non inclusa.',
    },
  ],
  closingTitle: 'Fai la domanda che richiede più di una ricerca',
  closingBody:
    'Avvia una ricerca approfondita da una chat o dalla sua pagina, poi torna alla tua giornata.',
};

export const IT_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Ricerca approfondita in ClawAI: lunghi report con fonti, in molte lingue',
  description:
    'Fai una grande domanda e ClawAI la indaga in background su molte fonti pubbliche e lingue, poi scrive un lungo report con le fonti e ciò che non ha potuto aprire.',
  keywords: [
    'ricerca approfondita',
    'report di ricerca con IA',
    'report con fonti',
    'ricerca multilingue',
  ],
};
