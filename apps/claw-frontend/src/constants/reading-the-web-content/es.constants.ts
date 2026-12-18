import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (es). Shape and rules: `ReadingTheWebDictionary`. */
export const ES_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'Nuestro lector',
  title: 'Cómo leemos la web',
  intro:
    'Cuando ClawAI investiga una pregunta, lee páginas web públicas en tu nombre. Esta página explica cómo se comporta nuestro lector y cómo el dueño de un sitio, o cualquier persona mencionada en una página, puede pedirnos que paremos.',
  sectionNavLabel: 'En esta página',
  sections: [
    {
      title: 'Quiénes somos',
      body: 'Nuestro lector se llama ClawAI-ResearchBot. Sus peticiones simples llevan ese nombre, así que lo ves en los registros de tu servidor. Las reglas que escribas para ClawAI-ResearchBot en un archivo robots.txt se le aplican. Algunas páginas se abren con un navegador normal, y esas visitas no llevan este nombre; la comprobación del robots.txt va primero en ambos casos.',
    },
    {
      title: 'robots.txt',
      body: 'Antes de abrir una página, nuestro lector lee el robots.txt del sitio y no abre lo que el archivo le prohíbe. Espacia sus peticiones. Una sola excepción: cuando una persona da a ClawAI un enlace concreto y le pide leer esa página, lee solo esa página.',
    },
    {
      title: 'Qué lee',
      body: 'Solo páginas públicas. No inicia sesión, no usa la cuenta de nadie y no intenta saltarse un inicio de sesión ni un muro de pago.',
    },
    {
      title: 'Pedirnos que paremos o que retiremos algo',
      body: 'Para pedirnos que no leamos tu sitio, añade reglas para ClawAI-ResearchBot a tu robots.txt. Para pedirnos que retiremos una página o publicación tuya de los resultados de investigación guardados, escríbenos con la dirección de la página y, si puedes, el sitio o la persona a quien pertenece. Lo revisaremos y actuaremos.',
    },
    {
      title: 'Solicitudes de eliminación',
      body: 'Para que una página, una publicación o algo sobre usted se retire de nuestra investigación, escriba a la dirección de abajo con el asunto «Removal request». Díganos la dirección de la página o del sitio, qué debe retirarse y, si se trata de una persona, quién es. Dejamos de leer ese sitio, borramos las copias de páginas que guardamos de él y le respondemos. Una persona revisa cada solicitud, no cuesta nada y no tiene que dar ningún motivo.',
    },
  ],
  contactLabel: 'Escribe a',
  featuresCta: 'Ver qué puede hacer ClawAI',
};

export const ES_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title:
    'Cómo lee la web ClawAI: el nombre de nuestro lector, robots.txt y cómo pedirnos que paremos',
  description:
    'El nombre del lector de investigación de ClawAI, cómo cumple robots.txt, qué lee y cómo el dueño de un sitio o una persona puede pedirnos que paremos o retiremos algo.',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'rastreador de IA',
    'retirar mi página de la investigación con IA',
  ],
};
