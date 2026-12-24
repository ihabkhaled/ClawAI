/**
 * Death, religion, illness, violence and politics, in every language of the app. A cheerful drawing beside such
 * words can offend, so a scene that has one gets no illustration at all, and neither does the video's subject.
 * Matched like the keywords (`wordPattern`); when in doubt a word belongs here, for the loss is only a picture.
 */
export const SENSITIVE_WORDS: readonly string[] = [
  // en
  'death*|dead|died|dying|kill*|murder*|suicid*|the war|a war|at war|of war|world war|civil war|wars|genocide|massacre*|victim*|funeral*|grief|terror*|bomb*|weapon*|shooting*|abuse*|rape*|violence|refugee*|famine|cancer*|disease*|illness*|sick|sickness|patient*|hospital*|tumour*|tumor*|virus*|pandemic*|depress*|disabilit*|miscarriage*|abortion*|overdose*|god|allah|jesus|christ|prophet*|religio*|pray*|church*|mosque*|temple*|synagogue*|bible|quran|koran|ramadan|islam*|christian*|jew|jews|jewish|hindu*|buddh*|election*|vote|votes|voting|voter*|government*|president*|parliament*|politic*|protest*',
  // de es fr it pt
  'tod|tot|tote|toten|sterben|gestorben|getötet|mord*|krieg*|opfer|selbstmord|suizid|krebs*|krank*|gott|kirche*|moschee*|gebet*|wahl|wahlen|regierung*|politik*|bundestag|partei*',
  'muert*|morir|murió|guerra*|víctima*|asesin*|cáncer|enferm*|paciente*|dios|iglesia*|mezquita*|oración|oraciones|rezar|elección|elecciones|gobierno*|polític*|suicidio',
  'mort|morts|morte|mortes|morto|morti|mortos|mortel*|mourir|décès|guerre*|victime*|meurtre*|malad*|dieu|église*|mosquée*|prière*|élection*|gouvernement*|politique*',
  'morire|vittim*|omicid*|cancro|malatti*|malat*|pazient*|dio|chiesa|chiese|moschea|preghier*|elezion*|governo*|politic*',
  'morrer|vítima*|suicídio|assassin*|câncer|doenç*|doente*|deus|igreja*|mesquita*|oração|eleiç*|eleições',
  // ru
  'смерт*|умер*|погиб*|убит*|убийств*|войн*|жертв*|суицид*|самоубийств*|рак|раком|рака|болезн*|болен|больн*|пациент*|бог|бога|церк*|мечет*|молитв*|религи*|выборы|выборов|выборах|правительств*|президент*|политик*|парламент*',
  // hi
  'मौत|मृत्यु|युद्ध|हत्या|आत्महत्या|पीड़ित|कैंसर|बीमारी|बीमार|रोग|मरीज़|भगवान|ईश्वर|अल्लाह|मंदिर|मस्जिद|चर्च|प्रार्थना|धर्म|चुनाव|सरकार|राजनीति|राष्ट्रपति|संसद',
  // ar
  'موت|وفاة|وفيات|قتل|قتلى|شهيد|شهداء|حرب|حروب|ضحية|ضحايا|انتحار|سرطان|مرض|مرضى|أمراض|وباء|الله|صلاة|الصلاة|مسجد|مساجد|كنيسة|كنائس|قرآن|رمضان|دين|ديني|إسلام|مسيحي|يهودي|انتخابات|حكومة|رئيس|برلمان|سياسة|سياسي|مظاهرات|جنازة|إرهاب|مذبحة|اغتصاب',
  // fa
  'مرگ|کشته|جنگ|قربانی|قربانیان|خودکشی|سرطانی|بیماری|بیمار|بیماران|خدا|خداوند|نماز|کلیسا|دولت|رئیس‌جمهور|مجلس|سیاست|سیاسی',
  // zh ja
  '死|亡|战争|戦争|杀|殺|癌|がん|病|(?<!精)神(?![经經])|祈|教堂|教会|清真寺|寺|选举|選挙|政府|政治|总统|大統領|宗教|葬|难民|難民|地雷',
  // th
  'ตาย|เสียชีวิต|สงคราม|ฆ่า|มะเร็ง|โรค|ป่วย|พระเจ้า|ศาสนา|สวดมนต์|มัสยิด|โบสถ์|เลือกตั้ง|รัฐบาล|การเมือง|ประธานาธิบดี',
];
