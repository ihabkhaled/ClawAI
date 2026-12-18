import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanDe: DeepResearchPlanTranslation = {
  line: {
    limited: 'Tiefenrecherche-Aufträge pro Monat: {count}',
    limitedWithPrice: 'Tiefenrecherche-Aufträge pro Monat: {count}, danach je {price}',
    perJobCap: 'Bis zu {amount} Recherche pro Auftrag',
    unlimited: 'Unbegrenzte Tiefenrecherche',
  },
  admin: {
    jobsPerMonth: 'Tiefenrecherche-Aufträge pro Monat',
    maxCostPerJob: 'Recherchebudget pro Auftrag (USD)',
    maxCostHelp:
      'Das Meiste, was ein enthaltener Auftrag ausgeben darf, in US-Dollar. Der Auftrag stoppt dort und schreibt trotzdem seinen Bericht. Leer verwendet den Standard der Plattform.',
    maxCostInvalid:
      'Geben Sie einen Betrag von 0,10 bis 50 Dollar ein oder lassen Sie das Feld leer.',
    jobSize: 'Größe eines Tiefenrecherche-Auftrags',
    sizeStandard: 'Standard',
    sizeLarge: 'Groß',
    help: 'Leer bedeutet kein Limit, 0 bedeutet keine. Große Aufträge lesen und prüfen mehr Seiten.',
    jobsInvalid: 'Gib eine ganze Zahl von 0 bis 100000 ein oder lass das Feld leer für kein Limit.',
    priceLabel: 'Preis eines Auftrags über der Monatsmenge (USD)',
    pricePlaceholder: 'Wie der globale Preis',
    priceHelp:
      'Leer lassen, um den globalen Preis aus den Einstellungen zu verwenden. Ein Preis hier gilt nur für diesen Tarif, und Nutzer sehen ihn, bevor sie zustimmen.',
    priceInvalid:
      'Gib einen Preis von 0,10 bis 50 ein oder lass das Feld leer für den globalen Preis.',
    sizeMeans:
      'Diese Größe erlaubt heute bis zu {searches} Suchen, {pages} Seiten und {minutes} Minuten pro Auftrag.',
    sizeMeansUnknown:
      'Was jede Größe erlaubt, steht unter Einstellungen, Recherche (Grenzen der Auftragsgröße).',
  },
};
