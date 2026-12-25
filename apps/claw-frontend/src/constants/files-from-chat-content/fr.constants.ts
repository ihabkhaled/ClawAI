import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const FR_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary:
    'Demandez en quelques mots d’écrire, convertir, couper, fusionner, traduire ou comparer des fichiers, et recevez un vrai fichier dans le chat.',
  page: {
    seo: {
      title: 'Créer, convertir et modifier des fichiers dans le chat',
      description:
        'Quelques mots suffisent pour recevoir un vrai fichier : nouveaux documents, conversions, coupes, fusions, texte tiré de scans, traduction de documents entiers et envoi que vous confirmez.',
      keywords: [
        'convertir des fichiers dans le chat',
        'convertisseur de fichiers IA',
        'modifier un document avec l’IA',
      ],
    },
    eyebrow: 'Fonctionnalité',
    title: 'Créer, convertir et modifier des fichiers dans le chat',
    summary:
      'Joignez un fichier ou partez de rien, dites en quelques mots ce que vous voulez, et un vrai fichier revient dans la conversation. ClawAI rédige de nouveaux fichiers, convertit et modifie les vôtres, et vous dit clairement quand ce n’est pas possible.',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: 'Quelques mots suffisent',
        paragraphs: [
          'Inutile d’écrire une longue consigne. ClawAI lit vos mots avec ce que vous avez joint et ce qui a été dit plus tôt dans le chat, en déduit le fichier, la tâche et le format, et vous indique ce qui a été choisi pour vous, par exemple un format que vous n’avez pas précisé.',
          'S’il manque un élément nécessaire, une seule question courte vous est posée. Si vous demandez un type impossible à créer, ClawAI le dit et cite les types possibles, au lieu de vous remettre un fichier simplement renommé.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: 'Rédiger un nouveau fichier',
        paragraphs: [
          'Décrivez le contenu et un modèle le rédige. Le code de ClawAI construit ensuite le fichier : un tableur a donc de vraies cellules et une présentation de vraies diapositives, et le modèle nomme le fichier dans votre langue.',
          'Toute réponse peut aussi être exportée en un clic en Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX ou ZIP. Un export n’est jamais décompté de vos fichiers quotidiens.',
        ],
        items: [
          {
            title: 'Documents et données',
            body: 'PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF et EPUB.',
          },
          {
            title: 'Agendas, contacts et sous-titres',
            body: 'ICS, VCF, SRT et VTT, ainsi que des notebooks (IPYNB), du LaTeX (TEX) et des formes 3D simples (STL).',
          },
          {
            title: 'Schémas et graphiques',
            body: 'Organigrammes, cartes mentales, frises chronologiques et graphiques tirés de vos chiffres, en PNG ou SVG.',
          },
          {
            title: 'Sites web et petits projets',
            body: 'Plusieurs fichiers dans un seul ZIP. Les liens et la syntaxe sont vérifiés, mais rien n’est installé ni exécuté.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: 'Convertir un fichier que vous avez déjà',
        paragraphs: [
          'Ce travail est fait par des convertisseurs, pas par un modèle qui retaperait votre fichier. Les lignes, l’image et le son viennent de votre propre fichier, et chaque résultat est rouvert et vérifié avant de vous parvenir.',
        ],
        items: [
          {
            title: 'Données et tableaux',
            body: 'CSV, TSV, JSON, YAML, XML, TOML, XLSX, ODS et Parquet, de l’un à l’autre, ou en sortie SQL.',
          },
          {
            title: 'Images',
            body: 'De PNG, JPG, WEBP, GIF, TIFF, BMP, HEIC ou SVG vers PNG, JPG, WEBP, GIF, TIFF, BMP, ICO ou un seul PDF.',
          },
          {
            title: 'Audio et courtes vidéos',
            body: 'MP3, WAV, M4A, OGG, OPUS et FLAC ; MP4, MOV, WEBM et MKV. Une vidéo peut aussi devenir un GIF, des images fixes ou seulement son audio.',
          },
          { title: 'Pages de PDF', body: 'Les pages en images PNG ou JPG, ou le texte en TXT.' },
          {
            title: 'Scans et photos de texte',
            body: 'TXT, Markdown, DOCX, un PDF dans lequel chercher, ou un tableau en XLSX ou CSV. Vous savez à quel point la lecture est sûre et quelles parties vérifier.',
          },
          {
            title: 'Archives',
            body: 'Regroupez des fichiers en ZIP, 7Z, TAR ou TAR.GZ. Un RAR peut être ouvert, pas créé.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: 'Modifier le fichier lui-même',
        paragraphs: [
          'Une modification change ce que vous avez demandé et laisse le reste intact. Si elle ne correspond à rien dans le fichier, ou pourrait viser plusieurs endroits, aucun fichier n’est créé et vous en êtes informé.',
        ],
        items: [
          {
            title: 'PDF',
            body: 'Fusionner, diviser, choisir, réordonner ou pivoter des pages, compresser, remplir un formulaire, ajouter un mot de passe ou retirer celui que vous connaissez.',
          },
          {
            title: 'Word, Excel et PowerPoint',
            body: 'Changez du texte, des cellules, des lignes ou des diapositives sur place. Les styles, images et graphiques que vous n’avez pas mentionnés restent tels quels.',
          },
          {
            title: 'Images',
            body: 'Redimensionner, recadrer, pivoter ou compresser, y compris jusqu’à un poids que vous indiquez.',
          },
          {
            title: 'Son et vidéo',
            body: 'Couper, assembler, rendre muet, redimensionner, compresser, ou changer la vitesse et le volume.',
          },
          {
            title: 'Tableaux',
            body: 'Filtrer, trier, supprimer les doublons, choisir les colonnes, fusionner ou diviser.',
          },
          {
            title: 'Archives',
            body: 'Extraire seulement les fichiers que vous nommez, ou protéger un ZIP ou un 7Z par un mot de passe.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: 'Traduire, comparer ou remplir en série',
        paragraphs: [
          'Certaines tâches dépassent une simple conversion. Celles-ci lisent le fichier entier et vous rendent un fichier, pas un long texte à copier.',
        ],
        items: [
          {
            title: 'Traduire un document entier',
            body: 'DOCX, XLSX, PPTX, SRT, VTT, TXT et Markdown gardent leur format et leur mise en forme. Un PDF traduit ne garde pas sa mise en page.',
          },
          {
            title: 'Comparer deux versions',
            body: 'Un rapport de ce qui a changé entre deux documents, tableaux ou fichiers texte.',
          },
          {
            title: 'Remplir un modèle à partir d’un tableau',
            body: 'Un document Word ou texte par ligne, ou un ZIP qui les contient tous. Les lignes qui n’ont pas pu être remplies sont listées.',
          },
          {
            title: 'Des images à une courte vidéo',
            body: 'Vos images dans l’ordre, avec un fichier audio si vous en ajoutez un.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: 'La remise, et les fichiers que vous avez déjà',
        paragraphs: [
          'Les fichiers terminés apparaissent dans le chat avec un bouton de téléchargement, et plusieurs résultats se téléchargent avec un seul bouton. Vous seul pouvez les télécharger.',
          'Vous pouvez demander à ClawAI de vous envoyer un fichier par e-mail ou de l’enregistrer dans votre Google Drive. Il ne peut aller qu’à l’adresse de votre compte ou dans votre propre Drive connecté, la carte affiche la destination, et rien ne part avant que vous appuyiez sur le bouton. L’e-mail ne fonctionne que là où l’envoi a été configuré.',
          'Demandez « le PDF de la semaine dernière » et ClawAI cherche dans vos fichiers par nom, type et date. Il est aussi possible de supprimer des fichiers, mais seulement ceux de la liste affichée, et seulement après votre oui.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: 'Vérifié avant de vous parvenir',
        paragraphs: [
          'Vos envois sont analysés contre les logiciels malveillants avant que quoi que ce soit ne les ouvre, et les fichiers terminés le sont encore avant d’être enregistrés. Si l’analyseur ne peut pas répondre, la tâche est refusée.',
          'Les conversions tournent dans un service séparé, sans accès à Internet, sans base de données et sans secrets. Les informations de lieu et d’appareil sont retirées des images, vidéos et PDF convertis, sauf si vous demandez de les garder.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: 'Les limites, dites clairement',
        paragraphs: [
          'Au-delà d’une limite, la tâche est refusée et vous voyez le chiffre. Rien n’est coupé sans vous prévenir. Ce sont les limites de départ, et la personne qui gère ClawAI peut les changer.',
          'Convertir, couper, fusionner et compresser en ZIP ne consomme aucun jeton en soi. Chaque forfait a pour cela son propre nombre quotidien. Les fichiers rédigés par un modèle ont un nombre quotidien distinct et utilisent aussi votre quota habituel. Une tâche échouée ne retire rien d’aucun des deux.',
        ],
        items: [
          {
            title: 'Une tâche',
            body: 'Jusqu’à 50 MB de fichiers. Un PDF peut compter jusqu’à 500 pages.',
          },
          {
            title: 'Vidéo',
            body: 'Jusqu’à 60 secondes, 25 MB et 720p. Un GIF dure jusqu’à 15 secondes.',
          },
          { title: 'Audio', body: 'Jusqu’à 5 minutes et 15 MB.' },
          {
            title: 'Scans',
            body: 'Jusqu’à 20 pages, en anglais, arabe, persan, français, allemand, espagnol, portugais, italien, russe, chinois, japonais, hindi, thaï, ourdou, hébreu, bengali, coréen ou vietnamien.',
          },
          {
            title: 'E-mail et Drive',
            body: 'Jusqu’à 10 MB par e-mail et 15 MB vers Google Drive.',
          },
          {
            title: 'Non disponible',
            body: 'Aucune conversion de fichiers Word, Excel ou PowerPoint en PDF ne garde la mise en page. ClawAI ne crée ni programmes ni archives RAR, et ne casse ni les mots de passe ni les protections contre la copie. Il ne peut pas modifier le gras, les polices, les couleurs, les bordures, les formats de nombre ni aucune autre mise en forme d’un fichier Office existant. Supprimer une ligne d’un classeur ne laisse pas de ligne vide : les lignes du dessous remontent et les formules suivent. Si ce n’est pas possible sans risque, rien n’est modifié, par exemple quand une formule lit à elle seule une cellule de cette ligne, ou que la feuille contient un tableau Excel, des commentaires ou un tableau croisé dynamique.',
          },
        ],
      },
    ],
    requestExamples: {
      heading: 'Ce que les gens écrivent, et ce qu’ils reçoivent',
      intro:
        'Un exemple dans chaque langue de ce site. Vous pouvez demander dans la langue où vous écrivez d’habitude.',
      givenLabel: 'Joint',
      madeLabel: 'Vous recevez',
      note: 'Ce sont des exemples, pas une liste fixe de commandes. Un modèle lit votre demande et peut mal la comprendre : vérifiez le fichier avant de vous y fier.',
      outcomes: {
        [Locale.EN]: {
          given: 'une photo d’iPhone (HEIC)',
          made: 'la même image en PNG, sans son lieu',
        },
        [Locale.AR]: { given: 'une courte vidéo', made: 'son audio en MP3' },
        [Locale.DE]: { given: 'un PDF', made: 'un PDF avec les pages 3 à 5 seulement' },
        [Locale.ES]: { given: 'un fichier CSV', made: 'un tableau XLSX avec les mêmes lignes' },
        [Locale.FA]: { given: 'une grande photo', made: 'un fichier plus léger de la même photo' },
        [Locale.FR]: { given: 'deux fichiers PDF', made: 'un seul PDF, dans l’ordre d’envoi' },
        [Locale.HI]: { given: 'une page scannée', made: 'un fichier TXT avec son texte' },
        [Locale.IT]: {
          given: 'une courte vidéo',
          made: 'ses 20 premières secondes en nouvelle vidéo',
        },
        [Locale.JA]: {
          given: 'deux versions d’un contrat',
          made: 'un rapport de ce qui a changé entre elles',
        },
        [Locale.PT]: { given: 'plusieurs fichiers', made: 'un ZIP qui les contient tous' },
        [Locale.RU]: {
          given: 'un document texte',
          made: 'une présentation PPTX rédigée à partir de lui',
        },
        [Locale.TH]: {
          given: 'un document Word',
          made: 'le même document en anglais, avec sa mise en forme',
        },
        [Locale.ZH]: {
          given: 'une photo d’un tableau imprimé',
          made: 'un tableau XLSX, avec la liste des cellules à vérifier',
        },
      },
    },
    faq: [
      {
        question: 'Quels types de fichiers ClawAI peut-il créer ?',
        answer:
          'Des documents et des données en PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF et EPUB ; des agendas, contacts et sous-titres en ICS, VCF, SRT et VTT ; des schémas en PNG ou SVG ; et des projets en ZIP. Pour toute autre demande, vous apprenez ce qui est possible à la place.',
      },
      {
        question: 'Peut-il transformer mon document Word en PDF ?',
        answer:
          'Pas avec la même mise en page. Le texte peut être remis en page dans un nouveau PDF, et ClawAI vous prévient que la présentation n’a pas été gardée. Pour une copie exacte, exportez le PDF depuis le logiciel qui a servi à faire le document.',
      },
      {
        question: 'Dois-je écrire en anglais ?',
        answer:
          'Non. Demandez dans la langue où vous écrivez d’habitude, en peu de mots ou longuement. Le site et les messages autour de vos fichiers existent en treize langues.',
      },
      {
        question: 'Convertir un fichier consomme-t-il mes jetons ?',
        answer:
          'La conversion elle-même, non. Convertir, couper, fusionner et compresser en ZIP se fait sans modèle et compte dans un nombre quotidien propre, qui dépend de votre forfait. Rédiger, traduire ou reformuler un fichier demande un modèle et utilise donc votre quota habituel.',
      },
      {
        question: 'Combien de temps puis-je télécharger un fichier ?',
        answer:
          'Un fichier rédigé par un modèle peut être téléchargé pendant une heure. Ensuite, ouvrez sa carte dans le chat pour le reconstruire. Les fichiers convertis et modifiés restent dans Fichiers, comme vos propres envois.',
      },
      {
        question: 'Que se passe-t-il quand une tâche échoue ?',
        answer:
          'Aucun fichier n’est créé, rien n’est retiré de votre nombre quotidien de fichiers, et le message dit pourquoi : le fichier est verrouillé, trop long, endommagé ou d’un type impossible à convertir.',
      },
    ],
    productNote:
      'Chaque demande est comparée à un seul tableau des tâches prises en charge : le modèle ne peut donc pas promettre un format qui n’existe pas.',
  },
};
