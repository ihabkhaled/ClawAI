import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernancePt: ResearchGovernanceLocaleTranslation = {
  title: 'Orçamentos de pesquisa',
  description:
    'Até onde a pesquisa pode ir, quanto cada plano pode gastar, quanto custou e como estão os provedores de busca.',
  loadFailed: 'Não foi possível carregar as configurações de pesquisa.',
  saved: 'Salvo.',
  saving: 'Salvando…',
  saveSettings: 'Salvar profundidade e preços',
  levelName: 'Nível {level}',
  errors: {
    invalid:
      'Confira os números. Um nível mais profundo não pode ter menos consultas ou páginas que o anterior.',
    saveFailed: 'Não foi possível salvar a alteração. Tente novamente.',
  },
  depth: {
    title: 'Níveis de profundidade',
    description:
      'O que uma execução de pesquisa pode fazer em cada nível. Os níveis 4 e 5 são os profundos: cada uma conta nas execuções profundas mensais do plano.',
    level5: 'Permitir o nível 5',
    level5Hint:
      'Desligado por padrão. Enquanto estiver desligado, o nível 5 roda como nível 4 para todos, inclusive administradores.',
    speech: 'Transcrever áudio e vídeo vinculados',
    speechHint:
      'Quando um usuário envia o link de um arquivo de áudio ou vídeo, a pesquisa pode lê-lo com conversão de fala em texto. O custo é seu; o usuário não é cobrado. Limites: 10 minutos e 20 MB por arquivo, US$ 0,15 por arquivo e US$ 1 por dia para todos juntos, além dos minutos do plano acima.',
    platformContent: 'Ler páginas públicas de plataformas conhecidas',
    platformContentHint:
      'Quando um usuário vincula uma página pública de uma plataforma compatível, ou a pesquisa encontra uma, ela é lida pelo adaptador próprio da plataforma. Desativado: essas páginas são lidas como qualquer outra.',
    fallback: 'Nível máximo de um plano sem limites próprios',
    queries: 'Consultas',
    pages: 'Páginas',
    reset: 'Restaurar os níveis padrão',
  },
  prices: {
    title: 'Preços estimados',
    description:
      'Sua estimativa do custo de uma chamada, em dólares americanos. Os custos e os orçamentos usam esses valores; não são faturas dos provedores. Vazio significa grátis.',
    search: 'Chamada de busca {provider} (USD)',
    platform: 'Chamada à API de uma plataforma (USD)',
    fetch: 'Obtenção de uma página (USD)',
    extract: 'Extração de uma página (USD)',
    claimCheckDailyCap:
      'Modelo de comparação de fontes: limite diário da plataforma (USD, 0 = desligado)',
  },
  plans: {
    title: 'Limites por plano',
    description:
      'Nível máximo, execuções profundas por usuário por mês e um orçamento mensal opcional por usuário. Quando o orçamento acaba, o usuário só faz buscas rápidas até o mês seguinte. Uma mensagem com pesquisa pode usar uma execução por rodada.',
    maxDepth: 'Nível máximo',
    deepRuns: 'Execuções profundas por mês',
    mediaMinutes: 'Minutos de mídia vinculada por mês',
    budget: 'Orçamento mensal (USD, vazio = sem teto)',
    remove: 'Remover os limites de {plan}',
    add: 'Adicionar um plano',
    empty: 'Nenhum plano tem limites próprios ainda.',
    needsPlanAccess: 'Adicionar um plano exige permissão para gerenciar planos.',
  },
  costs: {
    title: 'Custo da pesquisa',
    description:
      'Chamadas que deram resultado e seu custo estimado. Meses e dias são contados em UTC.',
    byUser: 'Por usuário',
    byThread: 'Por Thread',
    window: 'Período',
    lastDays: 'Dias: {days}',
    loadFailed: 'Não foi possível carregar o custo da pesquisa.',
    empty: 'Não houve pesquisa neste período.',
    noPrices:
      'Nenhum preço foi definido, então toda estimativa é zero. As contagens de chamadas continuam exatas.',
    totals:
      'Execuções: {runs} · Profundas: {deepRuns} · Chamadas de busca: {searches} · Páginas lidas: {pages} · Custo estimado: {estimate}',
    owner: 'Usuário {user}',
    jobRef: 'Tarefa em segundo plano {ref}',
    col: {
      user: 'Usuário',
      thread: 'Thread ou tarefa',
      runs: 'Execuções',
      deepRuns: 'Profundas',
      searches: 'Buscas',
      pages: 'Páginas',
      estimate: 'Custo estimado',
    },
  },
  health: {
    title: 'Saúde dos provedores de busca',
    description:
      'Contagens desde a última inicialização do serviço de pesquisa. O histórico está no painel de pesquisa do Grafana.',
    refresh: 'Atualizar',
    loadFailed: 'Não foi possível carregar a saúde dos provedores.',
    empty: 'Nenhum provedor de busca configurado.',
    breakerOpen: 'Pausado após falhas',
    on: 'Ligado',
    off: 'Desligado',
    noCalls: 'Sem chamadas ainda',
    col: {
      name: 'Provedor',
      state: 'Estado',
      ok: 'Com sucesso',
      failed: 'Com falha',
      timeout: 'Tempo esgotado',
      skipped: 'Ignoradas',
      failureRate: 'Taxa de falha',
    },
  },
};
