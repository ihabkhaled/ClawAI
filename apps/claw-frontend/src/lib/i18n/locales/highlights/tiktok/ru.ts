import type { HighlightTiktokLocaleTranslation } from '@/types/highlight-tiktok-i18n.types';

export const highlightsTiktokRu: HighlightTiktokLocaleTranslation = {
  tiktok: {
    cardTitle: 'Публикация в TikTok',
    cardDescription:
      'Подключите TikTok, чтобы публиковать клипы отсюда. Это необязательно: их всегда можно скачать.',
    loading: 'Загружаем ваши аккаунты TikTok…',
    error: 'Не удалось загрузить ваши аккаунты TikTok.',
    notConfigured: 'Публикация в TikTok ещё не настроена. Скачайте клипы и опубликуйте их сами.',
    disabled: 'Публикация в TikTok сейчас отключена.',
    noAccounts: 'Аккаунт TikTok не подключён.',
    connect: 'Подключить TikTok',
    connectAnother: 'Подключить ещё аккаунт',
    reconnect: 'Подключить заново',
    disconnect: 'Отключить',
    disconnectTitle: 'Отключить этот аккаунт TikTok?',
    disconnectDescription:
      'Ожидающие публикации этого аккаунта будут отменены. Видео, уже вышедшие в TikTok, останутся.',
    disconnected: 'Аккаунт TikTok отключён.',
    connectError: 'Не удалось подключить TikTok. Попробуйте ещё раз.',
    adminSetup: 'Настроить публикацию в TikTok',
    termsLink: 'Условия использования TikTok',
    privacyLink: 'Политика конфиденциальности TikTok',
    callbackTitle: 'Подключение TikTok',
    callbackWorking: 'Завершаем подключение…',
    callbackConnected: 'Подключён аккаунт {nickname}.',
    callbackDenied: 'Вы не дали доступ, поэтому ничего не подключено.',
    callbackInvalid: 'Эта ссылка входа недействительна. Начните подключение заново.',
    callbackBack: 'Назад в Студию хайлайтов',
    postClip: 'Опубликовать в TikTok',
    postAll: 'Опубликовать всё в TikTok',
    ownChannelNeeded:
      'Чтобы публиковать в TikTok клипы своих видео с YouTube, сначала подключите канал YouTube, которому они принадлежат.',
    dialogTitle: 'Опубликовать этот клип в TikTok',
    dialogAllTitle: 'Опубликовать все готовые клипы в TikTok',
    dialogDescription:
      'В TikTok ничего не отправляется, пока вы не согласитесь ниже и не нажмёте кнопку.',
    accountLabel: 'Аккаунт TikTok',
    postingAs: 'Публикация в аккаунт {nickname}',
    creatorLoading: 'Запрашиваем данные аккаунта у TikTok…',
    creatorError:
      'TikTok не ответил о вашем аккаунте. Сейчас публиковать нельзя, попробуйте позже.',
    clipsTitle: 'Что будет опубликовано',
    titleLabel: 'Подпись к «{title}»',
    titleCount: '{count} из {max} символов',
    preview: 'Показать предпросмотр',
    previewLabel: 'Предпросмотр «{title}»',
    tooLong: 'слишком длинный для этого аккаунта (не больше {seconds} секунд) и пропущен.',
    noClips: 'Для этого аккаунта не осталось клипов такого формата.',
    privacyLabel: 'Кто может смотреть это видео',
    privacyPlaceholder: 'Выберите, кому показывать',
    unauditedNote:
      'TikTok ещё не завершил аудит ClawAI для публичных публикаций, поэтому пока доступно только «Только я», а ваш аккаунт TikTok при публикации должен быть закрытым. Чтобы опубликовать открыто, скачайте клип и загрузите его в TikTok сами.',
    brandedPrivateNote: 'Брендированный контент нельзя сделать приватным.',
    brandedUnaudited:
      'Пока недоступно: брендированный контент не может быть приватным, а пока TikTok не завершит аудит ClawAI, возможны только приватные публикации.',
    interactionsTitle: 'Разрешить пользователям',
    allowComment: 'Комментировать',
    allowDuet: 'Дуэт',
    allowStitch: 'Склейка (Stitch)',
    interactionDisabled: 'выключено в настройках TikTok',
    disclosureLabel: 'Раскрыть характер контента',
    disclosureHint: 'Включите, если видео продвигает товары или услуги за вознаграждение.',
    yourBrand: 'Ваш бренд',
    yourBrandHint: 'Вы продвигаете себя или свой бизнес.',
    brandedContent: 'Брендированный контент',
    brandedContentHint: 'Вы продвигаете другой бренд или третью сторону.',
    labelPromotional: 'Видео будет помечено как «Рекламный контент».',
    labelPartnership: 'Видео будет помечено как «Платное партнёрство».',
    disclosureRequired: 'Укажите, продвигает ли контент вас, третью сторону или обоих.',
    consentMusic: 'Публикуя, вы соглашаетесь с документом TikTok: {music}.',
    consentBranded: 'Публикуя, вы соглашаетесь с документами TikTok: {policy} и {music}.',
    musicLink: 'Подтверждение использования музыки',
    brandedPolicyLink: 'Политика брендированного контента',
    processingNote:
      'После публикации TikTok может обрабатывать видео несколько минут, прежде чем оно появится в профиле.',
    deleteNote:
      'После публикации в TikTok ClawAI удаляет файлы опубликованного формата, если они не нужны другой публикации или загрузке. Другие форматы сохраняются.',
    submit: 'Опубликовать',
    submitSchedule: 'Запланировать публикации',
    queued: 'Публикация в TikTok ожидает отправки.',
    submitError: 'Не удалось создать публикацию в TikTok.',
    sourceNotOwned:
      'Подключите канал YouTube, которому принадлежит исходное видео, и попробуйте снова.',
    needsAccount: 'Сначала подключите аккаунт TikTok на странице Студии хайлайтов.',
    needsPrivacy: 'Выберите, кто может смотреть это видео.',
    needsConsent: 'Отметьте согласие перед публикацией.',
    needsRights: 'Подтвердите, что у вас есть права на это видео.',
    startLabel: 'Первое видео выйдет',
    startHint:
      'Первое видео выходит в течение {minutes} минут от текущего момента или от последней ожидающей публикации, все — в течение {hours} часов.',
    previewTitle: 'Время публикаций',
    previewHint: 'Любое время можно изменить. Новое начало или интервал сбрасывают ваши изменения.',
    timeLabel: 'Время публикации «{title}»',
    holdRule: 'Между двумя видео подряд не больше {minutes} минут.',
    dailyRule:
      'Не больше {limit} публикаций на аккаунт за 24 часа (использовано {used}). Лишние переносятся на следующий день.',
    rollsOver: 'Дневной лимит: выйдет около {time}.',
    problems: {
      gapTooLarge: 'Между двумя видео подряд может быть не больше {minutes} минут.',
      tooFar: 'Каждое видео должно выйти в ближайшие {hours} часов.',
      firstTooLate:
        'Первое видео должно выйти в течение {minutes} минут от текущего момента или от последней ожидающей публикации.',
    },
    postsTitle: 'Публикации в TikTok',
    postsError: 'Не удалось загрузить публикации TikTok.',
    scheduledFor: 'Выйдет {time}',
    postedAt: 'Опубликовано {time}',
    cancel: 'Отменить публикацию',
    cancelError: 'Не удалось отменить публикацию.',
    failReason:
      'Повторите попытку через несколько минут или скачайте клип и загрузите его в TikTok. Код для поддержки: {reason}',
    failReasons: {
      unaudited:
        'TikTok ещё не завершил аудит ClawAI для публичных публикаций, поэтому пока принимает только закрытые публикации. Опубликуйте как «Только я» при закрытом аккаунте TikTok либо скачайте клип и загрузите его в TikTok сами.',
      domainNotVerified:
        'TikTok не смог подтвердить адрес загрузки ClawAI. Это проблема настройки на нашей стороне, а не у вас. Пока скачайте клип и загрузите его в TikTok.',
      videoPullFailed:
        'TikTok не смог скачать клип. Попробуйте опубликовать снова через несколько минут.',
      privacyMismatch:
        'Выбранный вами вариант «кто может смотреть» больше недоступен в вашем аккаунте TikTok. Проверьте настройки конфиденциальности в TikTok и опубликуйте снова.',
      tooManyPosts:
        'Ваш аккаунт TikTok достиг суточного лимита публикаций через приложения. Попробуйте завтра.',
      banned:
        'TikTok не позволяет этому аккаунту публиковать через приложения. Загрузите клип в TikTok сами.',
      userCap:
        'TikTok достиг суточного лимита публикаций ClawAI. Попробуйте завтра либо скачайте клип и загрузите его в TikTok.',
      rateLimit: 'TikTok попросил ClawAI притормозить. Попробуйте снова через несколько минут.',
      videoRejected:
        'TikTok не принял этот видеофайл (формат, длительность или частота кадров). Скачайте клип и попробуйте загрузить его в TikTok.',
      reconnect:
        'TikTok больше не позволяет ClawAI публиковать от вашего имени. Подключите аккаунт TikTok заново.',
      cancelledAtTikTok: 'Публикация отменена в TikTok.',
      tiktokSide:
        'У TikTok произошла собственная ошибка. Попробуйте опубликовать снова через несколько минут.',
    },
    processingHint: 'TikTok обрабатывает видео. Это может занять несколько минут.',
    publishedHint: 'В профиле оно может появиться через несколько минут.',
    untitledClip: 'Клип без подписи',
  },
  tiktokPrivacy: {
    PUBLIC_TO_EVERYONE: 'Все',
    MUTUAL_FOLLOW_FRIENDS: 'Друзья',
    FOLLOWER_OF_CREATOR: 'Подписчики',
    SELF_ONLY: 'Только я',
  },
  tiktokStatus: {
    QUEUED: 'Ожидает',
    POSTING: 'Отправляется',
    PROCESSING: 'TikTok обрабатывает',
    PUBLISHED: 'Опубликовано',
    FAILED: 'Ошибка',
    CANCELLED: 'Отменено',
    OUTCOME_UNKNOWN: 'Результат неизвестен',
  },
  admin: {
    tiktokTitle: 'Приложение TikTok для публикации клипов',
    tiktokClientKey: 'Ключ клиента',
    tiktokSecretRequired: 'Введите секрет для этого ключа клиента.',
    tiktokPullUrlPrefix: 'Адрес скачивания, домен которого должен подтвердить TikTok',
    tiktokCopyPullUrl: 'Скопировать адрес скачивания',
    tiktokAudited: 'ClawAI прошёл аудит Content Posting API в TikTok',
    tiktokAuditedHint:
      'Это аудит Content Posting API в TikTok, а не проверка приложения: одобренное приложение всё равно может быть без аудита. Держите переключатель выключенным, пока TikTok не сообщит, что аудит пройден. Пока он выключен, принимаются только публикации «Только я», а если TikTok отклонит публичную публикацию, ClawAI выключит его сам.',
    tiktokNotConfigured: 'Не настроено: нужны ключ клиента и секрет TikTok',
    tiktokMissingKey: 'Не указан ключ клиента.',
    tiktokMissingRedirect:
      'Адрес сервера изменился: сохраните приложение заново и обновите адрес перенаправления в TikTok.',
    tiktokUpdatedAt: 'Последнее сохранение: {time}',
    tiktokStepsTitle: 'Настройка в TikTok for Developers',
    tiktokStep1:
      'На developers.tiktok.com создайте веб-приложение со ссылками на страницы условий и конфиденциальности.',
    tiktokStep2:
      'Добавьте Login Kit и Content Posting API, включите Direct Post и запрашивайте только user.info.basic и video.publish.',
    tiktokStep3: 'В Login Kit добавьте точно тот адрес перенаправления, что показан ниже.',
    tiktokStep4:
      'В URL properties подтвердите домен адреса скачивания ниже (в виде домена, DNS-запись TXT).',
    tiktokStep5: 'Вставьте ключ клиента и секрет, включите приложение и сохраните.',
    tiktokStep6:
      'Подайте заявку на аудит Content Posting API (отдельный от проверки приложения) и включайте переключатель аудита только после того, как TikTok сообщит о его прохождении.',
    tiktokScheduleMaxGapMinutes: 'TikTok: наибольший интервал между публикациями (минуты)',
    tiktokDefaultGapMinutes: 'TikTok: предлагаемый интервал между публикациями (минуты)',
    tiktokScheduleMaxHoldHours: 'TikTok: наибольшее ожидание до публикации (часы)',
    tiktokScheduleLateGraceMinutes: 'TikTok: допустимое опоздание выбранного времени (минуты)',
    tiktokDailyPostsPerAccount: 'TikTok: публикаций на аккаунт за 24 часа',
    tiktokMaxAccountsPerUser: 'TikTok: аккаунтов на пользователя',
    tiktokMaxPendingPostsPerUser: 'TikTok: ожидающих публикаций на пользователя',
    tiktokMaxHeldBytes: 'TikTok: файлы для ожидающих публикаций на пользователя (ГиБ)',
    tiktokPullUrlMinutes: 'TikTok: срок действия ссылки скачивания (минуты)',
    tiktokMaxPostAttempts: 'TikTok: попыток на публикацию',
    tiktokProcessingTimeoutHours: 'TikTok: предельное время обработки (часы)',
    tiktokRetryDelayMinutes: 'TikTok: пауза перед повтором (минуты)',
  },
  errors: {
    tiktokNotConfigured: 'Публикация в TikTok на этом сервере ещё не настроена.',
    tiktokDisabled: 'Публикация в TikTok сейчас отключена.',
    tiktokReconnect: 'Подключите аккаунт TikTok заново.',
    tiktokAccountTaken: 'Этот аккаунт TikTok уже подключён у другого пользователя ClawAI.',
    tiktokAccountLimit: 'Достигнут предел подключённых аккаунтов TikTok.',
    tiktokConnectExpired: 'Вход в TikTok занял слишком много времени. Начните заново.',
    tiktokDenied: 'Доступ к TikTok не предоставлен.',
    tiktokScopeMissing: 'Разрешите оба доступа, которые просит TikTok, и подключите снова.',
    tiktokUnavailable: 'TikTok не ответил. Попробуйте позже.',
    tiktokCannotPostNow: 'Этот аккаунт TikTok сейчас не может публиковать. Попробуйте позже.',
    tiktokPrivacyNotAllowed: 'Такая видимость недоступна для этой публикации.',
    tiktokInteractionNotAllowed:
      'Комментарии, дуэт или склейка выключены в настройках TikTok. Снимите отметку и повторите.',
    tiktokDisclosureInvalid: 'Проверьте параметры раскрытия контента.',
    tiktokConsentRequired: 'Примите заявление перед публикацией.',
    tiktokClipTooLong: 'Один из клипов длиннее, чем может опубликовать этот аккаунт.',
    tiktokPrivateOnly:
      'TikTok ещё не завершил аудит ClawAI для публичных публикаций. Пока работают только публикации «Только я» из закрытого аккаунта TikTok, либо скачайте клип и загрузите его в TikTok.',
    tiktokDuplicate: 'Этот клип уже ожидает или опубликован в этом аккаунте.',
    tiktokPendingLimit: 'Слишком много ожидающих публикаций. Отмените одну или подождите.',
    tiktokHoldExpired: 'Публикацию не удалось отправить вовремя, она остановлена.',
    tiktokOutcomeUnknown:
      'TikTok не подтвердил публикацию. Проверьте аккаунт перед повторной публикацией.',
    tiktokPostFailed: 'TikTok не принял публикацию.',
  },
};
