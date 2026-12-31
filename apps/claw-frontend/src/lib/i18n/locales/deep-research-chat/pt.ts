import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatPt: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'Pesquisa aprofundada',
    tooltip: 'Um relatório longo e com citações, de muitas fontes. Roda em segundo plano.',
  },
  blocked: {
    planOff: 'Não está no seu plano',
    noCreditOrLimit: 'Você não tem crédito nem limite mensal',
    emailNotVerified: 'Confirme primeiro o seu e-mail',
    accountTooNew: 'Disponível quando a conta tiver um dia',
    planUnreadable: 'Indisponível no momento',
  },
  gate: {
    paidTitle: 'Este trabalho custa {price} do seu crédito',
    paidBody:
      'Você usou os trabalhos de pesquisa aprofundada do mês. Este trabalho custa {price} do seu crédito, e só se for iniciado.',
    warnTitle: 'Antes de começar',
    warnBody: 'Este trabalho usa um dos seus trabalhos de pesquisa aprofundada mensais.',
    noCreditTitle: 'Você não tem crédito nem limite mensal',
    noCreditBody:
      'Você usou os trabalhos de pesquisa aprofundada do mês e não tem crédito. Adicione crédito para fazer outro.',
    blockedTitle: 'A pesquisa aprofundada não está disponível',
    weakModel:
      'Este modelo pode ser pequeno para um relatório longo (janela de contexto pequena, limite de saída baixo ou lentidão). Um modelo mais forte escreve um relatório mais completo.',
    allowanceShort:
      'Sua cota de IA restante pode não cobrir o relatório inteiro. Escolha um relatório menor ou outro modelo, ou tente mais tarde.',
    weakModelName: 'Pode escrever um relatório curto: {model}',
    smallerReport: 'Escrever um relatório menor',
    slowStreaming:
      'Este modelo transmite devagar, então um relatório longo levará muito tempo para ser escrito.',
    reportWords: 'O relatório terá cerca de {words} palavras.',
    smallerReportWords: 'Escrever um relatório menor (cerca de {words} palavras)',
    useModel: 'Escrever com {model}',
    topUp: 'Adicionar crédito',
    payAndStart: 'Pagar {price} e começar',
    startAnyway: 'Começar mesmo assim',
    smallOutput: 'Este modelo tem um limite de saída pequeno, então o relatório pode ficar curto.',
    unknownLimits: 'Os limites deste modelo são desconhecidos, então o relatório pode ficar curto.',
  },
  suggestion: {
    title: 'Fazer uma pesquisa aprofundada sobre isto?',
    usesOne: 'Usa um dos seus trabalhos de pesquisa aprofundada mensais.',
    run: 'Fazer pesquisa aprofundada',
  },
  card: {
    title: 'Pesquisa aprofundada',
    queuePosition: 'Na fila: posição {position}',
    counters: '{searches} buscas, {pages} páginas lidas, {sources} fontes',
    canLeave: 'Você pode sair desta página. Avisaremos quando terminar.',
    openPage: 'Abrir pesquisa aprofundada',
    cancelled: 'Este trabalho foi cancelado.',
    failed: 'Não foi possível concluir este trabalho.',
    loadFailed: 'Não foi possível carregar o andamento.',
    missing: 'Este trabalho não está mais disponível.',
    stopWriting: 'Parar de escrever',
    stopHint: 'As seções prontas são mantidas e o relatório é marcado como parcial.',
    stopFailed: 'Não foi possível parar o relatório.',
    sections: '{done} de {total} seções escritas',
  },
  stage: {
    planning: 'Planejando as perguntas',
    searching: 'Buscando',
    reading: 'Lendo páginas',
    notes: 'Fazendo anotações',
    gaps: 'Preenchendo lacunas',
    writing: 'Escrevendo o relatório',
    done: 'Concluído',
  },
  cancel: {
    button: 'Cancelar',
    title: 'Cancelar este trabalho?',
    body: 'O trabalho para agora. Se já tiver feito pesquisas, cancelar não anula a cobrança: um trabalho pago é cobrado e um incluído é contado. Não compensamos um trabalho que você decide interromper. Se ainda não pesquisou, nada é consumido.',
    confirm: 'Cancelar trabalho',
    keep: 'Continuar',
    failed: 'Não foi possível cancelar o trabalho.',
  },
  report: {
    title: 'Relatório de pesquisa aprofundada',
    partial: 'Este relatório é mais curto que o planejado. Ele mantém as fontes encontradas.',
    coverage:
      'Foram feitas {searches} buscas, vistos {links} links e lidas {pages} páginas ({notOpened} não puderam ser abertas). Idiomas: {languages}.',
    coverageReplaced:
      '{replaced} das páginas lidas foram lidas de outra forma: um feed, uma API aberta, um serviço de leitura ou uma cópia de arquivo.',
    notOpened: 'Não foi possível abrir',
    sourcesOnly:
      'Nenhum modelo conseguiu escrever o relatório. As fontes reunidas estão abaixo. Este trabalho não foi contado e nada foi cobrado.',
    noLanguages: 'não registrados',
    summarize: 'Resumir',
    sources: 'Fontes ({count})',
    showAll: 'Mostrar as {count}',
    summaryFailed: 'Não foi possível escrever o resumo.',
  },
  ownership: {
    state: 'Estatal',
    mainstream: 'Mídia tradicional',
    independent: 'Independente',
    unknown: 'Sem rótulo',
  },
  route: {
    live: 'Lida ao vivo',
    feed: 'De um feed',
    api: 'De uma API aberta',
    vendor: 'Por um serviço de leitura',
    archive: 'De uma cópia de arquivo',
    snippet: 'Apenas trecho',
  },
  errors: {
    disclosureConsent:
      'Esta pergunta contém dados sensíveis. Envie novamente e confirme que podem ser enviados.',
    disclosureCredential:
      'Esta pergunta contém uma palavra-passe ou chave. Remova-a e envie novamente.',
    consentRequired:
      'O preço ou a sua contagem mensal mudou. Escolha pesquisa aprofundada e envie de novo.',
    refused: 'A pesquisa aprofundada não conseguiu iniciar este trabalho.',
    unavailable:
      'Não conseguimos confirmar se o trabalho começou. Pressione de novo: a mesma solicitação nunca é cobrada duas vezes.',
    modelRequired: 'Escolha um modelo para escrever o relatório e envie de novo.',
    modelNotAllowed: 'Este modelo não está disponível para você na pesquisa aprofundada.',
    allowanceTooSmall:
      'Sua cota de IA restante é pequena demais para escrever um relatório. Escolha outro modelo ou tente mais tarde.',
    writerAllowanceExhausted:
      'Sua cota de IA para este modelo acabou, então não foi possível escrever o relatório. Escolha um modelo incluído, adicione crédito ou espere o seu limite ser redefinido. Nada foi gasto.',
    notAvailableHere:
      'A pesquisa aprofundada só pode ser iniciada a partir de uma mensagem de chat normal.',
    rerunNotSupported:
      'Uma mensagem de pesquisa aprofundada não pode ser regenerada nem editada. Envie uma nova mensagem.',
    reportNotFinished: 'O relatório ainda não terminou.',
    admissionUnavailable:
      'A pesquisa aprofundada não conseguiu verificar o seu plano. Nada foi cobrado. Tente de novo em instantes.',
    requestKeyTaken:
      'Esta solicitação já foi usada para outro trabalho. Envie-a de novo como uma nova mensagem.',
  },
  summarizePrompt: 'Resuma em poucas linhas o relatório de pesquisa aprofundada acima.',
};
