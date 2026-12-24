import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (de). Shape and rules: `VideoInChatMarketingDictionary`. */
export const DE_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: 'Stimme und Video im Chat',
  title: 'Bitten Sie im Chat um ein Video oder einen Sprechertext und erhalten Sie eine Datei',
  intro:
    'Beschreiben Sie in einem normalen Chat, was Sie möchten. Das Modell, das Sie wählen, etwa Claude, GPT oder Gemini, schreibt das Skript und die Szenenliste und führt Regie, und Video- und Sprachmodelle von Partnern erzeugen Bilder und Sprache. Sie erhalten ein Video von bis zu 60 Sekunden, auf Wunsch mit Stimme.',
  scopeNote:
    'Heute bis zu 60 Sekunden, eine Grenze, die später angehoben werden kann. Gefilmte Szenen entstehen bei Partnermodellen, daher kann eine Szene misslingen, und manche Anfragen werden abgelehnt.',
  openCta: 'Chat öffnen',
  signUpCta: 'Kostenloses Konto erstellen',
  getsCta: 'Das bekommen Sie',
  pricingCta: 'Tarife und Preise ansehen',
  teaserCta: 'So funktionieren Stimme und Video im Chat',
  teaserBody:
    'Bitten Sie im Chat um ein Video. Das Modell, das Sie wählen, schreibt und leitet es, Partnermodelle filmen und sprechen es, und Sie erhalten eine Datei von bis zu 60 Sekunden.',
  sectionNavLabel: 'Auf dieser Seite',
  getsTitle: 'Das bekommen Sie',
  getsIntro: 'Ein kurzes Video und eine Stimme, aus einer Bitte in einfachen Worten.',
  gets: [
    {
      title: 'Das Modell Ihrer Wahl schreibt und führt Regie',
      body: 'Das Modell, das Sie wählen, etwa Claude, GPT oder Gemini, macht aus Ihrer Bitte ein Skript und eine Szenenliste, entscheidet, wie jede Szene aussehen soll, und hält die Teile von Anfang bis Ende stimmig.',
    },
    {
      title: 'Partnermodelle filmen',
      body: 'Für Szenen, die gefilmt aussehen sollen, erzeugen Partner-Videomodelle das Material nach den Regieanweisungen des Modells Ihrer Wahl. ClawAI wählt ein Partnermodell für die Aufgabe.',
    },
    {
      title: 'Eine Stimme für Ihr Video',
      body: 'Bitten Sie um einen Sprecher: Ein Partner-Sprachmodell spricht das Skript in der gewünschten Sprache, soweit diese Stimme sie unterstützt, und es wird über das Video gelegt.',
    },
    {
      title: 'Auch gezeichnete Videos',
      body: 'Für eine Erklärung, ein Diagramm oder ein Stück aus Titel und Text kann ClawAI das Video selbst aus Text, Bildern und Diagrammen zeichnen, mit Untertiteln, wenn es eine Stimme hat.',
    },
    {
      title: 'Breit, hochkant oder quadratisch',
      body: 'Bitten Sie um das Format, in dem das Video laufen soll, breit, hochkant oder quadratisch, soweit das Modell, das es erzeugt, dieses Format unterstützt.',
    },
  ],
  stepsTitle: 'So entsteht ein Video',
  stepsIntro: 'Vier Schritte, alle im Chat.',
  steps: [
    {
      title: 'Sie fragen',
      body: 'Schreiben Sie, worum es im Video geht, für wen es ist und wie lang es sein soll, so wie Sie es einem Menschen sagen würden.',
    },
    {
      title: 'Das Modell plant',
      body: 'Das Modell Ihrer Wahl schreibt Skript und Szenen und wählt, was gefilmt und was gezeichnet wird.',
    },
    {
      title: 'Die Szenen entstehen',
      body: 'Partnermodelle filmen die gefilmten Szenen, ClawAI zeichnet die gezeichneten, und auf Wunsch wird eine Stimme erzeugt.',
    },
    {
      title: 'Zusammenfügen und Lieferung',
      body: 'Szenen, Stimme und eventuelle Musik werden zu einer Datei zusammengefügt, die Sie im Chat abspielen und herunterladen können.',
    },
  ],
  kindsTitle: 'Gefilmt und gezeichnet',
  kindsIntro: 'Zwei Arten von Video, und Sie können beide anfordern.',
  kinds: [
    {
      title: 'Gefilmt',
      body: 'Szenen, die wie Aufnahmen aussehen, erzeugt von Partner-Videomodellen. Das liefert „Mach ein Video über …“ standardmäßig.',
    },
    {
      title: 'Gezeichnet',
      body: 'Text, Bilder und Diagramme, die ClawAI animiert. Nutzen Sie es auf Wunsch, im kostenlosen Tarif oder wenn Filmen nicht möglich ist.',
    },
  ],
  honestTitle: 'Ehrliche Grenzen',
  honest: [
    {
      title: 'Bis zu 60 Sekunden',
      body: 'Das ist heute das längste Video. Die Grenze ist eine Einstellung, die wir später anheben können; dann aktualisieren wir diese Seite.',
    },
    {
      title: 'Nicht jede Szene gelingt',
      body: 'Gefilmte Szenen stammen von Partnermodellen, und ein Modell kann ein Detail falsch machen. Prüfen Sie das Ergebnis, bevor Sie es veröffentlichen.',
    },
    {
      title: 'Manche Anfragen werden abgelehnt',
      body: 'Wir lehnen sexuelle Inhalte mit realen Personen ab sowie jeden sexuellen, missbräuchlichen oder ausbeuterischen Inhalt, der Minderjährige betrifft. Partnermodelle wenden zusätzlich ihre eigenen Filter an.',
    },
    {
      title: 'Kostenlose Videos tragen unsere Schlusskarte',
      body: 'Ein Video aus dem kostenlosen Tarif endet mit einer kurzen ClawAI-Karte.',
    },
  ],
  costTitle: 'Was es kostet',
  costIntro:
    'Bezahltarife bezahlen Video aus ihrem Guthaben. Das monatliche gezeichnete Video des Gratistarifs ist inbegriffen. Genaue Preise und Tarifkontingente stehen auf der Preisseite.',
  cost: [
    {
      title: 'Preis nach Länge und Qualität',
      body: 'Ein längeres oder schärferes Video kostet mehr. Ein größerer Auftrag zeigt seinen Preis vor dem Start, und Sie entscheiden, ob es weitergeht.',
    },
    {
      title: 'Bezahltarife nutzen Guthaben',
      body: 'Jeder Bezahltarif kann mit seinem Guthaben Video erzeugen. Der kostenlose Tarif enthält jeden Monat ein kleines gezeichnetes Video.',
    },
    {
      title: 'Eine misslungene Szene kann erneut versucht werden',
      body: 'Misslingt eine Szene, kann ClawAI sie auf eigene Kosten erneut versuchen, innerhalb der von uns gesetzten Grenzen, einschließlich eines Tageslimits.',
    },
  ],
  faqTitle: 'Fragen',
  faq: [
    {
      question: 'Was sind Stimme und Video im Chat?',
      answer:
        'Eine Möglichkeit, in einem normalen Chat um ein kurzes Video zu bitten, mit oder ohne Stimme. Das Modell Ihrer Wahl schreibt und leitet es, und Partnermodelle erzeugen Bild und Sprache.',
    },
    {
      question: 'Wie lang kann ein Video sein?',
      answer: 'Heute bis zu 60 Sekunden. Nennen Sie keine Länge, macht ClawAI ein kurzes.',
    },
    {
      question: 'Wer filmt das Video?',
      answer:
        'Partner-Videomodelle filmen die Szenen nach den Anweisungen des Modells Ihrer Wahl. ClawAI wählt das Modell für die Aufgabe.',
    },
    {
      question: 'Kann ich ein Video ohne Filmen bekommen?',
      answer:
        'Ja. Bitten Sie um ein gezeichnetes Video, und ClawAI animiert Text, Bilder und Diagramme selbst.',
    },
    {
      question: 'Welche Tarife können Video erzeugen?',
      answer:
        'Bezahltarife erzeugen Video mit ihrem Guthaben, und der kostenlose Tarif enthält jeden Monat ein kleines gezeichnetes Video. Die aktuellen Zahlen stehen auf der Preisseite.',
    },
    {
      question: 'Was passiert, wenn mein Guthaben nicht reicht?',
      answer:
        'Das Video wird nicht gestartet, und der Chat sagt Ihnen klar, dass Sie Guthaben aufladen und noch einmal fragen müssen.',
    },
  ],
  demoTitle: 'Videos aus dem ClawAI-Chat',
  demoIntro:
    'Beide entstanden durch eine Bitte im Chat. Sie werden so gezeigt, wie sie herauskamen, mit Ton und Untertiteln.',
  filmedDemoTitle: 'Gefilmt, zwei Szenen, arabische Stimme',
  filmedDemoBody:
    'Ein Meer bei Sonnenuntergang und eine Tasse Kaffee auf einem Tisch, mit kurzem Sprechertext auf Ägyptisch-Arabisch und Untertiteln.',
  drawnDemoTitle: 'Gezeichnet, 15 Sekunden, englische Stimme',
  drawnDemoBody:
    'Eine Erklärung, wie Regen entsteht, gezeichnet aus Text und Formen, mit Stimme, Musik und Untertiteln.',
  transcriptLabel: 'Gesprochener Text',
  shotsTitle: 'Die Videokarte im Chat',
  filmedShotAlt:
    'Videokarte in einem ClawAI-Chat mit den Vermerken Gefilmt und Fertig, mit einem Player, der einen Strand bei Sonnenuntergang zeigt, Download-Schaltfläche und allen abgehakten Schritten.',
  filmedShotCaption:
    'Ein gefilmtes Video: Sie sehen jeden Schritt und jede Einstellung und spielen es dann ab oder laden es herunter.',
  drawnShotAlt:
    'Videokarte in einem ClawAI-Chat mit den Vermerken Gezeichnet und Fertig, mit einem Player, der den Titel How Rain Forms zeigt, Download-Schaltfläche und den Schritten.',
  drawnShotCaption: 'Ein gezeichnetes Video: dieselbe Karte, ohne Filmschritt.',
  closingTitle: 'Sagen Sie einem Chat, was er filmen soll',
  closingBody:
    'Beschreiben Sie das gewünschte Video und erhalten Sie es als Datei, bis zu 60 Sekunden.',
};

export const DE_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Stimme und Video im ClawAI-Chat: ein Video von bis zu 60 Sekunden',
  description:
    'Bitten Sie im Chat um ein Video oder einen Sprechertext. Das Modell Ihrer Wahl schreibt und leitet es, Partnermodelle filmen und sprechen es, und Sie erhalten eine Datei von bis zu 60 Sekunden.',
  keywords: ['KI-Video aus dem Chat', 'KI-Sprecher', 'Text zu Video'],
};
