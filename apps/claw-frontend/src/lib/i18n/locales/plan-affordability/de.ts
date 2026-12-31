import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityDe: PlanAffordabilityTranslation = {
  title: 'Modelle, die sich jeder Tarif leisten kann',
  description:
    'Ein Tarif zeigt ein Modell nur, wenn sein monatliches Modellguthaben genügend Tokens davon kauft. Der teuerste Tarif zeigt alle Modelle. Ihre Ausnahmen haben Vorrang. Gekauftes, noch nicht verbrauchtes Guthaben zählt für den jeweiligen Nutzer mit.',
  link: 'Bezahlbare Modelle',
  ruleOff:
    'Die Regel ist aus: noch verliert kein Tarif ein Modell. Schalten Sie sie in den Einstellungen ein.',
  ruleOn: 'Die Regel ist an. Diese Modelle sind jetzt ausgeblendet.',
  tokensLabel: 'Tokens, die das Guthaben kaufen muss',
  inputShareLabel: 'Eingabeanteil am Mischpreis (%)',
  periodLabel: 'Zeitraum (Tage)',
  invalidTokens: 'Geben Sie eine ganze Zahl von 1 bis 1.000.000.000 ein.',
  invalidInputShare: 'Geben Sie einen Anteil von 0 bis 100 ein.',
  invalidPeriod: 'Geben Sie eine ganze Zahl von 1 bis 366 Tagen ein.',
  preview: 'Vorschau',
  settingsLink: 'Einstellungen öffnen',
  pricesUnavailable:
    'Die Preisliste konnte nicht gelesen werden, daher lassen sich ausgeblendete Modelle nicht auflisten. Solange die Regel an ist und die Preise fehlen, erhalten Tarife mit Geldlimit kein Modell.',
  topPlan: 'Teuerster Tarif: zeigt alle Modelle.',
  budget: 'Modellguthaben pro Monat: {amount}',
  noLimit: 'Keine Geldgrenze: zeigt alle Modelle.',
  hiddenTitle: 'Ausgeblendete Modelle ({count})',
  noneHidden: 'Kein Modell ist ausgeblendet.',
  buys: 'kauft {tokens} von {needed} Tokens',
  hiddenByAdmin: 'von Ihnen ausgeblendet',
  alwaysShow: 'Immer anzeigen',
  alwaysHide: 'Modell immer ausblenden',
  overridesTitle: 'Ihre Ausnahmen',
  remove: 'Entfernen',
  automatic: 'Automatisch',
  show: 'Immer anzeigen',
  hide: 'Immer ausblenden',
  saved: 'Gespeichert',
  error: 'Etwas ist schiefgelaufen',
  loading: 'Wird geladen…',
};
