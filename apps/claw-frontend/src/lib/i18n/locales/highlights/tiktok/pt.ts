import type { HighlightTiktokLocaleTranslation } from '@/types/highlight-tiktok-i18n.types';

export const highlightsTiktokPt: HighlightTiktokLocaleTranslation = {
  tiktok: {
    cardTitle: 'Publicação no TikTok',
    cardDescription:
      'Conecte o TikTok para publicar clipes daqui. É opcional: você sempre pode baixá-los.',
    loading: 'Carregando suas contas do TikTok…',
    error: 'Não foi possível carregar suas contas do TikTok.',
    notConfigured:
      'A publicação no TikTok ainda não está configurada. Baixe os clipes e publique você mesmo.',
    disabled: 'A publicação no TikTok está desligada no momento.',
    noAccounts: 'Nenhuma conta do TikTok conectada.',
    connect: 'Conectar TikTok',
    connectAnother: 'Conectar outra conta',
    reconnect: 'Reconectar',
    disconnect: 'Desconectar',
    disconnectTitle: 'Desconectar esta conta do TikTok?',
    disconnectDescription:
      'As publicações em espera desta conta são canceladas. Os vídeos que já estão no TikTok continuam lá.',
    disconnected: 'Conta do TikTok desconectada.',
    connectError: 'Não foi possível conectar o TikTok. Tente de novo.',
    adminSetup: 'Configurar a publicação no TikTok',
    termsLink: 'Termos de Serviço do TikTok',
    privacyLink: 'Política de Privacidade do TikTok',
    callbackTitle: 'Conectando o TikTok',
    callbackWorking: 'Concluindo a conexão…',
    callbackConnected: 'Conectado a {nickname}.',
    callbackDenied: 'Você não deu acesso, então nada foi conectado.',
    callbackInvalid: 'Este link de login não é válido. Comece a conexão de novo.',
    callbackBack: 'Voltar ao Highlight Studio',
    postClip: 'Publicar no TikTok',
    postAll: 'Publicar todos no TikTok',
    ownChannelNeeded:
      'Para publicar no TikTok clipes dos seus vídeos do YouTube, conecte antes o canal do YouTube dono deles.',
    dialogTitle: 'Publicar este clipe no TikTok',
    dialogAllTitle: 'Publicar todos os clipes prontos no TikTok',
    dialogDescription: 'Nada é enviado ao TikTok até você concordar abaixo e apertar o botão.',
    accountLabel: 'Conta do TikTok',
    postingAs: 'Publicando em {nickname}',
    creatorLoading: 'Consultando sua conta no TikTok…',
    creatorError:
      'O TikTok não respondeu sobre sua conta. Não dá para publicar agora; tente mais tarde.',
    clipsTitle: 'O que será publicado',
    titleLabel: 'Legenda de {title}',
    titleCount: '{count} de {max} caracteres',
    preview: 'Ver prévia',
    previewLabel: 'Prévia de {title}',
    tooLong: 'é longo demais para esta conta (no máximo {seconds} segundos) e fica de fora.',
    noClips: 'Não há mais clipe neste formato para esta conta.',
    privacyLabel: 'Quem pode assistir a este vídeo',
    privacyPlaceholder: 'Escolha quem pode assistir',
    unauditedNote:
      'O TikTok ainda não terminou de auditar o ClawAI para publicações públicas, então por enquanto só é possível "Somente eu", e sua conta do TikTok precisa estar privada na hora da publicação. Para publicar de forma pública, baixe o clipe e envie você mesmo pelo TikTok.',
    brandedPrivateNote: 'Conteúdo de marca não pode ser privado.',
    brandedUnaudited:
      'Ainda indisponível: conteúdo de marca não pode ser privado e, até o TikTok terminar a auditoria do ClawAI, só há publicações privadas.',
    interactionsTitle: 'Permitir que usuários',
    allowComment: 'Comentem',
    allowDuet: 'Façam dueto',
    allowStitch: 'Façam costura (Stitch)',
    interactionDisabled: 'desligado nos ajustes do TikTok',
    disclosureLabel: 'Declarar o conteúdo do vídeo',
    disclosureHint: 'Ligue se o vídeo promove bens ou serviços em troca de algo de valor.',
    yourBrand: 'Sua marca',
    yourBrandHint: 'Você está promovendo a si mesmo ou o seu negócio.',
    brandedContent: 'Conteúdo de marca',
    brandedContentHint: 'Você está promovendo outra marca ou um terceiro.',
    labelPromotional: 'Seu vídeo será marcado como "Conteúdo promocional".',
    labelPartnership: 'Seu vídeo será marcado como "Parceria paga".',
    disclosureRequired: 'Indique se o conteúdo promove você, um terceiro ou ambos.',
    consentMusic: 'Ao publicar, você concorda com a {music} do TikTok.',
    consentBranded: 'Ao publicar, você concorda com a {policy} e a {music} do TikTok.',
    musicLink: 'Confirmação de uso de música',
    brandedPolicyLink: 'Política de Conteúdo de Marca',
    processingNote:
      'Depois de publicar, o TikTok pode levar alguns minutos para processar o vídeo antes de mostrá-lo no perfil.',
    deleteNote:
      'Depois de publicar no TikTok, o ClawAI apaga os arquivos do formato publicado, a menos que outra publicação ou envio ainda precise deles. Os outros formatos são mantidos.',
    submit: 'Publicar',
    submitSchedule: 'Agendar publicações',
    queued: 'A publicação no TikTok está aguardando envio.',
    submitError: 'Não foi possível criar a publicação no TikTok.',
    sourceNotOwned: 'Conecte o canal do YouTube dono do vídeo original e tente de novo.',
    needsAccount: 'Conecte antes uma conta do TikTok na página do Highlight Studio.',
    needsPrivacy: 'Escolha quem pode assistir a este vídeo.',
    needsConsent: 'Marque a caixa para concordar antes de publicar.',
    needsRights: 'Confirme que você tem os direitos deste vídeo.',
    startLabel: 'O primeiro vídeo é publicado em',
    startHint:
      'O primeiro vídeo sai em até {minutes} minutos a partir de agora ou da sua última publicação em espera, e todos em até {hours} horas.',
    previewTitle: 'Horários de publicação',
    previewHint:
      'Você pode mudar qualquer horário. Mudar o início ou o intervalo descarta suas mudanças.',
    timeLabel: 'Horário de publicação de {title}',
    holdRule: 'Entre dois vídeos seguidos há no máximo {minutes} minutos.',
    dailyRule:
      'No máximo {limit} publicações por conta em 24 horas ({used} usadas). Os vídeos a mais passam para o dia seguinte.',
    rollsOver: 'Limite diário: sai por volta de {time}.',
    problems: {
      gapTooLarge: 'Entre dois vídeos seguidos pode haver no máximo {minutes} minutos.',
      tooFar: 'Todo vídeo precisa sair nas próximas {hours} horas.',
      firstTooLate:
        'O primeiro vídeo precisa sair em até {minutes} minutos a partir de agora ou da sua última publicação em espera.',
    },
    postsTitle: 'Publicações no TikTok',
    postsError: 'Não foi possível carregar as publicações do TikTok.',
    scheduledFor: 'Sai em {time}',
    postedAt: 'Publicado em {time}',
    cancel: 'Cancelar publicação',
    cancelError: 'Não foi possível cancelar a publicação.',
    failReason:
      'Tente novamente em alguns minutos, ou baixe o clipe e envie pelo TikTok. Código para o suporte: {reason}',
    failReasons: {
      unaudited:
        'O TikTok ainda não terminou de auditar o ClawAI para publicações públicas, então por enquanto aceita só publicações privadas. Publique como "Somente eu" com sua conta do TikTok privada, ou baixe o clipe e envie você mesmo pelo TikTok.',
      domainNotVerified:
        'O TikTok não conseguiu confirmar o endereço de download do ClawAI. É um problema de configuração do nosso lado, não do seu. Por enquanto, baixe o clipe e envie pelo TikTok.',
      videoPullFailed:
        'O TikTok não conseguiu baixar o clipe. Tente publicar de novo em alguns minutos.',
      privacyMismatch:
        'A opção de quem pode assistir que você escolheu não está mais disponível na sua conta do TikTok. Confira as configurações de privacidade do TikTok e publique de novo.',
      tooManyPosts:
        'Sua conta do TikTok atingiu o limite diário de publicações feitas por apps. Tente amanhã.',
      banned:
        'O TikTok não permite que esta conta publique por apps. Envie o clipe você mesmo pelo TikTok.',
      userCap:
        'O TikTok atingiu o limite diário de publicações do ClawAI. Tente amanhã, ou baixe o clipe e envie pelo TikTok.',
      rateLimit:
        'O TikTok pediu ao ClawAI que fosse mais devagar. Tente de novo em alguns minutos.',
      videoRejected:
        'O TikTok não aceitou este arquivo de vídeo (formato, duração ou taxa de quadros). Baixe o clipe e tente enviá-lo pelo TikTok.',
      reconnect:
        'O TikTok não deixa mais o ClawAI publicar por você. Conecte sua conta do TikTok de novo.',
      cancelledAtTikTok: 'A publicação foi cancelada no TikTok.',
      tiktokSide: 'O TikTok teve um erro próprio. Tente publicar de novo em alguns minutos.',
    },
    processingHint: 'O TikTok está processando o vídeo. Pode levar alguns minutos.',
    publishedHint: 'Pode levar alguns minutos para aparecer no perfil.',
    untitledClip: 'Clipe sem legenda',
  },
  tiktokPrivacy: {
    PUBLIC_TO_EVERYONE: 'Todos',
    MUTUAL_FOLLOW_FRIENDS: 'Amigos',
    FOLLOWER_OF_CREATOR: 'Seguidores',
    SELF_ONLY: 'Somente eu',
  },
  tiktokStatus: {
    QUEUED: 'Em espera',
    POSTING: 'Enviando',
    PROCESSING: 'TikTok está processando',
    PUBLISHED: 'Publicado',
    FAILED: 'Falhou',
    CANCELLED: 'Cancelado',
    OUTCOME_UNKNOWN: 'Resultado desconhecido',
  },
  admin: {
    tiktokTitle: 'App do TikTok para publicar clipes',
    tiktokClientKey: 'Chave do cliente',
    tiktokSecretRequired: 'Digite o segredo desta chave do cliente.',
    tiktokPullUrlPrefix: 'Endereço de download cujo domínio o TikTok deve verificar',
    tiktokCopyPullUrl: 'Copiar endereço de download',
    tiktokAudited: 'O TikTok aprovou a auditoria da Content Posting API',
    tiktokAuditedHint:
      'É a auditoria da Content Posting API do TikTok, não a análise do app: um app aprovado ainda pode estar sem auditoria. Deixe desligado até o TikTok dizer que a auditoria foi aprovada. Desligado, só são aceitas publicações "Somente eu", e o ClawAI o desliga sozinho se o TikTok recusar uma publicação pública.',
    tiktokNotConfigured: 'Não configurado: faltam a chave do cliente e o segredo do TikTok',
    tiktokMissingKey: 'Falta a chave do cliente.',
    tiktokMissingRedirect:
      'O endereço do servidor mudou: salve o app de novo e atualize o endereço de redirecionamento no TikTok.',
    tiktokUpdatedAt: 'Salvo pela última vez em {time}',
    tiktokStepsTitle: 'Passos no TikTok for Developers',
    tiktokStep1:
      'Em developers.tiktok.com, crie um app Web com links para suas páginas de termos e privacidade.',
    tiktokStep2:
      'Adicione Login Kit e Content Posting API, ligue o Direct Post e peça só user.info.basic e video.publish.',
    tiktokStep3: 'No Login Kit, adicione exatamente o endereço de redirecionamento abaixo.',
    tiktokStep4:
      'Em URL properties, verifique o domínio do endereço de download abaixo (formato de domínio, registro DNS TXT).',
    tiktokStep5: 'Cole aqui a chave do cliente e o segredo, ligue o app e salve.',
    tiktokStep6:
      'Peça a auditoria da Content Posting API (separada da análise do app) e ligue a chave de auditoria só depois que o TikTok disser que foi aprovada.',
    tiktokScheduleMaxGapMinutes: 'TikTok: maior intervalo entre publicações (minutos)',
    tiktokDefaultGapMinutes: 'TikTok: intervalo sugerido entre publicações (minutos)',
    tiktokScheduleMaxHoldHours: 'TikTok: maior espera antes de publicar (horas)',
    tiktokScheduleLateGraceMinutes: 'TikTok: atraso permitido de um horário escolhido (minutos)',
    tiktokDailyPostsPerAccount: 'TikTok: publicações por conta em 24 horas',
    tiktokMaxAccountsPerUser: 'TikTok: contas por usuário',
    tiktokMaxPendingPostsPerUser: 'TikTok: publicações em espera por usuário',
    tiktokMaxHeldBytes: 'TikTok: arquivos guardados para publicações em espera, por usuário (GiB)',
    tiktokPullUrlMinutes: 'TikTok: validade do link de download (minutos)',
    tiktokMaxPostAttempts: 'TikTok: tentativas por publicação',
    tiktokProcessingTimeoutHours: 'TikTok: tempo limite de processamento (horas)',
    tiktokRetryDelayMinutes: 'TikTok: espera antes de tentar de novo (minutos)',
  },
  errors: {
    tiktokNotConfigured: 'A publicação no TikTok ainda não está configurada neste servidor.',
    tiktokDisabled: 'A publicação no TikTok está desligada no momento.',
    tiktokReconnect: 'Conecte sua conta do TikTok novamente.',
    tiktokAccountTaken: 'Esta conta do TikTok já está conectada a outro usuário do ClawAI.',
    tiktokAccountLimit: 'Você chegou ao limite de contas do TikTok conectadas.',
    tiktokConnectExpired: 'O login no TikTok demorou demais. Comece de novo.',
    tiktokDenied: 'O acesso ao TikTok não foi concedido.',
    tiktokScopeMissing: 'Permita as duas permissões pedidas pelo TikTok e conecte de novo.',
    tiktokUnavailable: 'O TikTok não respondeu. Tente mais tarde.',
    tiktokCannotPostNow: 'Esta conta do TikTok não pode publicar agora. Tente mais tarde.',
    tiktokPrivacyNotAllowed: 'Essa visibilidade não é permitida nesta publicação.',
    tiktokInteractionNotAllowed:
      'Comentários, dueto ou costura estão desligados no TikTok. Desmarque e tente de novo.',
    tiktokDisclosureInvalid: 'Revise a declaração de conteúdo.',
    tiktokConsentRequired: 'Concorde com a declaração antes de publicar.',
    tiktokClipTooLong: 'Um clipe é mais longo do que esta conta pode publicar.',
    tiktokPrivateOnly:
      'O TikTok ainda não terminou de auditar o ClawAI para publicações públicas. Por enquanto só funcionam publicações "Somente eu" de uma conta privada do TikTok, ou baixe o clipe e envie pelo TikTok.',
    tiktokDuplicate: 'Este clipe já está em espera ou publicado nesta conta.',
    tiktokPendingLimit: 'Há publicações demais em espera. Cancele alguma ou aguarde.',
    tiktokHoldExpired: 'A publicação não pôde ser enviada a tempo e foi interrompida.',
    tiktokOutcomeUnknown:
      'O TikTok não confirmou a publicação. Confira sua conta antes de publicar de novo.',
    tiktokPostFailed: 'O TikTok não aceitou a publicação.',
  },
};
