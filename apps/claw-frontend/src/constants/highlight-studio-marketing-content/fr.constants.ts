import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

/**
 * The French copy of the public Highlight Studio page. Every claim mirrors the English file
 * (`en.constants.ts`); no price, plan allowance or new claim is added here.
 */
export const FR_HIGHLIGHT_STUDIO_MARKETING_CONTENT: HighlightStudioMarketingDictionary = {
  eyebrow: 'Nouveau dans ClawAI : Highlight Studio',
  title: 'D’une longue vidéo à ses meilleurs clips courts',
  intro:
    'Collez le lien d’une longue vidéo enregistrée, depuis YouTube ou l’une des nombreuses autres plateformes que nous prenons en charge. Les serveurs de ClawAI analysent chaque image et toute la bande-son, et les modèles d’IA que vous choisissez étudient les moments les plus forts, avec l’aide d’une recherche web sur le sujet. Vous obtenez de courts clips, chacun avec un titre, une description et des tags dans votre langue, prêts à copier et à télécharger.',
  launchNote:
    'Les extraits sont les meilleurs sur une vidéo narrée. Dans une parole non écrite, comme une interview, un podcast ou une émission en direct, un extrait peut commencer ou finir au milieu d’une phrase.',
  heroAlt:
    'Une tâche terminée dans ClawAI : trois clips, chacun avec un bouton de téléchargement ainsi qu’un titre, une description et des tags avec leurs boutons de copie.',
  screenshotNote:
    'Vraies captures d’écran de l’application en anglais, issues d’essais sur une vidéo scientifique. Images de la vidéo : NASA Science. La NASA ne cautionne pas ClawAI.',
  openCta: 'Ouvrir Highlight Studio',
  signUpCta: 'Créer un compte gratuit',
  howItWorksCta: 'Voir comment ça marche',
  teaserCta: 'Voir comment fonctionne Highlight Studio',
  teaserBody:
    'Collez le lien d’une longue vidéo, choisissez vos juges IA et obtenez des clips courts, chacun avec un titre, une description et des tags dans votre langue, à copier et télécharger.',
  sectionNavLabel: 'Sur cette page',
  stepsTitle: 'Comment ça marche, en cinq étapes',
  stepsIntro:
    'D’un lien collé à des clips prêts à publier. Les images sont de vraies captures d’écran de l’application.',
  steps: [
    {
      title: 'Collez le lien d’une longue vidéo',
      body: 'Utilisez une vidéo enregistrée sur YouTube ou sur une autre plateforme prise en charge. La durée maximale dépend de votre formule, et cette limite s’affiche avant de commencer. ClawAI vérifie qu’il peut lire la vidéo avant que quoi que ce soit ne démarre.',
    },
    {
      title: 'Choisissez 3 à 5 modèles d’IA',
      body: 'Sélectionnez les modèles qui jugeront votre vidéo parmi ceux de votre formule. Tous conviennent : les modèles qui voient les images sont signalés dans la liste et reçoivent aussi des images des moments les plus forts. Avec la formule Free, vous en choisissez 3.',
    },
    {
      title: 'Définissez vos clips',
      body: 'Indiquez combien de clips vous voulez, jusqu’à la limite de votre formule, quels types de moments chercher, en portrait, en paysage ou les deux, et la langue des titres. Avant de commencer, vous voyez une estimation du coût, ou que ClawAI prend la vidéo en charge.',
    },
    {
      title: 'Laissez ClawAI trouver les moments',
      body: 'Nos serveurs analysent chaque image et le son du début à la fin. Vos modèles étudient ensuite les moments les plus forts, avec une recherche web sur le sujet, et leurs jugements sont réunis en un seul classement.',
    },
    {
      title: 'Copiez, téléchargez, publiez',
      body: 'Chaque clip arrive avec un titre, une description et une ligne de tags séparés par des virgules, chacun avec son bouton de copie. Téléchargez les clips et publiez-les vous-même.',
    },
  ],
  platformsCta: 'Voir les plateformes prises en charge',
  momentsTitle: 'Choisissez ce qui compte comme un temps fort',
  momentsIntro:
    'Combinez les types de moments qui conviennent à votre vidéo, et ajoutez un ensemble pensé pour le jeu vidéo, le sport, l’actualité, la tech, les talk-shows ou les spectacles en direct.',
  moments: [
    {
      title: 'Meilleures actions et meilleures scènes',
      body: 'L’action qui marque, le grand final et les scènes dont tout le monde parle ensuite.',
    },
    {
      title: 'Les moments les plus drôles',
      body: 'Blagues, réactions, ratés et moments que personne n’avait vus venir.',
    },
    {
      title: 'Plus fort potentiel viral',
      body: 'Les moments que les modèles jugent les plus susceptibles de capter l’attention à eux seuls. C’est leur avis, pas une prévision de vues.',
    },
    {
      title: 'Les plus stylés et les plus intenses',
      body: 'Actions décisives, situations limites et gestes assurés sous pression.',
    },
    {
      title: 'Émouvants et surprenants',
      body: 'Grandes réactions, révélations et rebondissements qui changent l’histoire.',
    },
    {
      title: 'Instructifs et à citer',
      body: 'Points clés, citations à partager et conseils pratiques tirés de conférences, de l’actualité et de vidéos tech.',
    },
  ],
  momentsNote:
    'Une vidéo ne contient pas forcément assez de moments forts de chaque type choisi : vous pouvez donc obtenir moins de clips que demandé. ClawAI ne comble jamais la sélection avec des clips faibles.',
  analysisTitle: 'Comment une longue vidéo est lue',
  analysisIntro: 'Trois choses se passent avant qu’un seul clip ne soit découpé.',
  analysis: [
    {
      title: 'Chaque image et toute la bande-son, sur nos serveurs',
      body: 'Les serveurs de ClawAI parcourent chaque image de la vidéo et son son du début à la fin, en repérant le mouvement, les changements de scène et les variations du son, et les paroles sont transcrites.',
    },
    {
      title: 'Une recherche web sur le sujet',
      body: 'ClawAI cherche sur le web de quoi parle la vidéo, par exemple le jeu, le match, l’événement ou le produit, pour que les modèles sachent qui est qui et à quoi ressemble un grand moment.',
    },
    {
      title: 'Vos modèles jugent les moments les plus forts',
      body: 'Les meilleurs candidats sont confiés aux 3 à 5 modèles que vous avez choisis. Chacun les juge de son côté, à partir de ce qui est dit, des notes de ClawAI sur l’image et de la recherche (un modèle qui voit les images en reçoit aussi), et ClawAI réunit leurs notes en un seul classement.',
    },
  ],
  analysisNote:
    'Les modèles d’IA ne regardent pas chaque image : ils étudient les moments les plus forts que l’analyse repère. Un moment très court ou très calme peut encore passer inaperçu, et les résultats du web peuvent être faux ou dépassés : vérifiez les noms et les faits avant de publier.',
  outputTitle: 'Chaque clip arrive prêt à publier',
  outputIntro:
    'Chaque clip est une courte vidéo accompagnée de tout ce qu’il faut pour la publier.',
  output: [
    {
      title: 'Portrait, paysage ou les deux',
      body: 'Obtenez des clips 9:16 pour le téléphone, des clips 16:9 pour les écrans larges, ou les deux versions de chaque clip. Quand le format diffère de la source, l’image entière reste visible sur un fond flou ; elle peut paraître petite sur un téléphone, vérifiez donc chaque clip avant de le publier.',
    },
    {
      title: 'Un titre et une description dans votre langue',
      body: 'Rédigés d’après ce qui se passe vraiment dans le clip et d’après la recherche sur le sujet, dans la langue que vous choisissez parmi les 13 langues de l’application.',
    },
    {
      title: 'Des tags prêts à coller',
      body: 'Une ligne de tags séparés par des virgules, prête à coller sur YouTube ou partout où vous publiez.',
    },
    {
      title: 'Boutons de copie et téléchargements',
      body: 'Copiez chaque titre, chaque description et chaque ligne de tags en un clic, et téléchargez chaque clip pour le garder ou le publier vous-même.',
    },
  ],
  limitsTitle: 'Bon à savoir',
  limits: [
    {
      title: 'Conçu pour les longs enregistrements',
      body: 'La durée possible d’une vidéo dépend de votre formule. Ce que permet votre formule, comme la vidéo la plus longue, le nombre de clips et le nombre de tâches que vous pouvez lancer, s’affiche avant de commencer.',
    },
    {
      title: 'Des vidéos publiques que le serveur peut lire',
      body: 'Les vidéos privées ne peuvent pas être lues, et une plateforme peut refuser un serveur même pour une vidéo publique. ClawAI vérifie le lien et vous prévient avant que quoi que ce soit ne démarre.',
    },
    {
      title: 'Téléchargement pendant 4 heures',
      body: 'Les clips, miniatures, sous-titres, titres, descriptions et tags sont téléchargeables pendant 4 heures après la fin de la tâche. Ensuite ils sont supprimés définitivement, et les obtenir à nouveau demande une nouvelle tâche que vous payez à nouveau. La copie de la vidéo source est elle aussi supprimée de nos serveurs d’ici là.',
    },
    {
      title: 'Les longues vidéos prennent du temps',
      body: 'Ce n’est pas instantané. Une longue vidéo demande un certain temps de traitement, et vous pouvez suivre chaque étape de la tâche pendant qu’elle avance.',
    },
    {
      title: 'Relisez avant de publier',
      body: 'L’IA peut se tromper : une coupe peut commencer un peu trop tôt ou trop tard, un moment peut manquer et un titre peut écorcher un nom. Vérifiez chaque clip et chaque ligne de texte avant de publier.',
    },
    {
      title: 'Prix selon la durée, les clips produits et l’usage des modèles',
      body: 'Le prix dépend de la durée de la vidéo source, du nombre de versions de clips produites et des modèles que vous choisissez. Avant de commencer, vous voyez une estimation du coût, ou que ClawAI prend la vidéo en charge, et une tâche qui coûterait plus que ce que vous avez approuvé se met en pause et vous demande d’abord. La page de la tâche montre ce qui a été prélevé sur votre solde.',
    },
    {
      title: 'Avec la formule Free',
      body: 'ClawAI paie les modèles d’IA qui jugent votre vidéo et rédigent ses textes. Les vidéos Free ont des limites plus basses et partagent un budget quotidien fixé par ClawAI : une fois épuisé, il faudra peut-être réessayer un autre jour.',
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    {
      question: 'Qu’est-ce que Highlight Studio ?',
      answer:
        'Un outil de ClawAI qui transforme une longue vidéo enregistrée en courts clips de ses temps forts, chacun avec un titre, une description et des tags suggérés dans votre langue, prêts à copier et à télécharger.',
    },
    {
      question: 'Quelles vidéos puis-je utiliser ?',
      answer:
        'Une vidéo enregistrée sur YouTube ou sur l’une des nombreuses autres plateformes que nous prenons en charge. La durée maximale dépend de votre formule. ClawAI vérifie le lien avant le début de la tâche, et les vidéos privées ne peuvent pas être lues. Vous pouvez aussi téléverser un fichier vidéo depuis votre ordinateur.',
    },
    {
      question: 'Un modèle d’IA regarde-t-il chaque image ?',
      answer:
        'Non. Nos serveurs analysent chaque image et toute la bande-son pour trouver les moments qui ressortent. Les 3 à 5 modèles que vous choisissez étudient ensuite de près ces moments les plus forts, avec la recherche sur le sujet.',
    },
    {
      question: 'Combien de clips vais-je obtenir ?',
      answer:
        'C’est vous qui choisissez, jusqu’à la limite de votre formule. Si la vidéo ne contient pas assez de moments forts des types choisis, vous obtenez moins de clips plutôt que des clips faibles.',
    },
    {
      question: 'Dans quelles langues sont les titres, les descriptions et les tags ?',
      answer:
        'Dans la langue que vous choisissez : anglais, arabe, allemand, espagnol, persan, français, hindi, italien, japonais, portugais, russe, thaï ou chinois. Chacun a son bouton de copie.',
    },
    {
      question: 'ClawAI peut-il envoyer les clips sur ma chaîne YouTube ?',
      answer:
        'Pas encore. L’envoi vers votre propre chaîne YouTube n’est pas disponible aujourd’hui. Téléchargez vos clips et publiez-les vous-même. Quand l’envoi ouvrira, vous pourrez aussi programmer vos clips pour qu’ils deviennent publics l’un après l’autre. La publication sur TikTok n’est pas encore disponible non plus.',
    },
    {
      question: 'Dois-je être propriétaire de la vidéo ?',
      answer:
        'Vous devez avoir le droit de l’utiliser. Pouvoir coller un lien ne vous donne pas le droit de réutiliser une vidéo : utilisez seulement des vidéos qui vous appartiennent ou que vous êtes autorisé à utiliser.',
    },
    {
      question: 'Combien de temps puis-je télécharger mes clips ?',
      answer:
        'Pendant 4 heures après la fin de la tâche. Ensuite les clips et leurs textes sont supprimés définitivement, et pour les obtenir à nouveau vous lancez une nouvelle tâche et payez à nouveau. Avec l’offre Free, une nouvelle tâche utilise aussi l’une de vos tâches mensuelles. La copie de la vidéo source est supprimée de nos serveurs dans le même délai.',
    },
    {
      question: 'Combien ça coûte ?',
      answer:
        'Le prix comporte trois parts : chaque minute de vidéo source, chaque version de clip produite et l’usage des modèles que vous choisissez. Avant le début de la tâche, vous voyez une estimation du coût, ou que ClawAI prend la vidéo en charge. Avec la formule Free, ClawAI paie les modèles d’IA. La page de la tâche montre ensuite ce qui a réellement été prélevé sur votre solde.',
    },
    {
      question: 'Mes clips vont-ils devenir viraux ?',
      answer:
        'Personne ne peut le promettre. « Plus fort potentiel viral » est l’avis des modèles sur les moments qui ressortent ; les vues dépendent de votre public et de la plateforme.',
    },
  ],
  closingTitle: 'Votre prochaine longue vidéo, en courts clips',
  closingBody:
    'Collez un lien, choisissez vos modèles et les moments que vous voulez, et obtenez des clips avec des titres, des descriptions et des tags prêts à publier.',
};

/** French SEO copy for the page. */
export const FR_HIGHLIGHT_STUDIO_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Highlight Studio : des clips de temps forts par IA à partir de longues vidéos',
  description:
    'Collez le lien d’une longue vidéo et obtenez ses meilleurs moments en courts clips portrait ou paysage, chacun avec un titre, une description et des tags dans votre langue, prêts à copier et à télécharger.',
  keywords: [
    'clips de temps forts par IA',
    'longue vidéo en clips courts',
    'créer des temps forts vidéo',
    'clips verticaux à partir de longues vidéos',
    'titres et tags vidéo par IA',
  ],
};
