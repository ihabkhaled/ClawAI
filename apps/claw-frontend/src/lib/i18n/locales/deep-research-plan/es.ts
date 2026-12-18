import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanEs: DeepResearchPlanTranslation = {
  line: {
    limited: 'Trabajos de investigación profunda al mes: {count}',
    limitedWithPrice: 'Trabajos de investigación profunda al mes: {count}, luego {price} cada uno',
    perJobCap: 'Hasta {amount} de investigación por trabajo',
    unlimited: 'Investigación profunda ilimitada',
  },
  admin: {
    jobsPerMonth: 'Trabajos de investigación profunda al mes',
    maxCostPerJob: 'Presupuesto de investigación por trabajo (USD)',
    maxCostHelp:
      'Lo máximo que puede gastar un trabajo incluido, en dólares. El trabajo se detiene ahí y aun así escribe su informe. Vacío usa el valor predeterminado de la plataforma.',
    maxCostInvalid: 'Introduzca un importe de 0,10 a 50 dólares o déjelo vacío.',
    jobSize: 'Tamaño de un trabajo de investigación profunda',
    sizeStandard: 'Estándar',
    sizeLarge: 'Grande',
    help: 'Vacío significa sin límite; 0 significa ninguno. Los trabajos grandes leen y estudian más páginas.',
    jobsInvalid: 'Introduce un número entero de 0 a 100000, o déjalo vacío para no poner límite.',
    priceLabel: 'Precio de un trabajo por encima del cupo mensual (USD)',
    pricePlaceholder: 'Igual que el precio global',
    priceHelp:
      'Déjalo vacío para usar el precio global de Ajustes. Un precio aquí solo vale para este plan, y los usuarios lo ven antes de aceptar.',
    priceInvalid: 'Escribe un precio de 0,10 a 50, o déjalo vacío para el precio global.',
    sizeMeans:
      'Hoy este tamaño permite hasta {searches} búsquedas, {pages} páginas y {minutes} minutos por trabajo.',
    sizeMeansUnknown:
      'Lo que permite cada tamaño se fija en Ajustes, Investigación (límites del tamaño del trabajo).',
  },
};
