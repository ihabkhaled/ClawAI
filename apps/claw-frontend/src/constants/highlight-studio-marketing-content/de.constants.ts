import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

/**
 * The German copy of the public Highlight Studio page. Every claim mirrors the English file
 * (`en.constants.ts`); no price, plan allowance or new claim is added here.
 */
export const DE_HIGHLIGHT_STUDIO_MARKETING_CONTENT: HighlightStudioMarketingDictionary = {
  eyebrow: 'Neu in ClawAI: Highlight Studio',
  title: 'Aus einem langen Video werden seine besten kurzen Clips',
  intro:
    'Füge den Link zu einem langen aufgezeichneten Video ein – von YouTube oder einer der vielen anderen Plattformen, die wir unterstützen. Die Server von ClawAI prüfen jedes Bild und die gesamte Tonspur, und die KI-Modelle deiner Wahl untersuchen die stärksten Momente, unterstützt durch eine Webrecherche zum Thema. Du bekommst kurze Clips, jeweils mit Titel, Beschreibung und Tags in deiner Sprache, bereit zum Kopieren und Herunterladen.',
  launchNote:
    'Clips gelingen am besten bei gesprochenen Erklärvideos. Bei freier Rede, etwa Interviews, Podcasts oder Livesendungen, kann ein Clip mitten im Satz beginnen oder enden.',
  heroAlt:
    'Ein fertiger Auftrag in ClawAI: drei Clips, jeder mit Download-Schaltfläche sowie Titel, Beschreibung und Tags mit eigenen Kopieren-Schaltflächen.',
  screenshotNote:
    'Echte Screenshots der App auf Englisch, aus Testläufen mit einem Wissenschaftsvideo. Videomaterial: NASA Science. Die NASA wirbt nicht für ClawAI.',
  openCta: 'Highlight Studio öffnen',
  signUpCta: 'Kostenloses Konto erstellen',
  howItWorksCta: 'So funktioniert es',
  teaserCta: 'So funktioniert Highlight Studio',
  teaserBody:
    'Füge den Link zu einem langen Video ein, wähle deine KI-Juroren und erhalte kurze Clips, jeder mit Titel, Beschreibung und Tags in deiner Sprache, zum Kopieren und Herunterladen.',
  sectionNavLabel: 'Auf dieser Seite',
  stepsTitle: 'So funktioniert es, in fünf Schritten',
  stepsIntro:
    'Von einem eingefügten Link zu Clips, die du veröffentlichen kannst. Die Bilder sind echte Screenshots der App.',
  steps: [
    {
      title: 'Link zu einem langen Video einfügen',
      body: 'Nimm ein aufgezeichnetes Video von YouTube oder einer anderen unterstützten Plattform. Wie lang es höchstens sein darf, hängt von deinem Tarif ab, und du siehst diese Grenze vor dem Start. ClawAI prüft, ob es das Video lesen kann, bevor irgendetwas startet.',
    },
    {
      title: '3 bis 5 KI-Modelle auswählen',
      body: 'Wähle aus den Modellen deines Tarifs diejenigen, die dein Video bewerten. Jedes davon ist geeignet: Modelle, die Bilder sehen, sind in der Liste markiert und bekommen zusätzlich Bilder der stärksten Momente. Im Free-Tarif wählst du 3.',
    },
    {
      title: 'Clips festlegen',
      body: 'Lege fest, wie viele Clips du willst (bis zur Grenze deines Tarifs), nach welchen Arten von Momenten gesucht wird, ob Hochformat, Querformat oder beides, und in welcher Sprache die Titel sein sollen. Vor dem Start siehst du eine Kostenschätzung oder dass ClawAI das Video bezahlt.',
    },
    {
      title: 'ClawAI findet die Momente',
      body: 'Unsere Server prüfen jedes Bild und den Ton vom Anfang bis zum Ende. Danach untersuchen deine Modelle die stärksten Momente mit einer Webrecherche zum Thema, und ihre Urteile werden zu einer Rangfolge zusammengeführt.',
    },
    {
      title: 'Kopieren, herunterladen, veröffentlichen',
      body: 'Jeder Clip kommt mit Titel, Beschreibung und einer Zeile kommagetrennter Tags, jeweils mit eigener Kopieren-Schaltfläche. Lade die Clips herunter und veröffentliche sie selbst.',
    },
  ],
  platformsCta: 'Unterstützte Plattformen ansehen',
  momentsTitle: 'Bestimme, was als Highlight zählt',
  momentsIntro:
    'Kombiniere die Arten von Momenten, die zu deinem Video passen, und ergänze ein Set für Gaming, Sport, Nachrichten, Technik, Talkshows oder Live-Auftritte.',
  moments: [
    {
      title: 'Beste Spielzüge und beste Szenen',
      body: 'Die herausragende Action, das große Finale und die Szenen, über die alle danach reden.',
    },
    {
      title: 'Die lustigsten Momente',
      body: 'Witze, Reaktionen, Pannen und die Momente, mit denen niemand gerechnet hat.',
    },
    {
      title: 'Größtes virales Potenzial',
      body: 'Die Momente, denen die Modelle am ehesten zutrauen, für sich allein Aufmerksamkeit zu erregen. Das ist ihre Einschätzung, keine Prognose der Aufrufe.',
    },
    {
      title: 'Die coolsten und intensivsten',
      body: 'Entscheidende Spielzüge, knappe Situationen und souveräne Aktionen unter Druck.',
    },
    {
      title: 'Emotional und überraschend',
      body: 'Große Reaktionen, Enthüllungen und Wendungen, die die Geschichte verändern.',
    },
    {
      title: 'Informativ und zitierfähig',
      body: 'Kernaussagen, teilenswerte Zitate und praktische Tipps aus Vorträgen, Nachrichten und Technikvideos.',
    },
  ],
  momentsNote:
    'Ein Video enthält vielleicht nicht genug starke Momente jeder gewählten Art, daher kannst du weniger Clips bekommen als gewünscht. ClawAI füllt die Auswahl nie mit schwachen auf.',
  analysisTitle: 'Wie ein langes Video gelesen wird',
  analysisIntro: 'Drei Dinge passieren, bevor auch nur ein Clip geschnitten wird.',
  analysis: [
    {
      title: 'Jedes Bild und die ganze Tonspur, auf unseren Servern',
      body: 'Die Server von ClawAI gehen jedes Bild des Videos und seinen Ton von Anfang bis Ende durch, achten auf Bewegung, Szenenwechsel und Veränderungen im Ton, und das Gesprochene wird verschriftlicht.',
    },
    {
      title: 'Webrecherche zum Thema',
      body: 'ClawAI recherchiert im Web, worum es im Video geht, etwa das Spiel, das Match, das Event oder das Produkt, damit die Modelle wissen, wer wer ist und wie ein großer Moment aussieht.',
    },
    {
      title: 'Deine Modelle bewerten die stärksten Momente',
      body: 'Die stärksten Kandidaten gehen an die 3 bis 5 Modelle, die du gewählt hast. Jedes bewertet sie für sich anhand des Gesagten, der Bildnotizen von ClawAI und der Recherche (ein Modell, das Bilder sieht, bekommt zusätzlich Bilder), und ClawAI führt ihre Punkte zu einer Rangfolge zusammen.',
    },
  ],
  analysisNote:
    'Die KI-Modelle sehen sich nicht jedes Bild an: Sie untersuchen die stärksten Momente, die der Scan findet. Ein sehr kurzer oder leiser Moment kann trotzdem durchrutschen, und Webergebnisse können falsch oder veraltet sein. Prüfe daher Namen und Fakten, bevor du etwas veröffentlichst.',
  outputTitle: 'Jeder Clip kommt bereit zum Veröffentlichen',
  outputIntro: 'Jeder Clip ist ein kurzes Video mit allem, was du zum Veröffentlichen brauchst.',
  output: [
    {
      title: 'Hochformat, Querformat oder beides',
      body: 'Erhalte 9:16-Clips für Smartphones, 16:9-Clips für breite Bildschirme oder beide Fassungen jedes Clips. Weicht das Format von der Quelle ab, bleibt das ganze Bild vor einem unscharfen Hintergrund sichtbar. Auf dem Smartphone kann es dann klein wirken, also prüfe jeden Clip vor dem Posten.',
    },
    {
      title: 'Titel und Beschreibung in deiner Sprache',
      body: 'Geschrieben nach dem, was im Clip wirklich passiert, und nach der Recherche zum Thema, in der Sprache, die du aus den 13 Sprachen der App wählst.',
    },
    {
      title: 'Tags zum Einfügen',
      body: 'Eine Zeile mit kommagetrennten Tags, bereit zum Einfügen bei YouTube oder wo immer du postest.',
    },
    {
      title: 'Kopieren-Schaltflächen und Downloads',
      body: 'Kopiere jeden Titel, jede Beschreibung und jede Tag-Zeile mit einem Klick und lade jeden Clip herunter, um ihn zu behalten oder selbst zu posten.',
    },
  ],
  limitsTitle: 'Gut zu wissen',
  limits: [
    {
      title: 'Gemacht für lange Aufnahmen',
      body: 'Wie lang ein Video sein darf, hängt von deinem Tarif ab. Was dein Tarif erlaubt, etwa das längste Video, die Zahl der Clips und wie viele Aufträge du starten kannst, siehst du vor dem Start.',
    },
    {
      title: 'Öffentliche Videos, die der Server lesen kann',
      body: 'Private Videos können nicht gelesen werden, und eine Plattform kann einen Server selbst bei einem öffentlichen Video abweisen. ClawAI prüft den Link und sagt es dir, bevor irgendetwas startet.',
    },
    {
      title: 'Download innerhalb von 4 Stunden',
      body: 'Clips, Vorschaubilder, Untertitel, Titel, Beschreibungen und Tags lassen sich 4 Stunden nach Ende des Auftrags herunterladen. Danach werden sie endgültig gelöscht; sie erneut zu bekommen, bedeutet einen neuen Auftrag, den du erneut bezahlst. Auch die Kopie des Quellvideos ist bis dahin von unseren Servern gelöscht.',
    },
    {
      title: 'Lange Videos brauchen Zeit',
      body: 'Das geht nicht sofort. Ein langes Video braucht eine Weile, und du kannst jeden Schritt des Auftrags verfolgen, während er läuft.',
    },
    {
      title: 'Lies, bevor du postest',
      body: 'KI kann sich irren: Ein Schnitt kann etwas zu früh oder zu spät beginnen, ein Moment kann fehlen und ein Titel kann einen Namen falsch schreiben. Prüfe jeden Clip und jede Textzeile, bevor du postest.',
    },
    {
      title: 'Preis nach Videolänge, erzeugten Clips und Modellnutzung',
      body: 'Der Preis hängt von der Länge des Quellvideos, von der Zahl der erzeugten Clip-Fassungen und von den Modellen ab, die du wählst. Vor dem Start siehst du eine Kostenschätzung oder dass ClawAI das Video bezahlt, und ein Auftrag, der mehr kosten würde als freigegeben, hält an und fragt dich zuerst. Die Auftragsseite zeigt, was von deinem Guthaben abgebucht wurde.',
    },
    {
      title: 'Im Free-Tarif',
      body: 'ClawAI bezahlt die KI-Modelle, die dein Video bewerten und die Texte schreiben. Free-Videos haben kleinere Grenzen und teilen sich ein von ClawAI festgelegtes Tagesbudget: Ist es aufgebraucht, musst du es vielleicht an einem anderen Tag erneut versuchen.',
    },
  ],
  faqTitle: 'Häufige Fragen',
  faq: [
    {
      question: 'Was ist Highlight Studio?',
      answer:
        'Ein Werkzeug von ClawAI, das aus einem langen aufgezeichneten Video kurze Highlight-Clips macht, jeweils mit vorgeschlagenem Titel, Beschreibung und Tags in deiner Sprache, bereit zum Kopieren und Herunterladen.',
    },
    {
      question: 'Welche Videos kann ich verwenden?',
      answer:
        'Ein aufgezeichnetes Video von YouTube oder einer der vielen anderen Plattformen, die wir unterstützen. Wie lang es höchstens sein darf, hängt von deinem Tarif ab. ClawAI prüft den Link vor dem Start, und private Videos können nicht gelesen werden. Du kannst auch eine Videodatei von deinem Computer hochladen.',
    },
    {
      question: 'Sieht sich ein KI-Modell jedes Bild an?',
      answer:
        'Nein. Unsere Server prüfen jedes Bild und die ganze Tonspur, um die auffälligen Momente zu finden. Die 3 bis 5 Modelle deiner Wahl untersuchen dann diese stärksten Momente genau, zusammen mit der Recherche zum Thema.',
    },
    {
      question: 'Wie viele Clips bekomme ich?',
      answer:
        'Das legst du fest, bis zur Grenze deines Tarifs. Hat das Video nicht genug starke Momente der gewählten Arten, bekommst du weniger Clips statt schwacher.',
    },
    {
      question: 'In welchen Sprachen gibt es Titel, Beschreibungen und Tags?',
      answer:
        'In der Sprache, die du wählst: Englisch, Arabisch, Deutsch, Spanisch, Persisch, Französisch, Hindi, Italienisch, Japanisch, Portugiesisch, Russisch, Thai oder Chinesisch. Zu jedem gibt es eine Kopieren-Schaltfläche.',
    },
    {
      question: 'Kann ClawAI die Clips auf meinen YouTube-Kanal hochladen?',
      answer:
        'Noch nicht. Das Hochladen auf deinen eigenen YouTube-Kanal ist derzeit nicht verfügbar. Lade deine Clips herunter und veröffentliche sie selbst. Sobald das Hochladen möglich ist, kannst du deine Clips auch so planen, dass sie nacheinander öffentlich werden. Auch das Posten auf TikTok ist noch nicht verfügbar.',
    },
    {
      question: 'Muss mir das Video gehören?',
      answer:
        'Du brauchst das Recht, es zu nutzen. Dass du einen Link einfügen kannst, gibt dir noch nicht das Recht, ein Video weiterzuverwenden. Nutze nur Videos, die dir gehören oder die du nutzen darfst.',
    },
    {
      question: 'Wie lange kann ich meine Clips herunterladen?',
      answer:
        '4 Stunden lang nach Ende des Auftrags. Danach werden die Clips und ihre Texte endgültig gelöscht, und um sie erneut zu bekommen, startest du einen neuen Auftrag und bezahlst erneut. Im Free-Tarif verbraucht ein neuer Auftrag außerdem einen deiner monatlichen Aufträge. Die Kopie des Quellvideos wird in derselben Zeit von unseren Servern gelöscht.',
    },
    {
      question: 'Was kostet es?',
      answer:
        'Der Preis hat drei Teile: jede Minute des Quellvideos, jede erzeugte Clip-Fassung und die Nutzung der Modelle deiner Wahl. Vor dem Start siehst du eine Kostenschätzung oder dass ClawAI das Video bezahlt. Im Free-Tarif bezahlt ClawAI die KI-Modelle. Danach zeigt die Auftragsseite, was wirklich von deinem Guthaben abgebucht wurde.',
    },
    {
      question: 'Gehen meine Clips viral?',
      answer:
        'Das kann niemand versprechen. „Größtes virales Potenzial“ ist die Einschätzung der Modelle, welche Momente herausstechen; die Aufrufe hängen von deinem Publikum und der Plattform ab.',
    },
  ],
  closingTitle: 'Dein nächstes langes Video, in kurzen Clips',
  closingBody:
    'Füge einen Link ein, wähle deine Modelle und die gewünschten Momente und erhalte Clips mit Titeln, Beschreibungen und Tags, die bereit zum Posten sind.',
};

/** German SEO copy for the page. */
export const DE_HIGHLIGHT_STUDIO_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Highlight Studio: KI-Highlight-Clips aus langen Videos',
  description:
    'Füge den Link zu einem langen Video ein und erhalte seine besten Momente als kurze Clips im Hoch- oder Querformat, jeweils mit Titel, Beschreibung und Tags in deiner Sprache, bereit zum Kopieren und Herunterladen.',
  keywords: [
    'KI-Highlight-Clips',
    'langes Video in kurze Clips',
    'Video-Highlights erstellen',
    'Hochformat-Clips aus langen Videos',
    'KI-Videotitel und Tags',
  ],
};
