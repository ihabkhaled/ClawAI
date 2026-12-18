import type { DeepResearchHubLocaleTranslation } from '@/types/deep-research-hub-i18n.types';

export const deepResearchHubEs: DeepResearchHubLocaleTranslation = {
  title: 'Ajustes de investigación profunda',
  description:
    'El interruptor, los límites de trabajos y la lista de comprobación de lanzamiento de la investigación profunda, en un solo lugar.',
  nav: 'Ajustes de investigación profunda',
  sidebarOff: 'Apagado',
  state: {
    off: 'Apagado',
    admins: 'Solo administradores',
    everyone: 'Todos',
  },
  availability: {
    title: 'Quién puede usar la investigación profunda',
    current: 'Ahora: {state}',
    off: 'Apagado',
    offHint:
      'Nadie puede iniciar un trabajo. Los administradores siguen viendo la entrada del menú, marcada como Apagado.',
    admins: 'Solo administradores',
    adminsHint:
      'Los administradores ven y usan todo. Los demás no ven nada, como cuando está apagado.',
    everyone: 'Todos',
    everyoneHint: 'Cada usuario cuyo plan lo permita.',
    lowerHint:
      'Bajar esto detiene los trabajos en curso de otras personas en su siguiente paso. Conservan lo que encontraron.',
  },
  readiness: {
    title: '¿Listo para lanzar?',
    ready: 'Todo lo necesario está en su sitio.',
    notReady: 'Aún falta algo.',
    ok: 'Hecho',
    todo: 'Falta',
    unknown: 'Comprobando',
    keys: 'Claves de proveedores guardadas: {stored} de {total} proveedores',
    models: 'Modelos definidos: {set} de {total} (planificador, notas, redactor del informe)',
    worker: 'El worker de trabajos está en marcha',
    workerNever: 'El worker de trabajos aún no ha informado',
    workerDown: 'El worker de trabajos no da señales desde {time}',
    switch: 'Interruptor principal: {state}',
  },
  links: {
    title: 'Dónde está cada cosa',
    open: 'Abrir',
    price: 'Precio de un trabajo extra',
    priceValue: '{price} por trabajo por encima del plan',
    researchSettings: 'Ajustes del registro de investigación',
    researchSettingsValue: '{count} ajustes, {changed} distintos del valor por defecto',
    models: 'Modelos de planificador, notas e informe',
    modelsValue: '{set} de {total} definidos (Smart router, Modelos auxiliares)',
    keys: 'Claves de API de proveedores',
    keysValue: 'Claves guardadas: {stored} de {total} proveedores',
    catalogue: 'Catálogo de fuentes',
    catalogueValue: 'Las plataformas y fuentes que la investigación puede leer',
    dashboard: 'Panel de investigación profunda',
    dashboardValue: 'Cola, cobertura, gasto y cada trabajo',
    plans: 'Cifras de los planes',
    plansValue: 'Trabajos mensuales y precios por plan (Admin, Planes)',
  },
  publicSwitch: {
    title: 'Mostrar la investigación profunda en planes y precios',
    hint: 'Si está activo, las páginas de facturación y precios muestran la línea de investigación profunda de cada plan. Déjalo apagado hasta el lanzamiento.',
    label: 'Mostrar en planes y precios',
    saved: 'Guardado.',
    saveFailed: 'No se pudo guardar ese cambio.',
    readOnly: 'Puedes ver este interruptor, pero no cambiarlo.',
    loadFailed: 'No se pudo leer este ajuste.',
  },
  movedCard: {
    title: 'Los ajustes de investigación profunda se han movido',
    body: 'El interruptor, los límites de trabajos y la lista de lanzamiento están ahora en una sola página.',
    open: 'Abrir los ajustes de investigación profunda',
  },
  offNotice: {
    title: 'La investigación profunda está apagada',
    body: 'Mientras está apagado, solo los administradores ven esta página. Enciéndela en los ajustes de investigación profunda.',
    open: 'Abrir el interruptor',
  },
  previewNotice: {
    title: 'Solo administradores',
    body: 'Ahora mismo solo los administradores pueden ver y usar la investigación profunda. Los demás usuarios no ven nada.',
    open: 'Abrir los ajustes de investigación profunda',
  },
  settingsCard: {
    title: 'Investigación profunda',
    description: 'Investigación larga con un informe escrito y sus fuentes.',
    open: 'Abrir investigación profunda',
  },
  scopes: {
    label: 'Área de ajustes',
  },
};
