import type { DeepResearchLocaleTranslation } from '@/types/deep-research-i18n.types';

export const deepResearchEs: DeepResearchLocaleTranslation = {
  title: 'Investigación profunda',
  description:
    'Un trabajo de investigación largo en segundo plano: muchas búsquedas, muchas páginas y un solo conjunto de fuentes.',
  composerLink: 'Investigación profunda (en segundo plano)',
  form: {
    title: 'Iniciar un trabajo',
    topic: '¿Qué debe investigar?',
    topicPlaceholder: 'Por ejemplo: cómo se recupera el litio de las baterías de coche usadas',
    questions: 'Subpreguntas (opcional)',
    questionsHint: 'Una por línea, hasta 20.',
    maxQueries: 'Búsquedas (hasta {max})',
    start: 'Iniciar investigación',
    starting: 'Iniciando…',
  },
  cost: {
    who: 'ClawAI paga a los proveedores de búsqueda y no se te cobra dinero. Las búsquedas y lecturas de páginas del trabajo cuentan en el cupo de búsqueda web y lectura de páginas de tu plan, igual que la investigación en el chat. Una búsqueda puede contar más de una vez.',
    limits:
      'Este trabajo puede hacer hasta {queries} búsquedas, abrir hasta {pages} páginas y durar hasta {minutes} minutos.',
    estimate: 'Coste estimado para la plataforma: como máximo {amount}.',
    noPrices: 'No hay precios unitarios definidos, así que no se muestra una estimación.',
    usedThisMonth: 'Trabajos este mes: {used} de {monthly}.',
  },
  jobs: {
    title: 'Tus trabajos',
    emptyTitle: 'Aún no hay trabajos',
    emptyDescription: 'Aquí aparecen los trabajos que inicies. Los resultados se guardan 30 días.',
  },
  status: {
    queued: 'En espera',
    running: 'En curso',
    completed: 'Terminado',
    cancelled: 'Cancelado',
    failed: 'Fallido',
  },
  stop: {
    queryCap: 'Se detuvo al llegar al límite de búsquedas.',
    timeCap: 'Se detuvo al llegar al límite de tiempo.',
    costCap: 'Se detuvo al llegar al límite de gasto.',
    pageCap: 'Se detuvo al llegar al límite de páginas.',
    saturated: 'Se detuvo porque las nuevas búsquedas no encontraban nada nuevo.',
    noNewQueries: 'Se detuvo porque no quedaban búsquedas nuevas.',
    providersUnavailable: 'Se detuvo porque los proveedores de búsqueda dejaron de responder.',
    noSearchProvider:
      'No hay ningún proveedor de búsqueda disponible para la investigación en segundo plano.',
    allowanceUsed: 'Se detuvo porque se agotó tu cupo de búsquedas o lectura de páginas.',
    cancelledByUser: 'Lo cancelaste.',
    featureOff: 'Se desactivó la investigación en segundo plano.',
    planChanged: 'Tu plan ya no permite la investigación en segundo plano.',
    tooManyRestarts: 'Se interrumpió demasiadas veces.',
    internalError: 'Se detuvo por un error interno.',
  },
  refusal: {
    switchedOff: 'La investigación en segundo plano está desactivada.',
    notOnPlan: 'Tu plan no incluye la investigación en segundo plano.',
    planUnreadable: 'No se pudo comprobar tu plan. Inténtalo de nuevo en un momento.',
    alreadyRunning: 'Ya tienes un trabajo en curso. Espera o cancélalo.',
    queueFull: 'Ahora mismo hay demasiados trabajos en espera. Inténtalo más tarde.',
    dailyLimit: 'La plataforma alcanzó el límite de trabajos de hoy. Inténtalo mañana.',
    tooManyStarts: 'Hoy iniciaste demasiados trabajos. Inténtalo mañana.',
    platformBudget:
      'Se agotó el presupuesto mensual de la plataforma para investigación en segundo plano.',
    userBudget: 'Se agotó tu presupuesto de investigación de este mes.',
  },
  progress: {
    label: 'Búsquedas hechas',
    searches: 'Búsquedas: {used} de {max}',
    pages: 'Páginas leídas: {read} (límite {max})',
    sources: 'Fuentes encontradas: {count}',
    failed: 'Búsquedas fallidas: {count}',
    waiting: 'Esperando a los proveedores de búsqueda hasta las {time}.',
  },
  actions: {
    view: 'Ver resultado',
    cancel: 'Cancelar trabajo',
    cancelling: 'Cancelando…',
    useInChat: 'Usar en un chat nuevo',
    openingChat: 'Abriendo chat…',
  },
  result: {
    title: 'Fuentes',
    chatHint:
      'Un chat nuevo recuerda estas fuentes durante 24 horas. Activa la búsqueda web allí: cada turno de investigación puede usar hasta 3 que coincidan con tu pregunta y reutiliza las páginas ya leídas.',
  },
  report: {
    title: 'Informe',
    note: 'Escrito por IA a partir de las fuentes de abajo. Comprueba en ellas todo lo importante.',
    writing: 'Escribiendo el informe…',
    unavailable: 'No se pudo escribir el informe. Las fuentes están abajo.',
    sources: 'Fuentes usadas en el informe',
  },
  errors: {
    start: 'No se pudo iniciar el trabajo. Inténtalo de nuevo.',
    cancel: 'No se pudo cancelar el trabajo. Inténtalo de nuevo.',
    attach: 'No se pudo abrir un chat con estas fuentes. Inténtalo de nuevo.',
    load: 'No se pudo cargar la investigación en segundo plano.',
  },
  admin: {
    title: 'Investigación en segundo plano',
    description:
      'Límites de los trabajos de investigación profunda: cuántos corren a la vez, qué tamaño puede tener cada uno y el presupuesto mensual. El número de trabajos al mes y el precio por plan se fijan en Admin, Planes.',
    usage:
      'En curso: {active}. En espera: {queued}. Iniciados hoy: {today}. Coste estimado este mes: {cost}.',
    concurrent: 'Trabajos simultáneos (plataforma)',
    queued: 'Máximo de trabajos en espera',
    perUser: 'Trabajos activos por usuario',
    daily: 'Trabajos por día (plataforma)',
    maxQueries: 'Búsquedas por trabajo',
    maxPages: 'Páginas por trabajo',
    maxMinutes: 'Minutos por trabajo',
    interval: 'Milisegundos entre búsquedas',
    budget: 'Presupuesto mensual en USD (plataforma)',
    budgetHint:
      'Los presupuestos usan tus precios estimados de abajo. Vacío significa sin tope de dinero. Las búsquedas van solo a proveedores de expansión; nunca se usa SerpAPI.',
    plans: 'Planes',
    plansHint:
      'Límites de tamaño opcionales para un plan. Un plan sin fila usa los límites de la plataforma de arriba.',
    addPlan: 'Añadir un plan',
    removePlan: 'Quitar {plan}',
    maxCost: 'Gasto por trabajo en USD (opcional)',
    saved: 'Guardado.',
    saveFailed: 'No se pudo guardar el cambio. Inténtalo de nuevo.',
    invalid: 'Revisa los números.',
    loadFailed: 'No se pudieron cargar los ajustes de la investigación en segundo plano.',
  },
};
