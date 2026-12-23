import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const IT_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'Novità in ClawAI: collegamenti alle piattaforme',
  title: 'Chiedi con parole semplici. Collega la piattaforma che serve.',
  intro:
    'Scrivi un messaggio normale in qualsiasi modalità di chat. Se la risposta richiede una piattaforma che non hai ancora collegato, ClawAI mostra una scheda per collegarla. Una volta collegata, ClawAI chiede prima di leggere il tuo account e prima di cambiare qualcosa, e tu scegli se consentire una volta o sempre.',
  statusNote:
    "Le piattaforme si aggiungono una alla volta, quando superano i nostri test. L'elenco nell'app è quello che funziona oggi. Questa pagina non ne cita nessuna.",
  openCta: 'Apri i collegamenti',
  signUpCta: 'Crea un account gratuito',
  howItWorksCta: 'Scopri come funziona',
  sectionNavLabel: 'In questa pagina',
  stepsTitle: 'Come funziona',
  stepsIntro: 'Non apri mai prima una pagina di impostazioni. Prima viene la domanda.',
  steps: [
    {
      title: 'Chiedi come sempre',
      body: 'Scrivi cosa vuoi, in breve o in modo vago, nella tua lingua. Non nomini una piattaforma e non digiti un comando.',
    },
    {
      title: 'Collega quando richiesto',
      body: 'Se ClawAI ha bisogno di una piattaforma non collegata, una scheda ti chiede di collegarla. Accedi sulla pagina della piattaforma stessa e ClawAI non vede mai la tua password. Se rifiuti, o la scheda resta in attesa, la risposta viene scritta senza la piattaforma e lo dice.',
    },
    {
      title: 'Consenti ciò che può fare',
      body: 'La prima volta che ClawAI leggerebbe il tuo account, e ogni volta che cambierebbe qualcosa, chiede. Puoi consentire una volta, per questa chat, sempre quello strumento, o negare.',
    },
    {
      title: 'Ricevi la risposta',
      body: "La stessa risposta prosegue con i dati della piattaforma. L'account resta collegato finché non lo scolleghi.",
    },
  ],
  asksTitle: 'Chiede prima di agire',
  asksIntro:
    'Leggere dati privati e modificarli sono cose diverse, e ClawAI le tratta in modo diverso.',
  asks: [
    {
      title: 'Leggere il tuo account',
      body: 'La prima volta chiede. Gli strumenti senza account, come la data o una pagina web pubblica, non chiedono.',
    },
    {
      title: 'Cambiare qualcosa',
      body: "Creare, modificare o inviare chiede finché non consenti quello strumento. In un'esecuzione Confronta o Consenso una domanda copre tutte le risposte e la modifica avviene una volta.",
    },
    {
      title: 'Eliminare',
      body: 'Eliminare chiede ogni volta, qualunque cosa tu abbia consentito prima.',
    },
    {
      title: 'Dopo un testo che non hai scritto',
      body: 'Una pagina web, una mail o un ticket possono nascondere istruzioni. Quando uno è nella conversazione, ogni modifica chiede di nuovo, anche con uno strumento sempre consentito.',
    },
  ],
  controlTitle: 'Resti tu a decidere',
  controlIntro: 'Una pagina elenca tutto ciò che è collegato.',
  control: [
    {
      title: 'Chiedi, Sempre o Mai',
      body: 'Impostalo per ogni strumento, o per tutte le letture e tutte le modifiche insieme.',
    },
    {
      title: 'Scollega quando vuoi',
      body: "Scollegare chiede conferma e poi rimuove il collegamento. Anche le impostazioni dell'account sulla piattaforma possono revocarlo.",
    },
    {
      title: 'Conversazioni solo locali',
      body: "Una conversazione che resta sul tuo dispositivo non offre piattaforme, non mostra schede e non invia nulla all'esterno.",
    },
  ],
  everywhereTitle: 'In ogni modalità di chat',
  everywhereIntro: 'Le stesse schede funzionano ovunque ClawAI ti risponda.',
  everywhere: [
    {
      title: 'Chat normale',
      body: 'La scheda compare nella conversazione e la risposta ti aspetta.',
    },
    {
      title: 'Confronta e Consenso',
      body: 'Le risposte alla stessa domanda condividono una scheda e una modifica viene eseguita una volta.',
    },
    {
      title: 'Le altre modalità',
      body: 'Escalation e gli altri laboratori funzionano allo stesso modo. Ripara, Verifica e i giudici non ricevono piattaforme, perché riscrivono o valutano soltanto una risposta.',
    },
  ],
  limitsTitle: 'Limiti onesti',
  limits: [
    {
      title: 'Non tutte le piattaforme',
      body: "Alcuni fornitori non offrono un collegamento ospitato che un'app normale possa usare. Queste non sono elencate.",
    },
    {
      title: 'Configurate da un amministratore',
      body: "Alcune piattaforme richiedono un'app creata una volta presso il fornitore. Fino ad allora non è possibile collegarle.",
    },
    {
      title: 'Il tuo piano',
      body: 'Quante piattaforme e chiamate puoi usare dipende dal tuo piano. Vedi la pagina dei prezzi.',
    },
    {
      title: 'Solo ciò che il tuo account consente',
      body: 'ClawAI può fare solo ciò che il tuo account sulla piattaforma consente, e la piattaforma può non funzionare o cambiare.',
    },
  ],
  faqTitle: 'Domande',
  faq: [
    {
      question: 'ClawAI vede la mia password?',
      answer:
        'No. Accedi sulla pagina della piattaforma. ClawAI conserva un token di accesso sigillato e non lo mostra a nessuno.',
    },
    {
      question: 'ClawAI può cambiare i miei dati senza chiedere?',
      answer:
        'Non da solo. Una modifica chiede finché non consenti quello strumento, eliminare chiede sempre, e uno strumento sempre consentito chiede di nuovo dopo un testo che non hai scritto.',
    },
    {
      question: 'E se dico di no?',
      answer: 'La risposta viene scritta senza la piattaforma e lo dice.',
    },
    {
      question: 'Quali piattaforme sono supportate?',
      answer:
        "L'elenco nell'app è quello che funziona oggi. Aggiungiamo le piattaforme una alla volta, dopo i test, quindi questa pagina non le elenca.",
    },
    {
      question: 'Posso fermarlo?',
      answer:
        "Sì. Premi Stop e l'esecuzione termina. Scollega una piattaforma per togliere il suo accesso.",
    },
    {
      question: 'Costa di più?',
      answer: 'Dipende dal tuo piano. Vedi la pagina dei prezzi.',
    },
  ],
  closingTitle: 'Provalo in un messaggio normale',
  closingBody: 'Apri una chat e chiedi qualcosa che richieda uno dei tuoi account.',
};

export const IT_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Collegamenti alle piattaforme in ogni chat: chiedi, collega, consenti | ClawAI',
  description:
    'Scrivi un messaggio normale e ClawAI chiede di collegare la piattaforma necessaria, poi chiede prima di leggere il tuo account o cambiare qualcosa. Consenti una volta o sempre.',
  keywords: [
    'collegamenti alle piattaforme',
    'collegare app alla chat IA',
    'permessi della chat IA',
    'collegamenti MCP',
    'chiedere prima di leggere',
  ],
};
