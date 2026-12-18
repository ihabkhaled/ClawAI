import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

export const researchCatalogToolsFr: ResearchCatalogToolsTranslation = {
  importer: {
    title: 'Importer des résultats de sondage',
    hint: 'Collez les résultats de l’outil de sondage ou choisissez un fichier : un objet JSON par ligne, ou un document avec une liste "sites". Jusqu’à 500 sites. Le contenu passe une analyse de sécurité avant toute lecture ou tout stockage, et l’import est consigné dans le journal d’audit.',
    pasteLabel: 'Résultats',
    pastePlaceholder: '{"domain":"example.com","verdict":"READ_FEED"}',
    fileLabel: 'Ou choisissez un fichier',
    preview: 'Aperçu',
    importNow: 'Importer',
    clear: 'Effacer',
    working: 'Vérification…',
    summary: '{count} sites vérifiés : {known} sont dans le catalogue, {unknown} n’y sont pas.',
    errorsFound: '{count} lignes posent un problème. Corrigez-les puis relancez l’aperçu.',
    lineProblem: 'Ligne {line} : {problem}',
    nothingToRead: 'Il n’y a encore rien à lire.',
    done: '{updated} sites mis à jour. {unknown} n’étaient pas dans le catalogue et ont été écartés.',
    unknownList: 'Absents du catalogue : {domains}',
    problems: {
      INVALID_JSON: 'Cette ligne n’est pas du JSON valide.',
      NOT_AN_OBJECT: 'Cette ligne n’est pas un objet de site.',
      DOMAIN_MISSING: 'Le domaine est absent ou n’est pas un nom de domaine.',
      VERDICT_INVALID: 'Le verdict est absent ou inconnu du catalogue.',
      DUPLICATE_DOMAIN: 'Ce domaine figure déjà sur une ligne précédente.',
      TOO_MANY_LINES: 'Plus de 500 sites. Envoyez le reste dans un second import.',
    },
    failures: {
      REFUSED: 'L’analyse de sécurité a refusé ce contenu. Rien n’a été stocké.',
      SCANNER_DOWN:
        'L’analyse de sécurité n’a pas pu répondre, donc rien n’a été stocké. Réessayez plus tard.',
      TOO_LARGE: 'C’est trop volumineux. Découpez-le en imports plus petits.',
      FAILED: 'L’import a échoué. Rien n’a été stocké.',
    },
  },
  probeRun: {
    title: 'Sonder tout le catalogue',
    description:
      'Le worker visite les sites sondés le plus anciennement, quelques-uns à la fois et poliment, et note ce qu’il peut lire. Les limites et l’option nocturne sont dans les paramètres, groupe "Source catalogue".',
    countryLabel: 'Seulement ce pays (facultatif)',
    start: 'Lancer un sondage',
    starting: 'Démarrage…',
    cancel: 'Annuler le sondage',
    progress: '{done} sites visités sur {total} : {readable} lisibles, {failed} illisibles.',
    noRuns: 'Aucun sondage n’a encore eu lieu.',
    startFailed:
      'Le sondage n’a pas pu démarrer. Un autre est peut-être en cours, ou aucun site ne correspond.',
    nightly: 'Lancé par le sondage nocturne',
    stopping: 'Arrêt après le lot en cours…',
    statuses: {
      QUEUED: 'En attente du worker',
      RUNNING: 'En cours',
      COMPLETED: 'Terminé',
      CANCELLED: 'Annulé',
      FAILED: 'Échec',
    },
  },
  block: {
    title: 'Bloqué pour toute lecture',
    description:
      'Un domaine ajouté ici, avec tous ses sous-domaines, est refusé aussitôt par tous les lecteurs. À utiliser pour les demandes de retrait. Ses lignes du catalogue sont désactivées et ses pages enregistrées supprimées.',
    domainLabel: 'Domaine',
    reasonLabel: 'Motif',
    referenceLabel: 'Référence de la demande (facultatif)',
    add: 'Bloquer ce domaine',
    remove: 'Lever le blocage',
    empty: 'Aucun domaine n’est bloqué.',
    loadFailed: 'La liste de blocage n’a pas pu être chargée.',
    exists: 'Ce domaine est déjà bloqué.',
    failed: 'La modification n’a pas été enregistrée.',
    columns: {
      domain: 'Domaine',
      reason: 'Motif',
      reference: 'Référence',
      added: 'Ajouté',
      actions: 'Actions',
    },
  },
};
