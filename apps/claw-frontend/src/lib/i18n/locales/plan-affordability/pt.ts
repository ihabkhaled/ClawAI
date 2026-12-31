import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityPt: PlanAffordabilityTranslation = {
  title: 'Modelos que cada plano consegue pagar',
  description:
    'Um plano só mostra um modelo se o seu crédito mensal de modelos comprar tokens suficientes dele. O plano mais caro mostra todos os modelos. As suas exceções prevalecem. O crédito que um utilizador comprou e ainda não gastou também conta para ele.',
  link: 'Modelos acessíveis',
  ruleOff: 'A regra está desligada: nenhum plano perde modelos ainda. Ative-a nas Definições.',
  ruleOn: 'A regra está ligada. Estes modelos estão ocultos agora.',
  tokensLabel: 'Tokens que o crédito tem de comprar',
  inputShareLabel: 'Parte de entrada no preço combinado (%)',
  periodLabel: 'Período (dias)',
  preview: 'Pré-visualizar',
  settingsLink: 'Abrir definições',
  pricesUnavailable:
    'Não foi possível ler a lista de preços, por isso os modelos ocultos não podem ser listados. Enquanto a regra estiver ativa e faltarem os preços, os planos com limite de dinheiro não têm nenhum modelo.',
  topPlan: 'Plano mais caro: mostra todos os modelos.',
  budget: 'Crédito de modelos por mês: {amount}',
  noLimit: 'Sem limite de dinheiro: mostra todos os modelos.',
  hiddenTitle: 'Modelos ocultos ({count})',
  noneHidden: 'Nenhum modelo está oculto.',
  buys: 'compra {tokens} de {needed} tokens',
  hiddenByAdmin: 'ocultado por si',
  alwaysShow: 'Mostrar sempre',
  alwaysHide: 'Ocultar sempre um modelo',
  overridesTitle: 'As suas exceções',
  remove: 'Remover',
  automatic: 'Automático',
  show: 'Mostrar sempre',
  hide: 'Ocultar sempre',
  saved: 'Guardado',
  error: 'Algo correu mal',
  loading: 'A carregar…',
};
