import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (de). Shape and rules: `ReadingTheWebDictionary`. */
export const DE_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'Unser Leser',
  title: 'Wie wir das Web lesen',
  intro:
    'Wenn ClawAI eine Frage recherchiert, liest es in Ihrem Namen öffentliche Webseiten. Diese Seite beschreibt, wie sich unser Leser verhält und wie Websitebetreiber oder auf einer Seite erwähnte Personen uns bitten können aufzuhören.',
  sectionNavLabel: 'Auf dieser Seite',
  sections: [
    {
      title: 'Wer wir sind',
      body: 'Unser Leser heißt ClawAI-ResearchBot. Seine einfachen Anfragen tragen diesen Namen, Sie sehen ihn also in Ihren Server-Logs. Regeln, die Sie in einer robots.txt für ClawAI-ResearchBot festlegen, gelten für ihn. Manche Seiten werden mit einem gewöhnlichen Browser geöffnet, und diese Besuche tragen diesen Namen nicht; die robots.txt-Prüfung kommt in beiden Fällen zuerst.',
    },
    {
      title: 'robots.txt',
      body: 'Bevor unser Leser eine Seite öffnet, liest er die robots.txt der Website und öffnet nicht, was die Datei für ihn sperrt. Er verteilt seine Anfragen zeitlich. Die eine Ausnahme: Gibt ein Mensch ClawAI einen einzelnen Link und bittet darum, diese Seite zu lesen, liest es genau diese Seite.',
    },
    {
      title: 'Was er liest',
      body: 'Nur öffentliche Seiten. Er meldet sich nicht an, nutzt kein fremdes Konto und versucht nicht, ein Login oder eine Bezahlschranke zu umgehen.',
    },
    {
      title: 'Bitte um Stopp oder Entfernung',
      body: 'Wenn wir Ihre Website nicht lesen sollen, tragen Sie Regeln für ClawAI-ResearchBot in Ihre robots.txt ein. Wenn wir eine Seite oder einen Beitrag von Ihnen aus gespeicherten Rechercheergebnissen entfernen sollen, schreiben Sie uns die Adresse der Seite und, wenn möglich, die Website oder Person, zu der sie gehört. Wir prüfen es und handeln danach.',
    },
    {
      title: 'Löschanfragen',
      body: 'Wenn eine Seite, ein Beitrag oder etwas über Sie aus unserer Recherche entfernt werden soll, schreiben Sie an die unten stehende Adresse mit dem Betreff „Removal request“. Nennen Sie uns die Adresse der Seite oder der Website, was entfernt werden soll und, falls es um eine Person geht, wer das ist. Wir hören auf, diese Website zu lesen, löschen die Seitenkopien, die wir davon aufbewahren, und antworten Ihnen. Ein Mensch prüft jede Anfrage, sie kostet nichts, und Sie müssen keinen Grund nennen.',
    },
  ],
  contactLabel: 'Schreiben Sie an',
  featuresCta: 'Das kann ClawAI',
};

export const DE_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'Wie ClawAI das Web liest: Name des Lesers, robots.txt und wie Sie uns um Stopp bitten',
  description:
    'Der Name des Recherche-Lesers von ClawAI, wie er robots.txt befolgt, was er liest und wie Websitebetreiber oder Personen uns bitten können aufzuhören oder etwas zu entfernen.',
  keywords: ['ClawAI-ResearchBot', 'robots.txt', 'KI-Crawler', 'Seite aus KI-Recherche entfernen'],
};
