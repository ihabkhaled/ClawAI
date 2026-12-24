import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (fr). Shape and rules: `VideoInChatMarketingDictionary`. */
export const FR_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: 'Voix et vidéo dans le chat',
  title: 'Demandez une vidéo ou une voix off dans un chat et recevez un fichier',
  intro:
    'Décrivez ce que vous voulez dans une discussion normale. Le modèle que vous choisissez, comme Claude, GPT ou Gemini, écrit le script et la liste des scènes et dirige le travail, et des modèles vidéo et voix partenaires créent les images et la parole. Vous obtenez une vidéo de 60 secondes maximum, avec une voix si vous en avez demandé une.',
  scopeNote:
    'Jusqu’à 60 secondes aujourd’hui, une limite qui pourra être relevée. Les scènes filmées sont créées par des modèles partenaires : une scène peut donc être ratée et certaines demandes sont refusées.',
  openCta: 'Ouvrir un chat',
  signUpCta: 'Créer un compte gratuit',
  getsCta: 'Voir ce que vous obtenez',
  pricingCta: 'Voir les offres et les prix',
  teaserCta: 'Voir comment fonctionnent la voix et la vidéo dans le chat',
  teaserBody:
    'Demandez une vidéo dans une discussion. Le modèle que vous choisissez l’écrit et la dirige, des modèles partenaires la filment et la font parler, et vous obtenez un fichier de 60 secondes maximum.',
  sectionNavLabel: 'Sur cette page',
  getsTitle: 'Ce que vous obtenez',
  getsIntro: 'Une courte vidéo et une voix, à partir d’une demande en mots simples.',
  gets: [
    {
      title: 'Le modèle que vous choisissez écrit et dirige',
      body: 'Le modèle que vous choisissez, comme Claude, GPT ou Gemini, transforme votre demande en script et en liste de scènes, décide de l’aspect de chaque scène et garde les éléments cohérents du début à la fin.',
    },
    {
      title: 'Des modèles partenaires filment',
      body: 'Pour les scènes qui doivent avoir l’air filmées, des modèles vidéo partenaires créent les images selon les indications du modèle que vous choisissez. ClawAI choisit un modèle partenaire pour la tâche.',
    },
    {
      title: 'Une voix pour votre vidéo',
      body: 'Demandez un narrateur : un modèle de voix partenaire dit le texte, dans la langue demandée lorsque cette voix la prend en charge, puis il est posé sur la vidéo.',
    },
    {
      title: 'Des vidéos dessinées aussi',
      body: 'Pour une explication, un graphique ou un format titre et texte, ClawAI peut dessiner lui-même la vidéo à partir de texte, d’images et de graphiques, avec des sous-titres lorsqu’elle a une voix.',
    },
    {
      title: 'Large, vertical ou carré',
      body: 'Demandez le format de destination, large, vertical ou carré, partout où le modèle qui la produit prend ce format en charge.',
    },
  ],
  stepsTitle: 'Comment une vidéo est faite',
  stepsIntro: 'Quatre étapes, toutes dans le chat.',
  steps: [
    {
      title: 'Vous demandez',
      body: 'Écrivez le sujet de la vidéo, son public et sa durée, comme vous le diriez à une personne.',
    },
    {
      title: 'Le modèle planifie',
      body: 'Le modèle que vous choisissez écrit le script et les scènes et décide ce qui est filmé et ce qui est dessiné.',
    },
    {
      title: 'Les scènes sont créées',
      body: 'Les modèles partenaires filment les scènes filmées, ClawAI dessine les autres, et une voix est créée si vous l’avez demandée.',
    },
    {
      title: 'Assemblage et livraison',
      body: 'Les scènes, la voix et l’éventuelle musique sont assemblées en un seul fichier que vous lisez et téléchargez dans le chat.',
    },
  ],
  kindsTitle: 'Filmée et dessinée',
  kindsIntro: 'Deux types de vidéo, et vous pouvez demander l’un ou l’autre.',
  kinds: [
    {
      title: 'Filmée',
      body: 'Des scènes qui ressemblent à des images tournées, créées par des modèles vidéo partenaires. C’est ce que donne « fais une vidéo sur… » par défaut.',
    },
    {
      title: 'Dessinée',
      body: 'Texte, images et graphiques animés par ClawAI. À utiliser sur demande, dans l’offre gratuite ou quand le tournage n’est pas possible.',
    },
  ],
  honestTitle: 'Limites honnêtes',
  honest: [
    {
      title: '60 secondes au plus',
      body: 'C’est la vidéo la plus longue aujourd’hui. La limite est un réglage que nous pouvons relever ; nous mettrons cette page à jour alors.',
    },
    {
      title: 'Toutes les scènes ne réussissent pas',
      body: 'Les scènes filmées viennent de modèles partenaires, et un modèle peut se tromper sur un détail. Regardez le résultat avant de le publier.',
    },
    {
      title: 'Certaines demandes sont refusées',
      body: 'Nous refusons les contenus sexuels impliquant des personnes réelles, ainsi que tout contenu sexuel, abusif ou d’exploitation impliquant des mineurs. Les modèles partenaires appliquent en plus leurs propres filtres.',
    },
    {
      title: 'Les vidéos gratuites portent notre carte de fin',
      body: 'Une vidéo créée avec l’offre gratuite se termine par une courte carte ClawAI.',
    },
  ],
  costTitle: 'Ce que cela coûte',
  costIntro:
    'Les forfaits payants paient la vidéo avec leur crédit. La vidéo dessinée mensuelle du forfait Gratuit est incluse. Les prix exacts et les quotas des forfaits sont sur la page des tarifs.',
  cost: [
    {
      title: 'Prix selon la durée et la qualité',
      body: 'Une vidéo plus longue ou plus nette coûte plus. Un gros travail affiche son prix avant de démarrer, et vous décidez de continuer ou non.',
    },
    {
      title: 'Les offres payantes utilisent des crédits',
      body: 'Chaque offre payante peut créer de la vidéo avec ses crédits. L’offre gratuite inclut une petite vidéo dessinée par mois.',
    },
    {
      title: 'Une scène ratée peut être retentée',
      body: 'Si une scène échoue, ClawAI peut la retenter à ses frais, dans des limites que nous fixons, dont une limite quotidienne.',
    },
  ],
  faqTitle: 'Questions',
  faq: [
    {
      question: 'Que sont la voix et la vidéo dans le chat ?',
      answer:
        'Un moyen de demander une courte vidéo, avec ou sans voix, dans une discussion normale. Le modèle que vous choisissez l’écrit et la dirige, et des modèles partenaires créent les images et la parole.',
    },
    {
      question: 'Quelle peut être la durée d’une vidéo ?',
      answer:
        'Jusqu’à 60 secondes aujourd’hui. Si vous n’indiquez pas la durée, ClawAI en fait une courte.',
    },
    {
      question: 'Qui filme la vidéo ?',
      answer:
        'Des modèles vidéo partenaires filment les scènes selon les indications du modèle que vous choisissez. ClawAI choisit le modèle pour la tâche.',
    },
    {
      question: 'Puis-je avoir une vidéo sans tournage ?',
      answer:
        'Oui. Demandez une vidéo dessinée et ClawAI anime lui-même texte, images et graphiques.',
    },
    {
      question: 'Quelles offres peuvent créer de la vidéo ?',
      answer:
        'Les offres payantes créent de la vidéo avec leurs crédits et l’offre gratuite inclut une petite vidéo dessinée par mois. Les chiffres actuels sont sur la page des tarifs.',
    },
    {
      question: 'Que se passe-t-il si je n’ai pas assez de crédit ?',
      answer:
        'La vidéo n’est pas lancée et le chat vous dit clairement d’ajouter du crédit puis de redemander.',
    },
  ],
  demoTitle: 'Des vidéos créées dans le chat ClawAI',
  demoIntro:
    'Les deux ont été créées par une simple demande dans un chat. Elles sont montrées telles qu’elles sont sorties, avec leur son et leurs sous-titres.',
  filmedDemoTitle: 'Filmée, deux scènes, voix en arabe',
  filmedDemoBody:
    'La mer au coucher du soleil et une tasse de café sur une table, avec une courte voix off en arabe égyptien et des sous-titres.',
  drawnDemoTitle: 'Dessinée, 15 secondes, voix en anglais',
  drawnDemoBody:
    'Une explication de la formation de la pluie, dessinée avec du texte et des formes, avec une voix, de la musique et des sous-titres.',
  transcriptLabel: 'Ce qui est dit',
  shotsTitle: 'La carte vidéo dans le chat',
  filmedShotAlt:
    'Carte vidéo dans un chat ClawAI marquée Filmée et Prête, avec un lecteur montrant une plage au coucher du soleil, un bouton de téléchargement et toutes les étapes cochées.',
  filmedShotCaption:
    'Une vidéo filmée : vous voyez chaque étape et chaque plan, puis vous la lisez ou la téléchargez.',
  drawnShotAlt:
    'Carte vidéo dans un chat ClawAI marquée Dessinée et Prête, avec un lecteur montrant le titre How Rain Forms, un bouton de téléchargement et les étapes.',
  drawnShotCaption: 'Une vidéo dessinée : la même carte, sans étape de tournage.',
  closingTitle: 'Dites à un chat quoi filmer',
  closingBody: 'Décrivez la vidéo voulue et recevez-la sous forme de fichier, 60 secondes au plus.',
};

export const FR_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Voix et vidéo dans le chat ClawAI : une vidéo de 60 secondes au plus',
  description:
    'Demandez une vidéo ou une voix off dans une discussion. Le modèle que vous choisissez l’écrit et la dirige, des modèles partenaires la filment et la font parler, et vous obtenez un fichier de 60 secondes maximum.',
  keywords: ['vidéo IA depuis le chat', 'voix off IA', 'texte en vidéo'],
};
