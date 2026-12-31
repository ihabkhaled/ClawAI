import {
  DEEP_RESEARCH_FAILED_TEXT,
  DEEP_RESEARCH_PART_DISAGREEMENTS,
  DEEP_RESEARCH_PART_SOURCES,
  DEEP_RESEARCH_PART_SUMMARY,
  DEEP_RESEARCH_PART_UNVERIFIED,
  DEEP_RESEARCH_PARTIAL_NOTE,
  DEEP_RESEARCH_SOURCE_GROUPS,
  DEEP_RESEARCH_SOURCES_ONLY_NOTE,
} from './deep-research.constants';
import {
  DEEP_RESEARCH_SURFACE_CARD_INTRO,
  DEEP_RESEARCH_SURFACE_CARD_NO_SOURCES,
  DEEP_RESEARCH_SURFACE_CARD_RUN_REFUSED,
} from './deep-research-surface.constants';

/**
 * Every fixed sentence code writes into a Deep research message, in one language. `coverage` holds the placeholders
 * {searches} {links} {read} {notOpened}; `coverageLanguages` holds {languages}. A heading is only ever text: nothing
 * reads it back (the card and the job page use the job's own fields and `partialReason`, never these words).
 */
export type DeepResearchReportText = {
  notice: string;
  noteLabel: string;
  headings: ReadonlyMap<string, string>;
  summary: string;
  disagreements: string;
  unverified: string;
  sources: string;
  coverage: string;
  coverageLanguages: string;
  /** Marks beside a source in the list, decided by code. `alsoStatedBy` is followed by source numbers. */
  primarySource: string;
  alsoStatedBy: string;
  /** The planned languages that gave nothing, by why (plan 6.4). A failed search is never "nothing found". */
  languagesNothing: string;
  languagesFailed: string;
  languagesSkipped: string;
  partial: string;
  addressRemoved: string;
  failed: string;
  /** Said after the sources-only notice and the refused card: the job was not counted and any payment went back. */
  notCounted: string;
  /** The Compare and lab card: done (intro), no sources found, models could not be asked. */
  cardIntro: string;
  cardNoSources: string;
  cardRunRefused: string;
  readHow: ReadonlyMap<string, string>;
  ownership: ReadonlyMap<string, string>;
};

/** Kept for the callers of the first, smaller table. */
export type DeepResearchSourcesOnlyText = DeepResearchReportText;

const KINDS = DEEP_RESEARCH_SOURCE_GROUPS.map((group) => group.type);
const READ_ROUTES = ['LIVE', 'FEED', 'API', 'VENDOR', 'ARCHIVE', 'SNIPPET'];
const OWNERSHIP = ['STATE', 'MAINSTREAM', 'INDEPENDENT', 'UNLABELLED'];

type Words = {
  notice: string;
  noteLabel: string;
  /** Official, academic, news agencies, news, reference, blogs, forums, social media, video, other. */
  headings: readonly string[];
  /** Summary, where sources disagree, what could not be verified, sources. */
  parts: readonly [string, string, string, string];
  coverage: string;
  coverageLanguages: string;
  languagesNothing: string;
  languagesFailed: string;
  languagesSkipped: string;
  partial: string;
  addressRemoved: string;
  failed: string;
  notCounted: string;
  /** Card intro, no sources found, run refused. */
  card: readonly [string, string, string];
  /** Read live, from its feed, through its API, through a reader service, archived copy, search snippet only. */
  readHow: readonly string[];
  /** State-run, mainstream, independent, not labelled. */
  ownership: readonly string[];
  /** Primary source, also stated by. */
  marks: readonly [string, string];
};

const mapOf = (keys: readonly string[], values: readonly string[]): ReadonlyMap<string, string> =>
  new Map(keys.map((key, index) => [key, values.at(index) ?? key]));

function textOf(words: Words): DeepResearchReportText {
  return {
    notice: `${words.notice} ${words.notCounted}`,
    noteLabel: words.noteLabel,
    headings: mapOf(KINDS, words.headings),
    summary: words.parts[0],
    disagreements: words.parts[1],
    unverified: words.parts[2],
    sources: words.parts[3],
    coverage: words.coverage,
    coverageLanguages: words.coverageLanguages,
    languagesNothing: words.languagesNothing,
    languagesFailed: words.languagesFailed,
    languagesSkipped: words.languagesSkipped,
    partial: words.partial,
    addressRemoved: words.addressRemoved,
    failed: words.failed,
    notCounted: words.notCounted,
    cardIntro: words.card[0],
    cardNoSources: words.card[1],
    cardRunRefused: `${words.card[2]} ${words.notCounted}`,
    readHow: mapOf(READ_ROUTES, words.readHow),
    ownership: mapOf(OWNERSHIP, words.ownership),
    primarySource: words.marks[0],
    alsoStatedBy: words.marks[1],
  };
}

const ENGLISH = textOf({
  notice: DEEP_RESEARCH_SOURCES_ONLY_NOTE,
  noteLabel: 'Note',
  headings: DEEP_RESEARCH_SOURCE_GROUPS.map((group) => group.heading),
  parts: [
    DEEP_RESEARCH_PART_SUMMARY,
    DEEP_RESEARCH_PART_DISAGREEMENTS,
    DEEP_RESEARCH_PART_UNVERIFIED,
    DEEP_RESEARCH_PART_SOURCES,
  ],
  coverage:
    'Coverage: {searches} searches, {links} links seen, {read} pages read, {notOpened} not opened.',
  coverageLanguages: ' Languages: {languages}.',
  languagesNothing: ' No relevant result: {languages}.',
  languagesFailed: ' Search failed: {languages}.',
  languagesSkipped: ' Not searched: {languages}.',
  partial: DEEP_RESEARCH_PARTIAL_NOTE,
  addressRemoved: '(address removed)',
  notCounted:
    'This job was not counted against your allowance, and any payment for it was refunded.',
  failed: DEEP_RESEARCH_FAILED_TEXT,
  card: [
    DEEP_RESEARCH_SURFACE_CARD_INTRO,
    DEEP_RESEARCH_SURFACE_CARD_NO_SOURCES,
    DEEP_RESEARCH_SURFACE_CARD_RUN_REFUSED,
  ],
  readHow: [
    'read live',
    'read from its feed',
    'read through its API',
    'read through a reader service',
    'archived copy',
    'search snippet only',
  ],
  ownership: ['state-run', 'mainstream', 'independent', 'not labelled'],
  marks: ['primary source', 'also stated by'],
});

/**
 * The fixed text of a Deep research message in the report's language (the 13 interface languages), English as the
 * fallback. A guard test checks that every language holds every key.
 */
export const DEEP_RESEARCH_REPORT_TEXT: ReadonlyMap<string, DeepResearchReportText> = new Map([
  ['en', ENGLISH],
  [
    'ar',
    textOf({
      notice:
        'تعذّرت كتابة التقرير، لذا إليك المصادر التي جمعتها المهمة، مرتبة حسب النوع، مع ملاحظات قصيرة مأخوذة منها. هذا ليس تقريرًا مكتوبًا.',
      noteLabel: 'ملاحظة',
      headings: [
        'مصادر رسمية',
        'مصادر أكاديمية',
        'وكالات الأنباء',
        'الأخبار',
        'مراجع',
        'مدونات',
        'منتديات',
        'وسائل التواصل',
        'فيديو',
        'مصادر أخرى',
      ],
      parts: ['الملخص', 'أين تختلف المصادر', 'ما تعذّر التحقق منه', 'المصادر'],
      coverage:
        'التغطية: {searches} عمليات بحث، و{links} رابطًا ظهر، و{read} صفحة قُرئت، و{notOpened} لم تُفتح.',
      coverageLanguages: ' اللغات: {languages}.',
      languagesNothing: ' بلا نتيجة ذات صلة: {languages}.',
      languagesFailed: ' فشل البحث: {languages}.',
      languagesSkipped: ' لم يُبحث بها: {languages}.',
      partial: 'هذا التقرير جزئي: نفدت حصة الرموز لديك أو تعذّرت كتابة قسم. الأقسام أدناه مكتملة.',
      addressRemoved: '(تم حذف العنوان)',
      notCounted: 'لم تُحتسب هذه المهمة من حصتك، وأُعيد إليك أي مبلغ دُفع عنها.',
      failed: 'تعذّرت كتابة التقرير. تحتفظ المهمة بقائمة مصادرها في صفحة البحث العميق.',
      readHow: [
        'قُرئ مباشرة',
        'قُرئ من خلاصته',
        'قُرئ عبر واجهته البرمجية',
        'قُرئ عبر خدمة قراءة',
        'نسخة مؤرشفة',
        'مقتطف البحث فقط',
      ],
      ownership: ['تديره الدولة', 'إعلام رئيسي', 'مستقل', 'بلا تصنيف'],
      marks: ['مصدر أولي', 'يذكره أيضًا'],
      card: [
        'اكتمل البحث العميق. يجيب كل نموذج من هذه المصادر نفسها، أدناه.',
        'لم يجد البحث العميق مصادر لهذا السؤال، لذا لم يُسأل أي نموذج.',
        'اكتمل البحث العميق، لكن تعذّر سؤال النماذج الآن. تبقى المصادر محفوظة في صفحة البحث العميق.',
      ],
    }),
  ],
  [
    'fr',
    textOf({
      notice:
        "Le rapport n'a pas pu être rédigé ; voici les sources réunies par la tâche, classées par type, avec de courtes notes tirées de celles-ci. Ce n'est pas un rapport rédigé.",
      noteLabel: 'Note',
      headings: [
        'Sources officielles',
        'Sources académiques',
        'Agences de presse',
        'Actualités',
        'Références',
        'Blogs',
        'Forums',
        'Réseaux sociaux',
        'Vidéo',
        'Autres sources',
      ],
      parts: ['Résumé', 'Où les sources divergent', "Ce qui n'a pas pu être vérifié", 'Sources'],
      coverage:
        'Couverture : {searches} recherches, {links} liens vus, {read} pages lues, {notOpened} non ouvertes.',
      coverageLanguages: ' Langues : {languages}.',
      languagesNothing: ' Aucun résultat pertinent : {languages}.',
      languagesFailed: ' Recherche échouée : {languages}.',
      languagesSkipped: ' Non recherchées : {languages}.',
      partial:
        "Ce rapport est partiel : votre limite de jetons est épuisée ou une section n'a pas pu être rédigée. Les sections ci-dessous sont complètes.",
      addressRemoved: '(adresse supprimée)',
      notCounted:
        'Cette tâche n’a pas été décomptée de votre quota et tout paiement a été remboursé.',
      failed:
        "Le rapport n'a pas pu être rédigé. La tâche garde sa liste de sources sur la page Recherche approfondie.",
      readHow: [
        'lu en direct',
        'lu depuis son flux',
        'lu via son API',
        'lu via un service de lecture',
        'copie archivée',
        'extrait de recherche seulement',
      ],
      ownership: ["d'État", 'grand public', 'indépendant', 'non classé'],
      marks: ['source primaire', 'confirmé aussi par'],
      card: [
        'La recherche approfondie est terminée. Chaque modèle répond à partir de ces mêmes sources, ci-dessous.',
        "La recherche approfondie n'a trouvé aucune source pour cette question, aucun modèle n'a donc été interrogé.",
        "La recherche approfondie est terminée, mais les modèles n'ont pas pu être interrogés maintenant. Les sources sont conservées sur la page Recherche approfondie.",
      ],
    }),
  ],
  [
    'it',
    textOf({
      notice:
        'Non è stato possibile scrivere il rapporto; ecco le fonti raccolte dal lavoro, raggruppate per tipo, con brevi note tratte da esse. Non è un rapporto scritto.',
      noteLabel: 'Nota',
      headings: [
        'Fonti ufficiali',
        'Fonti accademiche',
        'Agenzie di stampa',
        'Notizie',
        'Riferimenti',
        'Blog',
        'Forum',
        'Social media',
        'Video',
        'Altre fonti',
      ],
      parts: [
        'Sintesi',
        'Dove le fonti divergono',
        'Ciò che non è stato possibile verificare',
        'Fonti',
      ],
      coverage:
        'Copertura: {searches} ricerche, {links} link visti, {read} pagine lette, {notOpened} non aperte.',
      coverageLanguages: ' Lingue: {languages}.',
      languagesNothing: ' Nessun risultato pertinente: {languages}.',
      languagesFailed: ' Ricerca non riuscita: {languages}.',
      languagesSkipped: ' Non cercate: {languages}.',
      partial:
        'Questo rapporto è parziale: il tuo limite di token è esaurito o una sezione non ha potuto essere scritta. Le sezioni qui sotto sono complete.',
      addressRemoved: '(indirizzo rimosso)',
      notCounted:
        'Questo lavoro non è stato conteggiato nella tua quota e ogni pagamento è stato rimborsato.',
      failed:
        'Non è stato possibile scrivere il rapporto. Il lavoro conserva il suo elenco di fonti nella pagina Ricerca approfondita.',
      readHow: [
        'letta dal vivo',
        'letta dal feed',
        'letta tramite API',
        'letta tramite un servizio di lettura',
        'copia archiviata',
        'solo estratto di ricerca',
      ],
      ownership: ['statale', 'mainstream', 'indipendente', 'non classificata'],
      marks: ['fonte primaria', 'riportato anche da'],
      card: [
        'La ricerca approfondita è terminata. Ogni modello risponde da queste stesse fonti, qui sotto.',
        'La ricerca approfondita non ha trovato fonti per questa domanda, quindi nessun modello è stato interrogato.',
        'La ricerca approfondita è terminata, ma ora non è stato possibile interrogare i modelli. Le fonti restano nella pagina Ricerca approfondita.',
      ],
    }),
  ],
  [
    'de',
    textOf({
      notice:
        'Der Bericht konnte nicht geschrieben werden; hier sind die vom Auftrag gesammelten Quellen, nach Art gruppiert, mit kurzen Notizen daraus. Dies ist kein geschriebener Bericht.',
      noteLabel: 'Notiz',
      headings: [
        'Offizielle Quellen',
        'Wissenschaftliche Quellen',
        'Nachrichtenagenturen',
        'Nachrichten',
        'Nachschlagewerke',
        'Blogs',
        'Foren',
        'Soziale Medien',
        'Video',
        'Weitere Quellen',
      ],
      parts: [
        'Zusammenfassung',
        'Wo die Quellen sich widersprechen',
        'Was nicht überprüft werden konnte',
        'Quellen',
      ],
      coverage:
        'Abdeckung: {searches} Suchen, {links} Links gesehen, {read} Seiten gelesen, {notOpened} nicht geöffnet.',
      coverageLanguages: ' Sprachen: {languages}.',
      languagesNothing: ' Kein passendes Ergebnis: {languages}.',
      languagesFailed: ' Suche fehlgeschlagen: {languages}.',
      languagesSkipped: ' Nicht durchsucht: {languages}.',
      partial:
        'Dieser Bericht ist unvollständig: Ihr Token-Limit ist aufgebraucht oder ein Abschnitt konnte nicht geschrieben werden. Die Abschnitte unten sind vollständig.',
      addressRemoved: '(Adresse entfernt)',
      notCounted:
        'Dieser Auftrag wurde nicht auf Ihr Kontingent angerechnet, und jede Zahlung dafür wurde erstattet.',
      failed:
        'Der Bericht konnte nicht geschrieben werden. Der Auftrag behält seine Quellenliste auf der Seite Tiefenrecherche.',
      readHow: [
        'live gelesen',
        'aus dem Feed gelesen',
        'über die API gelesen',
        'über einen Lesedienst gelesen',
        'archivierte Kopie',
        'nur Suchauszug',
      ],
      ownership: ['staatlich', 'Mainstream', 'unabhängig', 'nicht eingestuft'],
      marks: ['Primärquelle', 'auch genannt von'],
      card: [
        'Die Tiefenrecherche ist abgeschlossen. Jedes Modell antwortet aus denselben Quellen, unten.',
        'Die Tiefenrecherche hat für diese Frage keine Quellen gefunden, daher wurde kein Modell gefragt.',
        'Die Tiefenrecherche ist abgeschlossen, aber die Modelle konnten jetzt nicht gefragt werden. Die Quellen bleiben auf der Seite Tiefenrecherche erhalten.',
      ],
    }),
  ],
  [
    'es',
    textOf({
      notice:
        'No se pudo redactar el informe; estas son las fuentes reunidas por la tarea, agrupadas por tipo, con breves notas tomadas de ellas. No es un informe redactado.',
      noteLabel: 'Nota',
      headings: [
        'Fuentes oficiales',
        'Fuentes académicas',
        'Agencias de noticias',
        'Noticias',
        'Referencias',
        'Blogs',
        'Foros',
        'Redes sociales',
        'Vídeo',
        'Otras fuentes',
      ],
      parts: ['Resumen', 'Dónde discrepan las fuentes', 'Lo que no se pudo verificar', 'Fuentes'],
      coverage:
        'Cobertura: {searches} búsquedas, {links} enlaces vistos, {read} páginas leídas, {notOpened} sin abrir.',
      coverageLanguages: ' Idiomas: {languages}.',
      languagesNothing: ' Sin resultados pertinentes: {languages}.',
      languagesFailed: ' La búsqueda falló: {languages}.',
      languagesSkipped: ' Sin buscar: {languages}.',
      partial:
        'Este informe es parcial: se agotó tu límite de tokens o no se pudo redactar una sección. Las secciones de abajo están completas.',
      addressRemoved: '(dirección eliminada)',
      notCounted: 'Este trabajo no se contó en tu límite y se reembolsó cualquier pago por él.',
      failed:
        'No se pudo redactar el informe. La tarea conserva su lista de fuentes en la página de Investigación profunda.',
      readHow: [
        'leída en directo',
        'leída desde su feed',
        'leída mediante su API',
        'leída mediante un servicio de lectura',
        'copia archivada',
        'solo fragmento de búsqueda',
      ],
      ownership: ['estatal', 'convencional', 'independiente', 'sin clasificar'],
      marks: ['fuente primaria', 'también lo afirman'],
      card: [
        'La investigación profunda ha terminado. Cada modelo responde a partir de estas mismas fuentes, abajo.',
        'La investigación profunda no encontró fuentes para esta pregunta, así que no se consultó a ningún modelo.',
        'La investigación profunda ha terminado, pero ahora no se pudo consultar a los modelos. Las fuentes se conservan en la página de Investigación profunda.',
      ],
    }),
  ],
  [
    'ru',
    textOf({
      notice:
        'Отчёт написать не удалось; ниже источники, собранные заданием, по видам и с короткими заметками из них. Это не написанный отчёт.',
      noteLabel: 'Заметка',
      headings: [
        'Официальные источники',
        'Научные источники',
        'Новостные агентства',
        'Новости',
        'Справочники',
        'Блоги',
        'Форумы',
        'Соцсети',
        'Видео',
        'Другие источники',
      ],
      parts: ['Резюме', 'Где источники расходятся', 'Что не удалось проверить', 'Источники'],
      coverage:
        'Охват: поисков {searches}, увидено ссылок {links}, прочитано страниц {read}, не открыто {notOpened}.',
      coverageLanguages: ' Языки: {languages}.',
      languagesNothing: ' Нет подходящих результатов: {languages}.',
      languagesFailed: ' Поиск не удался: {languages}.',
      languagesSkipped: ' Поиск не проводился: {languages}.',
      partial:
        'Этот отчёт неполный: исчерпан лимит токенов или не удалось написать раздел. Разделы ниже завершены.',
      addressRemoved: '(адрес удалён)',
      notCounted: 'Эта задача не засчитана в ваш лимит, а любая оплата за неё возвращена.',
      failed:
        'Отчёт написать не удалось. Задание сохраняет список источников на странице глубокого исследования.',
      readHow: [
        'прочитано напрямую',
        'прочитано из ленты',
        'прочитано через API',
        'прочитано через сервис чтения',
        'архивная копия',
        'только фрагмент из поиска',
      ],
      ownership: ['государственный', 'массовый', 'независимый', 'без метки'],
      marks: ['первоисточник', 'то же у'],
      card: [
        'Глубокое исследование завершено. Каждая модель отвечает по этим же источникам, ниже.',
        'Глубокое исследование не нашло источников по этому вопросу, поэтому ни одна модель не спрашивалась.',
        'Глубокое исследование завершено, но сейчас не удалось обратиться к моделям. Источники сохранены на странице глубокого исследования.',
      ],
    }),
  ],
  [
    'pt',
    textOf({
      notice:
        'Não foi possível escrever o relatório; aqui estão as fontes reunidas pela tarefa, agrupadas por tipo, com notas curtas tiradas delas. Não é um relatório escrito.',
      noteLabel: 'Nota',
      headings: [
        'Fontes oficiais',
        'Fontes acadêmicas',
        'Agências de notícias',
        'Notícias',
        'Referências',
        'Blogs',
        'Fóruns',
        'Redes sociais',
        'Vídeo',
        'Outras fontes',
      ],
      parts: ['Resumo', 'Onde as fontes divergem', 'O que não pôde ser verificado', 'Fontes'],
      coverage:
        'Cobertura: {searches} buscas, {links} links vistos, {read} páginas lidas, {notOpened} não abertas.',
      coverageLanguages: ' Idiomas: {languages}.',
      languagesNothing: ' Sem resultados relevantes: {languages}.',
      languagesFailed: ' A pesquisa falhou: {languages}.',
      languagesSkipped: ' Não pesquisados: {languages}.',
      partial:
        'Este relatório é parcial: seu limite de tokens acabou ou uma seção não pôde ser escrita. As seções abaixo estão completas.',
      addressRemoved: '(endereço removido)',
      notCounted:
        'Este trabalho não foi contado no seu limite e qualquer pagamento por ele foi reembolsado.',
      failed:
        'Não foi possível escrever o relatório. A tarefa mantém sua lista de fontes na página de Pesquisa profunda.',
      readHow: [
        'lida ao vivo',
        'lida pelo feed',
        'lida pela API',
        'lida por um serviço de leitura',
        'cópia arquivada',
        'apenas trecho da busca',
      ],
      ownership: ['estatal', 'convencional', 'independente', 'sem classificação'],
      marks: ['fonte primária', 'também afirmado por'],
      card: [
        'A pesquisa profunda terminou. Cada modelo responde a partir destas mesmas fontes, abaixo.',
        'A pesquisa profunda não encontrou fontes para esta pergunta, então nenhum modelo foi consultado.',
        'A pesquisa profunda terminou, mas agora não foi possível consultar os modelos. As fontes ficam na página de Pesquisa profunda.',
      ],
    }),
  ],
  [
    'hi',
    textOf({
      notice:
        'रिपोर्ट लिखी नहीं जा सकी; यहाँ कार्य द्वारा जुटाए गए स्रोत हैं, प्रकार के अनुसार समूहित, उनसे ली गई छोटी टिप्पणियों के साथ। यह लिखी हुई रिपोर्ट नहीं है।',
      noteLabel: 'टिप्पणी',
      headings: [
        'आधिकारिक स्रोत',
        'शैक्षणिक स्रोत',
        'समाचार एजेंसियाँ',
        'समाचार',
        'संदर्भ',
        'ब्लॉग',
        'फ़ोरम',
        'सोशल मीडिया',
        'वीडियो',
        'अन्य स्रोत',
      ],
      parts: ['सारांश', 'जहाँ स्रोत असहमत हैं', 'जिसकी पुष्टि नहीं हो सकी', 'स्रोत'],
      coverage: 'कवरेज: {searches} खोजें, {links} लिंक देखे गए, {read} पृष्ठ पढ़े गए, {notOpened} नहीं खुले।',
      coverageLanguages: ' भाषाएँ: {languages}।',
      languagesNothing: ' कोई प्रासंगिक परिणाम नहीं: {languages}।',
      languagesFailed: ' खोज विफल रही: {languages}।',
      languagesSkipped: ' खोज नहीं की गई: {languages}।',
      partial:
        'यह रिपोर्ट आंशिक है: आपकी टोकन सीमा समाप्त हो गई या कोई खंड नहीं लिखा जा सका। नीचे के खंड पूर्ण हैं।',
      addressRemoved: '(पता हटाया गया)',
      notCounted:
        'यह जॉब आपकी सीमा में नहीं गिना गया, और इसके लिए दिया गया कोई भी भुगतान लौटा दिया गया।',
      failed: 'रिपोर्ट लिखी नहीं जा सकी। कार्य अपनी स्रोत सूची गहन शोध पृष्ठ पर रखता है।',
      readHow: [
        'सीधे पढ़ा गया',
        'उसकी फ़ीड से पढ़ा गया',
        'उसके API से पढ़ा गया',
        'रीडर सेवा से पढ़ा गया',
        'संग्रहित प्रति',
        'केवल खोज अंश',
      ],
      ownership: ['सरकारी', 'मुख्यधारा', 'स्वतंत्र', 'अवर्गीकृत'],
      marks: ['प्राथमिक स्रोत', 'यह भी कहा है'],
      card: [
        'गहन शोध पूरा हुआ। हर मॉडल इन्हीं स्रोतों से उत्तर देता है, नीचे।',
        'गहन शोध को इस प्रश्न के लिए कोई स्रोत नहीं मिला, इसलिए किसी मॉडल से नहीं पूछा गया।',
        'गहन शोध पूरा हुआ, पर अभी मॉडलों से नहीं पूछा जा सका। स्रोत गहन शोध पृष्ठ पर रखे गए हैं।',
      ],
    }),
  ],
  [
    'ja',
    textOf({
      notice:
        'レポートを作成できませんでした。収集した情報源を種類別に、そこから取ったメモとともに示します。これは作成されたレポートではありません。',
      noteLabel: 'メモ',
      headings: [
        '公的な情報源',
        '学術的な情報源',
        '通信社',
        'ニュース',
        '参考資料',
        'ブログ',
        'フォーラム',
        'ソーシャルメディア',
        '動画',
        'その他の情報源',
      ],
      parts: ['要約', '情報源の意見が分かれる点', '確認できなかった点', '情報源'],
      coverage:
        'カバー範囲: 検索 {searches} 件、確認したリンク {links} 件、読んだページ {read} 件、未開封 {notOpened} 件。',
      coverageLanguages: ' 言語: {languages}。',
      languagesNothing: ' 関連する結果なし：{languages}。',
      languagesFailed: ' 検索失敗：{languages}。',
      languagesSkipped: ' 未検索：{languages}。',
      partial:
        'このレポートは一部のみです。トークン上限に達したか、セクションを作成できませんでした。以下のセクションは完成しています。',
      addressRemoved: '(アドレスを削除)',
      notCounted: 'このジョブは利用枠に数えられず、支払いがあった場合は返金されました。',
      failed:
        'レポートを作成できませんでした。ジョブは情報源の一覧をディープリサーチのページに保持しています。',
      readHow: [
        '直接読み取り',
        'フィードから読み取り',
        'API 経由で読み取り',
        'リーダーサービス経由で読み取り',
        'アーカイブのコピー',
        '検索スニペットのみ',
      ],
      ownership: ['国営', '主流', '独立系', 'ラベルなし'],
      marks: ['一次情報源', '同様の記述'],
      card: [
        'ディープリサーチが完了しました。各モデルは下の同じ情報源から回答します。',
        'ディープリサーチはこの質問の情報源を見つけられなかったため、どのモデルにも質問していません。',
        'ディープリサーチは完了しましたが、今はモデルに質問できませんでした。情報源はディープリサーチのページに保存されています。',
      ],
    }),
  ],
  [
    'th',
    textOf({
      notice:
        'ไม่สามารถเขียนรายงานได้ นี่คือแหล่งข้อมูลที่งานรวบรวมไว้ จัดกลุ่มตามประเภท พร้อมบันทึกสั้น ๆ จากแหล่งเหล่านั้น นี่ไม่ใช่รายงานที่เขียนขึ้น',
      noteLabel: 'บันทึก',
      headings: [
        'แหล่งทางการ',
        'แหล่งวิชาการ',
        'สำนักข่าว',
        'ข่าว',
        'เอกสารอ้างอิง',
        'บล็อก',
        'ฟอรัม',
        'โซเชียลมีเดีย',
        'วิดีโอ',
        'แหล่งอื่น ๆ',
      ],
      parts: ['สรุป', 'จุดที่แหล่งข้อมูลขัดแย้งกัน', 'สิ่งที่ตรวจสอบไม่ได้', 'แหล่งข้อมูล'],
      coverage:
        'ขอบเขต: ค้นหา {searches} ครั้ง เห็นลิงก์ {links} รายการ อ่าน {read} หน้า ไม่ได้เปิด {notOpened} หน้า',
      coverageLanguages: ' ภาษา: {languages}',
      languagesNothing: ' ไม่พบผลลัพธ์ที่เกี่ยวข้อง: {languages}',
      languagesFailed: ' การค้นหาล้มเหลว: {languages}',
      languagesSkipped: ' ไม่ได้ค้นหา: {languages}',
      partial: 'รายงานนี้ไม่สมบูรณ์: โควตาโทเคนของคุณหมดหรือเขียนบางส่วนไม่ได้ ส่วนด้านล่างเสร็จสมบูรณ์แล้ว',
      addressRemoved: '(ลบที่อยู่แล้ว)',
      notCounted: 'งานนี้ไม่ถูกนับในโควตาของคุณ และเงินที่จ่ายไปแล้วถูกคืนให้',
      failed: 'ไม่สามารถเขียนรายงานได้ งานยังเก็บรายการแหล่งข้อมูลไว้ในหน้าการวิจัยเชิงลึก',
      readHow: [
        'อ่านสด',
        'อ่านจากฟีด',
        'อ่านผ่าน API',
        'อ่านผ่านบริการอ่าน',
        'สำเนาที่เก็บถาวร',
        'เฉพาะข้อความตัดตอนจากการค้นหา',
      ],
      ownership: ['รัฐบาลดำเนินการ', 'สื่อกระแสหลัก', 'อิสระ', 'ไม่ได้จัดประเภท'],
      marks: ['แหล่งข้อมูลปฐมภูมิ', 'ระบุไว้เช่นกันโดย'],
      card: [
        'การวิจัยเชิงลึกเสร็จแล้ว แต่ละโมเดลตอบจากแหล่งข้อมูลเดียวกันนี้ ด้านล่าง',
        'การวิจัยเชิงลึกไม่พบแหล่งข้อมูลสำหรับคำถามนี้ จึงไม่ได้ถามโมเดลใด',
        'การวิจัยเชิงลึกเสร็จแล้ว แต่ตอนนี้ไม่สามารถถามโมเดลได้ แหล่งข้อมูลถูกเก็บไว้ในหน้าการวิจัยเชิงลึก',
      ],
    }),
  ],
  [
    'fa',
    textOf({
      notice:
        'نوشتن گزارش ممکن نشد؛ این منابعی است که کار جمع کرده، بر اساس نوع، با یادداشت‌های کوتاهی که از آن‌ها گرفته شده. این یک گزارش نوشته‌شده نیست.',
      noteLabel: 'یادداشت',
      headings: [
        'منابع رسمی',
        'منابع علمی',
        'خبرگزاری‌ها',
        'اخبار',
        'مراجع',
        'وبلاگ‌ها',
        'انجمن‌ها',
        'شبکه‌های اجتماعی',
        'ویدیو',
        'منابع دیگر',
      ],
      parts: ['خلاصه', 'جایی که منابع اختلاف دارند', 'آنچه راستی‌آزمایی نشد', 'منابع'],
      coverage:
        'پوشش: {searches} جست‌وجو، {links} پیوند دیده‌شده، {read} صفحه خوانده‌شده، {notOpened} باز نشده.',
      coverageLanguages: ' زبان‌ها: {languages}.',
      languagesNothing: ' بدون نتیجهٔ مرتبط: {languages}.',
      languagesFailed: ' جست‌وجو ناموفق بود: {languages}.',
      languagesSkipped: ' جست‌وجو نشد: {languages}.',
      partial:
        'این گزارش ناقص است: سقف توکن شما تمام شد یا نوشتن یک بخش ممکن نشد. بخش‌های زیر کامل‌اند.',
      addressRemoved: '(نشانی حذف شد)',
      notCounted: 'این کار در سهمیهٔ شما شمرده نشد و هر پرداختی برای آن بازگردانده شد.',
      failed: 'نوشتن گزارش ممکن نشد. کار فهرست منابعش را در صفحهٔ پژوهش عمیق نگه می‌دارد.',
      readHow: [
        'به‌صورت زنده خوانده شد',
        'از خوراک آن خوانده شد',
        'از راه API آن خوانده شد',
        'از راه سرویس خواندن خوانده شد',
        'نسخهٔ بایگانی‌شده',
        'فقط گزیدهٔ جست‌وجو',
      ],
      ownership: ['دولتی', 'جریان اصلی', 'مستقل', 'بدون برچسب'],
      marks: ['منبع دست اول', 'همچنین در'],
      card: [
        'پژوهش عمیق تمام شد. هر مدل از همین منابع پاسخ می‌دهد، در ادامه.',
        'پژوهش عمیق برای این پرسش منبعی نیافت، پس از هیچ مدلی پرسیده نشد.',
        'پژوهش عمیق تمام شد، اما اکنون نتوانستیم از مدل‌ها بپرسیم. منابع در صفحهٔ پژوهش عمیق نگه داشته شده‌اند.',
      ],
    }),
  ],
  [
    'zh',
    textOf({
      notice:
        '无法撰写报告；以下是任务收集到的来源，按类型分组，并附有从中摘取的简短笔记。这不是一份撰写完成的报告。',
      noteLabel: '笔记',
      headings: [
        '官方来源',
        '学术来源',
        '通讯社',
        '新闻',
        '参考资料',
        '博客',
        '论坛',
        '社交媒体',
        '视频',
        '其他来源',
      ],
      parts: ['摘要', '来源之间的分歧', '无法核实的内容', '来源'],
      coverage:
        '覆盖范围：搜索 {searches} 次，查看链接 {links} 个，阅读页面 {read} 个，未打开 {notOpened} 个。',
      coverageLanguages: ' 语言：{languages}。',
      languagesNothing: ' 无相关结果：{languages}。',
      languagesFailed: ' 搜索失败：{languages}。',
      languagesSkipped: ' 未搜索：{languages}。',
      partial: '此报告不完整：您的令牌额度已用完，或某一部分无法撰写。以下各部分是完整的。',
      addressRemoved: '（已移除地址）',
      notCounted: '此任务未计入您的额度，已付款项均已退还。',
      failed: '无法撰写报告。任务会在深度研究页面保留其来源列表。',
      readHow: [
        '实时阅读',
        '通过其订阅源阅读',
        '通过其 API 阅读',
        '通过阅读服务阅读',
        '存档副本',
        '仅搜索摘要',
      ],
      ownership: ['官方背景', '主流', '独立', '未标注'],
      marks: ['一手来源', '同样见于'],
      card: [
        '深度研究已完成。每个模型都根据下面这些相同的来源作答。',
        '深度研究没有为此问题找到来源，因此没有询问任何模型。',
        '深度研究已完成，但此刻无法询问模型。来源保存在深度研究页面。',
      ],
    }),
  ],
]);

/** The words for a language tag such as `ar` or `pt-BR`; English when there are none. */
export function reportTextFor(language: string | null | undefined): DeepResearchReportText {
  const primary = (language ?? 'en').toLowerCase().split('-')[0] ?? 'en';
  return DEEP_RESEARCH_REPORT_TEXT.get(primary) ?? ENGLISH;
}
