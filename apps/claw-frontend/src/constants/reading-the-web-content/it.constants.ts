import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (it). Shape and rules: `ReadingTheWebDictionary`. */
export const IT_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'Il nostro lettore',
  title: 'Come leggiamo il web',
  intro:
    'Quando ClawAI indaga una domanda, legge pagine web pubbliche per tuo conto. Questa pagina spiega come si comporta il nostro lettore e come il proprietario di un sito, o chiunque sia citato in una pagina, può chiederci di fermarci.',
  sectionNavLabel: 'In questa pagina',
  sections: [
    {
      title: 'Chi siamo',
      body: 'Il nostro lettore si chiama ClawAI-ResearchBot. Le sue richieste semplici portano quel nome, quindi lo vedi nei log del tuo server. Le regole che scrivi per ClawAI-ResearchBot in un file robots.txt valgono per lui. Alcune pagine vengono aperte con un normale browser, e quelle visite non portano questo nome; il controllo del robots.txt viene comunque per primo.',
    },
    {
      title: 'robots.txt',
      body: 'Prima di aprire una pagina, il nostro lettore legge il robots.txt del sito e non apre ciò che il file gli vieta. Distanzia le sue richieste. Una sola eccezione: quando una persona dà a ClawAI un singolo link e chiede di leggere quella pagina, legge solo quella pagina.',
    },
    {
      title: 'Cosa legge',
      body: 'Solo pagine pubbliche. Non effettua accessi, non usa l’account di nessuno e non cerca di aggirare un accesso o un paywall.',
    },
    {
      title: 'Chiederci di fermarci o di rimuovere qualcosa',
      body: 'Per chiederci di non leggere il tuo sito, aggiungi regole per ClawAI-ResearchBot al tuo robots.txt. Per chiederci di rimuovere una tua pagina o un tuo post dai risultati di ricerca conservati, scrivici con l’indirizzo della pagina e, se puoi, il sito o la persona a cui appartiene. La esamineremo e agiremo di conseguenza.',
    },
    {
      title: 'Richieste di rimozione',
      body: 'Per far rimuovere dalla nostra ricerca una pagina, un post o qualcosa che vi riguarda, scrivete all’indirizzo qui sotto con l’oggetto «Removal request». Indicateci l’indirizzo della pagina o del sito, che cosa deve essere tolto e, se riguarda una persona, di chi si tratta. Smettiamo di leggere quel sito, eliminiamo le copie delle pagine che ne conserviamo e vi rispondiamo. Ogni richiesta è esaminata da una persona, è gratuita e non serve indicare un motivo.',
    },
  ],
  contactLabel: 'Scrivi a',
  featuresCta: 'Scopri cosa può fare ClawAI',
};

export const IT_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title:
    'Come ClawAI legge il web: il nome del nostro lettore, robots.txt e come chiederci di fermarci',
  description:
    'Il nome del lettore di ricerca di ClawAI, come rispetta robots.txt, cosa legge e come il proprietario di un sito o una persona può chiederci di fermarci o di rimuovere qualcosa.',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'crawler IA',
    'rimuovere la mia pagina dalla ricerca IA',
  ],
};
