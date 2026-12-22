import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

/**
 * The Spanish copy of the public Highlight Studio page. Every claim mirrors the English file
 * (`en.constants.ts`); no price, plan allowance or new claim is added here.
 */
export const ES_HIGHLIGHT_STUDIO_MARKETING_CONTENT: HighlightStudioMarketingDictionary = {
  eyebrow: 'Novedad en ClawAI: Highlight Studio',
  title: 'De un video largo a sus mejores clips cortos',
  intro:
    'Pega el enlace de un video grabado largo, de YouTube o de una de las muchas otras plataformas que admitimos. Los servidores de ClawAI analizan cada fotograma y todo el audio, y los modelos de IA que elijas estudian los momentos más fuertes con ayuda de una búsqueda web sobre el tema. Recibes clips cortos, cada uno con título, descripción y etiquetas en tu idioma, listos para copiar y descargar.',
  launchNote:
    'Los clips funcionan mejor en videos narrados. En conversaciones sin guion, como entrevistas, pódcast o programas en directo, un clip puede empezar o terminar a mitad de una frase.',
  heroAlt:
    'Un trabajo terminado en ClawAI: tres clips, cada uno con botón de descarga y con título, descripción y etiquetas con sus propios botones de copiar.',
  screenshotNote:
    'Capturas reales de la app en inglés, de pruebas con un video de ciencia. Imágenes del video: NASA Science. La NASA no respalda a ClawAI.',
  openCta: 'Abrir Highlight Studio',
  signUpCta: 'Crea una cuenta gratis',
  howItWorksCta: 'Mira cómo funciona',
  teaserCta: 'Mira cómo funciona Highlight Studio',
  teaserBody:
    'Pega el enlace de un video largo, elige tus jueces de IA y recibe clips cortos, cada uno con título, descripción y etiquetas en tu idioma, listos para copiar y descargar.',
  sectionNavLabel: 'En esta página',
  stepsTitle: 'Cómo funciona, en cinco pasos',
  stepsIntro:
    'De un enlace pegado a clips que puedes publicar. Las imágenes son capturas reales de la app.',
  steps: [
    {
      title: 'Pega el enlace de un video largo',
      body: 'Usa un video grabado de YouTube o de otra plataforma que admitimos. La duración máxima depende de tu plan y ves ese límite antes de empezar. ClawAI comprueba que puede leer el video antes de empezar nada.',
    },
    {
      title: 'Elige de 3 a 5 modelos de IA',
      body: 'Escoge los modelos que juzgarán tu video entre los que ofrece tu plan. Sirve cualquiera: los modelos que ven imágenes aparecen marcados en la lista y además reciben imágenes de los momentos más fuertes. En el plan Free eliges 3.',
    },
    {
      title: 'Define tus clips',
      body: 'Indica cuántos clips quieres, hasta el límite de tu plan, qué tipos de momentos buscar, si en vertical, horizontal o ambos, y el idioma de los títulos. Antes de empezar verás una estimación del costo, o que ClawAI cubre el video.',
    },
    {
      title: 'Deja que ClawAI encuentre los momentos',
      body: 'Nuestros servidores analizan cada fotograma y el sonido de principio a fin. Después, tus modelos estudian los momentos más fuertes con una búsqueda web sobre el tema, y sus valoraciones se combinan en una sola clasificación.',
    },
    {
      title: 'Copia, descarga y publica',
      body: 'Cada clip llega con título, descripción y una línea de etiquetas separadas por comas, cada uno con su botón de copiar. Descarga los clips y publícalos tú.',
    },
  ],
  platformsCta: 'Ver las plataformas que admitimos',
  momentsTitle: 'Elige qué cuenta como momento destacado',
  momentsIntro:
    'Combina los tipos de momentos que encajan con tu video y añade un conjunto pensado para videojuegos, deportes, noticias, tecnología, programas de entrevistas o actuaciones en vivo.',
  moments: [
    {
      title: 'Mejores jugadas y mejores escenas',
      body: 'La acción más destacada, el gran final y las escenas de las que todos hablan después.',
    },
    {
      title: 'Los momentos más divertidos',
      body: 'Chistes, reacciones, fallos y los momentos que nadie vio venir.',
    },
    {
      title: 'Mayor potencial viral',
      body: 'Los momentos que los modelos consideran más capaces de captar la atención por sí solos. Es su opinión, no una previsión de visualizaciones.',
    },
    {
      title: 'Lo más genial e intenso',
      body: 'Jugadas decisivas, momentos al límite y movimientos seguros bajo presión.',
    },
    {
      title: 'Emotivos y sorprendentes',
      body: 'Grandes reacciones, revelaciones y giros que cambian la historia.',
    },
    {
      title: 'Informativos y citables',
      body: 'Ideas clave, frases que vale la pena compartir y consejos prácticos de charlas, noticias y videos de tecnología.',
    },
  ],
  momentsNote:
    'Puede que un video no tenga suficientes momentos fuertes de cada tipo que elijas, así que puedes recibir menos clips de los que pediste. ClawAI nunca rellena la selección con clips flojos.',
  analysisTitle: 'Cómo lee un video largo',
  analysisIntro: 'Pasan tres cosas antes de cortar un solo clip.',
  analysis: [
    {
      title: 'Cada fotograma y todo el audio, en nuestros servidores',
      body: 'Los servidores de ClawAI recorren cada fotograma del video y su sonido de principio a fin, en busca de movimiento, cambios de escena y cambios en el sonido, y transcriben lo que se dice.',
    },
    {
      title: 'Búsqueda web sobre el tema',
      body: 'ClawAI busca en la web sobre lo que trata el video, como el juego, el partido, el evento o el producto, para que los modelos sepan quién es quién y cómo es un gran momento.',
    },
    {
      title: 'Tus modelos juzgan los momentos más fuertes',
      body: 'Los mejores candidatos pasan a los 3 a 5 modelos que elegiste. Cada uno los juzga por su cuenta, a partir de lo que se dice, las notas de ClawAI sobre la imagen y la investigación (un modelo que ve imágenes recibe además imágenes), y ClawAI combina sus puntuaciones en una sola clasificación.',
    },
  ],
  analysisNote:
    'Los modelos de IA no miran cada fotograma: estudian los momentos más fuertes que encuentra el análisis. Un momento muy corto o silencioso aún puede pasar desapercibido, y los resultados web pueden estar equivocados o desactualizados, así que revisa nombres y datos antes de publicar.',
  outputTitle: 'Cada clip llega listo para publicar',
  outputIntro: 'Cada clip es un video corto con todo lo que necesitas para publicarlo.',
  output: [
    {
      title: 'Vertical, horizontal o ambos',
      body: 'Recibe clips 9:16 para teléfonos, clips 16:9 para pantallas anchas o las dos versiones de cada clip. Cuando el formato no coincide con el original, se ve la imagen completa sobre un fondo desenfocado y puede verse pequeña en un teléfono: revisa cada clip antes de publicarlo.',
    },
    {
      title: 'Título y descripción en tu idioma',
      body: 'Escritos a partir de lo que realmente pasa en el clip y de la investigación sobre el tema, en el idioma que elijas entre los 13 idiomas de la app.',
    },
    {
      title: 'Etiquetas listas para pegar',
      body: 'Una línea de etiquetas separadas por comas, lista para pegar en YouTube o donde publiques.',
    },
    {
      title: 'Botones de copiar y descargas',
      body: 'Copia cada título, descripción y línea de etiquetas con un clic, y descarga cada clip para guardarlo o publicarlo tú mismo.',
    },
  ],
  limitsTitle: 'Bueno saberlo',
  limits: [
    {
      title: 'Hecho para grabaciones largas',
      body: 'La duración que puede tener un video depende de tu plan. Lo que permite tu plan, como el video más largo, la cantidad de clips y cuántos trabajos puedes ejecutar, se muestra antes de empezar.',
    },
    {
      title: 'Videos públicos que el servidor pueda leer',
      body: 'Los videos privados no se pueden leer, y una plataforma puede rechazar a un servidor incluso con un video público. ClawAI comprueba el enlace y te avisa antes de empezar nada.',
    },
    {
      title: 'Descarga en un plazo de 4 horas',
      body: 'Los clips, las miniaturas, los subtítulos, los títulos, las descripciones y las etiquetas se pueden descargar durante 4 horas desde que termina el trabajo. Después se borran para siempre, y volver a tenerlos supone un trabajo nuevo que pagas de nuevo. Para entonces la copia del video original también se ha borrado de nuestros servidores.',
    },
    {
      title: 'Los videos largos llevan tiempo',
      body: 'No es instantáneo. Un video largo tarda un rato en procesarse, y puedes seguir cada etapa del trabajo mientras avanza.',
    },
    {
      title: 'Lee antes de publicar',
      body: 'La IA puede equivocarse: un corte puede empezar un poco antes o después, puede faltar un momento y un título puede escribir mal un nombre. Revisa cada clip y cada línea de texto antes de publicar.',
    },
    {
      title: 'Precio según la duración, los clips creados y el uso de modelos',
      body: 'El precio depende de la duración del video original, de cuántas versiones de clips se crean y de los modelos que elijas. Antes de empezar verás una estimación del costo, o que ClawAI cubre el video, y si un trabajo fuera a costar más de lo que aprobaste, se pausa y te pregunta primero. La página del trabajo muestra lo que se descontó de tu saldo.',
    },
    {
      title: 'En el plan Free',
      body: 'ClawAI paga los modelos de IA que juzgan tu video y escriben sus textos. Los videos Free tienen límites menores y comparten un presupuesto diario que fija ClawAI: cuando se agota, puede que tengas que intentarlo otro día.',
    },
  ],
  faqTitle: 'Preguntas frecuentes',
  faq: [
    {
      question: '¿Qué es Highlight Studio?',
      answer:
        'Una herramienta de ClawAI que convierte un video grabado largo en clips cortos con sus momentos destacados, cada uno con título, descripción y etiquetas sugeridos en tu idioma, listos para copiar y descargar.',
    },
    {
      question: '¿Qué videos puedo usar?',
      answer:
        'Un video grabado de YouTube o de una de las muchas otras plataformas que admitimos. La duración máxima depende de tu plan. ClawAI comprueba el enlace antes de empezar el trabajo, y los videos privados no se pueden leer. También puedes subir un archivo de vídeo desde tu ordenador.',
    },
    {
      question: '¿Un modelo de IA mira cada fotograma?',
      answer:
        'No. Nuestros servidores analizan cada fotograma y todo el audio para encontrar los momentos que destacan. Después, los 3 a 5 modelos que elijas estudian de cerca esos momentos más fuertes, junto con la investigación sobre el tema.',
    },
    {
      question: '¿Cuántos clips recibo?',
      answer:
        'Tú decides, hasta el límite de tu plan. Si el video no tiene suficientes momentos fuertes de los tipos que elegiste, recibes menos clips en lugar de clips flojos.',
    },
    {
      question: '¿En qué idiomas están los títulos, descripciones y etiquetas?',
      answer:
        'En el idioma que elijas: inglés, árabe, alemán, español, persa, francés, hindi, italiano, japonés, portugués, ruso, tailandés o chino. Cada uno tiene su botón de copiar.',
    },
    {
      question: '¿Puede ClawAI subir los clips a mi canal de YouTube?',
      answer:
        'Todavía no. La subida a tu propio canal de YouTube no está disponible hoy. Descarga tus clips y publícalos tú. Cuando se abra la subida, también podrás programar tus clips para que se publiquen uno tras otro. Publicarlos en TikTok tampoco es posible: todavía no está disponible.',
    },
    {
      question: '¿Necesito ser dueño del video?',
      answer:
        'Necesitas tener derecho a usarlo. Poder pegar un enlace no te da derecho a reutilizar un video, así que usa solo videos que sean tuyos o que tengas permiso para usar.',
    },
    {
      question: '¿Cuánto tiempo puedo descargar mis clips?',
      answer:
        'Durante 4 horas desde que termina el trabajo. Después los clips y sus textos se borran para siempre, y para volver a tenerlos inicias un trabajo nuevo y pagas de nuevo. En el plan Free, un trabajo nuevo además consume uno de tus trabajos mensuales. La copia del video original se borra de nuestros servidores en ese mismo plazo.',
    },
    {
      question: '¿Cuánto cuesta?',
      answer:
        'El precio tiene tres partes: cada minuto de video original, cada versión de clip creada y el uso de los modelos que elijas. Antes de que empiece el trabajo verás una estimación del costo, o que ClawAI cubre el video. En el plan Free, ClawAI paga los modelos de IA. Después, la página del trabajo muestra lo que realmente se descontó de tu saldo.',
    },
    {
      question: '¿Mis clips se harán virales?',
      answer:
        'Nadie puede prometerlo. «Mayor potencial viral» es la opinión de los modelos sobre qué momentos destacan; las visualizaciones dependen de tu público y de la plataforma.',
    },
  ],
  closingTitle: 'Tu próximo video largo, en clips cortos',
  closingBody:
    'Pega un enlace, elige tus modelos y los momentos que quieres, y recibe clips con títulos, descripciones y etiquetas listos para publicar.',
};

/** Spanish SEO copy for the page. */
export const ES_HIGHLIGHT_STUDIO_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Highlight Studio: clips destacados con IA a partir de videos largos',
  description:
    'Pega el enlace de un video largo y obtén sus mejores momentos en clips cortos verticales u horizontales, cada uno con título, descripción y etiquetas en tu idioma, listos para copiar y descargar.',
  keywords: [
    'clips destacados con IA',
    'video largo a clips cortos',
    'creador de momentos destacados',
    'clips verticales de videos largos',
    'títulos y etiquetas de video con IA',
  ],
};
