import type { DeepResearchHubLocaleTranslation } from '@/types/deep-research-hub-i18n.types';

export const deepResearchHubPt: DeepResearchHubLocaleTranslation = {
  title: 'Configurações da pesquisa aprofundada',
  description:
    'O interruptor, os limites dos trabalhos e a lista de verificação de lançamento da pesquisa aprofundada, em um só lugar.',
  nav: 'Configurações da pesquisa aprofundada',
  sidebarOff: 'Desligado',
  state: {
    off: 'Desligado',
    admins: 'Somente administradores',
    everyone: 'Todos',
  },
  availability: {
    title: 'Quem pode usar a pesquisa aprofundada',
    current: 'Agora: {state}',
    off: 'Desligado',
    offHint:
      'Ninguém pode iniciar um trabalho. Os administradores ainda veem a entrada do menu, marcada como Desligado.',
    admins: 'Somente administradores',
    adminsHint:
      'Os administradores veem e usam tudo. Os demais não veem nada, como quando está desligado.',
    everyone: 'Todos',
    everyoneHint: 'Todo usuário cujo plano permita.',
    lowerHint:
      'Reduzir isto interrompe os trabalhos em andamento de outras pessoas na próxima etapa. Elas mantêm o que encontraram.',
  },
  readiness: {
    title: 'Pronto para lançar?',
    ready: 'Tudo o que é necessário está no lugar.',
    notReady: 'Ainda falta algo.',
    ok: 'Feito',
    todo: 'Falta',
    unknown: 'Verificando',
    keys: 'Chaves de fornecedores armazenadas: {stored} de {total} fornecedores',
    models: 'Modelos definidos: {set} de {total} (planejador, notas, redator do relatório)',
    worker: 'O worker de trabalhos está em execução',
    workerNever: 'O worker de trabalhos ainda não reportou',
    workerDown: 'O worker de trabalhos está sem dar sinal desde {time}',
    switch: 'Interruptor principal: {state}',
  },
  links: {
    title: 'Onde fica cada coisa',
    open: 'Abrir',
    price: 'Preço de um trabalho extra',
    priceValue: '{price} por trabalho além do plano',
    researchSettings: 'Configurações do registro de pesquisa',
    researchSettingsValue: '{count} configurações, {changed} diferentes do padrão',
    models: 'Modelos de planejador, notas e relatório',
    modelsValue: '{set} de {total} definidos (Smart router, Modelos do assistente)',
    keys: 'Chaves de API dos fornecedores',
    keysValue: 'Chaves armazenadas: {stored} de {total} fornecedores',
    catalogue: 'Catálogo de fontes',
    catalogueValue: 'As plataformas e fontes que a pesquisa pode ler',
    dashboard: 'Painel da pesquisa aprofundada',
    dashboardValue: 'Fila, cobertura, gastos e cada trabalho',
    plans: 'Números dos planos',
    plansValue: 'Trabalhos mensais e preços por plano (Admin, Planos)',
  },
  publicSwitch: {
    title: 'Mostrar a pesquisa aprofundada em planos e preços',
    hint: 'Quando ligado, as páginas de cobrança e preços mostram a linha de pesquisa aprofundada de cada plano. Mantenha desligado até o lançamento.',
    label: 'Mostrar em planos e preços',
    saved: 'Salvo.',
    saveFailed: 'Não foi possível salvar essa alteração.',
    readOnly: 'Você vê este interruptor, mas não pode alterá-lo.',
    loadFailed: 'Não foi possível ler esta configuração.',
  },
  movedCard: {
    title: 'As configurações da pesquisa aprofundada mudaram de lugar',
    body: 'O interruptor, os limites dos trabalhos e a lista de lançamento agora ficam em uma única página.',
    open: 'Abrir as configurações da pesquisa aprofundada',
  },
  offNotice: {
    title: 'A pesquisa aprofundada está desligada',
    body: 'Enquanto está desligado, só os administradores veem esta página. Ligue-a nas configurações da pesquisa aprofundada.',
    open: 'Abrir o interruptor',
  },
  previewNotice: {
    title: 'Somente administradores',
    body: 'Por enquanto, só os administradores podem ver e usar a pesquisa aprofundada. Os demais usuários não veem nada.',
    open: 'Abrir as configurações da pesquisa aprofundada',
  },
  settingsCard: {
    title: 'Pesquisa aprofundada',
    description: 'Pesquisa longa com um relatório escrito e suas fontes.',
    open: 'Abrir a pesquisa aprofundada',
  },
  scopes: {
    label: 'Área de configurações',
  },
};
