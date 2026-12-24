import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const ES_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'Novedad en ClawAI: conexiones de plataformas',
  title: 'Pregunta con palabras normales. Conecta la plataforma que hace falta.',
  intro:
    'Escribe un mensaje normal en cualquier modo de chat. Si la respuesta necesita una plataforma que aún no conectaste, ClawAI muestra una tarjeta para conectarla. Una vez conectada, ClawAI pregunta antes de leer tu cuenta y antes de cambiar nada, y tú eliges permitir una vez o siempre.',
  statusNote:
    'Las plataformas se añaden una a una, cuando cada una supera nuestras pruebas. La lista dentro de la app es la que funciona hoy. Esta página no nombra ninguna.',
  openCta: 'Abrir Conexiones',
  signUpCta: 'Crear una cuenta gratis',
  howItWorksCta: 'Ver cómo funciona',
  sectionNavLabel: 'En esta página',
  stepsTitle: 'Cómo funciona',
  stepsIntro: 'Nunca abres primero una página de ajustes. Primero va la pregunta.',
  steps: [
    {
      title: 'Pregunta como siempre',
      body: 'Escribe lo que quieres, breve o vago, en tu idioma. No nombras una plataforma ni escribes un comando.',
    },
    {
      title: 'Conecta cuando se pida',
      body: 'Si ClawAI necesita una plataforma que no conectaste, una tarjeta te pide conectarla. Inicias sesión en la página de la propia plataforma y ClawAI nunca ve tu contraseña. Si dices que no, o la tarjeta queda esperando, la respuesta se escribe sin la plataforma y lo dice.',
    },
    {
      title: 'Permite lo que puede hacer',
      body: 'La primera vez que ClawAI leería tu cuenta, y cada vez que cambiaría algo, pregunta. Puedes permitir una vez, para este chat, siempre esa herramienta, o denegar.',
    },
    {
      title: 'Recibe la respuesta',
      body: 'La misma respuesta sigue con los datos de la plataforma. La cuenta sigue conectada hasta que la desconectes.',
    },
  ],
  asksTitle: 'Pregunta antes de actuar',
  asksIntro: 'Leer datos privados y cambiarlos son cosas distintas, y ClawAI las trata distinto.',
  asks: [
    {
      title: 'Leer tu cuenta',
      body: 'La primera vez pregunta. Las herramientas que no usan cuenta, como la fecha o una página web pública, no preguntan.',
    },
    {
      title: 'Cambiar algo',
      body: 'Crear, editar o enviar pregunta hasta que permitas esa herramienta. En una ejecución de Comparar o Consenso, una pregunta cubre todas las respuestas y el cambio ocurre una vez.',
    },
    {
      title: 'Borrar',
      body: 'Borrar pregunta siempre, sin importar lo que permitieras antes.',
    },
    {
      title: 'Tras texto que no escribiste',
      body: 'Una página web, un correo o un ticket pueden esconder instrucciones. Cuando uno está en la conversación, cada cambio vuelve a preguntar, incluso con una herramienta siempre permitida.',
    },
  ],
  controlTitle: 'Tú mantienes el control',
  controlIntro: 'Una página lista todo lo que está conectado.',
  control: [
    {
      title: 'Preguntar, Siempre o Nunca',
      body: 'Ajústalo por herramienta, o para todas las lecturas y todos los cambios a la vez.',
    },
    {
      title: 'Desconecta cuando quieras',
      body: 'Desconectar pide confirmación y luego elimina la conexión. Los ajustes de tu cuenta en la plataforma también pueden revocarla.',
    },
    {
      title: 'Hilos solo locales',
      body: 'Un hilo que se queda en tu dispositivo no ofrece plataformas, no muestra tarjetas y no envía nada fuera.',
    },
  ],
  everywhereTitle: 'En cada modo de chat',
  everywhereIntro: 'Las mismas tarjetas funcionan donde ClawAI te responda.',
  everywhere: [
    {
      title: 'Chat normal',
      body: 'La tarjeta aparece en la conversación y la respuesta te espera.',
    },
    {
      title: 'Comparar y Consenso',
      body: 'Las respuestas a la misma pregunta comparten una tarjeta, y un cambio se ejecuta una vez.',
    },
    {
      title: 'Los demás modos',
      body: 'Escalada y los otros laboratorios funcionan igual. Reparar, Verificar y los jueces no reciben plataformas, porque solo reescriben o puntúan una respuesta.',
    },
  ],
  limitsTitle: 'Límites honestos',
  limits: [
    {
      title: 'No todas las plataformas',
      body: 'Algunos proveedores no ofrecen una conexión alojada que una app normal pueda usar. Esas no se listan.',
    },
    {
      title: 'Las prepara un administrador',
      body: 'Algunas plataformas necesitan una app creada una vez en el proveedor. Hasta entonces no se pueden conectar.',
    },
    {
      title: 'Tu plan',
      body: 'Cuántas plataformas y llamadas puedes usar depende de tu plan. Mira la página de precios.',
    },
    {
      title: 'Solo lo que tu cuenta permite',
      body: 'ClawAI solo puede hacer lo que tu cuenta en esa plataforma permite, y la plataforma puede caerse o cambiar.',
    },
  ],
  faqTitle: 'Preguntas',
  faq: [
    {
      question: '¿ClawAI ve mi contraseña?',
      answer:
        'No. Inicias sesión en la página de la plataforma. ClawAI guarda un token de acceso sellado y nunca lo muestra a nadie.',
    },
    {
      question: '¿Puede ClawAI cambiar mis datos sin preguntar?',
      answer:
        'No por sí solo. Un cambio pregunta hasta que permitas esa herramienta, borrar siempre pregunta, y una herramienta siempre permitida vuelve a preguntar tras texto que no escribiste.',
    },
    {
      question: '¿Y si digo que no?',
      answer: 'La respuesta se escribe sin la plataforma y lo dice.',
    },
    {
      question: '¿Qué plataformas se admiten?',
      answer:
        'La lista dentro de la app es la que funciona hoy. Añadimos plataformas una a una, cuando superan nuestras pruebas, así que esta página no las lista.',
    },
    {
      question: '¿Puedo detenerlo?',
      answer:
        'Sí. Pulsa Detener y la ejecución termina. Desconecta una plataforma para quitarle el acceso.',
    },
    {
      question: '¿Cuesta más?',
      answer: 'Depende de tu plan. Mira la página de precios.',
    },
  ],
  closingTitle: 'Pruébalo en un mensaje normal',
  closingBody: 'Abre un chat y pide algo que necesite una de tus cuentas.',
};

export const ES_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Conexiones de plataformas en cada chat: pregunta, conecta, permite | ClawAI',
  description:
    'Escribe un mensaje normal y ClawAI pide conectar la plataforma que necesita, luego pregunta antes de leer tu cuenta o cambiar algo. Permite una vez o siempre, en cada modo de chat.',
  keywords: [
    'conexiones de plataformas',
    'conectar apps al chat con IA',
    'permisos del chat con IA',
    'conexiones MCP',
    'preguntar antes de leer',
  ],
};
