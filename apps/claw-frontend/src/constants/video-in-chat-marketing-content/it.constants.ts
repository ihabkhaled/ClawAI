import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (it). Shape and rules: `VideoInChatMarketingDictionary`. */
export const IT_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: 'Voce e video nella chat',
  title: 'Chiedi un video o una voce fuori campo in una chat e ricevi un file',
  intro:
    'Descrivi ciò che vuoi in una normale chat. Il modello che scegli, come Claude, GPT o Gemini, scrive il copione e l’elenco delle scene e dirige il lavoro, e i modelli video e voce dei partner creano le immagini e il parlato. Ottieni un video fino a 60 secondi, con una voce se l’hai chiesta.',
  scopeNote:
    'Fino a 60 secondi oggi, un limite che potrà essere alzato. Le scene girate sono create da modelli partner, quindi una scena può venire male e alcune richieste vengono rifiutate.',
  openCta: 'Apri una chat',
  signUpCta: 'Crea un account gratuito',
  getsCta: 'Vedi cosa ottieni',
  pricingCta: 'Vedi piani e prezzi',
  teaserCta: 'Scopri come funzionano voce e video nella chat',
  teaserBody:
    'Chiedi un video in una chat. Il modello che scegli lo scrive e lo dirige, i modelli dei partner lo girano e lo narrano, e ottieni un file fino a 60 secondi.',
  sectionNavLabel: 'In questa pagina',
  getsTitle: 'Cosa ottieni',
  getsIntro: 'Un breve video e una voce, da una richiesta in parole semplici.',
  gets: [
    {
      title: 'Il modello che scegli scrive e dirige',
      body: 'Il modello che scegli, come Claude, GPT o Gemini, trasforma la tua richiesta in un copione e in un elenco di scene, decide come deve apparire ogni scena e mantiene coerenti i pezzi dall’inizio alla fine.',
    },
    {
      title: 'I modelli partner girano',
      body: 'Per le scene che devono sembrare girate, i modelli video dei partner creano le immagini seguendo le indicazioni del modello che scegli. ClawAI sceglie un modello partner per il lavoro.',
    },
    {
      title: 'Una voce per il tuo video',
      body: 'Chiedi un narratore e un modello vocale partner legge il testo, nella lingua richiesta se quella voce la supporta, e viene sovrapposto al video.',
    },
    {
      title: 'Anche video disegnati',
      body: 'Per una spiegazione, un grafico o un pezzo di titolo e testo, ClawAI può disegnare il video da sé con testo, immagini e grafici, con i sottotitoli quando ha una voce.',
    },
    {
      title: 'Largo, verticale o quadrato',
      body: 'Chiedi il formato a cui è destinato il video, largo, verticale o quadrato, dove il modello che lo crea supporta quel formato.',
    },
  ],
  stepsTitle: 'Come si fa un video',
  stepsIntro: 'Quattro passi, tutti dentro la chat.',
  steps: [
    {
      title: 'Tu chiedi',
      body: 'Scrivi di cosa parla il video, per chi è e quanto deve durare, come lo diresti a una persona.',
    },
    {
      title: 'Il modello pianifica',
      body: 'Il modello che scegli scrive il copione e le scene e decide cosa girare e cosa disegnare.',
    },
    {
      title: 'Le scene vengono create',
      body: 'I modelli partner girano le scene girate, ClawAI disegna quelle disegnate e, se l’hai chiesta, viene creata una voce.',
    },
    {
      title: 'Si uniscono e si consegna',
      body: 'Scene, voce ed eventuale musica sono unite in un solo file che riproduci e scarichi nella chat.',
    },
  ],
  kindsTitle: 'Girato e disegnato',
  kindsIntro: 'Due tipi di video, e puoi chiedere l’uno o l’altro.',
  kinds: [
    {
      title: 'Girato',
      body: 'Scene che sembrano riprese reali, create da modelli video partner. È ciò che dà «fai un video su…» per impostazione predefinita.',
    },
    {
      title: 'Disegnato',
      body: 'Testo, immagini e grafici animati da ClawAI. Usalo quando lo chiedi, nel piano gratuito o quando non si può girare.',
    },
  ],
  honestTitle: 'Limiti onesti',
  honest: [
    {
      title: 'Fino a 60 secondi',
      body: 'È il video più lungo oggi. Il limite è un’impostazione che potremo alzare; allora aggiorneremo questa pagina.',
    },
    {
      title: 'Non tutte le scene riescono',
      body: 'Le scene girate vengono da modelli partner e un modello può sbagliare un dettaglio. Guarda il risultato prima di pubblicarlo.',
    },
    {
      title: 'Alcune richieste vengono rifiutate',
      body: 'Rifiutiamo i contenuti sessuali che coinvolgono persone reali e qualsiasi contenuto sessuale, abusivo o di sfruttamento che coinvolga minori. I modelli dei partner applicano in più i propri filtri.',
    },
    {
      title: 'I video gratuiti portano la nostra scheda finale',
      body: 'Un video creato nel piano gratuito termina con una breve scheda ClawAI.',
    },
  ],
  costTitle: 'Quanto costa',
  costIntro:
    'I piani a pagamento pagano il video con il loro credito. Il video disegnato mensile del piano Gratis è incluso. I prezzi esatti e le quote dei piani sono nella pagina dei prezzi.',
  cost: [
    {
      title: 'Prezzo in base a durata e qualità',
      body: 'Un video più lungo o più nitido costa di più. Un lavoro più grande mostra il prezzo prima di partire e decidi tu se proseguire.',
    },
    {
      title: 'I piani a pagamento usano il credito',
      body: 'Ogni piano a pagamento può creare video con il proprio credito. Il piano gratuito include un piccolo video disegnato al mese.',
    },
    {
      title: 'Una scena fallita può essere ritentata',
      body: 'Se una scena fallisce, ClawAI può riprovarla a proprie spese, entro limiti che fissiamo, compreso un limite giornaliero.',
    },
  ],
  faqTitle: 'Domande',
  faq: [
    {
      question: 'Cosa sono voce e video nella chat?',
      answer:
        'Un modo per chiedere un breve video, con o senza voce, in una normale chat. Il modello che scegli lo scrive e lo dirige, e i modelli dei partner creano le immagini e il parlato.',
    },
    {
      question: 'Quanto può durare un video?',
      answer: 'Fino a 60 secondi oggi. Se non indichi la durata, ClawAI ne fa uno breve.',
    },
    {
      question: 'Chi gira il video?',
      answer:
        'I modelli video dei partner girano le scene seguendo le indicazioni del modello che scegli. ClawAI sceglie il modello per il lavoro.',
    },
    {
      question: 'Posso avere un video senza riprese?',
      answer: 'Sì. Chiedi un video disegnato e ClawAI anima da sé testo, immagini e grafici.',
    },
    {
      question: 'Quali piani possono creare video?',
      answer:
        'I piani a pagamento creano video con il loro credito e il piano gratuito include un piccolo video disegnato al mese. Le cifre attuali sono nella pagina dei prezzi.',
    },
    {
      question: 'Cosa succede se non ho abbastanza credito?',
      answer:
        'Il video non viene avviato e la chat ti dice chiaramente di aggiungere credito e chiedere di nuovo.',
    },
  ],
  demoTitle: 'Video creati nella chat di ClawAI',
  demoIntro:
    'Entrambi sono nati da una richiesta in chat. Li mostriamo così come sono usciti, con audio e sottotitoli.',
  filmedDemoTitle: 'Filmato, due scene, voce in arabo',
  filmedDemoBody:
    'Il mare al tramonto e una tazza di caffè su un tavolo, con una breve voce fuori campo in arabo egiziano e sottotitoli.',
  drawnDemoTitle: 'Disegnato, 15 secondi, voce in inglese',
  drawnDemoBody:
    'Una spiegazione di come si forma la pioggia, disegnata con testo e forme, con voce, musica e sottotitoli.',
  transcriptLabel: 'Cosa viene detto',
  shotsTitle: 'La scheda video nella chat',
  filmedShotAlt:
    'Scheda video in una chat di ClawAI indicata come Filmato e Pronto, con un lettore che mostra una spiaggia al tramonto, il pulsante di download e tutti i passaggi completati.',
  filmedShotCaption:
    'Un video filmato: vedi ogni passaggio e ogni inquadratura, poi lo riproduci o lo scarichi.',
  drawnShotAlt:
    'Scheda video in una chat di ClawAI indicata come Disegnato e Pronto, con un lettore che mostra il titolo How Rain Forms, il pulsante di download e i passaggi.',
  drawnShotCaption: 'Un video disegnato: la stessa scheda, senza il passaggio delle riprese.',
  closingTitle: 'Di’ a una chat cosa girare',
  closingBody: 'Descrivi il video che vuoi e ricevilo come file, fino a 60 secondi.',
};

export const IT_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Voce e video nella chat di ClawAI: chiedi un video fino a 60 secondi',
  description:
    'Chiedi un video o una voce fuori campo in una chat. Il modello che scegli lo scrive e lo dirige, i modelli dei partner lo girano e lo narrano, e ottieni un file fino a 60 secondi.',
  keywords: ['video IA dalla chat', 'voce fuori campo IA', 'da testo a video'],
};
