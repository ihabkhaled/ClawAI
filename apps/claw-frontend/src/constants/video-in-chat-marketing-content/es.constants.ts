import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (es). Shape and rules: `VideoInChatMarketingDictionary`. */
export const ES_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: 'Voz y vídeo en el chat',
  title: 'Pide un vídeo o una locución en un chat y recibe un archivo',
  intro:
    'Describe lo que quieres en un chat normal. El modelo que elijas, como Claude, GPT o Gemini, escribe el guion y la lista de escenas y dirige el trabajo, y los modelos de vídeo y voz de nuestros socios crean las imágenes y el habla. Recibes un vídeo de hasta 60 segundos, con voz si la pediste.',
  scopeNote:
    'Hasta 60 segundos hoy, un límite que se podrá ampliar. Las escenas filmadas las crean modelos socios, así que una escena puede salir mal y algunas peticiones se rechazan.',
  openCta: 'Abrir un chat',
  signUpCta: 'Crear una cuenta gratis',
  getsCta: 'Ver lo que obtienes',
  pricingCta: 'Ver planes y precios',
  teaserCta: 'Ver cómo funcionan la voz y el vídeo en el chat',
  teaserBody:
    'Pide un vídeo en un chat. El modelo que elijas lo escribe y lo dirige, los modelos de nuestros socios lo filman y lo narran, y recibes un archivo de hasta 60 segundos.',
  sectionNavLabel: 'En esta página',
  getsTitle: 'Lo que obtienes',
  getsIntro: 'Un vídeo corto y una voz, a partir de una petición en palabras simples.',
  gets: [
    {
      title: 'El modelo que elijas escribe y dirige',
      body: 'El modelo que elijas, como Claude, GPT o Gemini, convierte tu petición en un guion y una lista de escenas, decide cómo debe verse cada escena y mantiene las piezas coherentes de principio a fin.',
    },
    {
      title: 'Modelos socios filman',
      body: 'Para las escenas que deben verse filmadas, los modelos de vídeo de nuestros socios crean las imágenes siguiendo las indicaciones del modelo que elijas. ClawAI elige un modelo socio para el trabajo.',
    },
    {
      title: 'Una voz para tu vídeo',
      body: 'Pide un narrador y un modelo de voz socio lee el guion, en el idioma que pidas cuando esa voz lo admita, y se superpone al vídeo.',
    },
    {
      title: 'También vídeos dibujados',
      body: 'Para una explicación, un gráfico o una pieza de título y texto, ClawAI puede dibujar el vídeo él mismo a partir de texto, imágenes y gráficos, con subtítulos cuando tiene voz.',
    },
    {
      title: 'Ancho, vertical o cuadrado',
      body: 'Pide el formato al que irá tu vídeo, ancho, vertical o cuadrado, donde el modelo que lo crea admita ese formato.',
    },
  ],
  stepsTitle: 'Cómo se hace un vídeo',
  stepsIntro: 'Cuatro pasos, todos dentro del chat.',
  steps: [
    {
      title: 'Tú pides',
      body: 'Escribe de qué trata el vídeo, para quién es y cuánto debe durar, como se lo dirías a una persona.',
    },
    {
      title: 'El modelo planifica',
      body: 'El modelo que elijas escribe el guion y las escenas y decide qué se filma y qué se dibuja.',
    },
    {
      title: 'Se crean las escenas',
      body: 'Los modelos socios filman las escenas filmadas, ClawAI dibuja las dibujadas, y se crea una voz si la pediste.',
    },
    {
      title: 'Se une y se entrega',
      body: 'Las escenas, la voz y la música, si la hay, se unen en un solo archivo que reproduces y descargas en el chat.',
    },
  ],
  kindsTitle: 'Filmado y dibujado',
  kindsIntro: 'Dos tipos de vídeo, y puedes pedir cualquiera.',
  kinds: [
    {
      title: 'Filmado',
      body: 'Escenas que parecen metraje real, creadas por modelos de vídeo socios. Es lo que da por defecto «haz un vídeo sobre…».',
    },
    {
      title: 'Dibujado',
      body: 'Texto, imágenes y gráficos animados por ClawAI. Úsalo cuando lo pidas, en el plan gratuito o cuando no se pueda filmar.',
    },
  ],
  honestTitle: 'Límites honestos',
  honest: [
    {
      title: 'Hasta 60 segundos',
      body: 'Es el vídeo más largo hoy. El límite es un ajuste que podremos ampliar; entonces actualizaremos esta página.',
    },
    {
      title: 'No todas las escenas funcionan',
      body: 'Las escenas filmadas vienen de modelos socios y un modelo puede equivocarse en un detalle. Mira el resultado antes de publicarlo.',
    },
    {
      title: 'Algunas peticiones se rechazan',
      body: 'Rechazamos el contenido sexual con personas reales y cualquier contenido sexual, abusivo o de explotación que implique a menores. Los modelos de nuestros socios aplican además sus propios filtros.',
    },
    {
      title: 'Los vídeos gratuitos llevan nuestra tarjeta final',
      body: 'Un vídeo hecho en el plan gratuito termina con una breve tarjeta de ClawAI.',
    },
  ],
  costTitle: 'Cuánto cuesta',
  costIntro:
    'Los planes de pago pagan el vídeo con su crédito. El vídeo dibujado mensual del plan Gratis está incluido. Los precios exactos y las asignaciones de cada plan están en la página de precios.',
  cost: [
    {
      title: 'Precio según duración y calidad',
      body: 'Un vídeo más largo o más nítido cuesta más. Un trabajo grande muestra su precio antes de empezar y tú decides si sigues.',
    },
    {
      title: 'Los planes de pago usan crédito',
      body: 'Cada plan de pago puede crear vídeo con su crédito. El plan gratuito incluye un pequeño vídeo dibujado al mes.',
    },
    {
      title: 'Una escena fallida puede intentarse de nuevo',
      body: 'Si una escena falla, ClawAI puede intentarla de nuevo por su cuenta, dentro de los límites que fijamos, incluido un límite diario.',
    },
  ],
  faqTitle: 'Preguntas',
  faq: [
    {
      question: '¿Qué son la voz y el vídeo en el chat?',
      answer:
        'Una forma de pedir un vídeo corto, con o sin voz, en un chat normal. El modelo que elijas lo escribe y lo dirige, y los modelos de nuestros socios crean las imágenes y el habla.',
    },
    {
      question: '¿Cuánto puede durar un vídeo?',
      answer: 'Hasta 60 segundos hoy. Si no indicas la duración, ClawAI hace uno corto.',
    },
    {
      question: '¿Quién filma el vídeo?',
      answer:
        'Los modelos de vídeo de nuestros socios filman las escenas siguiendo las indicaciones del modelo que elijas. ClawAI elige el modelo para el trabajo.',
    },
    {
      question: '¿Puedo tener un vídeo sin filmar?',
      answer: 'Sí. Pide un vídeo dibujado y ClawAI anima por sí mismo texto, imágenes y gráficos.',
    },
    {
      question: '¿Qué planes pueden crear vídeo?',
      answer:
        'Los planes de pago crean vídeo con su crédito y el plan gratuito incluye un pequeño vídeo dibujado al mes. Las cifras actuales están en la página de precios.',
    },
    {
      question: '¿Qué pasa si no tengo crédito suficiente?',
      answer:
        'El vídeo no se inicia y el chat te dice con claridad que añadas crédito y lo pidas de nuevo.',
    },
  ],
  demoTitle: 'Vídeos hechos en el chat de ClawAI',
  demoIntro:
    'Los dos se hicieron pidiéndolos en un chat. Se muestran tal como salieron, con su sonido y sus subtítulos.',
  filmedDemoTitle: 'Filmado, dos escenas, voz en árabe',
  filmedDemoBody:
    'Un mar al atardecer y una taza de café sobre una mesa, con una breve locución en árabe egipcio y subtítulos.',
  drawnDemoTitle: 'Dibujado, 15 segundos, voz en inglés',
  drawnDemoBody:
    'Una explicación de cómo se forma la lluvia, dibujada con texto y formas, con voz, música y subtítulos.',
  transcriptLabel: 'Lo que se dice',
  shotsTitle: 'La tarjeta de vídeo en el chat',
  filmedShotAlt:
    'Tarjeta de vídeo en un chat de ClawAI marcada como Filmado y Listo, con un reproductor que muestra una playa al atardecer, botón de descarga y todos los pasos completados.',
  filmedShotCaption:
    'Un vídeo filmado: ves cada paso y cada toma, y luego lo reproduces o lo descargas.',
  drawnShotAlt:
    'Tarjeta de vídeo en un chat de ClawAI marcada como Dibujado y Listo, con un reproductor que muestra el título How Rain Forms, botón de descarga y los pasos.',
  drawnShotCaption: 'Un vídeo dibujado: la misma tarjeta, sin paso de filmación.',
  closingTitle: 'Dile a un chat qué filmar',
  closingBody: 'Describe el vídeo que quieres y recíbelo como archivo, de hasta 60 segundos.',
};

export const ES_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Voz y vídeo en el chat de ClawAI: pide un vídeo de hasta 60 segundos',
  description:
    'Pide un vídeo o una locución en un chat. El modelo que elijas lo escribe y lo dirige, los modelos de nuestros socios lo filman y lo narran, y recibes un archivo de hasta 60 segundos.',
  keywords: ['vídeo con IA desde el chat', 'locución con IA', 'texto a vídeo'],
};
