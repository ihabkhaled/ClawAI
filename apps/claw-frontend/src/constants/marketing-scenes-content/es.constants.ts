import { MarketingSceneId } from '@/enums/marketing-scene-id.enum';
import type { MarketingScenesLocaleContent } from '@/types/marketing-scenes.types';

export const ES_MARKETING_SCENES_CONTENT: MarketingScenesLocaleContent = {
  heading: 'Míralo en la app',
  scenes: {
    [MarketingSceneId.CHAT_CONVERSATION]: {
      alt: 'Un chat de ClawAI con una pregunta, la respuesta escrita, una insignia con el modelo que respondió y los detalles de enrutamiento bajo la respuesta.',
      caption: 'Cada respuesta muestra qué modelo la escribió y por qué.',
    },
    [MarketingSceneId.CHAT_MODEL_PICKER]: {
      alt: 'El cuadro de mensaje de ClawAI con el selector de modelo abierto, con los modelos entre los que puedes elegir.',
      caption: 'Elige un modelo tú mismo o deja que AUTO elija.',
    },
    [MarketingSceneId.CHAT_RESEARCH_ROUNDS]: {
      alt: 'Un chat de ClawAI con el registro de investigación: varias rondas de búsqueda con el número de búsquedas, los idiomas y los tipos de fuente, y una respuesta con citas.',
      caption: 'La investigación trabaja por rondas y dice qué buscó.',
    },
    [MarketingSceneId.CHAT_RESEARCH]: {
      alt: 'El cuadro de mensaje con el menú de investigación web abierto y las formas de buscar antes de responder.',
      caption: 'Activa la investigación web y elige cómo busca.',
    },
    [MarketingSceneId.CHAT_CONTEXT_MENU]: {
      alt: 'El cuadro de mensaje con el menú Contexto abierto, que ofrece tu memoria y tus paquetes de contexto.',
      caption: 'Lleva tu memoria y tus paquetes de contexto a cualquier chat.',
    },
    [MarketingSceneId.CHAT_SHARE_DIALOG]: {
      alt: 'El diálogo «Compartir este chat» abierto sobre una conversación, con las opciones para compartirla.',
      caption: 'Comparte un chat con un enlace, en tus términos.',
    },
    [MarketingSceneId.COMPARE_SETUP]: {
      alt: 'La página de comparación con la lista de modelos para elegir y el cuadro para tu mensaje.',
      caption: 'Elige los modelos y hazles a todos la misma pregunta.',
    },
    [MarketingSceneId.LABS_CONSENSUS]: {
      alt: 'La página Consenso, donde varios modelos responden la misma pregunta y avanzan hacia un resultado acordado.',
      caption: 'Deja que varios modelos respondan y llega a una respuesta acordada.',
    },
    [MarketingSceneId.FILES]: {
      alt: 'La página Archivos con los archivos que subiste y los que ClawAI creó para ti.',
      caption: 'Tus subidas y archivos generados, en un solo lugar.',
    },
    [MarketingSceneId.MEMORY]: {
      alt: 'La página Memoria, que muestra lo que ClawAI recuerda de ti y que puedes revisar y editar.',
      caption: 'Mira y controla lo que ClawAI recuerda.',
    },
    [MarketingSceneId.CONTEXT_PACKS]: {
      alt: 'La página Contexto con paquetes de contexto reutilizables que puedes adjuntar a los chats.',
      caption: 'Paquetes de contexto reutilizables para el trabajo que repites.',
    },
    [MarketingSceneId.CONNECTORS]: {
      alt: 'La página Conectores con los proveedores de IA, cada uno con su estado y número de modelos.',
      caption: 'Consulta cada proveedor de IA y su estado en un solo lugar.',
    },
    [MarketingSceneId.SETTINGS]: {
      alt: 'La página Ajustes desplazada hasta la tarjeta de notificaciones, con sus interruptores.',
      caption: 'Elige qué notificaciones recibes.',
    },
    [MarketingSceneId.THREADS_LIST]: {
      alt: 'La página Threads con la lista de tus Threads y el estado de cada uno.',
      caption: 'Todos tus Threads y en qué punto está cada uno.',
    },
    [MarketingSceneId.THREAD_REVIEW]: {
      alt: 'El borrador de un Thread abierto en la página de revisión, antes de publicarse.',
      caption: 'Revisa un borrador antes de que algo se haga público.',
    },
    [MarketingSceneId.NOTIFICATIONS_PANEL]: {
      alt: 'El panel de notificaciones abierto desde la campana, que avisa de que una investigación profunda está lista.',
      caption: 'Entérate en cuanto algo esté listo.',
    },
    [MarketingSceneId.TOUR_CARD]: {
      alt: 'Una tarjeta breve de recorrido del producto abierta en la página del chat, señalando una función.',
      caption: 'Un recorrido corto te enseña la app.',
    },
    [MarketingSceneId.MOBILE_CHAT]: {
      alt: 'Una conversación de chat de ClawAI en la pantalla de un teléfono.',
      caption: 'El mismo chat, en tu teléfono.',
    },
    [MarketingSceneId.LINKS_WATCHED_VIDEO]: {
      alt: 'Un chat de ClawAI con un enlace de YouTube a un vídeo de la NASA sobre eclipses, su miniatura y duración, un registro de lectura, descarga y transcripción, y una respuesta que describe las animaciones con sus tiempos.',
      caption:
        'Si se pregunta qué se ve, ClawAI descarga el vídeo, lo mira y responde con los tiempos.',
    },
    [MarketingSceneId.LINKS_CAPTIONS_ANSWER]: {
      alt: 'Un chat de ClawAI con un enlace de YouTube y un resumen con marcas de tiempo sobre el eclipse lunar, que indica que el vídeo no se descargó y que el texto sale de su transcripción y descripción.',
      caption: 'Un resumen puede salir de los subtítulos y la descripción, sin descargar el vídeo.',
    },
    [MarketingSceneId.FILES_CONVERTED]: {
      alt: 'Un chat de ClawAI en el que dos archivos PDF van adjuntos a la petición «merge both» y la respuesta es un único PDF terminado con los botones Abrir y Descargar.',
      caption: 'Adjunta dos PDF, pide unirlos y recibe un solo archivo.',
    },
    [MarketingSceneId.FILES_SCAN_TO_SHEET]: {
      alt: 'Un chat de ClawAI en el que la foto de una tabla impresa va adjunta a la petición «to excel» y la respuesta es la hoja de cálculo terminada, con un botón Descargar y una nota que indica las celdas que conviene revisar.',
      caption: 'Fotografía una tabla, pide Excel y mira qué celdas revisar.',
    },
  },
};
