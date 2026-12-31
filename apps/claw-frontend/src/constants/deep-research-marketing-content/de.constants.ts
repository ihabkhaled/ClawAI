import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (de). Shape and rules: `DeepResearchMarketingDictionary`. */
export const DE_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Tiefenrecherche',
  title: 'Lange Rechercheberichte mit Quellenangaben, in vielen Sprachen',
  intro:
    'Stelle eine große Frage, und ClawAI arbeitet im Hintergrund daran: Es sucht breit, liest, was sich öffnen lässt, und schreibt einen langen Bericht mit Quellenangaben, während du mit deinem Tag weitermachst. Starte es im Chat oder auf der eigenen Seite.',
  scopeNote:
    'Es liest das öffentliche Web: Nachrichten in vielen Sprachen, Foren, Blogs und öffentliche Social-Media-Beiträge. Private Seiten, Seiten hinter Login oder Bezahlschranke und alles, was eine Website nicht lesen lässt, bleiben verschlossen, und der Bericht nennt, was sich nicht öffnen ließ.',
  openCta: 'Tiefenrecherche öffnen',
  signUpCta: 'Kostenloses Konto erstellen',
  howWeReadCta: 'Wie wir das Web lesen',
  getsCta: 'Das bekommst du',
  teaserCta: 'So funktioniert die Tiefenrecherche',
  teaserBody:
    'Stelle eine große Frage und erhalte einen langen Bericht mit Quellenliste, im Hintergrund aus vielen Quellen und Sprachen recherchiert.',
  sectionNavLabel: 'Auf dieser Seite',
  getsTitle: 'Das bekommst du',
  getsIntro: 'Ein Recherche-Assistent, der weiterarbeitet, wenn du wegsiehst.',
  gets: [
    {
      title: 'Ein langer Bericht mit Quellen',
      body: 'Keine Kurzantwort, sondern ein gegliederter Bericht, der die Ergebnisse Thema für Thema durchgeht. Jeder Teil verweist auf seine Quellen, sodass du ihn selbst prüfen kannst.',
    },
    {
      title: 'Viele Quellen, viele Sprachen',
      body: 'Es schaut über die erste Ergebnisseite und über Englisch hinaus: Nachrichtenmedien, Foren, Blogs und öffentliche Beiträge in den Sprachen, in denen das Thema diskutiert wird.',
    },
    {
      title: 'Es arbeitet im Hintergrund',
      body: 'Ein Auftrag kann Minuten dauern. Du chattest oder arbeitest weiter, siehst den Fortschritt und erfährst, wann der Bericht fertig ist.',
    },
    {
      title: 'Start im Chat oder auf der eigenen Seite',
      body: 'Wähle Tiefenrecherche im Chat-Menü oder öffne die Seite Tiefenrecherche und sieh alle Aufträge in einer Tabelle.',
    },
    {
      title: 'Gespeichert, durchsuchbar und exportierbar',
      body: 'Fertige Berichte bleiben auf deiner Seite Tiefenrecherche. Durchsuche, filtere, öffne und exportiere, was du brauchst.',
    },
    {
      title: 'Geschrieben vom Chat-Modell deiner Wahl',
      body: 'Den Bericht schreibt das Chat-Modell, das du gewählt hast, so wie du in jedem Chat ein Modell wählst.',
    },
  ],
  anatomyTitle: 'So sieht ein Bericht aus',
  anatomyIntro:
    'Jeder Bericht folgt derselben Gliederung, sodass du immer weißt, wo du suchen musst.',
  anatomyLabel: 'Beispielgliederung, kein echter Bericht',
  anatomy: [
    {
      title: 'Der Bericht',
      body: 'Eine lange, gegliederte Darstellung, die das Thema Thema für Thema durchgeht, mit den Quellen hinter jedem Teil.',
    },
    {
      title: 'Eine Abdeckungszeile',
      body: 'Wie viele Quellen durchsucht und gelesen wurden, damit du einschätzen kannst, wie viel die Recherche abgedeckt hat.',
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
      body: 'Er kann Fehler enthalten, wie jeder Text. Öffne die Quellen, bevor du dich auf eine wichtige Aussage verlässt.',
    },
  ],
  plansTitle: 'Dein Tarif und die Tiefenrecherche',
  plansIntro:
    'Wie viele Aufträge jeder Tarif pro Monat enthält, live aus unseren Tarifen abgerufen.',
  plansJobs: '{count} pro Monat',
  plansUnlimited: 'Kein Monatslimit',
  plansNone: 'Nicht enthalten',
  plansOverage:
    'Nach den enthaltenen Aufträgen kannst du einen weiteren Auftrag mit einem Budget deiner Wahl kaufen; der gelistete Preis ist {price}, und was nicht verbraucht wird, kommt zurück.',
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
        'Meist Minuten, nicht Sekunden. Du kannst ClawAI währenddessen weiter nutzen, und der fertige Bericht bleibt auf deiner Seite Tiefenrecherche.',
    },
    {
      question: 'Liest es jede Website?',
      answer:
        'Nein. Es liest das öffentliche Web: Nachrichten in vielen Sprachen, Foren, Blogs und öffentliche Beiträge. Private oder nur mit Login erreichbare Inhalte bleiben außer Reichweite, und der Bericht nennt, was sich nicht öffnen ließ.',
    },
    {
      question: 'Welches Modell schreibt den Bericht?',
      answer: 'Das Chat-Modell, das du gewählt hast. Du wählst es wie in jedem Chat.',
    },
    {
      question: 'Finde ich alte Berichte wieder?',
      answer:
        'Ja. Sie bleiben auf der Seite Tiefenrecherche, wo du sie durchsuchen, filtern, öffnen und exportieren kannst.',
    },
    {
      question: 'Was kostet es?',
      answer:
        'Jeder Tarif enthält eine Anzahl Aufträge pro Monat, live im Tarifbereich dieser Seite und auf der Preisseite angezeigt. Den Preis erfährst du vor jedem Auftrag, der nicht enthalten ist.',
    },
  ],
  costAnswerPaid:
    'Jeder Bericht wird in einem kostenpflichtigen Tarif aus Ihrem Guthaben bezahlt, bis zu einem Limit, das Sie vor dem Start akzeptieren. Die aktuellen Beträge und die Kosten eines Abbruchs stehen auf dieser Seite.',
  closingTitle: 'Stelle die Frage, für die eine Suche nicht reicht',
  closingBody:
    'Starte eine Tiefenrecherche im Chat oder auf der eigenen Seite und mach dann mit deinem Tag weiter.',
};

export const DE_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Tiefenrecherche in ClawAI: lange Berichte mit Quellen in vielen Sprachen',
  description:
    'Stelle eine große Frage, und ClawAI recherchiert sie im Hintergrund in vielen öffentlichen Quellen und Sprachen und schreibt einen langen Bericht mit Quellenliste und einer Liste der Seiten, die sich nicht öffnen ließen.',
  keywords: [
    'Tiefenrecherche',
    'KI-Recherchebericht',
    'Recherche mit Quellen',
    'mehrsprachige Recherche',
  ],
};
