import type { DeepResearchHubLocaleTranslation } from '@/types/deep-research-hub-i18n.types';

export const deepResearchHubFr: DeepResearchHubLocaleTranslation = {
  title: 'Réglages de la recherche approfondie',
  description:
    'L’interrupteur, les limites des tâches et la liste de contrôle de lancement de la recherche approfondie, au même endroit.',
  nav: 'Réglages de la recherche approfondie',
  sidebarOff: 'Désactivé',
  state: {
    off: 'Désactivé',
    admins: 'Admins uniquement',
    everyone: 'Tout le monde',
  },
  availability: {
    title: 'Qui peut utiliser la recherche approfondie',
    current: 'Maintenant : {state}',
    off: 'Désactivé',
    offHint:
      'Personne ne peut lancer de tâche. Les admins voient toujours l’entrée du menu, marquée Désactivé.',
    admins: 'Admins uniquement',
    adminsHint:
      'Les admins voient et utilisent tout. Les autres ne voient rien, comme lorsque c’est désactivé.',
    everyone: 'Tout le monde',
    everyoneHint: 'Chaque utilisateur dont le forfait le permet.',
    lowerHint:
      'Baisser ce réglage arrête les tâches en cours des autres à leur prochaine étape. Elles gardent ce qu’elles ont trouvé.',
  },
  readiness: {
    title: 'Prêt à lancer ?',
    ready: 'Tout le nécessaire est en place.',
    notReady: 'Il manque encore quelque chose.',
    ok: 'Fait',
    todo: 'Manquant',
    unknown: 'Vérification',
    keys: 'Clés de fournisseurs enregistrées : {stored} sur {total} fournisseurs',
    models: 'Modèles définis : {set} sur {total} (planificateur, notes, rédacteur du rapport)',
    worker: 'Le worker de tâches tourne',
    workerNever: 'Le worker de tâches ne s’est pas encore signalé',
    workerDown: 'Le worker de tâches est silencieux depuis {time}',
    switch: 'Interrupteur principal : {state}',
  },
  links: {
    title: 'Où se trouve chaque chose',
    open: 'Ouvrir',
    price: 'Prix d’une tâche supplémentaire',
    priceValue: '{price} par tâche au-delà du forfait',
    researchSettings: 'Réglages du registre de recherche',
    researchSettingsValue:
      '{count} réglages, {changed} modifiés par rapport à la valeur par défaut',
    models: 'Modèles du planificateur, des notes et du rapport',
    modelsValue: '{set} sur {total} définis (Smart router, Modèles d’assistance)',
    keys: 'Clés d’API des fournisseurs',
    keysValue: 'Clés enregistrées : {stored} sur {total} fournisseurs',
    catalogue: 'Catalogue de sources',
    catalogueValue: 'Les plateformes et sources que la recherche peut lire',
    dashboard: 'Tableau de bord de la recherche approfondie',
    dashboardValue: 'File d’attente, couverture, dépenses et chaque tâche',
    plans: 'Chiffres des forfaits',
    plansValue: 'Tâches mensuelles et prix par forfait (Admin, Forfaits)',
  },
  publicSwitch: {
    title: 'Afficher la recherche approfondie sur les forfaits et les prix',
    hint: 'Activé, les pages de facturation et de tarifs affichent la ligne de recherche approfondie de chaque forfait. Laissez désactivé jusqu’au lancement.',
    label: 'Afficher sur les forfaits et les prix',
    saved: 'Enregistré.',
    saveFailed: 'Impossible d’enregistrer ce changement.',
    readOnly: 'Vous voyez cet interrupteur mais ne pouvez pas le modifier.',
    loadFailed: 'Impossible de lire ce réglage.',
  },
  movedCard: {
    title: 'Les réglages de la recherche approfondie ont déménagé',
    body: 'L’interrupteur, les limites des tâches et la liste de lancement sont désormais sur une seule page.',
    open: 'Ouvrir les réglages de la recherche approfondie',
  },
  offNotice: {
    title: 'La recherche approfondie est désactivée',
    body: 'Tant qu’elle est désactivée, seuls les admins voient cette page. Activez-la dans les réglages de la recherche approfondie.',
    open: 'Ouvrir l’interrupteur',
  },
  previewNotice: {
    title: 'Admins uniquement',
    body: 'Pour l’instant, seuls les admins peuvent voir et utiliser la recherche approfondie. Les autres utilisateurs ne voient rien.',
    open: 'Ouvrir les réglages de la recherche approfondie',
  },
  settingsCard: {
    title: 'Recherche approfondie',
    description: 'Recherche longue avec un rapport rédigé et ses sources.',
    open: 'Ouvrir la recherche approfondie',
  },
  scopes: {
    label: 'Zone de réglages',
  },
};
