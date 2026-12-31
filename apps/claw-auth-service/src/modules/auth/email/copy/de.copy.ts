import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// German (formal "Sie") translation of en.copy.ts, which remains the source of
// truth: every key, every order and every null here mirrors the English file.
export const DE_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: 'Hallo {value},',
    greetingFallback: 'Hallo,',
    signOff: 'Mit freundlichen Grüßen',
    teamName: 'Ihr ClawAI-Team',
    footerNote:
      'Dies ist eine automatisch versendete Nachricht zu Ihrem ClawAI-Konto. Bitte antworten Sie nicht darauf — Antworten an diese Adresse werden nicht gelesen.',
    linkLabel: 'Diesen Link öffnen',
    rightsReserved: 'Alle Rechte vorbehalten.',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'Bestätigen Sie Ihre E-Mail-Adresse, um Ihr ClawAI-Konto zu aktivieren',
      preheader: 'Nur noch ein Schritt: Bestätigen Sie Ihre Adresse, dann ist Ihr Konto bereit.',
      heading: 'Bestätigen Sie Ihre E-Mail-Adresse',
      intro:
        'Vielen Dank, dass Sie ein ClawAI-Konto erstellt haben. Zum Schutz Ihres Kontos müssen wir bestätigen, dass diese Adresse Ihnen gehört.',
      bodyLines: [
        'Ihr Konto wurde erstellt, ist aber noch nicht aktiv. Solange diese Adresse nicht bestätigt ist, können Sie sich nicht anmelden.',
        'Klicken Sie auf die Schaltfläche unten, um Ihre Adresse zu bestätigen und die Einrichtung Ihres Kontos abzuschließen.',
      ],
      actionLabel: 'Meine E-Mail-Adresse bestätigen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: 'Aus Sicherheitsgründen läuft dieser Bestätigungslink in {expiry} ab.',
      securityNote:
        'Falls Sie kein ClawAI-Konto erstellt haben, können Sie diese Nachricht bedenkenlos ignorieren — ohne diese Bestätigung wird kein Konto aktiviert.',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'Setzen Sie Ihr ClawAI-Passwort zurück',
      preheader: 'Wählen Sie über den sicheren Link in dieser Nachricht ein neues Passwort.',
      heading: 'Passwort zurücksetzen',
      intro:
        'Wir haben eine Anfrage erhalten, das Passwort für das mit dieser Adresse verknüpfte ClawAI-Konto zurückzusetzen.',
      bodyLines: [
        'Klicken Sie auf die Schaltfläche unten, um ein neues Passwort zu wählen. Bis dahin bleibt Ihr bisheriges Passwort gültig.',
        'Zu Ihrer Sicherheit kann nach der Änderung eine erneute Anmeldung auf Ihren anderen Geräten erforderlich sein.',
      ],
      actionLabel: 'Neues Passwort wählen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote:
        'Aus Sicherheitsgründen läuft dieser Link in {expiry} ab und kann nur einmal verwendet werden.',
      securityNote:
        'Falls Sie kein Zurücksetzen des Passworts angefordert haben, ist nichts weiter zu tun — Ihr Passwort wurde nicht geändert. Sollte dies wiederholt vorkommen, wenden Sie sich bitte an unser Support-Team.',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'Für Ihr ClawAI-Konto wurde ein temporäres Passwort vergeben',
      preheader:
        'Melden Sie sich mit dem temporären Passwort an und vergeben Sie umgehend ein neues.',
      heading: 'Ihr temporäres Passwort',
      intro:
        'Ein Administrator hat für Ihr ClawAI-Konto ein temporäres Passwort vergeben. Ihr bisheriges Passwort ist damit ungültig.',
      bodyLines: [
        'Ihr temporäres Passwort lautet: {value}',
        'Melden Sie sich damit an; Sie werden anschließend sofort aufgefordert, ein neues Passwort zu wählen. Geben Sie dieses Passwort an niemanden weiter.',
      ],
      actionLabel: 'Bei ClawAI anmelden',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: 'Bitte melden Sie sich an und ändern Sie dieses Passwort so bald wie möglich.',
      securityNote:
        'Falls Sie diese Nachricht nicht erwartet haben, wenden Sie sich umgehend an unser Support-Team — eine Person mit Administratorzugang hat Ihre Anmeldedaten geändert.',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'Ihr Bestätigungscode für die Änderung Ihrer ClawAI-E-Mail-Adresse',
      preheader: 'Geben Sie diesen Code ein, um die Adressänderung an Ihrem Konto zu bestätigen.',
      heading: 'Bestätigen Sie diese Adressänderung',
      intro:
        'Es wurde beantragt, die E-Mail-Adresse Ihres ClawAI-Kontos in {value} zu ändern. Um fortzufahren, bestätigen Sie die Änderung von Ihrer aktuellen Adresse aus.',
      bodyLines: [
        'Geben Sie diesen Bestätigungscode in dem Browserfenster ein, in dem Sie die Änderung begonnen haben.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote:
        'Dieser Code läuft in {expiry} ab. Geben Sie ihn niemals an Dritte weiter, auch nicht an unsere Mitarbeitenden.',
      securityNote:
        'Falls Sie diese Änderung nicht angefordert haben, geben Sie den Code nicht ein. Ändern Sie umgehend Ihr Passwort und wenden Sie sich an unser Support-Team — möglicherweise hat eine andere Person Zugriff auf Ihr Konto.',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: 'Bestätigen Sie Ihre neue ClawAI-E-Mail-Adresse',
      preheader: 'Bestätigen Sie diese Adresse, um die Umstellung Ihres Kontos abzuschließen.',
      heading: 'Bestätigen Sie Ihre neue Adresse',
      intro:
        'Diese Adresse wurde als neue E-Mail-Adresse für ein ClawAI-Konto angegeben. Eine letzte Bestätigung schließt die Änderung ab.',
      bodyLines: [
        'Nach der Bestätigung ist dies die Adresse, mit der Sie sich anmelden und an die wir Nachrichten zu Ihrem Konto senden.',
      ],
      actionLabel: 'Diese Adresse bestätigen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: 'Aus Sicherheitsgründen läuft dieser Bestätigungslink in {expiry} ab.',
      securityNote:
        'Falls Sie diese Nachricht nicht erwartet haben, ignorieren Sie sie bitte. Ohne diese Bestätigung kann die Änderung nicht abgeschlossen werden.',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: 'Die E-Mail-Adresse Ihres ClawAI-Kontos wurde geändert',
      preheader: 'Eine Bestätigung, dass die Adresse Ihres Kontos geändert wurde.',
      heading: 'Ihre E-Mail-Adresse wurde geändert',
      intro:
        'Die E-Mail-Adresse, mit der Sie sich bei Ihrem ClawAI-Konto anmelden, wurde geändert. Diese Nachricht geht an Ihre bisherige Adresse, damit Ihnen ein Nachweis darüber vorliegt.',
      bodyLines: [
        'Nachrichten zu Ihrem Konto werden ab sofort an die neue Adresse gesendet, und auch die Anmeldung erfolgt künftig darüber.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        'Falls Sie diese Änderung nicht vorgenommen haben, wenden Sie sich umgehend an unser Support-Team — möglicherweise hat eine andere Person Zugriff auf Ihr Konto.',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'Der Entwurf Ihres Threads wartet auf Ihre Prüfung',
      preheader:
        'Lesen Sie ihn und genehmigen Sie ihn zur Veröffentlichung oder fordern Sie Änderungen an.',
      heading: 'Ihr Thread ist bereit zur Prüfung',
      intro:
        'Die Autoren, der Judge und der Critic haben Ihren Thread fertiggestellt. Er ist privat gespeichert, noch ist nichts öffentlich.',
      bodyLines: [
        'Öffnen Sie ihn, um den Entwurf und seine Quellen zu lesen. Veröffentlicht wird er erst, wenn Sie ihn genehmigen.',
      ],
      actionLabel: 'Meinen Thread prüfen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen Thread gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'Ihr Thread ist jetzt öffentlich',
      preheader: 'Leser können ihn jetzt öffnen.',
      heading: 'Ihr Thread ist veröffentlicht',
      intro: '„{value}“ ist jetzt auf ClawAI veröffentlicht. Jeder mit dem Link kann ihn lesen.',
      bodyLines: [
        'Sie können ihn teilen, sehen, wie viele Personen ihn gelesen haben, oder die Veröffentlichung jederzeit auf Ihrer Threads-Seite zurücknehmen.',
      ],
      actionLabel: 'Meinen Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen Thread gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'Ihr Thread konnte nicht fertiggestellt werden',
      preheader: 'Der dafür reservierte Betrag wurde freigegeben. Sie können es erneut versuchen.',
      heading: 'Ihr Thread konnte nicht fertiggestellt werden',
      intro:
        'Beim Schreiben Ihres Threads ist etwas schiefgegangen, und er konnte nicht abgeschlossen werden.',
      bodyLines: [
        'Der dafür reservierte Betrag wurde freigegeben, und unser Team wurde informiert. Sie können ihn auf Ihrer Threads-Seite erneut starten.',
      ],
      actionLabel: 'Zu meinen Threads',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen Thread gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'Neuer Kommentar zu Ihrem Thread',
      preheader: 'Jemand hat sich an der Diskussion beteiligt.',
      heading: 'Neuer Kommentar zu Ihrem Thread',
      intro: 'Jemand hat „{value}“ kommentiert.',
      bodyLines: ['Öffnen Sie den Thread, um ihn zu lesen und mitzudiskutieren.'],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'Jemand hat auf Ihren Kommentar geantwortet',
      preheader: 'Öffnen Sie die Unterhaltung, um die Antwort zu lesen.',
      heading: 'Jemand hat auf Ihren Kommentar geantwortet',
      intro: 'Auf Ihren Kommentar zu „{value}“ wurde geantwortet.',
      bodyLines: ['Öffnen Sie den Thread, um ihn zu lesen und mitzudiskutieren.'],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'Sie wurden in einem Kommentar erwähnt',
      preheader: 'Jemand hat Sie in einer Diskussion markiert.',
      heading: 'Sie wurden in einem Kommentar erwähnt',
      intro: 'Sie wurden in einem Kommentar zu „{value}“ erwähnt.',
      bodyLines: ['Öffnen Sie den Thread, um ihn zu lesen und mitzudiskutieren.'],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'Ihr Thread hat eine Reaktion erhalten',
      preheader: 'Ein Leser hat auf Ihren Thread reagiert.',
      heading: 'Ihr Thread hat eine Reaktion erhalten',
      intro: 'Ein Leser hat auf „{value}“ reagiert.',
      bodyLines: ['Öffnen Sie den Thread, um ihn zu lesen und mitzudiskutieren.'],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'Jemand mag Ihren Kommentar',
      preheader: 'Ihr Kommentar kommt gut an.',
      heading: 'Jemand mag Ihren Kommentar',
      intro: 'Ihr Kommentar zu „{value}“ hat ein Like erhalten.',
      bodyLines: ['Öffnen Sie den Thread, um ihn zu lesen und mitzudiskutieren.'],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'Für Ihren Thread wurde eine Änderung vorgeschlagen',
      preheader: 'Prüfen Sie den Vorschlag und nehmen Sie ihn an oder lehnen Sie ihn ab.',
      heading: 'Für Ihren Thread wurde eine Änderung vorgeschlagen',
      intro: 'Ein Leser hat eine Änderung an „{value}“ vorgeschlagen.',
      bodyLines: ['Öffnen Sie den Thread, um ihn zu lesen und mitzudiskutieren.'],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'Ihr Vorschlag wurde angenommen',
      preheader: 'Der Autor wird ihn im Thread umsetzen.',
      heading: 'Ihr Vorschlag wurde angenommen',
      intro: 'Der Autor von „{value}“ hat Ihre vorgeschlagene Änderung angenommen.',
      bodyLines: ['Wir benachrichtigen Sie, sobald der Thread aktualisiert ist.'],
      actionLabel: 'Meine Vorschläge ansehen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'Ihr Vorschlag ist jetzt im Thread',
      preheader: 'Der Thread wurde mit Ihrer Idee aktualisiert.',
      heading: 'Ihr Vorschlag wurde umgesetzt',
      intro: '„{value}“ wurde mit Ihrer vorgeschlagenen Änderung aktualisiert.',
      bodyLines: [
        'Danke, dass Sie zur Verbesserung beigetragen haben. Sie werden auf der Thread-Seite genannt.',
      ],
      actionLabel: 'Thread öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'Ihr Vorschlag wurde nicht übernommen',
      preheader: 'Der Autor hat entschieden, ihn nicht umzusetzen.',
      heading: 'Ihr Vorschlag wurde abgelehnt',
      intro: 'Der Autor von „{value}“ hat sich gegen Ihre vorgeschlagene Änderung entschieden.',
      bodyLines: ['Eine Antwort des Autors finden Sie unter „Meine Vorschläge“.'],
      actionLabel: 'Meine Vorschläge ansehen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie an diesem Thread auf ClawAI beteiligt sind. Diese E-Mails können Sie in Ihren Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'Ihr MCP-Server wurde genehmigt',
      preheader: 'Sie können ihn jetzt im Chat nutzen.',
      heading: 'Ihr MCP-Server ist genehmigt',
      intro: '„{value}“ wurde von einem Administrator genehmigt.',
      bodyLines: [
        'Seine Tools stehen jetzt in Ihren Chats bereit. Auf der Seite „MCP-Server“ können Sie ihn jederzeit ausschalten oder die Tool-Berechtigungen ändern.',
      ],
      actionLabel: 'Meine MCP-Server öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen MCP-Server hinzugefügt haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: 'Ihr MCP-Server wurde nicht genehmigt',
      preheader: 'Öffnen Sie die Seite, um den Grund zu sehen.',
      heading: 'Ihr MCP-Server wurde nicht genehmigt',
      intro: '„{value}“ wurde von einem Administrator nicht genehmigt.',
      bodyLines: [
        'Auf der Seite „MCP-Server“ sehen Sie den Grund. Sie können den Server entfernen und einen korrigierten hinzufügen.',
      ],
      actionLabel: 'Meine MCP-Server öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen MCP-Server hinzugefügt haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'Ihre Highlight-Clips sind fertig',
      preheader:
        'Jetzt herunterladen: Sie werden bald gelöscht. Sie erneut zu bekommen, kostet erneut.',
      heading: 'Ihre Highlights sind fertig',
      intro: 'Highlight Studio hat Ihren Auftrag fertig bearbeitet.',
      bodyLines: [
        'Sehen Sie sich Ihre Clips an, bearbeiten Sie Titel und Tags und laden Sie alles herunter, was Sie behalten möchten.',
        'Nach Ablauf der Downloadzeit werden Clips, Vorschaubilder, Untertitel, Titel, Beschreibungen und Tags endgültig gelöscht. Um sie erneut zu erhalten, müssen Sie einen neuen Auftrag starten und erneut bezahlen.',
      ],
      actionLabel: 'Meine Highlights öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: 'Laden Sie sie vor {expiry} herunter.',
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen Auftrag in Highlight Studio gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'Ihr Highlight-Auftrag hat keine Clips erzeugt',
      preheader: 'Öffnen Sie den Auftrag, um zu sehen, was passiert ist.',
      heading: 'Es wurden keine Clips erstellt',
      intro: 'Highlight Studio konnte aus Ihrem Video keine Clips erstellen.',
      bodyLines: [
        'Öffnen Sie den Auftrag, um den Grund zu sehen. Sie können einen neuen mit einem anderen Video oder anderen Einstellungen starten.',
      ],
      actionLabel: 'Auftrag öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen Auftrag in Highlight Studio gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'Verbinden Sie Ihren YouTube-Kanal erneut',
      preheader: 'Uploads sind angehalten, bis Sie sich erneut verbinden.',
      heading: 'Ihr YouTube-Kanal muss erneut verbunden werden',
      intro: 'ClawAI hat keinen Zugriff mehr auf Ihren verknüpften YouTube-Kanal.',
      bodyLines: [
        'Uploads, die auf diesen Kanal warten, sind angehalten. Verbinden Sie ihn in Highlight Studio erneut, um fortzufahren. Ihre Clips können Sie weiterhin herunterladen.',
      ],
      actionLabel: 'YouTube erneut verbinden',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI einen YouTube-Kanal mit Highlight Studio verknüpft haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: 'Deine Tiefenrecherche wartet auf dich',
      preheader:
        'Dein Ausgabenlimit ist erreicht. Stocke auf oder beende sie jetzt vor Ablauf der Frist.',
      heading: 'Deine Tiefenrecherche wartet auf dich',
      intro: 'Die von dir gestartete Tiefenrecherche hat dein Ausgabenlimit erreicht.',
      bodyLines: [
        'Öffne sie, um Geld hinzuzufügen und fortzufahren oder jetzt abzuschließen. Ohne Antwort bis zur Frist schreiben wir den Bericht aus dem Gefundenen.',
      ],
      actionLabel: 'Jetzt antworten',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI eine Tiefenrecherche gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: 'Ihr Bericht der Tiefenrecherche wird bald gelöscht',
      preheader: 'Öffnen Sie ihn und sichern Sie eine Kopie vor dem Löschdatum.',
      heading: 'Ihr Bericht der Tiefenrecherche wird bald gelöscht',
      intro: 'Einer Ihrer Berichte aus der Tiefenrecherche nähert sich seinem Löschdatum.',
      bodyLines: [
        'Öffnen Sie ihn, um das Datum zu sehen und eine Kopie herunterzuladen. Danach werden der Bericht und seine Quellen endgültig gelöscht.',
      ],
      actionLabel: 'Meine Recherche öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI eine Tiefenrecherche gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: 'Ihre Tiefenrecherche ist fertig',
      preheader: 'Öffnen Sie die Tiefenrecherche, um die Ergebnisse zu sehen.',
      heading: 'Ihre Recherche ist fertig',
      intro: 'ClawAI hat die von Ihnen gestartete Tiefenrecherche abgeschlossen.',
      bodyLines: [
        'Öffnen Sie sie, um die Ergebnisse und Quellen zu lesen oder in einen Chat zu übernehmen.',
      ],
      actionLabel: 'Meine Recherche öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI eine Tiefenrecherche gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: 'Ihre Tiefenrecherche wurde nicht fertig',
      preheader: 'Öffnen Sie die Tiefenrecherche, um zu sehen, was passiert ist.',
      heading: 'Ihre Recherche wurde nicht fertig',
      intro: 'Die von Ihnen gestartete Tiefenrecherche wurde vorzeitig beendet.',
      bodyLines: [
        'Öffnen Sie sie, um zu sehen, was passiert ist und was gesammelt wurde. Sie können eine neue starten.',
      ],
      actionLabel: 'Meine Recherche öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten diese Nachricht, weil Sie auf ClawAI eine Tiefenrecherche gestartet haben. In Ihren Benachrichtigungseinstellungen können Sie diese E-Mails abschalten.',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: 'Bei einem Suchanbieter ist das Guthaben aufgebraucht',
      preheader: 'Öffnen Sie die Anbieter-Ansicht, um die Markierung zu entfernen.',
      heading: 'Bei einem Suchanbieter ist das Guthaben aufgebraucht',
      intro:
        'Ein Suchanbieter hat gemeldet, dass sein Guthaben aufgebraucht ist, daher fragt ClawAI ihn nicht mehr an.',
      bodyLines: [
        'Die übrigen Anbieter antworten weiter. Laden Sie das Konto beim Anbieter auf und entfernen Sie dann die Markierung „Guthaben aufgebraucht“ in der Anbieter-Ansicht.',
      ],
      actionLabel: 'Suchanbieter öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten dies, weil Sie Administrator bei ClawAI sind. Diese E-Mails können Sie in den Benachrichtigungseinstellungen ausschalten.',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: 'Videoabruf: monatliches Laufzeitlimit erreicht',
      preheader: 'Wechseln Sie den Tarif, damit YouTube-Links wieder gehen.',
      heading: 'Videoabruf: monatliches Laufzeitlimit erreicht',
      intro:
        'Apify hat den bezahlten Videoabruf abgelehnt, weil der Tarif des Kontos sein monatliches Laufzeitlimit erreicht hat.',
      bodyLines: [
        'Der Abruf ruht bis morgen (UTC). Nach dem Tarifwechsel drücken Sie auf der Highlight-Abrufkarte auf „Testen“, um sofort fortzufahren.',
      ],
      actionLabel: 'Highlight-Einstellungen öffnen',
      fallbackNote:
        'Falls die Schaltfläche nicht funktioniert, kopieren Sie die untenstehende Adresse in Ihren Browser:',
      expiryNote: null,
      securityNote:
        'Sie erhalten dies, weil Sie Administrator bei ClawAI sind. Diese E-Mails können Sie in den Benachrichtigungseinstellungen ausschalten.',
    },
  },
};
