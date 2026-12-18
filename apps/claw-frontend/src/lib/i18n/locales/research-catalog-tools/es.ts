import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

export const researchCatalogToolsEs: ResearchCatalogToolsTranslation = {
  importer: {
    title: 'Importar resultados de sondeo',
    hint: 'Pegue los resultados de la herramienta de sondeo o elija un archivo: un objeto JSON por línea, o un documento con una lista "sites". Hasta 500 sitios. El contenido pasa un análisis de seguridad antes de leer o guardar nada, y la importación queda en el registro de auditoría.',
    pasteLabel: 'Resultados',
    pastePlaceholder: '{"domain":"example.com","verdict":"READ_FEED"}',
    fileLabel: 'O elija un archivo',
    preview: 'Vista previa',
    importNow: 'Importar',
    clear: 'Borrar',
    working: 'Comprobando…',
    summary: '{count} sitios comprobados: {known} están en el catálogo y {unknown} no.',
    errorsFound: '{count} líneas tienen un problema. Corríjalas y vuelva a previsualizar.',
    lineProblem: 'Línea {line}: {problem}',
    nothingToRead: 'Todavía no hay nada que leer.',
    done: '{updated} sitios actualizados. {unknown} no estaban en el catálogo y se omitieron.',
    unknownList: 'No están en el catálogo: {domains}',
    problems: {
      INVALID_JSON: 'Esta línea no es JSON válido.',
      NOT_AN_OBJECT: 'Esta línea no es un objeto de sitio.',
      DOMAIN_MISSING: 'Falta el dominio o no es un nombre de dominio.',
      VERDICT_INVALID: 'Falta el veredicto o el catálogo no lo conoce.',
      DUPLICATE_DOMAIN: 'Este dominio ya aparece en una línea anterior.',
      TOO_MANY_LINES: 'Más de 500 sitios. Envíe el resto en una segunda importación.',
    },
    failures: {
      REFUSED: 'El análisis de seguridad rechazó este contenido. No se guardó nada.',
      SCANNER_DOWN:
        'El análisis de seguridad no pudo responder, así que no se guardó nada. Inténtelo más tarde.',
      TOO_LARGE: 'Es demasiado grande. Divídalo en importaciones más pequeñas.',
      FAILED: 'La importación falló. No se guardó nada.',
    },
  },
  probeRun: {
    title: 'Sondear todo el catálogo',
    description:
      'El worker visita los sitios sondeados hace más tiempo, unos pocos a la vez y con educación, y registra lo que puede leer. Los límites y la opción nocturna están en los ajustes, grupo "Source catalogue".',
    countryLabel: 'Solo este país (opcional)',
    start: 'Iniciar un sondeo',
    starting: 'Iniciando…',
    cancel: 'Cancelar el sondeo',
    progress: '{done} de {total} sitios visitados: {readable} legibles, {failed} no legibles.',
    noRuns: 'Aún no se ha hecho ningún sondeo.',
    startFailed:
      'No se pudo iniciar el sondeo. Puede que ya haya uno en curso o que ningún sitio coincida.',
    nightly: 'Iniciado por el sondeo nocturno',
    stopping: 'Se detendrá tras el lote actual…',
    statuses: {
      QUEUED: 'Esperando al worker',
      RUNNING: 'En curso',
      COMPLETED: 'Terminado',
      CANCELLED: 'Cancelado',
      FAILED: 'Fallido',
    },
  },
  block: {
    title: 'Bloqueado para toda lectura',
    description:
      'Un dominio añadido aquí, con todos sus subdominios, es rechazado de inmediato por todos los lectores. Úselo para solicitudes de eliminación. Sus filas del catálogo se desactivan y sus páginas guardadas se eliminan.',
    domainLabel: 'Dominio',
    reasonLabel: 'Motivo',
    referenceLabel: 'Referencia de la solicitud (opcional)',
    add: 'Bloquear este dominio',
    remove: 'Quitar el bloqueo',
    empty: 'Ningún dominio está bloqueado.',
    loadFailed: 'No se pudo cargar la lista de bloqueo.',
    exists: 'Este dominio ya está bloqueado.',
    failed: 'El cambio no se guardó.',
    columns: {
      domain: 'Dominio',
      reason: 'Motivo',
      reference: 'Referencia',
      added: 'Añadido',
      actions: 'Acciones',
    },
  },
};
