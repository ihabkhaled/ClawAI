import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (fr). Shape and rules: `DeepResearchMarketingDictionary`. */
export const FR_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Recherche approfondie',
  title: 'De longs rapports de recherche cités, issus de nombreuses sources et langues',
  intro:
    'Posez une grande question et ClawAI y travaille en arrière-plan : il cherche largement, lit ce qu’il peut ouvrir et rédige un long rapport avec ses sources, pendant que vous poursuivez votre journée. Lancez-la depuis un chat ou depuis sa propre page.',
  scopeNote:
    'Elle lit le web public : actualités en plusieurs langues, forums, blogs et publications publiques sur les réseaux sociaux. Elle ne peut pas ouvrir les pages privées, celles derrière une connexion ou un accès payant, ni ce qu’un site ne laisse pas lire, et le rapport indique ce qu’elle n’a pas pu ouvrir.',
  openCta: 'Ouvrir la recherche approfondie',
  signUpCta: 'Créer un compte gratuit',
  howWeReadCta: 'Comment nous lisons le web',
  getsCta: 'Voir ce que vous obtenez',
  teaserCta: 'Voir comment fonctionne la recherche approfondie',
  teaserBody:
    'Posez une grande question et obtenez un long rapport avec la liste de ses sources, recherché en arrière-plan dans de nombreuses sources et langues.',
  sectionNavLabel: 'Sur cette page',
  getsTitle: 'Ce que vous obtenez',
  getsIntro: 'Un assistant de recherche qui continue de travailler quand vous regardez ailleurs.',
  gets: [
    {
      title: 'Un long rapport, avec ses sources',
      body: 'Pas une réponse courte : un rapport structuré qui parcourt les résultats thème par thème. Chaque partie renvoie aux sources dont elle vient, pour que vous puissiez vérifier vous-même.',
    },
    {
      title: 'Beaucoup de sources, beaucoup de langues',
      body: 'Elle va au-delà de la première page de résultats et au-delà de l’anglais : médias, forums, blogs et publications publiques, dans les langues où le sujet est discuté.',
    },
    {
      title: 'Elle travaille en arrière-plan',
      body: 'Une recherche peut prendre quelques minutes. Vous continuez à discuter ou à travailler, vous voyez sa progression et vous êtes prévenu quand le rapport est prêt.',
    },
    {
      title: 'Depuis le chat ou depuis sa page',
      body: 'Choisissez la recherche approfondie dans le menu du chat, ou ouvrez sa page pour voir toutes vos tâches dans un seul tableau.',
    },
    {
      title: 'Conservé, consultable et exportable',
      body: 'Les rapports terminés restent sur votre page de recherche approfondie. Cherchez, filtrez, ouvrez celui qu’il vous faut et exportez-le.',
    },
    {
      title: 'Rédigé par le modèle de chat de votre choix',
      body: 'Le rapport est rédigé par le modèle de chat que vous avez choisi, comme vous choisissez un modèle pour n’importe quelle conversation.',
    },
  ],
  anatomyTitle: 'À quoi ressemble un rapport',
  anatomyIntro: 'Chaque rapport suit le même plan, pour que vous sachiez toujours où regarder.',
  anatomyLabel: 'Exemple de plan, pas un vrai rapport',
  anatomy: [
    {
      title: 'Le rapport',
      body: 'Un long texte structuré qui parcourt le sujet thème par thème, avec les sources derrière chaque partie.',
    },
    {
      title: 'Une ligne de couverture',
      body: 'Combien de sources ont été cherchées et lues, pour juger l’étendue de la recherche.',
    },
    {
      title: 'Sources par type et par langue',
      body: 'Chaque source est listée avec son type et sa langue. Quand la propriété d’une source est connue grâce à un registre public cité, elle est étiquetée, par exemple d’État ou indépendante ; en cas de doute, l’étiquette est omise.',
    },
    {
      title: 'Ce qui n’a pas pu être ouvert',
      body: 'Les pages bloquées, privées ou disparues sont listées, pour qu’un trou dans le rapport ne soit jamais caché.',
    },
  ],
  sourcesTitle: 'Où elle cherche',
  sourcesIntro: 'Le web public, pas un réseau fermé.',
  sources: [
    {
      title: 'Actualités en plusieurs langues',
      body: 'Médias et agences de nombreux pays, y compris indépendants.',
    },
    {
      title: 'Forums et sites de discussion',
      body: 'Des fils publics où les gens échangent et débattent.',
    },
    {
      title: 'Blogs et petits sites',
      body: 'Des écrits personnels et indépendants qui atteignent rarement la première page d’une recherche.',
    },
    {
      title: 'Publications publiques sur les réseaux sociaux',
      body: 'Des publications que chacun peut lire sans se connecter. Les comptes privés et les groupes fermés ne sont jamais lus.',
    },
  ],
  sourcesNote:
    'Nous ne prétendons pas tout lire. Certains sites refusent les lecteurs automatiques et certains contenus sont derrière une connexion. Le rapport liste ce qui n’a pas pu être ouvert.',
  honestTitle: 'Des limites honnêtes',
  honest: [
    {
      title: 'Contenu public uniquement',
      body: 'Pas de connexion, pas de messages privés, pas de groupes fermés, et aucun moyen de contourner un accès payant.',
    },
    {
      title: 'Certaines pages ne s’ouvrent pas',
      body: 'Un site peut bloquer la lecture automatique ou être hors ligne. Ces pages sont listées dans le rapport au lieu d’être passées sous silence.',
    },
    {
      title: 'Un rapport est un point de départ',
      body: 'Il peut contenir des erreurs, comme tout texte. Ouvrez les sources avant de vous appuyer sur une affirmation importante.',
    },
  ],
  plansTitle: 'Votre forfait et la recherche approfondie',
  plansIntro:
    'Combien de tâches chaque forfait inclut par mois, affiché en direct à partir de nos forfaits.',
  plansJobs: '{count} par mois',
  plansUnlimited: 'Pas de limite mensuelle',
  plansNone: 'Non incluse',
  plansOverage:
    'Au-delà des tâches incluses, vous pouvez acheter une tâche de plus avec le budget de votre choix ; le prix affiché est de {price} et ce qui n’est pas dépensé vous est rendu.',
  plansPricingCta: 'Voir les forfaits et les prix',
  faqTitle: 'Questions',
  faq: [
    {
      question: 'Qu’est-ce que la recherche approfondie ?',
      answer:
        'Un mode qui explore une question dans de nombreuses sources publiques, en arrière-plan, et rédige un long rapport avec la liste de ses sources.',
    },
    {
      question: 'Combien de temps dure une tâche ?',
      answer:
        'En général quelques minutes, pas quelques secondes. Vous pouvez continuer à utiliser ClawAI entre-temps, et le rapport terminé reste sur votre page de recherche approfondie.',
    },
    {
      question: 'Lit-elle tous les sites ?',
      answer:
        'Non. Elle lit le web public : actualités en plusieurs langues, forums, blogs et publications publiques. Le contenu privé ou derrière une connexion lui échappe, et le rapport liste ce qui n’a pas pu être ouvert.',
    },
    {
      question: 'Quel modèle rédige le rapport ?',
      answer:
        'Le modèle de chat que vous avez choisi, de la même façon que pour n’importe quelle conversation.',
    },
    {
      question: 'Puis-je retrouver mes anciens rapports ?',
      answer:
        'Oui. Ils restent sur la page de recherche approfondie, où vous pouvez les chercher, les filtrer, les ouvrir et les exporter.',
    },
    {
      question: 'Combien ça coûte ?',
      answer:
        'Chaque forfait inclut un nombre de tâches par mois, affiché en direct dans la section des forfaits de cette page et sur la page des tarifs. Le prix vous est annoncé avant toute tâche non incluse.',
    },
  ],
  costAnswerPaid:
    "Chaque rapport est payé avec votre crédit, sur une offre payante, jusqu'à une limite que vous acceptez avant le démarrage. Les montants actuels et le coût d'une annulation sont affichés sur cette page.",
  closingTitle: 'Posez la question qui demande plus qu’une recherche',
  closingBody:
    'Lancez une recherche approfondie depuis un chat ou depuis sa page, puis reprenez votre journée.',
};

export const FR_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Recherche approfondie dans ClawAI : de longs rapports sourcés, en plusieurs langues',
  description:
    'Posez une grande question : ClawAI la recherche en arrière-plan dans de nombreuses sources publiques et langues, puis rédige un long rapport avec la liste de ses sources et de ce qu’il n’a pas pu ouvrir.',
  keywords: [
    'recherche approfondie',
    'rapport de recherche IA',
    'rapport de recherche sourcé',
    'recherche multilingue',
  ],
};
