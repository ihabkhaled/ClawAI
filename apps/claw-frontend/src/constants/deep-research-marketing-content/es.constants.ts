import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (es). Shape and rules: `DeepResearchMarketingDictionary`. */
export const ES_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Investigación profunda',
  title: 'Informes de investigación extensos y citados, a partir de muchas fuentes e idiomas',
  intro:
    'Haz una pregunta grande y ClawAI trabaja en ella en segundo plano: busca a fondo, lee lo que puede abrir y escribe un informe largo con sus fuentes, mientras sigues con tu día. Empiézala desde un chat o desde su propia página.',
  scopeNote:
    'Lee la web pública: noticias en muchos idiomas, foros, blogs y publicaciones públicas en redes sociales. No puede abrir páginas privadas, páginas tras un inicio de sesión o un muro de pago, ni nada que un sitio no deje leer, y el informe te dice lo que no pudo abrir.',
  openCta: 'Abrir Investigación profunda',
  signUpCta: 'Crear una cuenta gratis',
  howWeReadCta: 'Cómo leemos la web',
  getsCta: 'Ver lo que obtienes',
  teaserCta: 'Ver cómo funciona la investigación profunda',
  teaserBody:
    'Haz una pregunta grande y recibe un informe largo con sus fuentes, investigado en segundo plano en muchas fuentes e idiomas.',
  sectionNavLabel: 'En esta página',
  getsTitle: 'Lo que obtienes',
  getsIntro: 'Un asistente de investigación que sigue trabajando cuando miras hacia otro lado.',
  gets: [
    {
      title: 'Un informe largo, con fuentes',
      body: 'No una respuesta corta: un informe estructurado que repasa los hallazgos tema por tema. Cada parte apunta a las fuentes de las que viene, para que puedas comprobarlo tú mismo.',
    },
    {
      title: 'Muchas fuentes, muchos idiomas',
      body: 'Va más allá de la primera página de resultados y más allá del inglés: medios, foros, blogs y publicaciones públicas, en los idiomas en que se habla del tema.',
    },
    {
      title: 'Trabaja en segundo plano',
      body: 'Una investigación puede tardar minutos. Sigues conversando o trabajando, ves su progreso y te avisan cuando el informe está listo.',
    },
    {
      title: 'Desde el chat o desde su página',
      body: 'Elige Investigación profunda en el menú del chat, o abre su página y ve todos tus trabajos en una sola tabla.',
    },
    {
      title: 'Guardado, con búsqueda y exportable',
      body: 'Los informes terminados se quedan en tu página de Investigación profunda. Búscalos, fíltralos, abre el que necesites y expórtalo.',
    },
    {
      title: 'Escrito por el modelo de chat que elijas',
      body: 'El informe lo escribe el modelo de chat que elegiste, igual que eliges un modelo en cualquier chat.',
    },
  ],
  anatomyTitle: 'Cómo es un informe',
  anatomyIntro: 'Todos los informes siguen el mismo esquema, así que siempre sabes dónde mirar.',
  anatomyLabel: 'Esquema de ejemplo, no un informe real',
  anatomy: [
    {
      title: 'El informe',
      body: 'Un texto largo y dividido en secciones que recorre el tema por temas, con las fuentes detrás de cada parte.',
    },
    {
      title: 'Una línea de cobertura',
      body: 'Cuántas fuentes se buscaron y leyeron, para que juzgues cuánto terreno cubrió la investigación.',
    },
    {
      title: 'Fuentes por tipo e idioma',
      body: 'Cada fuente aparece con su tipo y su idioma. Si la propiedad de una fuente se conoce por un registro público citado, se etiqueta, por ejemplo estatal o independiente; si no estamos seguros, se omite la etiqueta.',
    },
    {
      title: 'Lo que no se pudo abrir',
      body: 'Las páginas bloqueadas, privadas o desaparecidas se listan, para que un hueco en el informe nunca quede oculto.',
    },
  ],
  sourcesTitle: 'Dónde busca',
  sourcesIntro: 'La web pública, no una red cerrada.',
  sources: [
    {
      title: 'Noticias en muchos idiomas',
      body: 'Medios y agencias de muchos países, incluidos independientes.',
    },
    {
      title: 'Foros y sitios de debate',
      body: 'Hilos públicos donde la gente compara opiniones y discute.',
    },
    {
      title: 'Blogs y sitios pequeños',
      body: 'Escritos personales e independientes que rara vez llegan a la primera página de una búsqueda.',
    },
    {
      title: 'Publicaciones públicas en redes sociales',
      body: 'Publicaciones que cualquiera puede leer sin iniciar sesión. Las cuentas privadas y los grupos cerrados nunca se leen.',
    },
  ],
  sourcesNote:
    'No afirmamos leerlo todo. Algunos sitios rechazan los lectores automáticos y parte del contenido está tras un inicio de sesión. El informe lista lo que no se pudo abrir.',
  honestTitle: 'Límites honestos',
  honest: [
    {
      title: 'Solo contenido público',
      body: 'Sin inicios de sesión, sin mensajes privados, sin grupos cerrados y sin forma de saltarse un muro de pago.',
    },
    {
      title: 'Algunas páginas no se pueden abrir',
      body: 'Un sitio puede bloquear la lectura automática o estar caído. Esas páginas se listan en el informe en lugar de pasarlas por alto en silencio.',
    },
    {
      title: 'Un informe es un punto de partida',
      body: 'Puede contener errores, como cualquier texto. Abre las fuentes antes de fiarte de una afirmación importante.',
    },
  ],
  plansTitle: 'Tu plan y la investigación profunda',
  plansIntro: 'Cuántos trabajos incluye cada plan al mes, leído en directo de nuestros planes.',
  plansJobs: '{count} al mes',
  plansUnlimited: 'Sin límite mensual',
  plansNone: 'No incluida',
  plansOverage:
    'Tras los trabajos incluidos, compras uno adicional con el presupuesto que elijas; el precio listado es {price} y lo que no se gaste se devuelve.',
  plansPricingCta: 'Ver planes y precios',
  faqTitle: 'Preguntas',
  faq: [
    {
      question: '¿Qué es la investigación profunda?',
      answer:
        'Un modo que investiga una pregunta en muchas fuentes públicas, en segundo plano, y escribe un informe largo con sus fuentes.',
    },
    {
      question: '¿Cuánto tarda una investigación?',
      answer:
        'Normalmente minutos, no segundos. Puedes seguir usando ClawAI mientras tanto, y el informe terminado se queda en tu página de Investigación profunda.',
    },
    {
      question: '¿Lee todos los sitios web?',
      answer:
        'No. Lee la web pública: noticias en muchos idiomas, foros, blogs y publicaciones públicas. El contenido privado o tras inicio de sesión queda fuera de su alcance, y el informe lista lo que no pudo abrir.',
    },
    {
      question: '¿Qué modelo escribe el informe?',
      answer: 'El modelo de chat que elegiste. Lo eliges igual que en cualquier chat.',
    },
    {
      question: '¿Puedo encontrar mis informes antiguos?',
      answer:
        'Sí. Se quedan en la página de Investigación profunda, donde puedes buscarlos, filtrarlos, abrirlos y exportarlos.',
    },
    {
      question: '¿Cuánto cuesta?',
      answer:
        'Cada plan incluye un número de trabajos al mes, que se muestra en directo en la sección de planes de esta página y en la página de precios. Se te dice el precio antes de cualquier trabajo que no esté incluido.',
    },
  ],
  costAnswerPaid:
    'Cada informe se paga con tu crédito en un plan de pago, hasta un límite que aceptas antes de que empiece. En esta página se muestran los importes actuales y lo que cuesta cancelar.',
  closingTitle: 'Haz la pregunta que necesita más de una búsqueda',
  closingBody:
    'Empieza una investigación profunda desde un chat o desde su página y sigue con tu día.',
};

export const ES_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Investigación profunda en ClawAI: informes largos con fuentes, en muchos idiomas',
  description:
    'Haz una pregunta grande y ClawAI la investiga en segundo plano en muchas fuentes públicas e idiomas, y escribe un informe largo con sus fuentes y lo que no pudo abrir.',
  keywords: [
    'investigación profunda',
    'informe de investigación con IA',
    'informe con fuentes',
    'investigación multilingüe',
  ],
};
