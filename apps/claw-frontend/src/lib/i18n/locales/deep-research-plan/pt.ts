import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanPt: DeepResearchPlanTranslation = {
  line: {
    limited: 'Trabalhos de pesquisa aprofundada por mês: {count}',
    limitedWithPrice: 'Trabalhos de pesquisa aprofundada por mês: {count}, depois {price} cada',
    unlimited: 'Pesquisa aprofundada ilimitada',
  },
  admin: {
    jobsPerMonth: 'Trabalhos de pesquisa aprofundada por mês',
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
