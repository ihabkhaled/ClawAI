import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanDe: DeepResearchPlanTranslation = {
  line: {
    credit: 'Tiefenrecherche: nach Verbrauch aus deinem Guthaben',
    creditKept:
      'Tiefenrecherche: nach Verbrauch aus deinem Guthaben. Aufbewahrung der Berichte in Tagen: {days}',
    creditKeptForever:
      'Tiefenrecherche: nach Verbrauch aus deinem Guthaben. Kein automatischer Ablauf',
    limited: 'Tiefenrecherche-Aufträge pro Monat: {count}',
    limitedWithPrice: 'Tiefenrecherche-Aufträge pro Monat: {count}, danach je {price}',
    unlimited: 'Unbegrenzte Tiefenrecherche',
  },
  admin: {
    startAllowed: 'Darf Tiefenrecherche starten (aus Guthaben bezahlt)',
    startAllowedHelp:
      'Gilt, sobald Tiefenrecherche aus Guthaben bezahlt wird. Kostenlose und Testtarife können nie eine starten.',
    retentionDays: 'Aufbewahrung eines Berichts in Tagen',
    retentionHelp:
      'Leer verwendet den Standard dieses Tarifs; 0 bedeutet kein automatischer Ablauf. Eine Änderung gilt nur für spätere Aufträge.',
    retentionForever: 'Kein automatischer Ablauf.',
    retentionInvalid: 'Gib eine ganze Zahl von 0 bis 3650 ein oder lass das Feld leer.',
    jobsPerMonth: 'Tiefenrecherche-Aufträge pro Monat',
    maxCostPerJob: 'Recherchebudget pro Auftrag (USD)',
    maxCostHelp:
      'Der Höchstbetrag, den ein enthaltener Auftrag ausgeben darf, in US-Dollar. Der Auftrag stoppt dort und schreibt trotzdem seinen Bericht. Leer verwendet den Standard der Plattform.',
    maxCostInvalid: 'Gib einen Betrag von 0,10 bis 50 Dollar ein oder lass das Feld leer.',
    jobSize: 'Größe eines Tiefenrecherche-Auftrags',
    sizeStandard: 'Standard',
    sizeLarge: 'Groß',
    help: 'Leer bedeutet kein Limit, 0 bedeutet keine Aufträge. Große Aufträge lesen und prüfen mehr Seiten.',
    jobsInvalid: 'Gib eine ganze Zahl von 0 bis 100000 ein oder lass das Feld leer für kein Limit.',
    priceLabel: 'Preis eines Auftrags über dem Monatskontingent (USD)',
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
