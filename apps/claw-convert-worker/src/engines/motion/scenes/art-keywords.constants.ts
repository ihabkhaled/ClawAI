import { ArtName } from './scene.enums';

/**
 * The words that call an illustration, in every language of the app (en ar de es fa fr hi it ja pt ru th zh),
 * separated by `|`. Latin, Cyrillic and Devanagari words match from the start of a word with a short ending
 * (a trailing `*` takes any ending); Arabic and Persian match a whole word with its joined particles;
 * Chinese, Japanese and Thai match anywhere. A wrong picture is worse than none, so the words are narrow.
 */
export const ART_KEYWORDS: ReadonlyMap<ArtName, string> = new Map([
  [
    ArtName.RAIN,
    'raindrop|precipitation|water cycle|drizzle|regen|niederschlag|lluvia|precipitación|pluie|précipitation*|pioggia|precipitazion*|chuva|precipitação|дожд*|осадк*|बारिश|वर्षा|مطر|أمطار|المطر|هطول|باران|بارش|雨|降水|ฝน|rain|rains|rainy|raining|rainfall|rainwater',
  ],
  [
    ArtName.VAPOR,
    'evaporat*|vapor|vapour|steam|verdunst*|dampf|évapor*|vapeur|evapora*|vapore|испар*|वाष्प|भाप|تبخر|يتبخر|بخار|تبخیر|蒸发|蒸気|蒸発|水蒸气|ระเหย|ไอน้ำ|водяной пар|паром',
  ],
  [
    ArtName.SNOW,
    'snow*|frost|ice|schnee|nieve|neige|neve|снег*|बर्फ|ثلج|ثلوج|برف|雪|หิมะ|лёд|льд*|ледник*',
  ],
  [
    ArtName.STORM,
    'storm*|thunder|lightning|hurricane|sturm|gewitter|tormenta|orage|tempest*|tempestade|гроза|буря|шторм|तूफान|عاصفة|عواصف|برق|رعد|طوفان|风暴|雷|嵐|พายุ',
  ],
  [
    ArtName.CLOUD,
    'cloud*|condensation|condens*|wolke*|kondensat*|nube|nubes|condensación|nuage*|nuvol*|condensazione|nuvem|nuvens|condensação|облак*|конденс*|बादल|संघनन|سحاب|سحب|غيوم|غيمة|تكاثف|ابر|میعان|云|雲|凝结|凝結|เมฆ|ควบแน่น',
  ],
  [
    ArtName.PLANT,
    'seed|sprout|plant*|garden|leaf|leaves|crop|samen|pflanz*|keim*|blatt|semilla|planta|brote|hoja|graine|feuille|pousse|seme|pianta|foglia|germoglio|semente|broto|folha|семя|растени*|росток|лист|बीज|पौधा|पत्त*|بذرة|البذرة|نبات|نباتات|زرع|تنبت|دانه|گیاه|برگ|种子|植物|芽|พืช|เมล็ด|أوراق الشجر|叶子|树叶|葉っぱ|落ち葉|種子|ใบไม้',
  ],
  [
    ArtName.TREE,
    'tree|trees|forest|wood|baum|bäume|wald|árbol|bosque|arbre|forêt|albero|foresta|árvore|floresta|дерев*|лес|पेड़|वृक्ष|जंगल|شجرة|أشجار|الشجرة|غابة|درخت|جنگل|树|森林|ต้นไม้|木(?![曜星])|ป่าไม้|ผืนป่า',
  ],
  [
    ArtName.SUN,
    'sun|sunlight|sunny|solar|heat|warm*|sonne|sonnen*|wärme|sol|solar|calor|soleil|chaleur|sole|calore|солнц*|тепло|सूरज|सूर्य|धूप|गर्म*|شمس|الشمس|حرارة|دفء|خورشید|گرما|太阳|阳光|太陽|ดวงอาทิตย์|แดด',
  ],
  [
    ArtName.WATER,
    'water*|ocean*|sea|seas|river*|lake*|wave*|wasser|meer*|fluss|océano|mar|agua|río|lago|eau|mer|rivière|océan|acqua|mare|fiume|oceano|água|rio|вода|воды|море|океан|река|पानी|जल|समुद्र|नदी|ماء|مياه|بحر|بحار|محيط|نهر|قطرات|آب|دریا|رود|河|川|ทะเล|แม่น้ำ|droplet*|(?<![薪风風])水(?![平准準曜])|(?<!上)海|น้ำ(?!ตาล)(?!มัน)(?!หนัก)(?!ใจ)',
  ],
  [
    ArtName.MOUNTAIN,
    'mountain*|hill*|peak|climb*|berg*|montaña*|montagne*|montagna|montanha*|гора|горы|пик|पहाड़*|पर्वत|جبل|جبال|کوه|山|ภูเขา',
  ],
  [
    ArtName.FIRE,
    'flame*|feuer|fuego|incendi*|feu|fuoco|fogo|огонь|пламя|आग|نار|النار|حريق|آتش|fire|wildfire*|burning|火(?![车車星])|กองไฟ|เปลวไฟ|ไฟไหม้',
  ],
  [
    ArtName.NIGHT,
    'night*|moon|star|stars|dream*|sleep*|nacht|mond|noche|luna|estrella*|nuit|lune|étoile*|notte|stella*|noite|lua|estrela*|ночь|луна|звезд*|रात|चाँद|तारे|ليل|قمر|نجوم|شب|ماه|ستاره|夜|กลางคืน|ดวงจันทร์|星(?!期)|月亮|満月|月面|月光|ดาว(?!น์)',
  ],
  [
    ArtName.ROCKET,
    'rocket*|launch*|startup*|space|rakete*|cohete|lanzamiento|fusée|razzo|foguete|lançamento|ракет*|запуск|रॉकेट|صاروخ|إطلاق|انطلاق|فضاء|موشک|فضا|火箭|发射|ロケット|打ち上げ|จรวด',
  ],
  [
    ArtName.HEART,
    'heart*|health*|love|care|medic*|herz|gesundheit|liebe|corazón|salud|amor|cœur|coeur|santé|amour|cuore|salute|amore|coração|saúde|сердц*|здоров*|любов*|दिल|स्वास्थ्य|प्रेम|قلب|صحة|حب|دل|سلامت|عشق|健康|爱|愛|หัวใจ|สุขภาพ|ความรัก|爱心|心臓|心脏',
  ],
  [
    ArtName.MONEY,
    'money|cost*|price*|budget*|sale|sales|revenue|profit*|saving*|invest*|finance*|geld|preis*|dinero|precio*|ventas|argent|prix|vente*|denaro|soldi|prezzo|vendite|dinheiro|preço|vendas|деньги|цена|доход|продаж*|पैसा|कीमत|मूल्य|المال|أموال|سعر|تكلفة|أرباح|مبيعات|ادخار|پول|قیمت|فروش|钱|价格|成本|销售|お金|価格|売上|เงิน|ราคา|ยอดขาย',
  ],
  [
    ArtName.GEAR,
    'machine*|engine*|process*|system*|factory|tool*|work*|maschine*|prozess*|arbeit|máquina|proceso|trabajo|processus|travail|usine|macchina|processo|lavoro|máquina|trabalho|машин*|процесс|работ*|मशीन|प्रक्रिया|काम|آلة|محرك|عملية|نظام|عمل|ماشین|فرایند|سیستم|کار|机器|系统|流程|工作|機械|仕組み|仕事|เครื่อง|ระบบ|การทำงาน',
  ],
  [
    ArtName.IDEA,
    'idea*|innovat*|invent*|creativ*|tip|tips|solution*|idee*|lösung*|solución|idée*|soluzione|ideia*|solução|идея|идеи|решени*|विचार|उपाय|فكرة|أفكار|الأفكار|ابتكار|حل|ایده|نوآوری|راه حل|想法|创意|创新|アイデア|工夫|ความคิด|ไอเดีย',
  ],
  [
    ArtName.BOOK,
    'book*|learn*|study|school|read*|lesson*|knowledge|buch|lern*|schule|wissen|libro|aprend*|escuela|estudi*|livre|apprend*|école|imparare|scuola|livro|escola|книг*|учи*|школ*|знани*|किताब|सीख*|पढ़*|स्कूल|كتاب|تعلم|التعلم|دراسة|مدرسة|قراءة|کتاب|یادگیری|مدرسه|书|学习|学校|知识|勉強|学ぶ|หนังสือ|เรียน|โรงเรียน|読書|课本|書籍',
  ],
  [
    ArtName.CITY,
    'city|cities|town*|urban|building*|house*|home*|stadt|städte|haus|ciudad|casa|edificio|ville|maison|città|cidade|город*|дом|शहर|घर|مدينة|مدن|المدن|بيت|بيوت|منزل|شهر|خانه|城市|都市|町|เมือง|บ้าน|房子|住宅|家屋',
  ],
  [
    ArtName.PEOPLE,
    'people|team*|community|family|friend*|customer*|user*|human*|menschen|leute|gruppe|personas|gente|equipo|familia|gens|équipe|famille|persone|squadra|famiglia|pessoas|equipe|família|люди|людей|команд*|семья|लोग|टीम|परिवार|الناس|ناس|فريق|أسرة|عائلة|مجتمع|مردم|تیم|خانواده|人们|团队|家庭|人々|チーム|家族|ผู้คน|ทีม|ครอบครัว',
  ],
  [
    ArtName.CLOCK,
    'time|hour*|minute*|day|days|week*|month*|year*|schedule|history|zeit|stunde*|jahr*|tiempo|hora|año|temps|heure|année|tempo|ora|anno|время|час|год|समय|साल|घंटे|وقت|الوقت|ساعة|يوم|سنة|عام|تاريخ|زمان|ساعت|سال|时间|历史|小时|時間|歴史|เวลา|ประวัติ',
  ],
  [
    ArtName.PHONE,
    'phone*|app|apps|mobile|computer*|software|digital|internet|online|handy|computer|móvil|ordenador|téléphone|ordinateur|telefono|telemóvel|celular|телефон|компьютер|приложени*|फ़ोन|फोन|कंप्यूटर|هاتف|تطبيق|حاسوب|برنامج|إنترنت|تلفن|رایانه|اینترنت|手机|电脑|携帯|アプリ|パソコン|โทรศัพท์|คอมพิวเตอร์|แอป|screen|screens|应用程序',
  ],
  [
    ArtName.SHIELD,
    'secur*|safe*|protect*|privacy|password*|sicher*|schutz|segur*|proteg*|sécurit*|protég*|sicurezza|безопасн*|защит*|सुरक्षा|أمان|الأمان|أمن|حماية|خصوصية|امنیت|حفاظت|安全|保护|保護|ความปลอดภัย|ปกป้อง|protegg*|protezion*|protett*',
  ],
  [
    ArtName.FOOD,
    'food*|coffee|tea|bread|meal*|cook*|fruit*|eat*|essen|kaffee|comida|café|alimento|nourriture|repas|cibo|caffè|pane|comida|еда|кофе|пища|खाना|भोजन|चाय|طعام|غذاء|قهوة|خبز|فاكهة|غذا|قهوه|نان|میوه|食物|食|咖啡|料理|コーヒー|อาหาร|กาแฟ',
  ],
  [
    ArtName.CAR,
    'car|cars|drive|driving|road*|traffic|transport*|vehicle*|auto|straße|coche|carretera|voiture|route|automobile|strada|carro|estrada|машина|автомобил*|дорог*|कार|सड़क|गाड़ी|سيارة|سيارات|طريق|الطرق|خودرو|ماشین|جاده|汽车|道路|車|ถนน|รถยนต์|รถบรรทุก|รถไฟ|ขับรถ',
  ],
  [
    ArtName.GROWTH,
    'grow*|growth|increase*|progress|success|goal*|wachstum|erfolg|ziel|crecimiento|éxito|meta|croissance|succès|objectif|crescita|successo|obiettivo|crescimento|sucesso|рост|успех|цель|विकास|सफलता|लक्ष्य|نمو|النمو|نجاح|هدف|زيادة|رشد|موفقیت|增长|成长|成功|目标|成長|目標|เติบโต|ความสำเร็จ|เป้าหมาย',
  ],
  [
    ArtName.GLOBE,
    'world|earth|global|planet*|countr*|nature|welt|erde|mundo|tierra|planeta|monde|terre|mondo|terra|мир|земля|планет*|दुनिया|पृथ्वी|धरती|العالم|عالم|الأرض|أرض|كوكب|جهان|زمین|سیاره|世界|地球|โลก',
  ],
]);
