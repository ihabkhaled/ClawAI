import type { DeepResearchLocaleTranslation } from '@/types/deep-research-i18n.types';

export const deepResearchPt: DeepResearchLocaleTranslation = {
  title: 'Pesquisa aprofundada',
  description:
    'Um trabalho longo de pesquisa em segundo plano: muitas buscas, muitas páginas e um único conjunto de fontes.',
  composerLink: 'Pesquisa aprofundada (em segundo plano)',
  form: {
    title: 'Iniciar um trabalho',
    topic: 'O que deve ser pesquisado?',
    topicPlaceholder: 'Por exemplo: como o lítio é recuperado de baterias de carro usadas',
    questions: 'Subperguntas (opcional)',
    questionsHint: 'Uma por linha, até 20.',
    maxQueries: 'Buscas (até {max})',
    start: 'Iniciar pesquisa',
    starting: 'Iniciando…',
  },
  cost: {
    who: 'O ClawAI paga os provedores de busca e nenhum dinheiro é cobrado de você. As buscas e leituras de páginas do trabalho contam na cota de busca na web e leitura de páginas do seu plano, como a pesquisa no chat. Uma busca pode contar mais de uma vez.',
    limits:
      'Este trabalho pode fazer até {queries} buscas, abrir até {pages} páginas e durar até {minutes} minutos.',
    spendStop:
      'Também pode parar antes, no limite de gasto de uma tarefa, sem usar todas as pesquisas.',
    usedThisMonth: 'Trabalhos neste mês: {used} de {monthly}.',
  },
  jobs: {
    title: 'Seus trabalhos',
    emptyTitle: 'Nenhum trabalho ainda',
    emptyDescription:
      'Os trabalhos que você iniciar aparecem aqui. Os resultados ficam guardados por 30 dias.',
  },
  status: {
    queued: 'Aguardando',
    running: 'Em andamento',
    completed: 'Concluído',
    cancelled: 'Cancelado',
    failed: 'Falhou',
  },
  stop: {
    queryCap: 'Parou no limite de buscas.',
    timeCap: 'Parou no limite de tempo.',
    costCap: 'Parou no limite de gasto.',
    pageCap: 'Parou no limite de páginas.',
    saturated: 'Parou porque as novas buscas não encontravam nada novo.',
    noNewQueries: 'Parou porque não havia mais buscas novas.',
    providersUnavailable: 'Parou porque os provedores de busca deixaram de responder.',
    noSearchProvider: 'Nenhum provedor de busca está disponível para a pesquisa em segundo plano.',
    allowanceUsed: 'Parou porque sua cota de buscas ou leitura de páginas acabou.',
    cancelledByUser: 'Você cancelou.',
    featureOff: 'A pesquisa em segundo plano foi desativada.',
    planChanged: 'Seu plano não permite mais a pesquisa em segundo plano.',
    tooManyRestarts: 'Foi interrompido vezes demais.',
    internalError: 'Parou por um erro interno.',
  },
  refusal: {
    switchedOff: 'A pesquisa em segundo plano está desativada.',
    notOnPlan: 'Seu plano não inclui pesquisa em segundo plano.',
    planUnreadable: 'Não foi possível verificar seu plano. Tente em instantes.',
    alreadyRunning: 'Você já tem um trabalho em andamento. Aguarde ou cancele.',
    queueFull: 'Há trabalhos demais na fila agora. Tente mais tarde.',
    dailyLimit: 'A plataforma atingiu o limite de trabalhos de hoje. Tente amanhã.',
    tooManyStarts: 'Você iniciou trabalhos demais hoje. Tente amanhã.',
    platformBudget: 'O orçamento mensal da plataforma para pesquisa em segundo plano acabou.',
    userBudget: 'Seu orçamento de pesquisa deste mês acabou.',
  },
  progress: {
    label: 'Buscas feitas',
    searches: 'Buscas: {used} de {max}',
    pages: 'Páginas lidas: {read} (limite {max})',
    sources: 'Fontes encontradas: {count}',
    failed: 'Buscas com falha: {count}',
    waiting: 'Aguardando os provedores de busca até {time}.',
  },
  actions: {
    view: 'Ver resultado',
    cancel: 'Cancelar trabalho',
    cancelling: 'Cancelando…',
    useInChat: 'Usar em um novo chat',
    openingChat: 'Abrindo chat…',
  },
  result: {
    title: 'Fontes',
    chatHint:
      'Um novo chat lembra estas fontes por 24 horas. Ative a pesquisa na web nele: cada resposta com pesquisa pode usar até 3 que combinem com sua pergunta e reaproveita as páginas já lidas.',
  },
  report: {
    title: 'Relatório',
    note: 'Escrito por IA a partir das fontes abaixo. Confira nelas tudo o que for importante.',
    writing: 'Escrevendo o relatório…',
    unavailable: 'Não foi possível escrever o relatório. As fontes estão abaixo.',
    sources: 'Fontes usadas no relatório',
  },
  errors: {
    start: 'Não foi possível iniciar o trabalho. Tente de novo.',
    cancel: 'Não foi possível cancelar o trabalho. Tente de novo.',
    attach: 'Não foi possível abrir um chat com estas fontes. Tente de novo.',
    load: 'Não foi possível carregar a pesquisa em segundo plano.',
  },
  admin: {
    title: 'Pesquisa em segundo plano',
    description:
      'Limites dos trabalhos de pesquisa aprofundada: quantos rodam ao mesmo tempo, o tamanho de cada um e o orçamento mensal. O número de trabalhos por mês e o preço por plano ficam em Admin, Planos.',
    usage:
      'Em andamento: {active}. Aguardando: {queued}. Iniciados hoje: {today}. Custo estimado neste mês: {cost}.',
    concurrent: 'Trabalhos simultâneos (plataforma)',
    queued: 'Máximo de trabalhos na fila',
    perUser: 'Trabalhos ativos por usuário',
    daily: 'Trabalhos por dia (plataforma)',
    maxQueries: 'Buscas por trabalho',
    maxPages: 'Páginas por trabalho',
    maxMinutes: 'Minutos por trabalho',
    interval: 'Milissegundos entre buscas',
    budget: 'Orçamento mensal em USD (plataforma)',
    budgetHint:
      'Os orçamentos usam seus preços estimados abaixo. Vazio significa sem teto. As buscas vão só para provedores de expansão; o SerpAPI nunca é usado.',
    plans: 'Planos',
    plansHint:
      'Limites de tamanho opcionais para um plano. Um plano sem linha usa os limites da plataforma acima.',
    addPlan: 'Adicionar plano',
    removePlan: 'Remover {plan}',
    maxCost: 'Gasto por trabalho em USD (opcional)',
    saved: 'Salvo.',
    saveFailed: 'Não foi possível salvar a alteração. Tente de novo.',
    invalid: 'Confira os números.',
    loadFailed: 'Não foi possível carregar as configurações da pesquisa em segundo plano.',
  },
};
