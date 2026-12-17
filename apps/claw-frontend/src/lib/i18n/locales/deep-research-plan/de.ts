import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanDe: DeepResearchPlanTranslation = {
  line: {
    limited: 'Deep-Research-Aufträge pro Monat: {count}',
    limitedWithPrice: 'Deep-Research-Aufträge pro Monat: {count}, danach je {price}',
    unlimited: 'Unbegrenzt Deep Research',
  },
  admin: {
    jobsPerMonth: 'Deep-Research-Aufträge pro Monat',
    jobSize: 'Größe eines Deep-Research-Auftrags',
    sizeStandard: 'Standard',
    sizeLarge: 'Groß',
    help: 'Leer bedeutet kein Limit, 0 bedeutet keine. Große Aufträge lesen und prüfen mehr Seiten.',
    jobsInvalid: 'Gib eine ganze Zahl von 0 bis 100000 ein oder lass das Feld leer für kein Limit.',
  },
};
