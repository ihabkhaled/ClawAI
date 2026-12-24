import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const FR_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'Nouveau dans ClawAI : connexions de plateformes',
  title: 'Demandez avec des mots simples. Connectez la plateforme nécessaire.',
  intro:
    "Écrivez un message normal dans n'importe quel mode de chat. Si la réponse a besoin d'une plateforme que vous n'avez pas encore connectée, ClawAI affiche une carte pour la connecter. Une fois connectée, ClawAI demande avant de lire votre compte et avant de modifier quoi que ce soit, et vous autorisez une fois ou toujours.",
  statusNote:
    "Les plateformes sont ajoutées une par une, après avoir passé nos tests. La liste dans l'application est celle qui fonctionne aujourd'hui. Cette page n'en cite aucune.",
  openCta: 'Ouvrir les connexions',
  signUpCta: 'Créer un compte gratuit',
  howItWorksCta: 'Voir comment ça marche',
  sectionNavLabel: 'Sur cette page',
  stepsTitle: 'Comment ça marche',
  stepsIntro: "Vous n'ouvrez jamais d'abord une page de réglages. La question vient en premier.",
  steps: [
    {
      title: 'Demandez normalement',
      body: 'Écrivez ce que vous voulez, court ou vague, dans votre langue. Vous ne nommez pas de plateforme et ne tapez pas de commande.',
    },
    {
      title: 'Connectez sur demande',
      body: "Si ClawAI a besoin d'une plateforme non connectée, une carte vous propose de la connecter. Vous vous identifiez sur la page de la plateforme, et ClawAI ne voit jamais votre mot de passe. Si vous refusez, ou si la carte reste en attente, la réponse est écrite sans la plateforme et le dit.",
    },
    {
      title: "Autorisez ce qu'il peut faire",
      body: 'La première fois que ClawAI lirait votre compte, et à chaque modification, il demande. Vous pouvez autoriser une fois, pour ce chat, toujours cet outil, ou refuser.',
    },
    {
      title: 'Recevez la réponse',
      body: "La même réponse se poursuit avec les données de la plateforme. Le compte reste connecté jusqu'à ce que vous le déconnectiez.",
    },
  ],
  asksTitle: "Il demande avant d'agir",
  asksIntro:
    'Lire des données privées et les modifier sont deux choses différentes, et ClawAI les traite différemment.',
  asks: [
    {
      title: 'Lire votre compte',
      body: 'La première fois, il demande. Les outils sans compte, comme la date ou une page web publique, ne demandent pas.',
    },
    {
      title: 'Modifier quelque chose',
      body: "Créer, modifier ou envoyer demande tant que vous n'avez pas autorisé cet outil. Dans une exécution Comparer ou Consensus, une question couvre toutes les réponses et la modification a lieu une fois.",
    },
    {
      title: 'Supprimer',
      body: 'Supprimer demande à chaque fois, quoi que vous ayez autorisé avant.',
    },
    {
      title: "Après un texte que vous n'avez pas écrit",
      body: "Une page web, un e-mail ou un ticket peut cacher des instructions. Dès qu'un tel texte est dans la conversation, chaque modification redemande, même pour un outil toujours autorisé.",
    },
  ],
  controlTitle: 'Vous gardez la main',
  controlIntro: 'Une page liste tout ce qui est connecté.',
  control: [
    {
      title: 'Demander, Toujours ou Jamais',
      body: "À régler par outil, ou pour toutes les lectures et toutes les modifications d'un coup.",
    },
    {
      title: 'Déconnectez quand vous voulez',
      body: 'La déconnexion demande confirmation, puis supprime la connexion. Les réglages du compte sur la plateforme peuvent aussi la révoquer.',
    },
    {
      title: 'Fils locaux uniquement',
      body: "Un fil qui reste sur votre appareil ne propose aucune plateforme, n'affiche aucune carte et n'envoie rien à l'extérieur.",
    },
  ],
  everywhereTitle: 'Dans chaque mode de chat',
  everywhereIntro: 'Les mêmes cartes fonctionnent partout où ClawAI vous répond.',
  everywhere: [
    {
      title: 'Chat normal',
      body: 'La carte apparaît dans la conversation et la réponse vous attend.',
    },
    {
      title: 'Comparer et Consensus',
      body: "Les réponses à la même question partagent une carte, et une modification s'exécute une fois.",
    },
    {
      title: 'Les autres modes',
      body: "Escalade et les autres laboratoires fonctionnent de la même façon. Réparer, Vérifier et les juges n'ont aucune plateforme, car ils ne font que réécrire ou noter une réponse.",
    },
  ],
  limitsTitle: 'Limites honnêtes',
  limits: [
    {
      title: 'Pas toutes les plateformes',
      body: "Certains éditeurs n'offrent aucune connexion hébergée qu'une application ordinaire puisse utiliser. Elles ne sont pas listées.",
    },
    {
      title: 'Configurées par un administrateur',
      body: "Certaines plateformes demandent une application créée une fois chez l'éditeur. D'ici là, on ne peut pas les connecter.",
    },
    {
      title: 'Votre offre',
      body: "Le nombre de plateformes et d'appels dont vous disposez dépend de votre offre. Voir la page des tarifs.",
    },
    {
      title: 'Seulement ce que votre compte permet',
      body: 'ClawAI ne peut faire que ce que votre compte sur la plateforme permet, et la plateforme peut être en panne ou changer.',
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    {
      question: 'ClawAI voit-il mon mot de passe ?',
      answer:
        "Non. Vous vous identifiez sur la page de la plateforme. ClawAI conserve un jeton d'accès scellé et ne le montre à personne.",
    },
    {
      question: 'ClawAI peut-il modifier mes données sans demander ?',
      answer:
        "Pas de lui-même. Une modification demande tant que vous n'autorisez pas l'outil, la suppression demande toujours, et un outil toujours autorisé redemande après un texte que vous n'avez pas écrit.",
    },
    {
      question: 'Et si je refuse ?',
      answer: 'La réponse est écrite sans la plateforme et le dit.',
    },
    {
      question: 'Quelles plateformes sont prises en charge ?',
      answer:
        "La liste dans l'application est celle qui fonctionne aujourd'hui. Nous ajoutons les plateformes une par une, après nos tests, donc cette page ne les liste pas.",
    },
    {
      question: "Puis-je l'arrêter ?",
      answer:
        "Oui. Appuyez sur Arrêter et l'exécution se termine. Déconnectez une plateforme pour retirer son accès.",
    },
    {
      question: 'Est-ce payant en plus ?',
      answer: 'Cela dépend de votre offre. Voir la page des tarifs.',
    },
  ],
  closingTitle: 'Essayez dans un message normal',
  closingBody: "Ouvrez un chat et demandez quelque chose qui nécessite l'un de vos comptes.",
};

export const FR_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Connexions de plateformes dans chaque chat : demander, connecter, autoriser | ClawAI',
  description:
    'Écrivez un message normal et ClawAI propose de connecter la plateforme nécessaire, puis demande avant de lire votre compte ou de modifier quoi que ce soit. Autorisez une fois ou toujours.',
  keywords: [
    'connexions de plateformes',
    'connecter des applications au chat IA',
    'autorisations du chat IA',
    'connexions MCP',
    'demander avant de lire',
  ],
};
