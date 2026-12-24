import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

/**
 * The Italian copy of the public Highlight Studio page. Every claim mirrors the English file
 * (`en.constants.ts`); no price, plan allowance or new claim is added here.
 */
export const IT_HIGHLIGHT_STUDIO_MARKETING_CONTENT: HighlightStudioMarketingDictionary = {
  eyebrow: 'Novità in ClawAI: Highlight Studio',
  title: 'Da un video lungo alle sue migliori clip brevi',
  intro:
    'Incolla il link di un video registrato lungo, da YouTube o da una delle tante altre piattaforme che supportiamo. I server di ClawAI analizzano ogni fotogramma e tutto l’audio, e i modelli di IA che scegli studiano i momenti più forti con l’aiuto di una ricerca web sull’argomento. Ricevi clip brevi, ognuna con titolo, descrizione e tag nella tua lingua, pronte da copiare e scaricare.',
  launchNote:
    'Le clip riescono meglio con i video narrati. Nel parlato senza copione, come interviste, podcast o dirette, un clip può iniziare o finire a metà frase.',
  heroAlt:
    'Un lavoro completato in ClawAI: tre clip, ognuna con il pulsante per scaricarla e con titolo, descrizione e tag dotati di pulsanti per copiare.',
  screenshotNote:
    'Schermate reali dell’app in inglese, da prove su un video scientifico. Immagini del video: NASA Science. La NASA non promuove ClawAI.',
  openCta: 'Apri Highlight Studio',
  signUpCta: 'Crea un account gratuito',
  howItWorksCta: 'Scopri come funziona',
  teaserCta: 'Guarda come funziona Highlight Studio',
  teaserBody:
    'Incolla il link di un video lungo, scegli i tuoi giudici IA e ottieni clip brevi, ognuna con titolo, descrizione e tag nella tua lingua, pronte da copiare e scaricare.',
  sectionNavLabel: 'In questa pagina',
  stepsTitle: 'Come funziona, in cinque passaggi',
  stepsIntro:
    'Da un link incollato a clip pronte da pubblicare. Le immagini sono schermate reali dell’app.',
  steps: [
    {
      title: 'Incolla il link di un video lungo',
      body: 'Usa un video registrato su YouTube o su un’altra piattaforma supportata. La durata massima dipende dal tuo piano e vedi questo limite prima di iniziare. ClawAI controlla di poter leggere il video prima che parta qualsiasi cosa.',
    },
    {
      title: 'Scegli da 3 a 5 modelli di IA',
      body: 'Seleziona i modelli che giudicheranno il tuo video tra quelli offerti dal tuo piano. Va bene qualsiasi modello: quelli che vedono le immagini sono segnalati nell’elenco e ricevono anche immagini dei momenti più forti. Con il piano Free ne scegli 3.',
    },
    {
      title: 'Definisci le tue clip',
      body: 'Indica quante clip vuoi, fino al limite del tuo piano, quali tipi di momenti cercare, in verticale, orizzontale o entrambi, e la lingua dei titoli. Prima di iniziare vedi una stima del costo, oppure che il video è a carico di ClawAI.',
    },
    {
      title: 'Lascia che ClawAI trovi i momenti',
      body: 'I nostri server analizzano ogni fotogramma e l’audio dall’inizio alla fine. Poi i tuoi modelli studiano i momenti più forti con una ricerca web sull’argomento, e i loro giudizi vengono uniti in un’unica classifica.',
    },
    {
      title: 'Copia, scarica e pubblica',
      body: 'Ogni clip arriva con titolo, descrizione e una riga di tag separati da virgole, ognuno con il suo pulsante per copiare. Scarica le clip e pubblicale tu.',
    },
  ],
  platformsCta: 'Vedi le piattaforme supportate',
  momentsTitle: 'Scegli cosa conta come momento clou',
  momentsIntro:
    'Combina i tipi di momenti adatti al tuo video e aggiungi un set pensato per gaming, sport, notizie, tecnologia, talk show o spettacoli dal vivo.',
  moments: [
    {
      title: 'Migliori azioni e migliori scene',
      body: 'L’azione che spicca, il gran finale e le scene di cui tutti parlano dopo.',
    },
    {
      title: 'I momenti più divertenti',
      body: 'Battute, reazioni, figuracce e i momenti che nessuno si aspettava.',
    },
    {
      title: 'Maggiore potenziale virale',
      body: 'I momenti che i modelli ritengono più capaci di attirare l’attenzione da soli. È la loro opinione, non una previsione delle visualizzazioni.',
    },
    {
      title: 'I più spettacolari e intensi',
      body: 'Azioni decisive, situazioni al limite e mosse sicure sotto pressione.',
    },
    {
      title: 'Emozionanti e sorprendenti',
      body: 'Grandi reazioni, rivelazioni e colpi di scena che cambiano la storia.',
    },
    {
      title: 'Informativi e da citare',
      body: 'Punti chiave, frasi da condividere e consigli pratici da talk, notizie e video di tecnologia.',
    },
  ],
  momentsNote:
    'Un video potrebbe non avere abbastanza momenti forti di ogni tipo che scegli, quindi potresti ricevere meno clip di quelle richieste. ClawAI non riempie mai la selezione con clip deboli.',
  analysisTitle: 'Come legge un video lungo',
  analysisIntro: 'Succedono tre cose prima che venga tagliata una sola clip.',
  analysis: [
    {
      title: 'Ogni fotogramma e tutto l’audio, sui nostri server',
      body: 'I server di ClawAI scorrono ogni fotogramma del video e il suo audio dall’inizio alla fine, cercando movimento, cambi di scena e variazioni del suono, e il parlato viene trascritto.',
    },
    {
      title: 'Ricerca web sull’argomento',
      body: 'ClawAI cerca sul web ciò di cui parla il video, come il gioco, la partita, l’evento o il prodotto, così i modelli sanno chi è chi e com’è un grande momento.',
    },
    {
      title: 'I tuoi modelli giudicano i momenti più forti',
      body: 'I candidati migliori passano ai 3-5 modelli che hai scelto. Ognuno li giudica per conto suo, in base a ciò che viene detto, alle note di ClawAI sull’immagine e alla ricerca (un modello che vede le immagini riceve anche quelle), e ClawAI unisce i loro punteggi in un’unica classifica.',
    },
  ],
  analysisNote:
    'I modelli di IA non guardano ogni fotogramma: studiano i momenti più forti che l’analisi individua. Un momento molto breve o silenzioso può comunque sfuggire, e i risultati del web possono essere sbagliati o superati, quindi controlla nomi e fatti prima di pubblicare.',
  outputTitle: 'Ogni clip arriva pronta da pubblicare',
  outputIntro: 'Ogni clip è un video breve con tutto ciò che serve per pubblicarlo.',
  output: [
    {
      title: 'Verticale, orizzontale o entrambi',
      body: 'Ottieni clip 9:16 per i telefoni, clip 16:9 per gli schermi larghi o entrambe le versioni di ogni clip. Quando il formato è diverso dall’originale, l’immagine resta intera su uno sfondo sfocato: sul telefono può sembrare piccola, quindi controlla ogni clip prima di pubblicarla.',
    },
    {
      title: 'Titolo e descrizione nella tua lingua',
      body: 'Scritti in base a ciò che succede davvero nella clip e alla ricerca sull’argomento, nella lingua che scegli tra le 13 lingue dell’app.',
    },
    {
      title: 'Tag pronti da incollare',
      body: 'Una riga di tag separati da virgole, pronta da incollare su YouTube o ovunque pubblichi.',
    },
    {
      title: 'Pulsanti per copiare e download',
      body: 'Copia ogni titolo, descrizione e riga di tag con un clic, e scarica ogni clip per conservarla o pubblicarla tu stesso.',
    },
  ],
  limitsTitle: 'Buono a sapersi',
  limits: [
    {
      title: 'Pensato per registrazioni lunghe',
      body: 'Quanto può durare un video dipende dal tuo piano. Quello che il tuo piano consente, come il video più lungo, il numero di clip e quanti lavori puoi avviare, viene mostrato prima di iniziare.',
    },
    {
      title: 'Video pubblici che il server può leggere',
      body: 'I video privati non si possono leggere, e una piattaforma può rifiutare un server anche per un video pubblico. ClawAI controlla il link e ti avvisa prima che parta qualsiasi cosa.',
    },
    {
      title: 'Download entro 4 ore',
      body: 'Clip, miniature, sottotitoli, titoli, descrizioni e tag si possono scaricare per 4 ore dalla fine del lavoro. Poi vengono eliminati per sempre, e riaverli significa un nuovo lavoro che paghi di nuovo. Entro quel momento anche la copia del video di origine è eliminata dai nostri server.',
    },
    {
      title: 'I video lunghi richiedono tempo',
      body: 'Non è istantaneo. Un video lungo richiede un po’ di tempo per essere elaborato, e puoi seguire ogni fase del lavoro mentre procede.',
    },
    {
      title: 'Leggi prima di pubblicare',
      body: 'L’IA può sbagliare: un taglio può iniziare un po’ prima o un po’ dopo, un momento può sfuggire e un titolo può sbagliare un nome. Controlla ogni clip e ogni riga di testo prima di pubblicare.',
    },
    {
      title: 'Prezzo in base a durata, clip prodotte e uso dei modelli',
      body: 'Il prezzo dipende dalla durata del video di origine, da quante versioni delle clip vengono prodotte e dai modelli che scegli. Prima di iniziare vedi una stima del costo, oppure che il video è a carico di ClawAI, e un lavoro che costerebbe più di quanto hai approvato si mette in pausa e ti chiede prima. La pagina del lavoro mostra quanto è stato prelevato dal tuo credito.',
    },
    {
      title: 'Con il piano Free',
      body: 'ClawAI paga i modelli di IA che giudicano il tuo video e ne scrivono i testi. I video Free hanno limiti più bassi e condividono un budget giornaliero deciso da ClawAI: quando è esaurito, potresti dover riprovare un altro giorno.',
    },
  ],
  faqTitle: 'Domande frequenti',
  faq: [
    {
      question: 'Che cos’è Highlight Studio?',
      answer:
        'Uno strumento di ClawAI che trasforma un video registrato lungo in brevi clip dei suoi momenti migliori, ognuna con titolo, descrizione e tag suggeriti nella tua lingua, pronte da copiare e scaricare.',
    },
    {
      question: 'Quali video posso usare?',
      answer:
        'Un video registrato su YouTube o su una delle tante altre piattaforme che supportiamo. La durata massima dipende dal tuo piano. ClawAI controlla il link prima che il lavoro inizi, e i video privati non si possono leggere. Puoi anche caricare un file video dal tuo computer.',
    },
    {
      question: 'Un modello di IA guarda ogni fotogramma?',
      answer:
        'No. I nostri server analizzano ogni fotogramma e tutto l’audio per trovare i momenti che spiccano. Poi i 3-5 modelli che scegli studiano da vicino questi momenti più forti, insieme alla ricerca sull’argomento.',
    },
    {
      question: 'Quante clip ricevo?',
      answer:
        'Lo scegli tu, fino al limite del tuo piano. Se il video non ha abbastanza momenti forti dei tipi che hai scelto, ricevi meno clip invece di clip deboli.',
    },
    {
      question: 'In quali lingue sono titoli, descrizioni e tag?',
      answer:
        'Nella lingua che scegli: inglese, arabo, tedesco, spagnolo, persiano, francese, hindi, italiano, giapponese, portoghese, russo, thailandese o cinese. Ognuno ha il suo pulsante per copiare.',
    },
    {
      question: 'ClawAI può caricare le clip sul mio canale YouTube?',
      answer:
        'Non ancora. Il caricamento sul tuo canale YouTube non è disponibile al momento. Scarica le clip e pubblicale tu. Quando il caricamento sarà attivo, potrai anche programmare le clip perché diventino pubbliche una dopo l’altra. Anche la pubblicazione su TikTok non è ancora disponibile.',
    },
    {
      question: 'Devo essere il proprietario del video?',
      answer:
        'Devi avere il diritto di usarlo. Poter incollare un link non ti dà il diritto di riutilizzare un video, quindi usa solo video tuoi o che hai il permesso di usare.',
    },
    {
      question: 'Per quanto tempo posso scaricare le mie clip?',
      answer:
        'Per 4 ore dalla fine del lavoro. Poi le clip e i loro testi vengono eliminati per sempre, e per riaverli avvii un nuovo lavoro e paghi di nuovo. Con il piano Free, un nuovo lavoro usa anche uno dei tuoi lavori mensili. La copia del video di origine viene eliminata dai nostri server entro lo stesso tempo.',
    },
    {
      question: 'Quanto costa?',
      answer:
        'Il prezzo ha tre parti: ogni minuto del video di origine, ogni versione di clip prodotta e l’uso dei modelli che scegli. Prima che il lavoro inizi vedi una stima del costo, oppure che il video è a carico di ClawAI. Con il piano Free, ClawAI paga i modelli di IA. Poi la pagina del lavoro mostra quanto è stato davvero prelevato dal tuo credito.',
    },
    {
      question: 'Le mie clip diventeranno virali?',
      answer:
        'Nessuno può prometterlo. «Maggiore potenziale virale» è l’opinione dei modelli su quali momenti spiccano; le visualizzazioni dipendono dal tuo pubblico e dalla piattaforma.',
    },
  ],
  closingTitle: 'Il tuo prossimo video lungo, in clip brevi',
  closingBody:
    'Incolla un link, scegli i tuoi modelli e i momenti che vuoi, e ricevi clip con titoli, descrizioni e tag pronti da pubblicare.',
};

/** Italian SEO copy for the page. */
export const IT_HIGHLIGHT_STUDIO_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Highlight Studio: clip dei momenti migliori con l’IA dai video lunghi',
  description:
    'Incolla il link di un video lungo e ottieni i suoi momenti migliori in brevi clip verticali o orizzontali, ognuna con titolo, descrizione e tag nella tua lingua, pronte da copiare e scaricare.',
  keywords: [
    'clip dei momenti migliori con IA',
    'da video lungo a clip brevi',
    'creare highlight video',
    'clip verticali da video lunghi',
    'titoli e tag video con IA',
  ],
};
