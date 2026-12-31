import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanPt: DeepResearchPlanTranslation = {
  line: {
    credit: 'Pesquisa aprofundada: pague pelo uso com seu crédito',
    creditKept:
      'Pesquisa aprofundada: pague pelo uso com seu crédito. Dias em que os relatórios são mantidos: {days}',
    creditKeptForever:
      'Pesquisa aprofundada: pague pelo uso com seu crédito. Sem expiração automática',
    limited: 'Trabalhos de pesquisa aprofundada por mês: {count}',
    limitedWithPrice: 'Trabalhos de pesquisa aprofundada por mês: {count}, depois {price} cada',
    unlimited: 'Pesquisa aprofundada ilimitada',
  },
  admin: {
    startAllowed: 'Pode iniciar pesquisa aprofundada (paga com crédito)',
    startAllowedHelp:
      'Vale quando a pesquisa aprofundada é paga com crédito. Planos gratuitos e de teste nunca podem iniciar uma.',
    retentionDays: 'Dias em que um relatório é mantido',
    retentionHelp:
      'Vazio usa o padrão deste plano; 0 significa sem expiração automática. Uma mudança vale só para trabalhos posteriores.',
    retentionForever: 'Sem expiração automática.',
    retentionInvalid: 'Digite um número inteiro de 0 a 3650 ou deixe vazio.',
    jobsPerMonth: 'Trabalhos de pesquisa aprofundada por mês',
    maxCostPerJob: 'Orçamento de pesquisa por trabalho (USD)',
    maxCostHelp:
      'O máximo que um trabalho incluído pode gastar, em dólares. O trabalho para aí e ainda escreve o relatório. Vazio usa o padrão da plataforma.',
    maxCostInvalid: 'Informe um valor de 0,10 a 50 dólares ou deixe em branco.',
    jobSize: 'Tamanho de um trabalho de pesquisa aprofundada',
    sizeStandard: 'Padrão',
    sizeLarge: 'Grande',
    help: 'Vazio significa sem limite; 0 significa nenhum. Os trabalhos grandes leem e estudam mais páginas.',
    jobsInvalid: 'Digite um número inteiro de 0 a 100000, ou deixe vazio para não ter limite.',
    priceLabel: 'Preço de um trabalho acima da cota mensal (USD)',
    pricePlaceholder: 'Igual ao preço global',
    priceHelp:
      'Deixe vazio para usar o preço global das Configurações. Um preço aqui vale só para este plano, e o usuário o vê antes de concordar.',
    priceInvalid: 'Digite um preço de 0,10 a 50, ou deixe vazio para o preço global.',
    sizeMeans:
      'Hoje este tamanho permite até {searches} buscas, {pages} páginas e {minutes} minutos por trabalho.',
    sizeMeansUnknown:
      'O que cada tamanho permite é definido em Configurações, Pesquisa (limites de tamanho do trabalho).',
  },
};
