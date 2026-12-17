import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanEs: DeepResearchPlanTranslation = {
  line: {
    limited: 'Trabajos de investigación profunda al mes: {count}',
    limitedWithPrice: 'Trabajos de investigación profunda al mes: {count}, luego {price} cada uno',
    unlimited: 'Investigación profunda ilimitada',
  },
  admin: {
    jobsPerMonth: 'Trabajos de investigación profunda al mes',
    jobSize: 'Tamaño de un trabajo de investigación profunda',
    sizeStandard: 'Estándar',
    sizeLarge: 'Grande',
    help: 'Vacío significa sin límite; 0 significa ninguno. Los trabajos grandes leen y estudian más páginas.',
    jobsInvalid: 'Introduce un número entero de 0 a 100000, o déjalo vacío para no poner límite.',
  },
};
