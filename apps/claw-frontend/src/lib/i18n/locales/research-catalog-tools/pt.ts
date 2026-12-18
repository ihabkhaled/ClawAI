import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

export const researchCatalogToolsPt: ResearchCatalogToolsTranslation = {
  importer: {
    title: 'Importar resultados do sondeio',
    hint: 'Cole os resultados da ferramenta de sondeio ou escolha um arquivo: um objeto JSON por linha, ou um documento com uma lista "sites". Até 500 sites. O conteúdo passa por uma varredura de segurança antes de qualquer leitura ou armazenamento, e a importação fica registrada no log de auditoria.',
    pasteLabel: 'Resultados',
    pastePlaceholder: '{"domain":"example.com","verdict":"READ_FEED"}',
    fileLabel: 'Ou escolha um arquivo',
    preview: 'Pré-visualizar',
    importNow: 'Importar',
    clear: 'Limpar',
    working: 'Verificando…',
    summary: '{count} sites verificados: {known} estão no catálogo e {unknown} não.',
    errorsFound: '{count} linhas têm um problema. Corrija-as e visualize de novo.',
    lineProblem: 'Linha {line}: {problem}',
    nothingToRead: 'Ainda não há nada para ler.',
    done: '{updated} sites atualizados. {unknown} não estavam no catálogo e foram deixados de fora.',
    unknownList: 'Fora do catálogo: {domains}',
    problems: {
      INVALID_JSON: 'Esta linha não é um JSON válido.',
      NOT_AN_OBJECT: 'Esta linha não é um objeto de site.',
      DOMAIN_MISSING: 'O domínio está ausente ou não é um nome de domínio.',
      VERDICT_INVALID: 'O veredito está ausente ou o catálogo não o conhece.',
      DUPLICATE_DOMAIN: 'Este domínio já aparece em uma linha anterior.',
      TOO_MANY_LINES: 'Mais de 500 sites. Envie o restante em uma segunda importação.',
    },
    failures: {
      REFUSED: 'A varredura de segurança recusou este conteúdo. Nada foi armazenado.',
      SCANNER_DOWN:
        'A varredura de segurança não conseguiu responder, então nada foi armazenado. Tente de novo mais tarde.',
      TOO_LARGE: 'É grande demais. Divida em importações menores.',
      FAILED: 'A importação falhou. Nada foi armazenado.',
    },
  },
  probeRun: {
    title: 'Sondar todo o catálogo',
    description:
      'O worker visita os sites sondados há mais tempo, poucos de cada vez e com educação, e registra o que consegue ler. Os limites e a opção noturna estão nas configurações, grupo "Source catalogue".',
    countryLabel: 'Somente este país (opcional)',
    start: 'Iniciar um sondeio',
    starting: 'Iniciando…',
    cancel: 'Cancelar o sondeio',
    progress: '{done} de {total} sites visitados: {readable} legíveis, {failed} não legíveis.',
    noRuns: 'Nenhum sondeio foi executado ainda.',
    startFailed:
      'Não foi possível iniciar o sondeio. Pode já haver um em andamento ou nenhum site corresponder.',
    nightly: 'Iniciado pelo sondeio noturno',
    stopping: 'Vai parar após o lote atual…',
    statuses: {
      QUEUED: 'Aguardando o worker',
      RUNNING: 'Em andamento',
      COMPLETED: 'Concluído',
      CANCELLED: 'Cancelado',
      FAILED: 'Falhou',
    },
  },
  block: {
    title: 'Bloqueado para qualquer leitura',
    description:
      'Um domínio adicionado aqui, com todos os seus subdomínios, é recusado de imediato por todos os leitores. Use para pedidos de remoção. As linhas dele no catálogo são desativadas e as páginas salvas são apagadas.',
    domainLabel: 'Domínio',
    reasonLabel: 'Motivo',
    referenceLabel: 'Referência do pedido (opcional)',
    add: 'Bloquear este domínio',
    remove: 'Remover o bloqueio',
    empty: 'Nenhum domínio está bloqueado.',
    loadFailed: 'Não foi possível carregar a lista de bloqueio.',
    exists: 'Este domínio já está bloqueado.',
    failed: 'A alteração não foi salva.',
    columns: {
      domain: 'Domínio',
      reason: 'Motivo',
      reference: 'Referência',
      added: 'Adicionado',
      actions: 'Ações',
    },
  },
};
