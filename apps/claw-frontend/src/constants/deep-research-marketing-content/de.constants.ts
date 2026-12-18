import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (de). Shape and rules: `DeepResearchMarketingDictionary`. */
export const DE_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Tiefenrecherche',
  title: 'Lange Rechercheberichte mit Quellen aus vielen Quellen und Sprachen',
  intro:
    'Stellen Sie eine große Frage, und ClawAI arbeitet im Hintergrund daran: Es sucht breit, liest, was sich öffnen lässt, und schreibt einen langen Bericht mit Quellenangaben, während Sie Ihren Tag fortsetzen. Starten Sie es im Chat oder auf einer eigenen Seite.',
  scopeNote:
    'Es liest das öffentliche Web: Nachrichten in vielen Sprachen, Foren, Blogs und öffentliche Social-Media-Beiträge. Private Seiten, Seiten hinter Login oder Bezahlschranke und alles, was eine Website nicht lesen lässt, bleiben verschlossen, und der Bericht nennt, was sich nicht öffnen ließ.',
  openCta: 'Tiefenrecherche öffnen',
  signUpCta: 'Kostenloses Konto erstellen',
  howWeReadCta: 'Wie wir das Web lesen',
  getsCta: 'Das bekommen Sie',
  teaserCta: 'So funktioniert die Tiefenrecherche',
  teaserBody:
    'Stellen Sie eine große Frage und erhalten Sie einen langen Bericht mit Quellenliste, im Hintergrund aus vielen Quellen und Sprachen recherchiert.',
  sectionNavLabel: 'Auf dieser Seite',
  getsTitle: 'Das bekommen Sie',
  getsIntro: 'Ein Recherche-Assistent, der weiterarbeitet, wenn Sie wegsehen.',
  gets: [
    {
      title: 'Ein langer Bericht mit Quellen',
      body: 'Keine Kurzantwort, sondern ein gegliederter Bericht, der die Ergebnisse Thema für Thema durchgeht. Jeder Teil verweist auf seine Quellen, sodass Sie ihn selbst prüfen können.',
    },
    {
      title: 'Viele Quellen, viele Sprachen',
      body: 'Es schaut über die erste Ergebnisseite und über Englisch hinaus: Nachrichtenmedien, Foren, Blogs und öffentliche Beiträge in den Sprachen, in denen das Thema diskutiert wird.',
    },
    {
      title: 'Es arbeitet im Hintergrund',
      body: 'Ein Auftrag kann Minuten dauern. Sie chatten oder arbeiten weiter, sehen den Fortschritt und erfahren, wann der Bericht fertig ist.',
    },
    {
      title: 'Start im Chat oder auf der eigenen Seite',
      body: 'Wählen Sie Tiefenrecherche im Chat-Menü oder öffnen Sie die Seite Tiefenrecherche und sehen Sie alle Aufträge in einer Tabelle.',
    },
    {
      title: 'Gespeichert, durchsuchbar und exportierbar',
      body: 'Fertige Berichte bleiben auf Ihrer Seite Tiefenrecherche. Durchsuchen, filtern, öffnen und exportieren Sie, was Sie brauchen.',
    },
    {
      title: 'Geschrieben vom Chat-Modell Ihrer Wahl',
      body: 'Den Bericht schreibt das Chat-Modell, das Sie gewählt haben, so wie Sie in jedem Chat ein Modell wählen.',
    },
  ],
  anatomyTitle: 'So sieht ein Bericht aus',
  anatomyIntro:
    'Jeder Bericht folgt derselben Gliederung, sodass Sie immer wissen, wo Sie suchen müssen.',
  anatomyLabel: 'Beispielgliederung, kein echter Bericht',
  anatomy: [
    {
      title: 'Der Bericht',
      body: 'Eine lange, gegliederte Darstellung, die das Thema Thema für Thema durchgeht, mit den Quellen hinter jedem Teil.',
    },
    {
      title: 'Eine Abdeckung',
      body: 'Wie viele Quellen durchsucht und gelesen wurden, damit Sie einschätzen können, wie viel die Recherche abgedeckt hat.',
    },
    {
      title: 'Quellen nach Art und Sprache',
      body: 'Jede Quelle steht mit ihrer Art und Sprache in der Liste. Ist die Eigentümerschaft einer Quelle aus einem benannten öffentlichen Nachweis bekannt, wird sie gekennzeichnet, etwa als staatlich oder unabhängig; bei Unsicherheit bleibt die Kennzeichnung weg.',
    },
    {
      title: 'Was sich nicht öffnen ließ',
      body: 'Blockierte, private oder entfernte Seiten werden aufgeführt, sodass eine Lücke im Bericht nie verborgen bleibt.',
    },
  ],
  sourcesTitle: 'Wo es sucht',
  sourcesIntro: 'Das öffentliche Web, kein geschlossenes Netz.',
  sources: [
    {
      title: 'Nachrichten in vielen Sprachen',
      body: 'Medien und Agenturen aus vielen Ländern, auch unabhängige.',
    },
    {
      title: 'Foren und Diskussionsseiten',
      body: 'Öffentliche Threads, in denen Menschen sich austauschen und streiten.',
    },
    {
      title: 'Blogs und kleine Websites',
      body: 'Persönliche und unabhängige Texte, die selten auf der ersten Suchseite landen.',
    },
    {
      title: 'Öffentliche Social-Media-Beiträge',
      body: 'Beiträge, die jeder ohne Anmeldung lesen kann. Private Konten und geschlossene Gruppen werden nie gelesen.',
    },
  ],
  sourcesNote:
    'Wir behaupten nicht, alles zu lesen. Manche Websites lassen keine automatischen Leser zu, und manche Inhalte liegen hinter einem Login. Der Bericht nennt, was sich nicht öffnen ließ.',
  honestTitle: 'Ehrliche Grenzen',
  honest: [
    {
      title: 'Nur öffentliche Inhalte',
      body: 'Keine Logins, keine privaten Nachrichten, keine geschlossenen Gruppen und kein Weg an einer Bezahlschranke vorbei.',
    },
    {
      title: 'Manche Seiten lassen sich nicht öffnen',
      body: 'Eine Website kann automatisches Lesen blockieren oder offline sein. Solche Seiten stehen im Bericht, statt stillschweigend übergangen zu werden.',
    },
    {
      title: 'Ein Bericht ist ein Ausgangspunkt',
      body: 'Er kann Fehler enthalten, wie jeder Text. Öffnen Sie die Quellen, bevor Sie sich auf eine wichtige Aussage verlassen.',
    },
  ],
  plansTitle: 'Ihr Tarif und die Tiefenrecherche',
  plansIntro: 'Wie viele Aufträge jeder Tarif pro Monat enthält, live aus unseren Tarifen gelesen.',
  plansJobs: '{count} pro Monat',
  plansPerJobCap: 'Bis zu {amount} Recherche pro Auftrag',
  plansUnlimited: 'Kein Monatslimit',
  plansNone: 'Nicht enthalten',
  plansOverage:
    'Nach den enthaltenen Aufträgen kaufst du einen weiteren Auftrag mit einem Budget deiner Wahl; der gelistete Preis ist {price}, was nicht verbraucht wird, kommt zurück.',
  plansPricingCta: 'Tarife und Preise ansehen',
  faqTitle: 'Fragen',
  faq: [
    {
      question: 'Was ist die Tiefenrecherche?',
      answer:
        'Ein Modus, der eine Frage im Hintergrund über viele öffentliche Quellen recherchiert und einen langen Bericht mit Quellenliste schreibt.',
    },
    {
      question: 'Wie lange dauert ein Auftrag?',
      answer:
        'Meist Minuten, nicht Sekunden. Sie können ClawAI währenddessen weiter nutzen, und der fertige Bericht bleibt auf Ihrer Seite Tiefenrecherche.',
    },
    {
      question: 'Liest es jede Website?',
      answer:
        'Nein. Es liest das öffentliche Web: Nachrichten in vielen Sprachen, Foren, Blogs und öffentliche Beiträge. Private oder nur mit Login erreichbare Inhalte bleiben außer Reichweite, und der Bericht nennt, was sich nicht öffnen ließ.',
    },
    {
      question: 'Welches Modell schreibt den Bericht?',
      answer: 'Das Chat-Modell, das Sie gewählt haben. Sie wählen es wie in jedem Chat.',
    },
    {
      question: 'Finde ich alte Berichte wieder?',
      answer:
        'Ja. Sie bleiben auf der Seite Tiefenrecherche, wo Sie sie durchsuchen, filtern, öffnen und exportieren können.',
    },
    {
      question: 'Was kostet es?',
      answer:
        'Jeder Tarif enthält eine Anzahl Aufträge pro Monat, live im Tarifbereich dieser Seite und auf der Preisseite angezeigt. Den Preis erfahren Sie vor jedem Auftrag, der nicht enthalten ist.',
    },
  ],
  closingTitle: 'Stellen Sie die Frage, für die eine Suche nicht reicht',
  closingBody:
    'Starten Sie eine Tiefenrecherche im Chat oder auf der eigenen Seite und machen Sie dann mit Ihrem Tag weiter.',
};

export const DE_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Tiefenrecherche in ClawAI: lange Berichte mit Quellen in vielen Sprachen',
  description:
    'Stellen Sie eine große Frage, und ClawAI recherchiert sie im Hintergrund in vielen öffentlichen Quellen und Sprachen und schreibt einen langen Bericht mit Quellenliste und den nicht geöffneten Seiten.',
  keywords: [
    'Tiefenrecherche',
    'KI-Recherchebericht',
    'Recherche mit Quellen',
    'mehrsprachige Recherche',
  ],
};
