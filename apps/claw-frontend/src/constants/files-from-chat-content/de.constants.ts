import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const DE_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary:
    'Bitten Sie in wenigen Worten darum, Dateien zu schreiben, umzuwandeln, zu kürzen, zusammenzufügen, zu übersetzen oder zu vergleichen, und erhalten Sie eine echte Datei im Chat.',
  page: {
    seo: {
      title: 'Dateien im Chat erstellen, umwandeln und bearbeiten',
      description:
        'Wenige Worte genügen für eine echte Datei: neue Dokumente, Umwandeln, Kürzen, Zusammenfügen, Text aus Scans, Übersetzung ganzer Dokumente und Versand nur mit Ihrer Bestätigung.',
      keywords: ['Dateien im Chat umwandeln', 'KI-Dateikonverter', 'Dokumente mit KI bearbeiten'],
    },
    eyebrow: 'Funktion',
    title: 'Dateien im Chat erstellen, umwandeln und bearbeiten',
    summary:
      'Hängen Sie eine Datei an oder fangen Sie bei null an, sagen Sie in wenigen Worten, was Sie brauchen, und eine echte Datei kommt im Gespräch zurück. ClawAI schreibt neue Dateien, wandelt Ihre vorhandenen um, bearbeitet sie und sagt klar, wenn etwas nicht geht.',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: 'Wenige Worte genügen',
        paragraphs: [
          'Sie brauchen keinen langen Prompt. ClawAI liest Ihre Worte zusammen mit Ihrem Anhang und dem bisherigen Gespräch, erkennt daraus Datei, Aufgabe und Format und nennt Ihnen, was es für Sie gewählt hat, etwa ein Format, das Sie nicht angegeben haben.',
          'Fehlt etwas Nötiges, kommt eine einzige kurze Frage. Verlangen Sie einen Typ, den ClawAI nicht erstellen kann, sagt es das und nennt die möglichen Typen, statt Ihnen eine umbenannte Datei zu geben.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: 'Eine neue Datei schreiben',
        paragraphs: [
          'Beschreiben Sie den Inhalt, und ein Modell schreibt ihn. Die Datei selbst baut dann der Code von ClawAI, sodass eine Tabelle echte Zellen und eine Präsentation echte Folien hat. Das Modell gibt der Datei einen Namen in Ihrer Sprache.',
          'Jede einzelne Antwort lässt sich außerdem mit einem Klick als Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX oder ZIP exportieren. Ein Export zählt nie gegen Ihre täglichen Dateien.',
        ],
        items: [
          {
            title: 'Dokumente und Daten',
            body: 'PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF und EPUB.',
          },
          {
            title: 'Kalender, Kontakte und Untertitel',
            body: 'ICS, VCF, SRT und VTT, dazu Notebooks (IPYNB), LaTeX (TEX) und einfache 3D-Formen (STL).',
          },
          {
            title: 'Diagramme und Schaubilder',
            body: 'Flussdiagramme, Mindmaps, Zeitachsen und Diagramme aus Ihren Zahlen, als PNG oder SVG.',
          },
          {
            title: 'Websites und kleine Projekte',
            body: 'Mehrere Dateien in einem ZIP. Links und Syntax werden geprüft, aber nichts wird installiert oder ausgeführt.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: 'Eine vorhandene Datei umwandeln',
        paragraphs: [
          'Diese Arbeit erledigen Konverter, kein Modell, das Ihre Datei abtippt. Zeilen, Bild und Ton stammen aus Ihrer eigenen Datei, und jedes Ergebnis wird noch einmal geöffnet und geprüft, bevor Sie es bekommen.',
        ],
        items: [
          {
            title: 'Daten und Tabellen',
            body: 'CSV, TSV, JSON, YAML, XML, TOML, XLSX, ODS und Parquet, vom einen ins andere, oder als SQL ausgeben.',
          },
          {
            title: 'Bilder',
            body: 'Von PNG, JPG, WEBP, GIF, TIFF, BMP, HEIC oder SVG nach PNG, JPG, WEBP, GIF, TIFF, BMP, ICO oder in ein einziges PDF.',
          },
          {
            title: 'Audio und kurze Videos',
            body: 'MP3, WAV, M4A, OGG, OPUS und FLAC; MP4, MOV, WEBM und MKV. Aus einem Video wird auch ein GIF, einzelne Standbilder oder nur sein Ton.',
          },
          { title: 'PDF-Seiten', body: 'Seiten als PNG oder JPG, oder der Text als TXT.' },
          {
            title: 'Scans und Fotos von Text',
            body: 'TXT, Markdown, DOCX, ein durchsuchbares PDF oder eine Tabelle als XLSX oder CSV. Sie erfahren, wie sicher die Erkennung ist und welche Stellen Sie prüfen sollten.',
          },
          {
            title: 'Archive',
            body: 'Dateien als ZIP, 7Z, TAR oder TAR.GZ packen. Ein RAR lässt sich öffnen, aber nicht erstellen.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: 'Die Datei selbst bearbeiten',
        paragraphs: [
          'Eine Bearbeitung ändert, worum Sie gebeten haben, und lässt den Rest in Ruhe. Passt die Änderung zu nichts in der Datei oder zu mehreren Stellen, wird keine Datei erstellt und Sie erfahren es.',
        ],
        items: [
          {
            title: 'PDF',
            body: 'Seiten zusammenfügen, teilen, auswählen, neu ordnen oder drehen, komprimieren, ein Formular ausfüllen, ein Passwort setzen oder ein Ihnen bekanntes entfernen.',
          },
          {
            title: 'Word, Excel und PowerPoint',
            body: 'Text, Zellen, Zeilen oder Folien direkt in der Datei ändern. Formatvorlagen, Bilder und Diagramme, die Sie nicht erwähnt haben, bleiben, wie sie waren.',
          },
          {
            title: 'Bilder',
            body: 'Größe ändern, zuschneiden, drehen oder komprimieren, auch bis zu einer Dateigröße, die Sie nennen.',
          },
          {
            title: 'Ton und Video',
            body: 'Kürzen, verbinden, stummschalten, verkleinern, komprimieren oder Tempo und Lautstärke ändern.',
          },
          {
            title: 'Tabellen',
            body: 'Filtern, sortieren, Doppelte entfernen, Spalten auswählen, zusammenführen oder aufteilen.',
          },
          {
            title: 'Archive',
            body: 'Nur die genannten Dateien herausnehmen oder ein ZIP oder 7Z mit einem Passwort schützen.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: 'Übersetzen, vergleichen oder in Serie ausfüllen',
        paragraphs: [
          'Manche Aufgaben sind größer als eine Umwandlung. Diese lesen die ganze Datei und geben Ihnen wieder eine Datei, keinen langen Text zum Kopieren.',
        ],
        items: [
          {
            title: 'Ein ganzes Dokument übersetzen',
            body: 'DOCX, XLSX, PPTX, SRT, VTT, TXT und Markdown behalten Format und Gestaltung. Ein übersetztes PDF behält sein Seitenlayout nicht.',
          },
          {
            title: 'Zwei Fassungen vergleichen',
            body: 'Ein Bericht darüber, was sich zwischen zwei Dokumenten, Tabellen oder Textdateien geändert hat.',
          },
          {
            title: 'Eine Vorlage aus einer Tabelle füllen',
            body: 'Ein Word- oder Textdokument pro Zeile oder ein ZIP mit allen. Zeilen, die sich nicht füllen ließen, werden aufgelistet.',
          },
          {
            title: 'Aus Bildern ein kurzes Video',
            body: 'Ihre Bilder in der gewünschten Reihenfolge, mit Ton, wenn Sie eine Audiodatei dazugeben.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: 'Zustellung und Ihre vorhandenen Dateien',
        paragraphs: [
          'Fertige Dateien erscheinen im Chat mit einer Schaltfläche zum Herunterladen, mehrere Ergebnisse laden Sie mit einer Schaltfläche. Nur Sie können sie herunterladen.',
          'Sie können ClawAI bitten, Ihnen eine Datei per E-Mail zu schicken oder in Google Drive zu speichern. Sie geht nur an die Adresse Ihres Kontos oder in Ihr eigenes verbundenes Drive, die Karte zeigt das Ziel, und nichts wird gesendet, bevor Sie die Schaltfläche drücken. E-Mail funktioniert nur dort, wo der Versand eingerichtet ist.',
          'Fragen Sie nach „dem PDF von letzter Woche“, und ClawAI durchsucht Ihre Dateien nach Name, Typ und Datum. Es kann auch Dateien löschen, aber nur die aufgelisteten und erst, wenn Sie Ja sagen.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: 'Geprüft, bevor Sie sie bekommen',
        paragraphs: [
          'Ihre Uploads werden auf Schadsoftware geprüft, bevor irgendetwas sie öffnet, und fertige Dateien noch einmal, bevor sie gespeichert werden. Kann der Scanner nicht antworten, wird der Auftrag abgelehnt.',
          'Umwandlungen laufen in einem getrennten Dienst ohne Internetzugang, ohne Datenbank und ohne Zugangsdaten. Orts- und Geräteangaben werden aus umgewandelten Bildern, Videos und PDFs entfernt, außer Sie möchten sie behalten.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: 'Grenzen, klar benannt',
        paragraphs: [
          'Über einer Grenze wird der Auftrag abgelehnt und Sie sehen die Zahl. Nichts wird gekürzt, ohne dass Sie es erfahren. Das sind die Anfangswerte; wer ClawAI betreibt, kann sie ändern.',
          'Das Umwandeln, Kürzen, Zusammenfügen und Packen als ZIP selbst verbraucht keine Tokens. Dafür gibt es in jedem Plan eine eigene Tageszahl. Dateien, die ein Modell schreibt, haben eine getrennte Tageszahl und nutzen zusätzlich Ihr normales Kontingent. Ein gescheiterter Auftrag zählt bei keiner der beiden.',
        ],
        items: [
          {
            title: 'Ein Auftrag',
            body: 'Bis zu 50 MB an Dateien. Ein PDF darf bis zu 500 Seiten haben.',
          },
          {
            title: 'Video',
            body: 'Bis zu 60 Sekunden, 25 MB und 720p. Ein GIF läuft bis zu 15 Sekunden.',
          },
          { title: 'Audio', body: 'Bis zu 5 Minuten und 15 MB.' },
          {
            title: 'Scans',
            body: 'Bis zu 20 Seiten, auf Englisch, Arabisch, Persisch, Französisch, Deutsch, Spanisch, Portugiesisch, Italienisch, Russisch, Chinesisch, Japanisch, Hindi, Thai, Urdu, Hebräisch, Bengalisch, Koreanisch oder Vietnamesisch.',
          },
          {
            title: 'E-Mail und Drive',
            body: 'Bis zu 10 MB per E-Mail und 15 MB nach Google Drive.',
          },
          {
            title: 'Nicht verfügbar',
            body: 'Es gibt keine Umwandlung von Word-, Excel- oder PowerPoint-Dateien in PDF, die das Seitenlayout erhält. ClawAI erstellt keine Programme und keine RAR-Archive und knackt weder Passwörter noch Kopierschutz. Fettdruck, Schriften, Farben, Rahmen, Zahlenformate und andere Formatierungen in einer vorhandenen Office-Datei kann es nicht ändern. Wird eine Zeile einer Arbeitsmappe gelöscht, bleibt keine Leerzeile: Die Zeilen darunter rücken nach oben und die Formeln gehen mit. Ist das nicht sicher möglich, wird nichts geändert, etwa wenn eine Formel eine Zelle dieser Zeile einzeln liest oder das Blatt eine Excel-Tabelle, Kommentare oder eine Pivot-Tabelle enthält.',
          },
        ],
      },
    ],
    requestExamples: {
      heading: 'Was Menschen tippen und was sie bekommen',
      intro:
        'Je ein Beispiel in jeder Sprache dieser Website. Fragen Sie in der Sprache, in der Sie sonst schreiben.',
      givenLabel: 'Angehängt',
      madeLabel: 'Ergebnis',
      note: 'Das sind Beispiele, keine feste Befehlsliste. Ein Modell liest Ihre Anfrage und kann sie missverstehen; prüfen Sie die Datei, bevor Sie sich darauf verlassen.',
      outcomes: {
        [Locale.EN]: {
          given: 'ein iPhone-Foto (HEIC)',
          made: 'dasselbe Bild als PNG, ohne seinen Standort',
        },
        [Locale.AR]: { given: 'ein kurzes Video', made: 'sein Ton als MP3' },
        [Locale.DE]: { given: 'ein PDF', made: 'ein PDF nur mit den Seiten 3 bis 5' },
        [Locale.ES]: { given: 'eine CSV-Datei', made: 'eine XLSX-Tabelle mit denselben Zeilen' },
        [Locale.FA]: { given: 'ein großes Foto', made: 'eine kleinere Datei desselben Fotos' },
        [Locale.FR]: { given: 'zwei PDF-Dateien', made: 'ein PDF in der gesendeten Reihenfolge' },
        [Locale.HI]: { given: 'eine gescannte Seite', made: 'eine TXT-Datei mit dem Wortlaut' },
        [Locale.IT]: { given: 'ein kurzes Video', made: 'die ersten 20 Sekunden als neues Video' },
        [Locale.JA]: {
          given: 'zwei Fassungen eines Vertrags',
          made: 'ein Bericht über die Änderungen',
        },
        [Locale.PT]: { given: 'mehrere Dateien', made: 'ein ZIP mit allen' },
        [Locale.RU]: {
          given: 'ein Textdokument',
          made: 'eine daraus geschriebene PPTX-Präsentation',
        },
        [Locale.TH]: {
          given: 'ein Word-Dokument',
          made: 'dasselbe Dokument auf Englisch, mit seiner Gestaltung',
        },
        [Locale.ZH]: {
          given: 'ein Foto einer gedruckten Tabelle',
          made: 'eine XLSX-Tabelle mit einer Liste der zu prüfenden Zellen',
        },
      },
    },
    faq: [
      {
        question: 'Welche Dateitypen kann ClawAI erstellen?',
        answer:
          'Dokumente und Daten als PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF und EPUB; Kalender, Kontakte und Untertitel als ICS, VCF, SRT und VTT; Diagramme als PNG oder SVG; Projekte als ZIP. Bei anderen Wünschen nennt es Ihnen, was stattdessen möglich ist.',
      },
      {
        question: 'Kann es mein Word-Dokument in ein PDF umwandeln?',
        answer:
          'Nicht mit demselben Seitenlayout. Der Text lässt sich als neues PDF setzen, und ClawAI sagt Ihnen, dass die Gestaltung nicht erhalten blieb. Für eine genaue Kopie exportieren Sie das PDF aus dem Programm, in dem das Dokument entstanden ist.',
      },
      {
        question: 'Muss ich auf Englisch schreiben?',
        answer:
          'Nein. Fragen Sie in der Sprache, in der Sie sonst schreiben, kurz oder lang. Die Website und die Meldungen rund um Ihre Dateien gibt es in dreizehn Sprachen.',
      },
      {
        question: 'Verbraucht das Umwandeln einer Datei meine Tokens?',
        answer:
          'Die Umwandlung selbst nicht. Umwandeln, Kürzen, Zusammenfügen und Packen als ZIP laufen ohne Modell und zählen zu einer eigenen Tageszahl, die von Ihrem Plan abhängt. Zum Schreiben, Übersetzen oder Umformulieren braucht es ein Modell, das nutzt also Ihr normales Kontingent.',
      },
      {
        question: 'Wie lange kann ich eine Datei herunterladen?',
        answer:
          'Eine von einem Modell geschriebene Datei können Sie eine Stunde lang herunterladen. Danach öffnen Sie ihre Karte im Chat, um sie neu zu erstellen. Umgewandelte und bearbeitete Dateien bleiben unter „Dateien“ wie Ihre eigenen Uploads.',
      },
      {
        question: 'Was passiert, wenn ein Auftrag scheitert?',
        answer:
          'Es entsteht keine Datei, Ihre tägliche Dateizahl bleibt unberührt, und die Meldung nennt den Grund: Die Datei ist gesperrt, zu lang, beschädigt oder von einem Typ, der sich nicht umwandeln lässt.',
      },
    ],
    productNote:
      'Jede Anfrage wird mit einer einzigen Tabelle unterstützter Aufgaben abgeglichen, sodass das Modell kein Format versprechen kann, das es nicht gibt.',
  },
};
