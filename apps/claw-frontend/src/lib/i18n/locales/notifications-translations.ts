import { Locale } from '@/enums/locale.enum';
import type { NotificationsLocaleTranslation } from '@/types/i18n.types';

/**
 * In-app notifications (the bell in the top bar and the notification settings), in all 13
 * locales. One file, like usage-analytics-translations.ts: each locale file imports from here,
 * so a missing locale is a compile error. Real translations, not English placeholders.
 * `{placeholders}` must be kept as they are; "Thread" is the product's own word. The empty state and
 * the settings line stay generic: Threads and Highlight Studio both notify (2026-11-29).
 */
export const NOTIFICATIONS_TRANSLATIONS: Record<Locale, NotificationsLocaleTranslation> = {
  [Locale.EN]: {
    bellLabel: 'Notifications',
    title: 'Notifications',
    empty:
      'Nothing new yet. We will tell you here when something you started is ready or needs you.',
    loading: 'Loading…',
    error: 'Could not load notifications.',
    retry: 'Try again',
    markAllRead: 'Mark all as read',
    showOlder: 'Show older',
    settings: 'Notification settings',
    unreadCount: '{count} unread',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Your Thread is ready for review',
        body: 'The draft is saved privately. Open it to review and approve.',
      },
      THREAD_PUBLISHED: {
        title: 'Your Thread is now public',
        body: 'Readers can open it now.',
      },
      THREAD_FAILED: {
        title: 'Your Thread could not be finished',
        body: 'The reserved spend was released. You can try again.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} commented on your Thread',
        body: '@{actorUsername} wrote: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} replied to your comment',
        body: '@{actorUsername} wrote: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} mentioned you',
        body: '@{actorUsername} wrote: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} reacted to your Thread',
        body: 'From @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} reacted to your comment',
        body: 'Your comment: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} suggested a change to your Thread',
        body: '@{actorUsername} wrote: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} accepted your suggestion',
        body: 'Your suggestion: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'Your suggestion is now in the Thread',
        body: 'Your suggestion: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} declined your suggestion',
        body: 'Your suggestion: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'Your MCP server was approved',
        body: 'It is ready to use in chat.',
      },
      MCP_SERVER_REJECTED: {
        title: 'Your MCP server was not approved',
        body: 'Reason: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Your highlight clips are ready',
        body: 'Open Highlight Studio to preview and download them.',
        deadlineBody:
          'Download them before {availableUntil}. After that they are permanently deleted, and getting them again means paying again.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'Your highlight job made no clips',
        body: 'Open the job to see what happened.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Reconnect your YouTube channel',
        body: 'Uploads are on hold until you reconnect.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'Your deep research is waiting for you',
        body: 'It reached your spending limit. Add money or finish now before the deadline.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'Your deep research report will be deleted soon',
        body: 'Open it to save a copy before its delete date.',
      },
      DEEP_RESEARCH_READY: {
        title: 'Your deep research is ready',
        body: 'Open Deep research to see the results.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'Your deep research did not finish',
        body: 'Open Deep research to see what happened.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'A search provider is out of credit',
        body: 'It is skipped until you top it up and clear the flag.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'Video fetch: monthly run limit reached',
        body: 'Fetching is paused until tomorrow (UTC). Upgrade the Apify plan.',
      },
    },
    preferences: {
      title: 'Notifications',
      description: 'Choose how we tell you when something you started is ready or needs you.',
      inApp: 'In the app',
      inAppHint: 'A bell in the top bar.',
      email: 'By email',
      emailHint: 'Sent to your verified address.',
      saveFailed: 'Could not save your choice. Try again.',
      push: 'Push notifications',
      pushHint: 'A pop-up on this device, even when ClawAI is closed.',
      pushBlocked:
        'Notifications are blocked for this site. Allow them in your browser settings, then try again.',
      pushFailed: 'Could not turn on push notifications. Try again.',
    },
  },
  [Locale.AR]: {
    bellLabel: 'الإشعارات',
    title: 'الإشعارات',
    empty: 'لا جديد حتى الآن. سنخبرك هنا عندما يجهز شيء بدأته أو يحتاج إليك.',
    loading: 'جارٍ التحميل…',
    error: 'تعذّر تحميل الإشعارات.',
    retry: 'حاول مرة أخرى',
    markAllRead: 'تعليم الكل كمقروء',
    showOlder: 'عرض الأقدم',
    settings: 'إعدادات الإشعارات',
    unreadCount: '{count} غير مقروء',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Thread الخاص بك جاهز للمراجعة',
        body: 'المسودة محفوظة بشكل خاص. افتحها للمراجعة والموافقة.',
      },
      THREAD_PUBLISHED: {
        title: 'أصبح Thread الخاص بك عامًا',
        body: 'يمكن للقرّاء فتحه الآن.',
      },
      THREAD_FAILED: {
        title: 'تعذّر إكمال Thread الخاص بك',
        body: 'أُفرج عن المبلغ المحجوز. يمكنك المحاولة مرة أخرى.',
      },
      THREAD_COMMENTED: {
        title: 'علّق {actorName} على Thread الخاص بك',
        body: '@{actorUsername} كتب: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: 'ردّ {actorName} على تعليقك',
        body: '@{actorUsername} كتب: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: 'أشار إليك {actorName}',
        body: '@{actorUsername} كتب: {excerpt}',
      },
      THREAD_REACTED: {
        title: 'تفاعل {actorName} مع Thread الخاص بك',
        body: 'من @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: 'تفاعل {actorName} مع تعليقك',
        body: 'تعليقك: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: 'اقترح {actorName} تعديلاً على Thread الخاص بك',
        body: '@{actorUsername} كتب: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: 'قبِل {actorName} اقتراحك',
        body: 'اقتراحك: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'اقتراحك أصبح الآن في Thread',
        body: 'اقتراحك: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: 'رفض {actorName} اقتراحك',
        body: 'اقتراحك: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'تمت الموافقة على خادم MCP الخاص بك',
        body: 'جاهز للاستخدام في المحادثة.',
      },
      MCP_SERVER_REJECTED: {
        title: 'لم تتم الموافقة على خادم MCP الخاص بك',
        body: 'السبب: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'مقاطعك المميزة جاهزة',
        body: 'افتح Highlight Studio لمعاينتها وتنزيلها.',
        deadlineBody:
          'نزّلها قبل {availableUntil}. بعد ذلك تُحذف نهائيًا، والحصول عليها من جديد يعني الدفع مرة أخرى.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'لم تُنتج مهمتك أي مقطع',
        body: 'افتح المهمة لمعرفة ما حدث.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'أعد ربط قناتك على YouTube',
        body: 'عمليات الرفع متوقفة مؤقتًا حتى تعيد الربط.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'بحثك المعمّق ينتظرك',
        body: 'وصل إلى حد الإنفاق الذي حددته. أضف رصيدًا أو أنهِه الآن قبل الموعد النهائي.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'سيُحذف تقرير بحثك المتعمق قريبًا',
        body: 'افتحه واحفظ نسخة قبل تاريخ الحذف.',
      },
      DEEP_RESEARCH_READY: {
        title: 'بحثك المتعمق جاهز',
        body: 'افتح البحث المتعمق لرؤية النتائج.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'لم يكتمل بحثك المتعمق',
        body: 'افتح البحث المتعمق لمعرفة ما حدث.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'نفد رصيد أحد مزوّدي البحث',
        body: 'يتم تخطيه حتى تشحن الرصيد وتزيل العلامة.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'جلب الفيديو: بلغ حد التشغيل الشهري',
        body: 'الجلب متوقف حتى الغد (UTC). رقِّ خطة Apify.',
      },
    },
    preferences: {
      title: 'الإشعارات',
      description: 'اختر كيف نخبرك عندما يجهز شيء بدأته أو يحتاج إليك.',
      inApp: 'داخل التطبيق',
      inAppHint: 'جرس في الشريط العلوي.',
      email: 'بالبريد الإلكتروني',
      emailHint: 'يُرسل إلى عنوانك الموثّق.',
      saveFailed: 'تعذّر حفظ اختيارك. حاول مرة أخرى.',
      push: 'إشعارات فورية',
      pushHint: 'إشعار منبثق على هذا الجهاز حتى عندما يكون ClawAI مغلقًا.',
      pushBlocked: 'الإشعارات محظورة لهذا الموقع. اسمح بها من إعدادات المتصفح ثم حاول مرة أخرى.',
      pushFailed: 'تعذّر تفعيل الإشعارات الفورية. حاول مرة أخرى.',
    },
  },
  [Locale.FR]: {
    bellLabel: 'Notifications',
    title: 'Notifications',
    empty:
      'Rien de nouveau pour l’instant. Nous vous préviendrons ici quand quelque chose que vous avez lancé sera prêt ou aura besoin de vous.',
    loading: 'Chargement…',
    error: 'Impossible de charger les notifications.',
    retry: 'Réessayer',
    markAllRead: 'Tout marquer comme lu',
    showOlder: 'Afficher les plus anciennes',
    settings: 'Paramètres de notification',
    unreadCount: '{count} non lues',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Votre Thread est prêt à être relu',
        body: 'Le brouillon est enregistré en privé. Ouvrez-le pour le relire et l’approuver.',
      },
      THREAD_PUBLISHED: {
        title: 'Votre Thread est maintenant public',
        body: 'Les lecteurs peuvent l’ouvrir dès maintenant.',
      },
      THREAD_FAILED: {
        title: 'Votre Thread n’a pas pu être terminé',
        body: 'La dépense réservée a été libérée. Vous pouvez réessayer.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} a commenté votre Thread',
        body: '@{actorUsername} a écrit : {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} a répondu à votre commentaire',
        body: '@{actorUsername} a écrit : {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} vous a mentionné',
        body: '@{actorUsername} a écrit : {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} a réagi à votre Thread',
        body: 'De @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} a réagi à votre commentaire',
        body: 'Votre commentaire : {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} a suggéré une modification de votre Thread',
        body: '@{actorUsername} a écrit : {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} a accepté votre suggestion',
        body: 'Votre suggestion : {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'Votre suggestion est maintenant dans le Thread',
        body: 'Votre suggestion : {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} a refusé votre suggestion',
        body: 'Votre suggestion : {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'Votre serveur MCP a été approuvé',
        body: 'Il est prêt à être utilisé dans le chat.',
      },
      MCP_SERVER_REJECTED: {
        title: "Votre serveur MCP n'a pas été approuvé",
        body: 'Raison : {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Vos clips marquants sont prêts',
        body: 'Ouvrez Highlight Studio pour les prévisualiser et les télécharger.',
        deadlineBody:
          'Téléchargez-les avant le {availableUntil}. Ensuite ils sont supprimés définitivement ; les obtenir à nouveau se paie à nouveau.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'Votre tâche n’a produit aucun clip',
        body: 'Ouvrez la tâche pour voir ce qui s’est passé.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Reconnectez votre chaîne YouTube',
        body: 'Les envois sont suspendus jusqu’à la reconnexion.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'Votre recherche approfondie vous attend',
        body: 'Votre plafond de dépense est atteint. Ajoutez de l’argent ou terminez maintenant avant l’échéance.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'Votre rapport de recherche approfondie sera bientôt supprimé',
        body: 'Ouvrez-le pour en garder une copie avant sa date de suppression.',
      },
      DEEP_RESEARCH_READY: {
        title: 'Votre recherche approfondie est prête',
        body: 'Ouvrez Recherche approfondie pour voir les résultats.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'Votre recherche approfondie n’a pas abouti',
        body: 'Ouvrez Recherche approfondie pour voir ce qui s’est passé.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'Un fournisseur de recherche n’a plus de crédit',
        body: 'Il est ignoré jusqu’à ce que vous le rechargiez et retiriez la marque.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: "Récupération vidéo : limite mensuelle d'exécutions atteinte",
        body: "La récupération est suspendue jusqu'à demain (UTC). Changez d'offre Apify.",
      },
    },
    preferences: {
      title: 'Notifications',
      description:
        'Choisissez comment nous vous prévenons quand quelque chose que vous avez lancé est prêt ou a besoin de vous.',
      inApp: 'Dans l’application',
      inAppHint: 'Une cloche dans la barre du haut.',
      email: 'Par e-mail',
      emailHint: 'Envoyé à votre adresse vérifiée.',
      saveFailed: 'Impossible d’enregistrer votre choix. Réessayez.',
      push: 'Notifications push',
      pushHint: 'Une alerte sur cet appareil, même quand ClawAI est fermé.',
      pushBlocked:
        'Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur, puis réessayez.',
      pushFailed: "Impossible d'activer les notifications push. Réessayez.",
    },
  },
  [Locale.IT]: {
    bellLabel: 'Notifiche',
    title: 'Notifiche',
    empty:
      'Ancora nessuna novità. Ti avviseremo qui quando qualcosa che hai avviato sarà pronto o avrà bisogno di te.',
    loading: 'Caricamento…',
    error: 'Impossibile caricare le notifiche.',
    retry: 'Riprova',
    markAllRead: 'Segna tutto come letto',
    showOlder: 'Mostra le più vecchie',
    settings: 'Impostazioni delle notifiche',
    unreadCount: '{count} non lette',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Il tuo Thread è pronto per la revisione',
        body: 'La bozza è salvata in privato. Aprila per rivederla e approvarla.',
      },
      THREAD_PUBLISHED: {
        title: 'Il tuo Thread è ora pubblico',
        body: 'I lettori possono aprirlo adesso.',
      },
      THREAD_FAILED: {
        title: 'Non è stato possibile completare il tuo Thread',
        body: 'La spesa riservata è stata rilasciata. Puoi riprovare.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} ha commentato il tuo Thread',
        body: '@{actorUsername} ha scritto: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} ha risposto al tuo commento',
        body: '@{actorUsername} ha scritto: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} ti ha menzionato',
        body: '@{actorUsername} ha scritto: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} ha reagito al tuo Thread',
        body: 'Da @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} ha reagito al tuo commento',
        body: 'Il tuo commento: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} ha suggerito una modifica al tuo Thread',
        body: '@{actorUsername} ha scritto: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} ha accettato il tuo suggerimento',
        body: 'Il tuo suggerimento: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'Il tuo suggerimento è ora nel Thread',
        body: 'Il tuo suggerimento: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} ha rifiutato il tuo suggerimento',
        body: 'Il tuo suggerimento: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'Il tuo server MCP è stato approvato',
        body: "È pronto all'uso in chat.",
      },
      MCP_SERVER_REJECTED: {
        title: 'Il tuo server MCP non è stato approvato',
        body: 'Motivo: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Le tue clip migliori sono pronte',
        body: 'Apri Highlight Studio per vederle in anteprima e scaricarle.',
        deadlineBody:
          'Scaricale prima del {availableUntil}. Dopo vengono eliminate per sempre e riaverle significa pagare di nuovo.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'Il tuo lavoro non ha prodotto clip',
        body: 'Apri il lavoro per vedere cosa è successo.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Ricollega il tuo canale YouTube',
        body: 'I caricamenti sono in pausa finché non lo ricolleghi.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'La tua ricerca approfondita ti aspetta',
        body: 'Ha raggiunto il tuo limite di spesa. Aggiungi denaro o termina ora prima della scadenza.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'Il tuo rapporto di ricerca approfondita sarà eliminato a breve',
        body: 'Aprilo per salvarne una copia prima della data di eliminazione.',
      },
      DEEP_RESEARCH_READY: {
        title: 'La tua ricerca approfondita è pronta',
        body: 'Apri Ricerca approfondita per vedere i risultati.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'La tua ricerca approfondita non è terminata',
        body: 'Apri Ricerca approfondita per vedere cosa è successo.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'Un provider di ricerca ha esaurito il credito',
        body: 'Viene saltato finché non lo ricarichi e rimuovi il segno.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'Recupero video: limite mensile di esecuzioni raggiunto',
        body: 'Il recupero è in pausa fino a domani (UTC). Aggiorna il piano Apify.',
      },
    },
    preferences: {
      title: 'Notifiche',
      description:
        'Scegli come avvisarti quando qualcosa che hai avviato è pronto o ha bisogno di te.',
      inApp: 'Nell’app',
      inAppHint: 'Una campanella nella barra in alto.',
      email: 'Per e-mail',
      emailHint: 'Inviata al tuo indirizzo verificato.',
      saveFailed: 'Impossibile salvare la tua scelta. Riprova.',
      push: 'Notifiche push',
      pushHint: 'Un avviso su questo dispositivo, anche quando ClawAI è chiuso.',
      pushBlocked:
        'Le notifiche sono bloccate per questo sito. Consentile nelle impostazioni del browser e riprova.',
      pushFailed: 'Impossibile attivare le notifiche push. Riprova.',
    },
  },
  [Locale.DE]: {
    bellLabel: 'Benachrichtigungen',
    title: 'Benachrichtigungen',
    empty:
      'Noch nichts Neues. Wir sagen dir hier Bescheid, wenn etwas, das du gestartet hast, fertig ist oder dich braucht.',
    loading: 'Wird geladen…',
    error: 'Benachrichtigungen konnten nicht geladen werden.',
    retry: 'Erneut versuchen',
    markAllRead: 'Alle als gelesen markieren',
    showOlder: 'Ältere anzeigen',
    settings: 'Benachrichtigungseinstellungen',
    unreadCount: '{count} ungelesen',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Dein Thread ist bereit zur Prüfung',
        body: 'Der Entwurf ist privat gespeichert. Öffne ihn, um ihn zu prüfen und zu genehmigen.',
      },
      THREAD_PUBLISHED: {
        title: 'Dein Thread ist jetzt öffentlich',
        body: 'Leser können ihn jetzt öffnen.',
      },
      THREAD_FAILED: {
        title: 'Dein Thread konnte nicht fertiggestellt werden',
        body: 'Der reservierte Betrag wurde freigegeben. Du kannst es erneut versuchen.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} hat deinen Thread kommentiert',
        body: '@{actorUsername} schrieb: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} hat auf deinen Kommentar geantwortet',
        body: '@{actorUsername} schrieb: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} hat dich erwähnt',
        body: '@{actorUsername} schrieb: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} hat auf deinen Thread reagiert',
        body: 'Von @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} hat auf deinen Kommentar reagiert',
        body: 'Dein Kommentar: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} hat eine Änderung an deinem Thread vorgeschlagen',
        body: '@{actorUsername} schrieb: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} hat deinen Vorschlag angenommen',
        body: 'Dein Vorschlag: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'Dein Vorschlag ist jetzt im Thread',
        body: 'Dein Vorschlag: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} hat deinen Vorschlag abgelehnt',
        body: 'Dein Vorschlag: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'Ihr MCP-Server wurde genehmigt',
        body: 'Er ist im Chat einsatzbereit.',
      },
      MCP_SERVER_REJECTED: {
        title: 'Ihr MCP-Server wurde nicht genehmigt',
        body: 'Grund: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Ihre Highlight-Clips sind fertig',
        body: 'Öffnen Sie Highlight Studio, um sie anzusehen und herunterzuladen.',
        deadlineBody:
          'Laden Sie sie bis {availableUntil} herunter. Danach werden sie endgültig gelöscht; sie erneut zu erhalten, kostet erneut.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'Ihr Highlight-Auftrag hat keine Clips erzeugt',
        body: 'Öffnen Sie den Auftrag, um zu sehen, was passiert ist.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Verbinden Sie Ihren YouTube-Kanal erneut',
        body: 'Uploads sind angehalten, bis Sie sich erneut verbinden.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'Deine Tiefenrecherche wartet auf dich',
        body: 'Dein Ausgabenlimit ist erreicht. Stocke auf oder beende sie jetzt vor Ablauf der Frist.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'Ihr Bericht der Tiefenrecherche wird bald gelöscht',
        body: 'Öffnen Sie ihn und sichern Sie eine Kopie vor dem Löschdatum.',
      },
      DEEP_RESEARCH_READY: {
        title: 'Ihre Tiefenrecherche ist fertig',
        body: 'Öffnen Sie die Tiefenrecherche, um die Ergebnisse zu sehen.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'Ihre Tiefenrecherche wurde nicht fertig',
        body: 'Öffnen Sie die Tiefenrecherche, um zu sehen, was passiert ist.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'Bei einem Suchanbieter ist das Guthaben aufgebraucht',
        body: 'Er wird übersprungen, bis Sie aufladen und die Markierung entfernen.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'Videoabruf: monatliches Laufzeitlimit erreicht',
        body: 'Der Abruf ruht bis morgen (UTC). Wechsle den Apify-Tarif.',
      },
    },
    preferences: {
      title: 'Benachrichtigungen',
      description:
        'Wähle, wie wir dir Bescheid geben, wenn etwas, das du gestartet hast, fertig ist oder dich braucht.',
      inApp: 'In der App',
      inAppHint: 'Eine Glocke in der oberen Leiste.',
      email: 'Per E-Mail',
      emailHint: 'An deine bestätigte Adresse gesendet.',
      saveFailed: 'Deine Auswahl konnte nicht gespeichert werden. Versuche es erneut.',
      push: 'Push-Benachrichtigungen',
      pushHint: 'Ein Hinweis auf diesem Gerät, auch wenn ClawAI geschlossen ist.',
      pushBlocked:
        'Benachrichtigungen sind für diese Website blockiert. Erlauben Sie sie in den Browser-Einstellungen und versuchen Sie es erneut.',
      pushFailed:
        'Push-Benachrichtigungen konnten nicht aktiviert werden. Versuchen Sie es erneut.',
    },
  },
  [Locale.ES]: {
    bellLabel: 'Notificaciones',
    title: 'Notificaciones',
    empty:
      'Nada nuevo por ahora. Te avisaremos aquí cuando algo que iniciaste esté listo o te necesite.',
    loading: 'Cargando…',
    error: 'No se pudieron cargar las notificaciones.',
    retry: 'Reintentar',
    markAllRead: 'Marcar todo como leído',
    showOlder: 'Mostrar anteriores',
    settings: 'Ajustes de notificaciones',
    unreadCount: '{count} sin leer',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Tu Thread está listo para revisión',
        body: 'El borrador está guardado en privado. Ábrelo para revisarlo y aprobarlo.',
      },
      THREAD_PUBLISHED: {
        title: 'Tu Thread ya es público',
        body: 'Los lectores ya pueden abrirlo.',
      },
      THREAD_FAILED: {
        title: 'No se pudo terminar tu Thread',
        body: 'Se liberó el gasto reservado. Puedes intentarlo de nuevo.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} comentó tu Thread',
        body: '@{actorUsername} escribió: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} respondió a tu comentario',
        body: '@{actorUsername} escribió: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} te mencionó',
        body: '@{actorUsername} escribió: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} reaccionó a tu Thread',
        body: 'De @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} reaccionó a tu comentario',
        body: 'Tu comentario: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} sugirió un cambio en tu Thread',
        body: '@{actorUsername} escribió: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} aceptó tu sugerencia',
        body: 'Tu sugerencia: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'Tu sugerencia ya está en el Thread',
        body: 'Tu sugerencia: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} rechazó tu sugerencia',
        body: 'Tu sugerencia: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'Tu servidor MCP fue aprobado',
        body: 'Ya está listo para usar en el chat.',
      },
      MCP_SERVER_REJECTED: {
        title: 'Tu servidor MCP no fue aprobado',
        body: 'Motivo: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Tus clips destacados están listos',
        body: 'Abre Highlight Studio para verlos y descargarlos.',
        deadlineBody:
          'Descárgalos antes del {availableUntil}. Después se borran para siempre y volver a tenerlos supone pagar de nuevo.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'Tu trabajo de clips no generó ningún clip',
        body: 'Abre el trabajo para ver qué ocurrió.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Vuelve a conectar tu canal de YouTube',
        body: 'Las subidas están en pausa hasta que vuelvas a conectarlo.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'Tu investigación a fondo te espera',
        body: 'Alcanzó tu límite de gasto. Añade dinero o termina ahora antes del plazo.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'Tu informe de investigación profunda se borrará pronto',
        body: 'Ábrelo y guarda una copia antes de su fecha de borrado.',
      },
      DEEP_RESEARCH_READY: {
        title: 'Tu investigación profunda está lista',
        body: 'Abre Investigación profunda para ver los resultados.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'Tu investigación profunda no terminó',
        body: 'Abre Investigación profunda para ver qué pasó.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'Un proveedor de búsqueda se quedó sin crédito',
        body: 'Se omite hasta que lo recargues y quites la marca.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'Obtención de vídeo: límite mensual de ejecuciones alcanzado',
        body: 'La obtención queda en pausa hasta mañana (UTC). Mejora el plan de Apify.',
      },
    },
    preferences: {
      title: 'Notificaciones',
      description: 'Elige cómo te avisamos cuando algo que iniciaste esté listo o te necesite.',
      inApp: 'En la aplicación',
      inAppHint: 'Una campana en la barra superior.',
      email: 'Por correo',
      emailHint: 'Se envía a tu dirección verificada.',
      saveFailed: 'No se pudo guardar tu elección. Inténtalo de nuevo.',
      push: 'Notificaciones push',
      pushHint: 'Un aviso en este dispositivo, incluso con ClawAI cerrado.',
      pushBlocked:
        'Las notificaciones están bloqueadas para este sitio. Permítelas en los ajustes del navegador e inténtalo de nuevo.',
      pushFailed: 'No se pudieron activar las notificaciones push. Inténtalo de nuevo.',
    },
  },
  [Locale.PT]: {
    bellLabel: 'Notificações',
    title: 'Notificações',
    empty:
      'Nada de novo por enquanto. Avisaremos aqui quando algo que você iniciou estiver pronto ou precisar de você.',
    loading: 'Carregando…',
    error: 'Não foi possível carregar as notificações.',
    retry: 'Tentar de novo',
    markAllRead: 'Marcar tudo como lido',
    showOlder: 'Mostrar mais antigas',
    settings: 'Configurações de notificações',
    unreadCount: '{count} não lidas',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Seu Thread está pronto para revisão',
        body: 'O rascunho está salvo em particular. Abra para revisar e aprovar.',
      },
      THREAD_PUBLISHED: {
        title: 'Seu Thread já é público',
        body: 'Os leitores já podem abri-lo.',
      },
      THREAD_FAILED: {
        title: 'Não foi possível concluir seu Thread',
        body: 'O valor reservado foi liberado. Você pode tentar de novo.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} comentou o seu Thread',
        body: '@{actorUsername} escreveu: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} respondeu ao seu comentário',
        body: '@{actorUsername} escreveu: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} mencionou-o',
        body: '@{actorUsername} escreveu: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} reagiu ao seu Thread',
        body: 'De @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} reagiu ao seu comentário',
        body: 'O seu comentário: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} sugeriu uma alteração ao seu Thread',
        body: '@{actorUsername} escreveu: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} aceitou a sua sugestão',
        body: 'A sua sugestão: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'A sua sugestão já está no Thread',
        body: 'A sua sugestão: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} recusou a sua sugestão',
        body: 'A sua sugestão: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'O seu servidor MCP foi aprovado',
        body: 'Já está pronto a usar no chat.',
      },
      MCP_SERVER_REJECTED: {
        title: 'O seu servidor MCP não foi aprovado',
        body: 'Motivo: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Os seus clipes em destaque estão prontos',
        body: 'Abra o Highlight Studio para os pré-visualizar e transferir.',
        deadlineBody:
          'Transfira-os antes de {availableUntil}. Depois são eliminados definitivamente e voltar a tê-los implica pagar de novo.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'A sua tarefa não produziu clipes',
        body: 'Abra a tarefa para ver o que aconteceu.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Volte a ligar o seu canal do YouTube',
        body: 'Os carregamentos estão em pausa até voltar a ligar.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'Sua pesquisa aprofundada está esperando você',
        body: 'Ela atingiu seu limite de gasto. Adicione dinheiro ou finalize agora antes do prazo.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'O seu relatório de pesquisa aprofundada será apagado em breve',
        body: 'Abra-o e guarde uma cópia antes da data de eliminação.',
      },
      DEEP_RESEARCH_READY: {
        title: 'A sua pesquisa aprofundada está pronta',
        body: 'Abra a Pesquisa aprofundada para ver os resultados.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'A sua pesquisa aprofundada não terminou',
        body: 'Abra a Pesquisa aprofundada para ver o que aconteceu.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'Um provedor de pesquisa ficou sem crédito',
        body: 'É ignorado até você recarregar e remover a marca.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'Busca de vídeo: limite mensal de execuções atingido',
        body: 'A busca fica pausada até amanhã (UTC). Atualize o plano da Apify.',
      },
    },
    preferences: {
      title: 'Notificações',
      description:
        'Escolha como avisamos você quando algo que você iniciou estiver pronto ou precisar de você.',
      inApp: 'No aplicativo',
      inAppHint: 'Um sino na barra superior.',
      email: 'Por e-mail',
      emailHint: 'Enviado ao seu endereço verificado.',
      saveFailed: 'Não foi possível salvar sua escolha. Tente de novo.',
      push: 'Notificações push',
      pushHint: 'Um aviso neste dispositivo, mesmo com o ClawAI fechado.',
      pushBlocked:
        'As notificações estão bloqueadas para este site. Permita-as nas configurações do navegador e tente novamente.',
      pushFailed: 'Não foi possível ativar as notificações push. Tente novamente.',
    },
  },
  [Locale.RU]: {
    bellLabel: 'Уведомления',
    title: 'Уведомления',
    empty:
      'Пока ничего нового. Мы сообщим здесь, когда то, что вы запустили, будет готово или потребует вашего участия.',
    loading: 'Загрузка…',
    error: 'Не удалось загрузить уведомления.',
    retry: 'Повторить',
    markAllRead: 'Отметить все как прочитанные',
    showOlder: 'Показать более старые',
    settings: 'Настройки уведомлений',
    unreadCount: 'Непрочитанных: {count}',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Ваш Thread готов к проверке',
        body: 'Черновик сохранён приватно. Откройте его, чтобы проверить и одобрить.',
      },
      THREAD_PUBLISHED: {
        title: 'Ваш Thread теперь общедоступен',
        body: 'Читатели уже могут его открыть.',
      },
      THREAD_FAILED: {
        title: 'Не удалось завершить ваш Thread',
        body: 'Зарезервированная сумма освобождена. Вы можете попробовать снова.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} прокомментировал(а) ваш Thread',
        body: '@{actorUsername} написал(а): {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} ответил(а) на ваш комментарий',
        body: '@{actorUsername} написал(а): {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} упомянул(а) вас',
        body: '@{actorUsername} написал(а): {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} отреагировал(а) на ваш Thread',
        body: 'От @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} отреагировал(а) на ваш комментарий',
        body: 'Ваш комментарий: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} предложил(а) изменение в вашем Thread',
        body: '@{actorUsername} написал(а): {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} принял(а) ваше предложение',
        body: 'Ваше предложение: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'Ваше предложение теперь в Thread',
        body: 'Ваше предложение: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} отклонил(а) ваше предложение',
        body: 'Ваше предложение: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'Ваш MCP-сервер одобрен',
        body: 'Его можно использовать в чате.',
      },
      MCP_SERVER_REJECTED: {
        title: 'Ваш MCP-сервер не одобрен',
        body: 'Причина: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'Ваши клипы-хайлайты готовы',
        body: 'Откройте Highlight Studio, чтобы просмотреть и скачать их.',
        deadlineBody:
          'Скачайте их до {availableUntil}. Затем они будут удалены навсегда, а чтобы получить их снова, придётся платить снова.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'Ваша задача не создала ни одного клипа',
        body: 'Откройте задачу, чтобы узнать, что произошло.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'Подключите канал YouTube заново',
        body: 'Загрузки приостановлены, пока вы не подключите его снова.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'Ваше глубокое исследование ждёт ответа',
        body: 'Достигнут ваш лимит расходов. Добавьте деньги или завершите сейчас до крайнего срока.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'Отчёт глубокого исследования скоро будет удалён',
        body: 'Откройте его и сохраните копию до даты удаления.',
      },
      DEEP_RESEARCH_READY: {
        title: 'Глубокое исследование готово',
        body: 'Откройте «Глубокое исследование», чтобы увидеть результаты.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'Глубокое исследование не завершено',
        body: 'Откройте «Глубокое исследование», чтобы узнать, что произошло.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'У поискового провайдера закончился кредит',
        body: 'Он пропускается, пока вы не пополните счёт и не снимете отметку.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'Загрузка видео: исчерпан месячный лимит запусков',
        body: 'Загрузка приостановлена до завтра (UTC). Повысьте тариф Apify.',
      },
    },
    preferences: {
      title: 'Уведомления',
      description:
        'Выберите, как сообщать вам, когда то, что вы запустили, готово или требует вашего участия.',
      inApp: 'В приложении',
      inAppHint: 'Колокольчик в верхней панели.',
      email: 'По электронной почте',
      emailHint: 'Отправляется на ваш подтверждённый адрес.',
      saveFailed: 'Не удалось сохранить выбор. Попробуйте снова.',
      push: 'Push-уведомления',
      pushHint: 'Всплывающее уведомление на этом устройстве, даже когда ClawAI закрыт.',
      pushBlocked:
        'Уведомления для этого сайта заблокированы. Разрешите их в настройках браузера и повторите попытку.',
      pushFailed: 'Не удалось включить push-уведомления. Повторите попытку.',
    },
  },
  [Locale.ZH]: {
    bellLabel: '通知',
    title: '通知',
    empty: '暂时没有新消息。你发起的任务完成或需要你处理时，我们会在这里通知你。',
    loading: '加载中…',
    error: '无法加载通知。',
    retry: '重试',
    markAllRead: '全部标为已读',
    showOlder: '显示更早的',
    settings: '通知设置',
    unreadCount: '{count} 条未读',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: '你的 Thread 已准备好审阅',
        body: '草稿已私密保存。打开即可审阅并批准。',
      },
      THREAD_PUBLISHED: {
        title: '你的 Thread 现已公开',
        body: '读者现在即可打开阅读。',
      },
      THREAD_FAILED: {
        title: '你的 Thread 未能完成',
        body: '为其预留的费用已释放。你可以再试一次。',
      },
      THREAD_COMMENTED: {
        title: '{actorName} 评论了你的 Thread',
        body: '@{actorUsername} 写道：{excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} 回复了你的评论',
        body: '@{actorUsername} 写道：{excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} 提到了你',
        body: '@{actorUsername} 写道：{excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} 对你的 Thread 做出了回应',
        body: '来自 @{actorUsername}。',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} 对你的评论做出了回应',
        body: '你的评论：{excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} 建议修改你的 Thread',
        body: '@{actorUsername} 写道：{excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} 采纳了你的建议',
        body: '你的建议：{excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: '你的建议已加入 Thread',
        body: '你的建议：{excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} 拒绝了你的建议',
        body: '你的建议：{excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: '你的 MCP 服务器已获批准',
        body: '现在可以在聊天中使用。',
      },
      MCP_SERVER_REJECTED: {
        title: '你的 MCP 服务器未获批准',
        body: '原因：{excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: '你的精彩片段已准备好',
        body: '打开 Highlight Studio 即可预览和下载。',
        deadlineBody: '请在 {availableUntil} 之前下载。之后会被永久删除，想再次获得需要重新付费。',
      },
      HIGHLIGHTS_FAILED: {
        title: '你的任务没有生成任何片段',
        body: '打开任务查看发生了什么。',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: '请重新连接你的 YouTube 频道',
        body: '在你重新连接之前，上传会暂停。',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: '您的深度研究正在等您答复',
        body: '已达到您设定的消费上限。请在截止时间前追加金额或立即结束。',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: '你的深度研究报告即将被删除',
        body: '请在删除日期前打开并保存一份副本。',
      },
      DEEP_RESEARCH_READY: {
        title: '你的深度研究已完成',
        body: '打开“深度研究”查看结果。',
      },
      DEEP_RESEARCH_FAILED: {
        title: '你的深度研究未能完成',
        body: '打开“深度研究”查看原因。',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: '某个搜索提供商的额度已用完',
        body: '在你充值并清除标记之前，它会被跳过。',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: '视频抓取：已达每月运行次数上限',
        body: '抓取暂停至明天（UTC）。请升级 Apify 套餐。',
      },
    },
    preferences: {
      title: '通知',
      description: '选择当你发起的任务完成或需要你处理时，我们如何通知你。',
      inApp: '应用内',
      inAppHint: '顶部栏中的铃铛。',
      email: '通过邮件',
      emailHint: '发送到你已验证的地址。',
      saveFailed: '无法保存你的选择。请重试。',
      push: '推送通知',
      pushHint: '即使 ClawAI 已关闭，也会在此设备上弹出提醒。',
      pushBlocked: '此网站的通知已被屏蔽。请在浏览器设置中允许通知，然后重试。',
      pushFailed: '无法开启推送通知，请重试。',
    },
  },
  [Locale.JA]: {
    bellLabel: '通知',
    title: '通知',
    empty:
      'まだ新しいお知らせはありません。始めた作業が完了したときや、対応が必要なときにここでお知らせします。',
    loading: '読み込み中…',
    error: '通知を読み込めませんでした。',
    retry: '再試行',
    markAllRead: 'すべて既読にする',
    showOlder: '古いものを表示',
    settings: '通知設定',
    unreadCount: '未読 {count} 件',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Thread の確認準備ができました',
        body: '下書きは非公開で保存されています。開いて確認し、承認してください。',
      },
      THREAD_PUBLISHED: {
        title: 'Thread が公開されました',
        body: '読者がすぐに開けるようになりました。',
      },
      THREAD_FAILED: {
        title: 'Thread を完成できませんでした',
        body: '確保していた利用額は解放されました。もう一度お試しください。',
      },
      THREAD_COMMENTED: {
        title: '{actorName} さんがあなたの Thread にコメントしました',
        body: '@{actorUsername} さんの投稿: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} さんがあなたのコメントに返信しました',
        body: '@{actorUsername} さんの投稿: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} さんがあなたをメンションしました',
        body: '@{actorUsername} さんの投稿: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} さんがあなたの Thread にリアクションしました',
        body: '@{actorUsername} さんから。',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} さんがあなたのコメントにリアクションしました',
        body: 'あなたのコメント: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} さんがあなたの Thread への変更を提案しました',
        body: '@{actorUsername} さんの投稿: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} さんがあなたの提案を承認しました',
        body: 'あなたの提案: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'あなたの提案が Thread に反映されました',
        body: 'あなたの提案: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} さんがあなたの提案を見送りました',
        body: 'あなたの提案: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'MCP サーバーが承認されました',
        body: 'チャットで使えます。',
      },
      MCP_SERVER_REJECTED: {
        title: 'MCP サーバーは承認されませんでした',
        body: '理由: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'ハイライトクリップの準備ができました',
        body: 'Highlight Studio を開いてプレビューとダウンロードができます。',
        deadlineBody:
          '{availableUntil} までにダウンロードしてください。その後は完全に削除され、再び入手するには再度の支払いが必要です。',
      },
      HIGHLIGHTS_FAILED: {
        title: 'ハイライトのジョブでクリップが作成されませんでした',
        body: 'ジョブを開いて状況を確認してください。',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'YouTube チャンネルを再接続してください',
        body: '再接続するまでアップロードは保留されます。',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'ディープリサーチが回答を待っています',
        body: '利用上限に達しました。期限までに追加入金するか、今すぐ終了してください。',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: '詳細リサーチのレポートがまもなく削除されます',
        body: '削除日までに開いてコピーを保存してください。',
      },
      DEEP_RESEARCH_READY: {
        title: '詳細リサーチが完了しました',
        body: '詳細リサーチを開いて結果を確認してください。',
      },
      DEEP_RESEARCH_FAILED: {
        title: '詳細リサーチは完了しませんでした',
        body: '詳細リサーチを開いて状況を確認してください。',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: '検索プロバイダーのクレジットが尽きました',
        body: 'チャージして印を解除するまでスキップされます。',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: '動画取得：月間の実行回数の上限に達しました',
        body: '取得は明日（UTC）まで停止します。Apify のプランを上げてください。',
      },
    },
    preferences: {
      title: '通知',
      description: '始めた作業が完了したときや、対応が必要なときのお知らせ方法を選んでください。',
      inApp: 'アプリ内',
      inAppHint: '上部バーのベルで表示します。',
      email: 'メール',
      emailHint: '確認済みのアドレスに送信します。',
      saveFailed: '選択を保存できませんでした。もう一度お試しください。',
      push: 'プッシュ通知',
      pushHint: 'ClawAI を閉じていても、この端末にポップアップで知らせます。',
      pushBlocked:
        'このサイトの通知はブロックされています。ブラウザの設定で許可してから、もう一度お試しください。',
      pushFailed: 'プッシュ通知をオンにできませんでした。もう一度お試しください。',
    },
  },
  [Locale.HI]: {
    bellLabel: 'सूचनाएँ',
    title: 'सूचनाएँ',
    empty: 'अभी कुछ नया नहीं है। आपका शुरू किया कोई काम तैयार होने या आपकी ज़रूरत होने पर हम आपको यहीं बताएँगे।',
    loading: 'लोड हो रहा है…',
    error: 'सूचनाएँ लोड नहीं हो सकीं।',
    retry: 'फिर कोशिश करें',
    markAllRead: 'सभी को पढ़ा हुआ चिह्नित करें',
    showOlder: 'पुरानी दिखाएँ',
    settings: 'सूचना सेटिंग',
    unreadCount: '{count} अपठित',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'आपका Thread समीक्षा के लिए तैयार है',
        body: 'ड्राफ़्ट निजी रूप से सहेजा गया है। समीक्षा और स्वीकृति के लिए इसे खोलें।',
      },
      THREAD_PUBLISHED: {
        title: 'आपका Thread अब सार्वजनिक है',
        body: 'पाठक अब इसे खोल सकते हैं।',
      },
      THREAD_FAILED: {
        title: 'आपका Thread पूरा नहीं हो सका',
        body: 'आरक्षित खर्च वापस कर दिया गया है। आप फिर कोशिश कर सकते हैं।',
      },
      THREAD_COMMENTED: {
        title: '{actorName} ने आपके Thread पर कमेंट किया',
        body: '@{actorUsername} ने लिखा: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} ने आपके कमेंट का जवाब दिया',
        body: '@{actorUsername} ने लिखा: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} ने आपको मेंशन किया',
        body: '@{actorUsername} ने लिखा: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} ने आपके Thread पर प्रतिक्रिया दी',
        body: '@{actorUsername} की ओर से।',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} ने आपके कमेंट पर प्रतिक्रिया दी',
        body: 'आपका कमेंट: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} ने आपके Thread में बदलाव सुझाया',
        body: '@{actorUsername} ने लिखा: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} ने आपका सुझाव स्वीकार किया',
        body: 'आपका सुझाव: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'आपका सुझाव अब Thread में है',
        body: 'आपका सुझाव: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} ने आपका सुझाव अस्वीकार किया',
        body: 'आपका सुझाव: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'आपका MCP सर्वर स्वीकृत हो गया',
        body: 'यह चैट में इस्तेमाल के लिए तैयार है।',
      },
      MCP_SERVER_REJECTED: {
        title: 'आपका MCP सर्वर स्वीकृत नहीं हुआ',
        body: 'कारण: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'आपके हाइलाइट क्लिप तैयार हैं',
        body: 'उन्हें देखने और डाउनलोड करने के लिए Highlight Studio खोलें।',
        deadlineBody:
          '{availableUntil} से पहले इन्हें डाउनलोड करें। उसके बाद ये हमेशा के लिए हटा दिए जाते हैं, और दोबारा पाने के लिए फिर भुगतान करना होगा।',
      },
      HIGHLIGHTS_FAILED: {
        title: 'आपके हाइलाइट काम से कोई क्लिप नहीं बना',
        body: 'क्या हुआ, यह देखने के लिए काम खोलें।',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'अपना YouTube चैनल दोबारा जोड़ें',
        body: 'दोबारा जोड़ने तक अपलोड रुके हुए हैं।',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'आपकी गहन रिसर्च आपका इंतज़ार कर रही है',
        body: 'यह आपकी खर्च सीमा तक पहुँच गई है। समय सीमा से पहले पैसे जोड़ें या अभी समाप्त करें।',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'आपकी गहन शोध रिपोर्ट जल्द हटा दी जाएगी',
        body: 'हटाने की तारीख से पहले इसे खोलें और एक प्रति सहेजें।',
      },
      DEEP_RESEARCH_READY: {
        title: 'आपका गहन शोध तैयार है',
        body: 'नतीजे देखने के लिए गहन शोध खोलें।',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'आपका गहन शोध पूरा नहीं हुआ',
        body: 'क्या हुआ यह देखने के लिए गहन शोध खोलें।',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'एक सर्च प्रोवाइडर का क्रेडिट खत्म हो गया',
        body: 'रीचार्ज करके निशान हटाने तक इसे छोड़ दिया जाएगा।',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'वीडियो फ़ेच: मासिक रन सीमा पूरी हो गई',
        body: 'फ़ेच कल (UTC) तक रुका है। Apify प्लान अपग्रेड करें।',
      },
    },
    preferences: {
      title: 'सूचनाएँ',
      description: 'चुनें कि आपका शुरू किया कोई काम तैयार होने या आपकी ज़रूरत होने पर हम आपको कैसे बताएँ।',
      inApp: 'ऐप में',
      inAppHint: 'ऊपरी बार में एक घंटी।',
      email: 'ईमेल से',
      emailHint: 'आपके सत्यापित पते पर भेजा जाता है।',
      saveFailed: 'आपकी पसंद सहेजी नहीं जा सकी। फिर कोशिश करें।',
      push: 'पुश सूचनाएँ',
      pushHint: 'ClawAI बंद होने पर भी इस डिवाइस पर एक पॉप-अप।',
      pushBlocked: 'इस साइट के लिए सूचनाएँ ब्लॉक हैं। ब्राउज़र सेटिंग में उन्हें अनुमति दें, फिर दोबारा कोशिश करें।',
      pushFailed: 'पुश सूचनाएँ चालू नहीं हो सकीं। फिर से कोशिश करें।',
    },
  },
  [Locale.TH]: {
    bellLabel: 'การแจ้งเตือน',
    title: 'การแจ้งเตือน',
    empty: 'ยังไม่มีอะไรใหม่ เราจะแจ้งคุณที่นี่เมื่อสิ่งที่คุณเริ่มไว้พร้อมแล้วหรือต้องการให้คุณดำเนินการ',
    loading: 'กำลังโหลด…',
    error: 'โหลดการแจ้งเตือนไม่ได้',
    retry: 'ลองอีกครั้ง',
    markAllRead: 'ทำเครื่องหมายว่าอ่านทั้งหมด',
    showOlder: 'แสดงรายการเก่ากว่า',
    settings: 'การตั้งค่าการแจ้งเตือน',
    unreadCount: 'ยังไม่ได้อ่าน {count}',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Thread ของคุณพร้อมให้ตรวจสอบ',
        body: 'ฉบับร่างถูกบันทึกเป็นส่วนตัว เปิดเพื่อตรวจและอนุมัติ',
      },
      THREAD_PUBLISHED: {
        title: 'Thread ของคุณเป็นสาธารณะแล้ว',
        body: 'ผู้อ่านเปิดอ่านได้ทันที',
      },
      THREAD_FAILED: {
        title: 'ไม่สามารถทำ Thread ของคุณให้เสร็จได้',
        body: 'ยอดที่กันไว้ถูกคืนแล้ว คุณลองใหม่ได้',
      },
      THREAD_COMMENTED: {
        title: '{actorName} แสดงความคิดเห็นใน Thread ของคุณ',
        body: '@{actorUsername} เขียนว่า: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} ตอบกลับความคิดเห็นของคุณ',
        body: '@{actorUsername} เขียนว่า: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} กล่าวถึงคุณ',
        body: '@{actorUsername} เขียนว่า: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} แสดงปฏิกิริยาต่อ Thread ของคุณ',
        body: 'จาก @{actorUsername}',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} แสดงปฏิกิริยาต่อความคิดเห็นของคุณ',
        body: 'ความคิดเห็นของคุณ: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} เสนอการแก้ไข Thread ของคุณ',
        body: '@{actorUsername} เขียนว่า: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} ยอมรับข้อเสนอของคุณ',
        body: 'ข้อเสนอของคุณ: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'ข้อเสนอของคุณอยู่ใน Thread แล้ว',
        body: 'ข้อเสนอของคุณ: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} ปฏิเสธข้อเสนอของคุณ',
        body: 'ข้อเสนอของคุณ: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'เซิร์ฟเวอร์ MCP ของคุณได้รับการอนุมัติแล้ว',
        body: 'พร้อมใช้งานในแชทแล้ว',
      },
      MCP_SERVER_REJECTED: {
        title: 'เซิร์ฟเวอร์ MCP ของคุณไม่ได้รับการอนุมัติ',
        body: 'เหตุผล: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'คลิปไฮไลต์ของคุณพร้อมแล้ว',
        body: 'เปิด Highlight Studio เพื่อดูตัวอย่างและดาวน์โหลด',
        deadlineBody:
          'ดาวน์โหลดก่อน {availableUntil} หลังจากนั้นจะถูกลบอย่างถาวร และหากต้องการอีกครั้งต้องชำระเงินใหม่',
      },
      HIGHLIGHTS_FAILED: {
        title: 'งานไฮไลต์ของคุณไม่ได้สร้างคลิปใดเลย',
        body: 'เปิดงานเพื่อดูว่าเกิดอะไรขึ้น',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'เชื่อมต่อช่อง YouTube ของคุณอีกครั้ง',
        body: 'การอัปโหลดถูกพักไว้จนกว่าคุณจะเชื่อมต่อใหม่',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'การค้นคว้าเชิงลึกของคุณรอคำตอบอยู่',
        body: 'ใช้ถึงวงเงินที่คุณตั้งไว้แล้ว เติมเงินหรือสรุปผลตอนนี้ก่อนถึงกำหนด',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'รายงานการค้นคว้าเชิงลึกของคุณจะถูกลบเร็ว ๆ นี้',
        body: 'เปิดและบันทึกสำเนาก่อนวันที่ลบ',
      },
      DEEP_RESEARCH_READY: {
        title: 'การค้นคว้าเชิงลึกของคุณพร้อมแล้ว',
        body: 'เปิดการค้นคว้าเชิงลึกเพื่อดูผลลัพธ์',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'การค้นคว้าเชิงลึกของคุณไม่เสร็จสมบูรณ์',
        body: 'เปิดการค้นคว้าเชิงลึกเพื่อดูว่าเกิดอะไรขึ้น',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'ผู้ให้บริการค้นหารายหนึ่งเครดิตหมด',
        body: 'ระบบจะข้ามไปจนกว่าคุณจะเติมเครดิตและล้างเครื่องหมาย',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'การดึงวิดีโอ: ถึงขีดจำกัดการรันรายเดือนแล้ว',
        body: 'หยุดดึงชั่วคราวถึงพรุ่งนี้ (UTC) โปรดอัปเกรดแพ็กเกจ Apify',
      },
    },
    preferences: {
      title: 'การแจ้งเตือน',
      description: 'เลือกวิธีที่เราจะแจ้งคุณเมื่อสิ่งที่คุณเริ่มไว้พร้อมแล้วหรือต้องการให้คุณดำเนินการ',
      inApp: 'ในแอป',
      inAppHint: 'กระดิ่งในแถบด้านบน',
      email: 'ทางอีเมล',
      emailHint: 'ส่งไปยังที่อยู่ที่ยืนยันแล้วของคุณ',
      saveFailed: 'บันทึกตัวเลือกไม่ได้ ลองอีกครั้ง',
      push: 'การแจ้งเตือนแบบพุช',
      pushHint: 'ป๊อปอัปบนอุปกรณ์นี้ แม้ปิด ClawAI อยู่',
      pushBlocked: 'การแจ้งเตือนของเว็บไซต์นี้ถูกบล็อก โปรดอนุญาตในการตั้งค่าเบราว์เซอร์แล้วลองอีกครั้ง',
      pushFailed: 'เปิดการแจ้งเตือนแบบพุชไม่สำเร็จ โปรดลองอีกครั้ง',
    },
  },
  [Locale.FA]: {
    bellLabel: 'اعلان‌ها',
    title: 'اعلان‌ها',
    empty:
      'هنوز خبر تازه‌ای نیست. وقتی کاری که شروع کرده‌اید آماده شد یا به شما نیاز داشت، همین‌جا خبرتان می‌کنیم.',
    loading: 'در حال بارگذاری…',
    error: 'بارگذاری اعلان‌ها ممکن نشد.',
    retry: 'دوباره تلاش کنید',
    markAllRead: 'علامت‌گذاری همه به‌عنوان خوانده‌شده',
    showOlder: 'نمایش قدیمی‌تر',
    settings: 'تنظیمات اعلان‌ها',
    unreadCount: '{count} خوانده‌نشده',
    kinds: {
      THREAD_READY_FOR_REVIEW: {
        title: 'Thread شما آمادهٔ بررسی است',
        body: 'پیش‌نویس به‌صورت خصوصی ذخیره شده است. برای بررسی و تأیید آن را باز کنید.',
      },
      THREAD_PUBLISHED: {
        title: 'Thread شما اکنون عمومی است',
        body: 'خوانندگان اکنون می‌توانند آن را باز کنند.',
      },
      THREAD_FAILED: {
        title: 'Thread شما به پایان نرسید',
        body: 'هزینهٔ رزروشده آزاد شد. می‌توانید دوباره تلاش کنید.',
      },
      THREAD_COMMENTED: {
        title: '{actorName} برای Thread شما نظر گذاشت',
        body: '@{actorUsername} نوشت: {excerpt}',
      },
      THREAD_COMMENT_REPLIED: {
        title: '{actorName} به نظر شما پاسخ داد',
        body: '@{actorUsername} نوشت: {excerpt}',
      },
      THREAD_MENTIONED: {
        title: '{actorName} شما را نام برد',
        body: '@{actorUsername} نوشت: {excerpt}',
      },
      THREAD_REACTED: {
        title: '{actorName} به Thread شما واکنش نشان داد',
        body: 'از @{actorUsername}.',
      },
      THREAD_COMMENT_REACTED: {
        title: '{actorName} به نظر شما واکنش نشان داد',
        body: 'نظر شما: {excerpt}',
      },
      THREAD_CHANGE_REQUESTED: {
        title: '{actorName} تغییری را برای Thread شما پیشنهاد کرد',
        body: '@{actorUsername} نوشت: {excerpt}',
      },
      THREAD_CHANGE_ACCEPTED: {
        title: '{actorName} پیشنهاد شما را پذیرفت',
        body: 'پیشنهاد شما: {excerpt}',
      },
      THREAD_CHANGE_APPLIED: {
        title: 'پیشنهاد شما اکنون در Thread است',
        body: 'پیشنهاد شما: {excerpt}',
      },
      THREAD_CHANGE_DECLINED: {
        title: '{actorName} پیشنهاد شما را رد کرد',
        body: 'پیشنهاد شما: {excerpt}',
      },
      MCP_SERVER_APPROVED: {
        title: 'سرور MCP شما تأیید شد',
        body: 'در گفتگو آماده استفاده است.',
      },
      MCP_SERVER_REJECTED: {
        title: 'سرور MCP شما تأیید نشد',
        body: 'دلیل: {excerpt}',
      },
      HIGHLIGHTS_READY: {
        title: 'کلیپ‌های برجسته شما آماده است',
        body: 'برای پیش‌نمایش و دانلود، Highlight Studio را باز کنید.',
        deadlineBody:
          'پیش از {availableUntil} دانلودشان کنید. پس از آن برای همیشه حذف می‌شوند و داشتن دوباره‌شان یعنی پرداخت دوباره.',
      },
      HIGHLIGHTS_FAILED: {
        title: 'کار کلیپ‌سازی شما هیچ کلیپی نساخت',
        body: 'کار را باز کنید تا ببینید چه شد.',
      },
      YOUTUBE_REAUTH_REQUIRED: {
        title: 'کانال یوتیوب خود را دوباره متصل کنید',
        body: 'تا زمان اتصال دوباره، آپلودها متوقف است.',
      },
      DEEP_RESEARCH_NEEDS_ANSWER: {
        title: 'پژوهش عمیق شما منتظر شماست',
        body: 'به سقف هزینهٔ شما رسیده است. پیش از مهلت پول اضافه کنید یا همین حالا تمامش کنید.',
      },
      DEEP_RESEARCH_EXPIRING: {
        title: 'گزارش پژوهش عمیق شما به‌زودی حذف می‌شود',
        body: 'پیش از تاریخ حذف آن را باز کنید و نسخه‌ای ذخیره کنید.',
      },
      DEEP_RESEARCH_READY: {
        title: 'پژوهش عمیق شما آماده است',
        body: 'برای دیدن نتایج، پژوهش عمیق را باز کنید.',
      },
      DEEP_RESEARCH_FAILED: {
        title: 'پژوهش عمیق شما کامل نشد',
        body: 'برای دیدن آنچه رخ داده، پژوهش عمیق را باز کنید.',
      },
      SEARCH_PROVIDER_OUT_OF_CREDIT: {
        title: 'اعتبار یکی از ارائه‌دهندگان جستجو تمام شد',
        body: 'تا زمانی که شارژ نکنید و نشانه را پاک نکنید، رد می‌شود.',
      },
      HIGHLIGHT_SOURCE_FETCH_LIMITED: {
        title: 'دریافت ویدیو: سقف اجرای ماهانه پر شد',
        body: 'دریافت تا فردا (UTC) متوقف است. طرح Apify را ارتقا دهید.',
      },
    },
    preferences: {
      title: 'اعلان‌ها',
      description:
        'انتخاب کنید وقتی کاری که شروع کرده‌اید آماده شد یا به شما نیاز داشت، چگونه خبرتان کنیم.',
      inApp: 'در برنامه',
      inAppHint: 'یک زنگ در نوار بالا.',
      email: 'با ایمیل',
      emailHint: 'به نشانی تأییدشدهٔ شما فرستاده می‌شود.',
      saveFailed: 'ذخیرهٔ انتخاب شما ممکن نشد. دوباره تلاش کنید.',
      push: 'اعلان‌های فوری',
      pushHint: 'یک اعلان پاپ‌آپ روی این دستگاه، حتی وقتی ClawAI بسته است.',
      pushBlocked:
        'اعلان‌ها برای این سایت مسدود شده‌اند. در تنظیمات مرورگر آن‌ها را مجاز کنید و دوباره تلاش کنید.',
      pushFailed: 'روشن کردن اعلان‌های فوری ممکن نشد. دوباره تلاش کنید.',
    },
  },
};
