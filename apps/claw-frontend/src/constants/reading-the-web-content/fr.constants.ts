import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (fr). Shape and rules: `ReadingTheWebDictionary`. */
export const FR_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'Notre lecteur',
  title: 'Comment nous lisons le web',
  intro:
    'Quand ClawAI recherche une question, il lit des pages web publiques en votre nom. Cette page explique comment se comporte notre lecteur et comment le propriétaire d’un site, ou toute personne citée sur une page, peut nous demander d’arrêter.',
  sectionNavLabel: 'Sur cette page',
  sections: [
    {
      title: 'Qui nous sommes',
      body: 'Notre lecteur s’appelle ClawAI-ResearchBot. Ses requêtes simples portent ce nom, vous le voyez donc dans les journaux de votre serveur. Les règles que vous écrivez pour ClawAI-ResearchBot dans un fichier robots.txt s’appliquent à lui. Certaines pages sont ouvertes avec un navigateur ordinaire, et ces visites ne portent pas ce nom ; la vérification du robots.txt passe dans tous les cas en premier.',
    },
    {
      title: 'robots.txt',
      body: 'Avant d’ouvrir une page, notre lecteur lit le robots.txt du site et n’ouvre pas ce que le fichier lui interdit. Il espace ses requêtes. Une seule exception : quand une personne donne à ClawAI un lien unique et lui demande de lire cette page, il lit cette seule page.',
    },
    {
      title: 'Ce qu’il lit',
      body: 'Uniquement des pages publiques. Il ne se connecte pas, n’utilise le compte de personne et n’essaie pas de contourner une connexion ou un accès payant.',
    },
    {
      title: 'Nous demander d’arrêter ou de retirer quelque chose',
      body: 'Pour nous demander de ne pas lire votre site, ajoutez des règles pour ClawAI-ResearchBot dans votre robots.txt. Pour nous demander de retirer une de vos pages ou publications des résultats de recherche conservés, écrivez-nous avec l’adresse de la page et, si possible, le site ou la personne concernés. Nous l’examinerons et y donnerons suite.',
    },
    {
      title: 'Demandes de retrait',
      body: 'Pour qu’une page, une publication ou quelque chose qui vous concerne soit retiré de nos recherches, écrivez à l’adresse ci-dessous avec l’objet « Removal request ». Indiquez-nous l’adresse de la page ou du site, ce qui doit disparaître et, si cela concerne une personne, de qui il s’agit. Nous cessons de lire ce site, supprimons les copies de pages que nous en conservons et vous répondons. Une personne examine chaque demande, c’est gratuit et vous n’avez pas à donner de raison.',
    },
  ],
  contactLabel: 'Écrire à',
  featuresCta: 'Voir ce que ClawAI sait faire',
};

export const FR_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title:
    'Comment ClawAI lit le web : le nom de notre lecteur, robots.txt et comment nous demander d’arrêter',
  description:
    'Le nom du lecteur de recherche de ClawAI, comment il respecte robots.txt, ce qu’il lit et comment un propriétaire de site ou une personne peut nous demander d’arrêter ou de retirer quelque chose.',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'robot d’exploration IA',
    'retirer ma page de la recherche IA',
  ],
};
