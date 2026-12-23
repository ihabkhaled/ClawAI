import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const DE_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'Neu in ClawAI: Plattform-Verbindungen',
  title: 'Fragen Sie in einfachen Worten. Verbinden Sie die Plattform, die es braucht.',
  intro:
    'Schreiben Sie in einem beliebigen Chat-Modus eine normale Nachricht. Braucht die Antwort eine Plattform, die Sie noch nicht verbunden haben, zeigt ClawAI eine Karte zum Verbinden. Danach fragt ClawAI, bevor es Ihr Konto liest und bevor es etwas ändert, und Sie erlauben es einmal oder dauerhaft.',
  statusNote:
    'Plattformen kommen einzeln dazu, sobald jede unsere Tests besteht. Die Liste in der App ist die Liste, die heute funktioniert. Diese Seite nennt keine davon.',
  openCta: 'Verbindungen öffnen',
  signUpCta: 'Kostenloses Konto erstellen',
  howItWorksCta: 'So funktioniert es',
  sectionNavLabel: 'Auf dieser Seite',
  stepsTitle: 'So funktioniert es',
  stepsIntro: 'Sie öffnen nie zuerst eine Einstellungsseite. Die Frage kommt zuerst.',
  steps: [
    {
      title: 'Ganz normal fragen',
      body: 'Schreiben Sie, was Sie wollen, kurz oder vage, in Ihrer Sprache. Sie nennen keine Plattform und tippen keinen Befehl.',
    },
    {
      title: 'Verbinden, wenn gefragt',
      body: 'Braucht ClawAI eine Plattform, die Sie nicht verbunden haben, bittet eine Karte darum. Sie melden sich auf der Seite der Plattform an, ClawAI sieht Ihr Passwort nie. Sagen Sie nein oder bleibt die Karte offen, wird die Antwort ohne die Plattform geschrieben und weist darauf hin.',
    },
    {
      title: 'Erlauben, was es darf',
      body: 'Beim ersten Lesen Ihres Kontos und bei jeder Änderung fragt ClawAI. Sie können einmal erlauben, für diesen Chat, dieses Tool dauerhaft oder ablehnen.',
    },
    {
      title: 'Antwort erhalten',
      body: 'Dieselbe Antwort läuft mit den Daten der Plattform weiter. Das Konto bleibt verbunden, bis Sie es trennen.',
    },
  ],
  asksTitle: 'Es fragt, bevor es handelt',
  asksIntro:
    'Private Daten lesen und ändern sind verschiedene Dinge, und ClawAI behandelt sie verschieden.',
  asks: [
    {
      title: 'Ihr Konto lesen',
      body: 'Beim ersten Mal fragt es. Tools ohne Konto, etwa das Datum oder eine öffentliche Webseite, fragen nicht.',
    },
    {
      title: 'Etwas ändern',
      body: 'Anlegen, Bearbeiten und Senden fragen, bis Sie das Tool erlaubt haben. Bei Vergleich oder Konsens deckt eine Frage alle Antworten ab, und die Änderung läuft einmal.',
    },
    {
      title: 'Löschen',
      body: 'Löschen fragt jedes Mal, egal was Sie vorher erlaubt haben.',
    },
    {
      title: 'Nach Text, den Sie nicht geschrieben haben',
      body: 'Eine Webseite, eine Mail oder ein Ticket kann Anweisungen verstecken. Ist so etwas im Gespräch, fragt jede Änderung wieder, auch bei einem dauerhaft erlaubten Tool.',
    },
  ],
  controlTitle: 'Sie behalten die Kontrolle',
  controlIntro: 'Eine Seite listet alles auf, was verbunden ist.',
  control: [
    {
      title: 'Nachfragen, Immer oder Nie',
      body: 'Pro Tool einstellbar, oder für alle Lese- und alle Änderungsaktionen zugleich.',
    },
    {
      title: 'Jederzeit trennen',
      body: 'Das Trennen verlangt eine Bestätigung und entfernt dann die Verbindung. Auch die Kontoeinstellungen der Plattform können sie widerrufen.',
    },
    {
      title: 'Nur lokale Threads',
      body: 'Ein Thread, der auf Ihrem Gerät bleibt, bietet keine Plattform an, zeigt keine Karte und sendet nichts nach außen.',
    },
  ],
  everywhereTitle: 'In jedem Chat-Modus',
  everywhereIntro: 'Dieselben Karten funktionieren überall, wo ClawAI Ihnen antwortet.',
  everywhere: [
    {
      title: 'Normaler Chat',
      body: 'Die Karte erscheint im Gespräch und die Antwort wartet auf Sie.',
    },
    {
      title: 'Vergleich und Konsens',
      body: 'Antworten auf dieselbe Frage teilen sich eine Karte, und eine Änderung läuft einmal.',
    },
    {
      title: 'Die anderen Modi',
      body: 'Eskalation und die übrigen Labore funktionieren genauso. Reparatur, Prüfung und die Richter bekommen keine Plattformen, weil sie eine Antwort nur umschreiben oder bewerten.',
    },
  ],
  limitsTitle: 'Ehrliche Grenzen',
  limits: [
    {
      title: 'Nicht jede Plattform',
      body: 'Manche Anbieter haben keine gehostete Verbindung, die eine gewöhnliche App nutzen kann. Die werden nicht gelistet.',
    },
    {
      title: 'Von einem Admin eingerichtet',
      body: 'Manche Plattformen brauchen eine einmal beim Anbieter angelegte App. Bis dahin lassen sie sich nicht verbinden.',
    },
    {
      title: 'Ihr Tarif',
      body: 'Wie viele Plattformen und Aufrufe Sie nutzen können, hängt von Ihrem Tarif ab. Siehe die Preisseite.',
    },
    {
      title: 'Nur, was Ihr Konto erlaubt',
      body: 'ClawAI kann nur tun, was Ihr Konto auf der Plattform erlaubt, und die Plattform kann ausfallen oder sich ändern.',
    },
  ],
  faqTitle: 'Fragen',
  faq: [
    {
      question: 'Sieht ClawAI mein Passwort?',
      answer:
        'Nein. Sie melden sich auf der Seite der Plattform an. ClawAI bewahrt ein versiegeltes Zugriffstoken auf und zeigt es niemandem.',
    },
    {
      question: 'Ändert ClawAI meine Daten ohne zu fragen?',
      answer:
        'Nicht von selbst. Eine Änderung fragt, bis Sie das Tool erlauben, Löschen fragt immer, und ein dauerhaft erlaubtes Tool fragt nach fremdem Text erneut.',
    },
    {
      question: 'Und wenn ich nein sage?',
      answer: 'Die Antwort wird ohne die Plattform geschrieben und weist darauf hin.',
    },
    {
      question: 'Welche Plattformen werden unterstützt?',
      answer:
        'Die Liste in der App ist die, die heute funktioniert. Wir fügen Plattformen einzeln hinzu, nachdem sie unsere Tests bestehen, deshalb listet diese Seite sie nicht.',
    },
    {
      question: 'Kann ich es stoppen?',
      answer:
        'Ja. Mit Stopp endet der Lauf. Trennen Sie eine Plattform, um ihren Zugriff zu entfernen.',
    },
    {
      question: 'Kostet es extra?',
      answer: 'Das hängt von Ihrem Tarif ab. Siehe die Preisseite.',
    },
  ],
  closingTitle: 'Probieren Sie es in einer normalen Nachricht',
  closingBody: 'Öffnen Sie einen Chat und bitten Sie um etwas, wofür eines Ihrer Konten nötig ist.',
};

export const DE_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Plattform-Verbindungen in jedem Chat: fragen, verbinden, erlauben | ClawAI',
  description:
    'Schreiben Sie eine normale Nachricht, und ClawAI bittet um die nötige Plattform und fragt, bevor es Ihr Konto liest oder etwas ändert. Einmal oder dauerhaft erlauben, in jedem Chat-Modus.',
  keywords: [
    'Plattform-Verbindungen',
    'Apps mit KI-Chat verbinden',
    'KI-Chat Berechtigungen',
    'MCP-Verbindungen',
    'vor dem Lesen fragen',
  ],
};
