import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanDe: DeepResearchPlanTranslation = {
  line: {
    limited: 'Tiefenrecherche-Aufträge pro Monat: {count}',
    limitedWithPrice: 'Tiefenrecherche-Aufträge pro Monat: {count}, danach je {price}',
    unlimited: 'Unbegrenzte Tiefenrecherche',
  },
  admin: {
    jobsPerMonth: 'Tiefenrecherche-Aufträge pro Monat',
    jobSize: 'Größe eines Tiefenrecherche-Auftrags',
    sizeStandard: 'Standard',
    sizeLarge: 'Groß',
    help: 'Leer bedeutet kein Limit, 0 bedeutet keine. Große Aufträge lesen und prüfen mehr Seiten.',
    jobsInvalid: 'Gib eine ganze Zahl von 0 bis 100000 ein oder lass das Feld leer für kein Limit.',
  },
};
