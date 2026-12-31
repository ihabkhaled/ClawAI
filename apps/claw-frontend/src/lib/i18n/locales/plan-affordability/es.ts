import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityEs: PlanAffordabilityTranslation = {
  title: 'Modelos que cada plan puede permitirse',
  description:
    'Un plan muestra un modelo solo si su crédito mensual de modelos compra suficientes tokens de él. El plan más caro muestra todos los modelos. Tus excepciones mandan. El crédito que un usuario compró y no ha gastado también cuenta para él.',
  link: 'Modelos asequibles',
  ruleOff: 'La regla está desactivada: ningún plan pierde un modelo todavía. Actívala en Ajustes.',
  ruleOn: 'La regla está activada. Estos modelos están ocultos ahora.',
  tokensLabel: 'Tokens que debe comprar el crédito',
  inputShareLabel: 'Parte de entrada del precio combinado (%)',
  periodLabel: 'Periodo (días)',
  preview: 'Vista previa',
  settingsLink: 'Abrir ajustes',
  pricesUnavailable:
    'No se pudo leer la lista de precios, así que no se pueden listar los modelos ocultos. Mientras la regla esté activa y falten los precios, los planes con límite de dinero no tienen ningún modelo.',
  topPlan: 'Plan más caro: muestra todos los modelos.',
  budget: 'Crédito de modelos al mes: {amount}',
  noLimit: 'Sin límite de dinero: muestra todos los modelos.',
  hiddenTitle: 'Modelos ocultos ({count})',
  noneHidden: 'No hay modelos ocultos.',
  buys: 'compra {tokens} de {needed} tokens',
  hiddenByAdmin: 'oculto por ti',
  alwaysShow: 'Mostrar siempre',
  alwaysHide: 'Ocultar siempre un modelo',
  overridesTitle: 'Tus excepciones',
  remove: 'Quitar',
  automatic: 'Automático',
  show: 'Mostrar siempre',
  hide: 'Ocultar siempre',
  saved: 'Guardado',
  error: 'Algo salió mal',
  loading: 'Cargando…',
};
