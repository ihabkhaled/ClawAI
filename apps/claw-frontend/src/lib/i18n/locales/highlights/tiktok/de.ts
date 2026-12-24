import type { HighlightTiktokLocaleTranslation } from '@/types/highlight-tiktok-i18n.types';

export const highlightsTiktokDe: HighlightTiktokLocaleTranslation = {
  tiktok: {
    cardTitle: 'Auf TikTok posten',
    cardDescription:
      'Verbinde TikTok, um Clips von hier aus zu posten. Das ist optional: Herunterladen geht immer.',
    loading: 'Deine TikTok-Konten werden geladen…',
    error: 'Deine TikTok-Konten konnten nicht geladen werden.',
    notConfigured:
      'Das Posten auf TikTok ist noch nicht eingerichtet. Du kannst Clips herunterladen und selbst posten.',
    disabled: 'Das Posten auf TikTok ist derzeit abgeschaltet.',
    noAccounts: 'Kein TikTok-Konto verbunden.',
    connect: 'TikTok verbinden',
    connectAnother: 'Weiteres Konto verbinden',
    reconnect: 'Neu verbinden',
    disconnect: 'Trennen',
    disconnectTitle: 'Dieses TikTok-Konto trennen?',
    disconnectDescription:
      'Wartende Posts dieses Kontos werden abgebrochen. Videos auf TikTok bleiben dort.',
    disconnected: 'TikTok-Konto getrennt.',
    connectError: 'TikTok konnte nicht verbunden werden. Versuche es erneut.',
    adminSetup: 'TikTok-Posting einrichten',
    termsLink: 'Nutzungsbedingungen von TikTok',
    privacyLink: 'Datenschutzerklärung von TikTok',
    callbackTitle: 'TikTok wird verbunden',
    callbackWorking: 'Die Verbindung wird abgeschlossen…',
    callbackConnected: 'Verbunden mit {nickname}.',
    callbackDenied: 'Du hast keinen Zugriff erlaubt, daher wurde nichts verbunden.',
    callbackInvalid: 'Dieser Anmeldelink ist ungültig. Starte die Verbindung neu.',
    callbackBack: 'Zurück zum Highlight-Studio',
    postClip: 'Auf TikTok posten',
    postAll: 'Alle auf TikTok posten',
    ownChannelNeeded:
      'Um Clips deiner eigenen YouTube-Videos auf TikTok zu posten, verbinde zuerst den YouTube-Kanal, dem sie gehören.',
    dialogTitle: 'Diesen Clip auf TikTok posten',
    dialogAllTitle: 'Alle fertigen Clips auf TikTok posten',
    dialogDescription:
      'An TikTok wird nichts gesendet, bevor du unten zustimmst und auf die Schaltfläche klickst.',
    accountLabel: 'TikTok-Konto',
    postingAs: 'Posten auf {nickname}',
    creatorLoading: 'TikTok wird nach deinem Konto gefragt…',
    creatorError:
      'TikTok hat zu deinem Konto nicht geantwortet. Posten geht gerade nicht; versuche es später.',
    clipsTitle: 'Was gepostet wird',
    titleLabel: 'Bildunterschrift für {title}',
    titleCount: '{count} von {max} Zeichen',
    preview: 'Vorschau abspielen',
    previewLabel: 'Vorschau von {title}',
    tooLong: 'ist für dieses Konto zu lang (höchstens {seconds} Sekunden) und wird ausgelassen.',
    noClips: 'Es gibt keinen Clip mehr in diesem Format für dieses Konto.',
    privacyLabel: 'Wer kann dieses Video ansehen',
    privacyPlaceholder: 'Wähle, wer zusehen darf',
    unauditedNote:
      'TikTok hat die Prüfung von ClawAI für öffentliche Posts noch nicht abgeschlossen, deshalb ist vorerst nur „Nur ich“ möglich, und dein TikTok-Konto muss beim Posten privat sein. Für einen öffentlichen Post lade den Clip herunter und lade ihn selbst in TikTok hoch.',
    brandedPrivateNote: 'Markeninhalte können nicht auf privat gestellt werden.',
    brandedUnaudited:
      'Noch nicht verfügbar: Markeninhalte dürfen nicht privat sein, und bis TikTok das Audit von ClawAI abgeschlossen hat, sind nur private Posts möglich.',
    interactionsTitle: 'Anderen erlauben',
    allowComment: 'Kommentieren',
    allowDuet: 'Duett',
    allowStitch: 'Stitch',
    interactionDisabled: 'in deinen TikTok-Einstellungen aus',
    disclosureLabel: 'Videoinhalt offenlegen',
    disclosureHint:
      'Aktivieren, wenn das Video gegen eine Gegenleistung Waren oder Dienste bewirbt.',
    yourBrand: 'Deine Marke',
    yourBrandHint: 'Du bewirbst dich selbst oder dein eigenes Unternehmen.',
    brandedContent: 'Markeninhalt',
    brandedContentHint: 'Du bewirbst eine andere Marke oder einen Dritten.',
    labelPromotional: 'Dein Video wird als „Werbeinhalt“ gekennzeichnet.',
    labelPartnership: 'Dein Video wird als „Bezahlte Partnerschaft“ gekennzeichnet.',
    disclosureRequired: 'Gib an, ob dein Inhalt dich selbst, einen Dritten oder beide bewirbt.',
    consentMusic: 'Mit dem Posten stimmst du der {music} von TikTok zu.',
    consentBranded: 'Mit dem Posten stimmst du der {policy} und der {music} von TikTok zu.',
    musicLink: 'Bestätigung zur Musiknutzung',
    brandedPolicyLink: 'Richtlinie für Markeninhalte',
    processingNote:
      'Nach dem Posten braucht TikTok eventuell einige Minuten, bis das Video in deinem Profil erscheint.',
    deleteNote:
      'Nach dem Posten auf TikTok löscht ClawAI die Dateien des geposteten Formats, sofern kein anderer Post oder Upload sie noch braucht. Andere Formate bleiben erhalten.',
    submit: 'Posten',
    submitSchedule: 'Posts planen',
    queued: 'Der TikTok-Post wartet auf den Versand.',
    submitError: 'Der TikTok-Post konnte nicht erstellt werden.',
    sourceNotOwned:
      'Verbinde den YouTube-Kanal, dem das Quellvideo gehört, und versuche es erneut.',
    needsAccount: 'Verbinde zuerst auf der Seite Highlight-Studio ein TikTok-Konto.',
    needsPrivacy: 'Wähle, wer dieses Video ansehen darf.',
    needsConsent: 'Setze vor dem Posten das Häkchen zur Zustimmung.',
    needsRights: 'Bestätige, dass du die Rechte an diesem Video hast.',
    startLabel: 'Erstes Video wird gepostet am',
    startHint:
      'Das erste Video wird innerhalb von {minutes} Minuten ab jetzt oder ab deinem letzten wartenden Post veröffentlicht, alle innerhalb von {hours} Stunden.',
    previewTitle: 'Posting-Zeiten',
    previewHint:
      'Du kannst jede Zeit ändern. Ein neuer Start oder Abstand setzt deine Änderungen zurück.',
    timeLabel: 'Posting-Zeit von {title}',
    holdRule: 'Aufeinanderfolgende Videos liegen höchstens {minutes} Minuten auseinander.',
    dailyRule:
      'Höchstens {limit} Posts pro Konto in 24 Stunden ({used} genutzt). Weitere Videos rücken auf den nächsten Tag.',
    rollsOver: 'Tageslimit: wird etwa am {time} gepostet.',
    problems: {
      gapTooLarge: 'Zwei Videos nacheinander dürfen höchstens {minutes} Minuten auseinanderliegen.',
      tooFar: 'Jedes Video muss innerhalb der nächsten {hours} Stunden gepostet werden.',
      firstTooLate:
        'Das erste Video muss innerhalb von {minutes} Minuten ab jetzt oder ab deinem letzten wartenden Post gepostet werden.',
    },
    postsTitle: 'TikTok-Posts',
    postsError: 'Die TikTok-Posts konnten nicht geladen werden.',
    scheduledFor: 'Wird gepostet am {time}',
    postedAt: 'Gepostet am {time}',
    cancel: 'Post abbrechen',
    cancelError: 'Der Post konnte nicht abgebrochen werden.',
    failReason:
      'Versuche es in einigen Minuten erneut, oder lade den Clip herunter und lade ihn in TikTok hoch. Code für den Support: {reason}',
    failReasons: {
      unaudited:
        'TikTok hat die Prüfung von ClawAI für öffentliche Posts noch nicht abgeschlossen und nimmt vorerst nur private Posts an. Poste als „Nur ich“ mit einem auf privat gestellten TikTok-Konto, oder lade den Clip herunter und in TikTok selbst hoch.',
      domainNotVerified:
        'TikTok konnte die Download-Adresse von ClawAI nicht bestätigen. Das ist ein Einrichtungsproblem auf unserer Seite, nicht bei dir. Lade den Clip vorerst herunter und in TikTok hoch.',
      videoPullFailed:
        'TikTok konnte den Clip nicht herunterladen. Versuche es in einigen Minuten erneut.',
      privacyMismatch:
        'Die gewählte Sichtbarkeit ist in deinem TikTok-Konto nicht mehr verfügbar. Prüfe deine TikTok-Datenschutzeinstellungen und poste erneut.',
      tooManyPosts:
        'Dein TikTok-Konto hat das Tageslimit für Posts über Apps erreicht. Versuche es morgen erneut.',
      banned:
        'TikTok erlaubt diesem Konto keine Posts über Apps. Lade den Clip selbst in TikTok hoch.',
      userCap:
        'TikTok hat das Tageslimit für ClawAI-Posts erreicht. Versuche es morgen erneut oder lade den Clip herunter und in TikTok hoch.',
      rateLimit:
        'TikTok hat ClawAI gebeten, das Tempo zu drosseln. Versuche es in einigen Minuten erneut.',
      videoRejected:
        'TikTok hat diese Videodatei nicht akzeptiert (Format, Länge oder Bildrate). Lade den Clip herunter und versuche, ihn in TikTok hochzuladen.',
      reconnect:
        'TikTok erlaubt ClawAI nicht mehr, für dich zu posten. Verbinde dein TikTok-Konto erneut.',
      cancelledAtTikTok: 'Der Post wurde bei TikTok abgebrochen.',
      tiktokSide: 'TikTok hatte einen eigenen Fehler. Versuche es in einigen Minuten erneut.',
    },
    processingHint: 'TikTok verarbeitet das Video. Das kann einige Minuten dauern.',
    publishedHint: 'Es kann einige Minuten dauern, bis es in deinem Profil erscheint.',
    untitledClip: 'Clip ohne Bildunterschrift',
  },
  tiktokPrivacy: {
    PUBLIC_TO_EVERYONE: 'Alle',
    MUTUAL_FOLLOW_FRIENDS: 'Freunde',
    FOLLOWER_OF_CREATOR: 'Follower',
    SELF_ONLY: 'Nur ich',
  },
  tiktokStatus: {
    QUEUED: 'Wartet',
    POSTING: 'Wird gesendet',
    PROCESSING: 'TikTok verarbeitet',
    PUBLISHED: 'Gepostet',
    FAILED: 'Fehlgeschlagen',
    CANCELLED: 'Abgebrochen',
    OUTCOME_UNKNOWN: 'Ergebnis unbekannt',
  },
  admin: {
    tiktokTitle: 'TikTok-App zum Posten von Clips',
    tiktokClientKey: 'Client-Schlüssel',
    tiktokSecretRequired: 'Gib das Secret zu diesem Client-Schlüssel ein.',
    tiktokPullUrlPrefix: 'Download-Adresse, deren Domain TikTok verifizieren muss',
    tiktokCopyPullUrl: 'Download-Adresse kopieren',
    tiktokAudited: 'ClawAI hat das Audit der Content Posting API von TikTok bestanden',
    tiktokAuditedHint:
      'Das ist das Audit der Content Posting API von TikTok, nicht die App-Prüfung: Eine genehmigte App kann trotzdem ungeprüft sein. Lass es aus, bis TikTok das bestandene Audit meldet. Solange es aus ist, werden nur Posts „Nur ich“ angenommen, und ClawAI schaltet es selbst aus, wenn TikTok einen öffentlichen Post ablehnt.',
    tiktokNotConfigured: 'Nicht eingerichtet: Client-Schlüssel und Secret von TikTok fehlen',
    tiktokMissingKey: 'Der Client-Schlüssel fehlt.',
    tiktokMissingRedirect:
      'Die Serveradresse hat sich geändert: Speichere die App erneut und aktualisiere die Weiterleitungsadresse bei TikTok.',
    tiktokUpdatedAt: 'Zuletzt gespeichert: {time}',
    tiktokStepsTitle: 'Einrichtung bei TikTok for Developers',
    tiktokStep1:
      'Lege auf developers.tiktok.com eine Web-App mit Links zu deinen Seiten für Bedingungen und Datenschutz an.',
    tiktokStep2:
      'Füge Login Kit und Content Posting API hinzu, aktiviere Direct Post und frage nur user.info.basic und video.publish an.',
    tiktokStep3: 'Trage im Login Kit die unten gezeigte Weiterleitungsadresse exakt ein.',
    tiktokStep4:
      'Verifiziere unter URL properties die Domain der unten gezeigten Download-Adresse (Domain-Form, DNS-TXT-Eintrag).',
    tiktokStep5: 'Füge Client-Schlüssel und Secret hier ein, schalte die App ein und speichere.',
    tiktokStep6:
      'Beantrage das Audit der Content Posting API (getrennt von der App-Prüfung) und schalte den Audit-Schalter erst ein, wenn TikTok das Bestehen meldet.',
    tiktokScheduleMaxGapMinutes: 'TikTok: größter Abstand zwischen Posts (Minuten)',
    tiktokDefaultGapMinutes: 'TikTok: vorgeschlagener Abstand zwischen Posts (Minuten)',
    tiktokScheduleMaxHoldHours: 'TikTok: längste Wartezeit bis zum Post (Stunden)',
    tiktokScheduleLateGraceMinutes: 'TikTok: erlaubte Verspätung einer gewählten Zeit (Minuten)',
    tiktokDailyPostsPerAccount: 'TikTok: Posts pro Konto in 24 Stunden',
    tiktokMaxAccountsPerUser: 'TikTok: Konten pro Nutzer',
    tiktokMaxPendingPostsPerUser: 'TikTok: wartende Posts pro Nutzer',
    tiktokMaxHeldBytes: 'TikTok: für wartende Posts aufbewahrte Dateien pro Nutzer (GiB)',
    tiktokPullUrlMinutes: 'TikTok: Gültigkeit des Download-Links (Minuten)',
    tiktokMaxPostAttempts: 'TikTok: Versuche pro Post',
    tiktokProcessingTimeoutHours: 'TikTok: Zeitlimit der Verarbeitung (Stunden)',
    tiktokRetryDelayMinutes: 'TikTok: Wartezeit vor neuem Versuch (Minuten)',
  },
  errors: {
    tiktokNotConfigured: 'Das Posten auf TikTok ist auf diesem Server noch nicht eingerichtet.',
    tiktokDisabled: 'Das Posten auf TikTok ist derzeit abgeschaltet.',
    tiktokReconnect: 'Verbinde dein TikTok-Konto erneut.',
    tiktokAccountTaken:
      'Dieses TikTok-Konto ist bereits mit einem anderen ClawAI-Nutzer verbunden.',
    tiktokAccountLimit: 'Du hast die Höchstzahl an verbundenen TikTok-Konten erreicht.',
    tiktokConnectExpired: 'Die TikTok-Anmeldung hat zu lange gedauert. Starte sie neu.',
    tiktokDenied: 'Der Zugriff auf TikTok wurde nicht erlaubt.',
    tiktokScopeMissing: 'Erlaube beide von TikTok angefragten Berechtigungen und verbinde erneut.',
    tiktokUnavailable: 'TikTok hat nicht geantwortet. Versuche es später.',
    tiktokCannotPostNow: 'Dieses TikTok-Konto kann gerade nicht posten. Versuche es später.',
    tiktokPrivacyNotAllowed: 'Diese Sichtbarkeit ist für diesen Post nicht erlaubt.',
    tiktokInteractionNotAllowed:
      'Kommentare, Duett oder Stitch sind in deinen TikTok-Einstellungen aus. Entferne das Häkchen.',
    tiktokDisclosureInvalid: 'Prüfe die Angaben zur Offenlegung.',
    tiktokConsentRequired: 'Stimme vor dem Posten der Erklärung zu.',
    tiktokClipTooLong: 'Ein Clip ist länger, als dieses TikTok-Konto posten kann.',
    tiktokPrivateOnly:
      'TikTok hat die Prüfung von ClawAI für öffentliche Posts noch nicht abgeschlossen. Vorerst funktionieren nur Posts „Nur ich“ von einem privaten TikTok-Konto, oder lade den Clip herunter und in TikTok hoch.',
    tiktokDuplicate: 'Dieser Clip wartet bereits oder wurde auf diesem Konto gepostet.',
    tiktokPendingLimit: 'Zu viele Posts warten. Brich einen ab oder warte auf den Versand.',
    tiktokHoldExpired: 'Der Post konnte nicht rechtzeitig gesendet werden und wurde gestoppt.',
    tiktokOutcomeUnknown:
      'TikTok hat den Post nicht bestätigt. Prüfe dein Konto, bevor du erneut postest.',
    tiktokPostFailed: 'TikTok hat den Post nicht angenommen.',
  },
};
