import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanEs: DeepResearchPlanTranslation = {
  line: {
    limited: 'Investigaciones profundas al mes: {count}',
    limitedWithPrice: 'Investigaciones profundas al mes: {count}, luego {price} cada una',
    unlimited: 'Investigación profunda ilimitada',
  },
  admin: {
    jobsPerMonth: 'Investigaciones profundas al mes',
    jobSize: 'Tamaño de una investigación profunda',
    sizeStandard: 'Estándar',
    sizeLarge: 'Grande',
    help: 'Vacío significa sin límite; 0 significa ninguna. Las grandes leen y estudian más páginas.',
    jobsInvalid: 'Introduce un número entero de 0 a 100000, o déjalo vacío para no poner límite.',
  },
};
