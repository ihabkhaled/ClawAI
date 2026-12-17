import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanPt: DeepResearchPlanTranslation = {
  line: {
    limited: 'Pesquisas profundas por mês: {count}',
    limitedWithPrice: 'Pesquisas profundas por mês: {count}, depois {price} cada',
    unlimited: 'Pesquisa profunda ilimitada',
  },
  admin: {
    jobsPerMonth: 'Pesquisas profundas por mês',
    jobSize: 'Tamanho de uma pesquisa profunda',
    sizeStandard: 'Padrão',
    sizeLarge: 'Grande',
    help: 'Vazio significa sem limite; 0 significa nenhuma. As grandes leem e estudam mais páginas.',
    jobsInvalid: 'Digite um número inteiro de 0 a 100000, ou deixe vazio para não ter limite.',
  },
};
