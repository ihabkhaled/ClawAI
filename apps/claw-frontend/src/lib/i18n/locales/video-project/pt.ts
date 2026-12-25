import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectPt: VideoProjectLocaleTranslation = {
  label: 'Vídeo',
  fallbackTitle: 'Seu vídeo',
  madeByAi: 'Feito por IA',
  kind: {
    filmed: 'Filmado',
    drawn: 'Desenhado',
  },
  status: {
    awaitingStart: 'Pronto para começar',
    queued: 'Aguardando',
    running: 'Sendo feito',
    completed: 'Pronto',
    failed: 'Não terminou',
    cancelled: 'Parado',
  },
  queue: {
    position: 'Posição {position} na fila',
    next: 'Você é o próximo na fila',
  },
  progress: {
    label: 'Progresso do vídeo',
    percent: '{percent}% concluído',
  },
  steps: {
    storyboard: 'Escrevendo o storyboard',
    pictures: 'Criando imagens',
    voice: 'Gravando a voz',
    music: 'Adicionando música',
    shots: 'Filmando as cenas',
    assemble: 'Juntando tudo',
    check: 'Verificando o resultado',
  },
  stepStatus: {
    pending: 'Aguardando',
    running: 'Em andamento',
    done: 'Concluído',
    failed: 'Falhou',
    skipped: 'Não necessário',
  },
  notices: {
    voiceNotInFreeVideo: 'Um vídeo grátis não tem voz. Em um plano pago ele pode ter narração.',
    voiceNotMade:
      'Este vídeo não tem voz: não foi possível criá-la. Você pode pedir o vídeo novamente.',
  },
  shots: {
    heading: 'Cenas',
    shot: 'Cena {number}',
    sourceSize: 'filmada em {height}p',
    drawnInstead: 'desenhada no lugar',
    retry: 'Tentar a cena {number} de novo',
  },
  price: {
    label: 'Preço',
    estimate: 'Cerca de {price}',
    included: 'Incluído no seu plano',
  },
  actions: {
    start: 'Começar',
    stop: 'Parar',
    retry: 'Tentar de novo',
    download: 'Baixar',
  },
  player: {
    label: 'Seu vídeo',
    captions: 'Legendas',
    details: '{height}p, {duration}',
    loadFailed: 'Não foi possível carregar o vídeo. Tente de novo em instantes.',
    preparing: 'Preparando seu vídeo…',
  },
  errors: {
    refused: {
      title: 'Pedido recusado',
      hint: 'O criador de vídeo não quis fazer isto. Mude o pedido e peça de novo.',
    },
    vendorFailed: {
      title: 'Uma cena não pôde ser feita',
      hint: 'O criador de vídeo teve um problema com uma cena. Tente novamente.',
    },
    noCredit: {
      title: 'Crédito insuficiente',
      hint: 'Adicione crédito e peça de novo.',
    },
    timedOut: {
      title: 'Demorou demais',
      hint: 'O criador de vídeo não respondeu a tempo. Tente de novo.',
    },
    assembleFailed: {
      title: 'Não foi possível juntar as partes',
      hint: 'As cenas foram feitas, mas não foi possível juntá-las em um único vídeo. Tente novamente.',
    },
    unsafe: {
      title: 'Este pedido não é permitido',
      hint: 'Mude o pedido e peça de novo.',
    },
    unknown: {
      title: 'Algo deu errado',
      hint: 'Não foi possível concluir o vídeo. Tente de novo em instantes.',
    },
  },
  refund: {
    given: '{amount} voltaram para o seu crédito.',
    place: 'Seu vídeo grátis deste mês foi devolvido.',
  },
  readFailures: {
    temporary: 'Não foi possível ler o estado deste vídeo agora. Tente novamente daqui a pouco.',
    off: 'Os vídeos estão desativados por enquanto. O seu vídeo voltará a aparecer aqui quando forem reativados.',
    gone: 'Este vídeo já não está disponível.',
  },
  actionFailures: {
    generic: 'Não deu certo. Tente de novo em instantes.',
    quoteExpired: 'Este preço expirou. Peça o vídeo outra vez no chat para obter um preço novo.',
    noCredit:
      'Você não tem crédito suficiente para este vídeo. Adicione crédito e toque em Iniciar novamente.',
    alreadyRunning:
      'Outro vídeo seu ainda está sendo feito. Espere terminar ou pare-o e toque em Iniciar novamente.',
  },
  loading: 'Carregando seu vídeo…',
  pricing: {
    videoCredit:
      'Vídeo filmado por IA, pago com o seu crédito mensal. Vídeos maiores mostram o preço e esperam você tocar em Iniciar.',
    freeVideo: 'Todo mês, um vídeo desenhado grátis, com um pequeno cartão final da ClawAI.',
    mediaNote:
      'Leitura em voz alta, imagens, clipes curtos de vídeo e música são pagos com o seu crédito, conforme o uso.',
    serviceFee: 'Os preços de vídeo, imagens e música já incluem a nossa taxa de serviço.',
    vendorSearchNote:
      'Nos planos pagos, algumas respostas usam a pesquisa na web ou as ferramentas de código do próprio provedor de IA, e cada uso é cobrado do seu crédito.',
    faqQuestion: 'Quanto custa um vídeo?',
    faqAnswer:
      'Vídeo filmado por IA, pago com o seu crédito mensal. Vídeos maiores mostram o preço e esperam você tocar em Iniciar. Os preços de vídeo filmado, imagens e música já incluem a nossa taxa de serviço.',
  },
};
