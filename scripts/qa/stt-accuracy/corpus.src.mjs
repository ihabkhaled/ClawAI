// Source of corpus.json (run: node corpus.src.mjs). Original sentences written for this benchmark.
import { writeFileSync } from 'node:fs';
const G = (id, language, accent, scriptKind, ttsLocale, styleHint, items) =>
  items.map(([text, tags], i) => ({
    id: `${id}-${i + 1}`,
    language,
    accent,
    scriptKind,
    ttsLocale,
    styleHint,
    reference: text,
    tags,
  }));
const items = [
  ...G(
    'ar-msa',
    'ar',
    'Arabic MSA',
    'arabic',
    'ar',
    'Speak clearly in Modern Standard Arabic, news-reader style.',
    [
      ['ذهبت صباح اليوم إلى السوق لشراء الخبز والحليب وبعض الخضروات الطازجة للعائلة', ['everyday']],
      ['سيبدأ الاجتماع في تمام الساعة 9 صباحا في مكتب الشركة بمدينة الرياض', ['numbers', 'place']],
      ['اشترى أخي هاتف iPhone 15 جديدا بسعر 3500 ريال من المتجر القريب', ['numbers', 'codeswitch']],
      [
        'تقع جامعة القاهرة في مدينة الجيزة وقد تأسست عام 1908 كما يقول الكتاب',
        ['numbers', 'place'],
      ],
      [
        'أرجو أن تتصل بي على الرقم 0501234567 إذا تأخرت الرحلة عن موعدها المعتاد',
        ['numbers', 'everyday'],
      ],
    ],
  ),
  ...G(
    'ar-eg',
    'ar',
    'Arabic Egyptian',
    'arabic',
    'ar-EG',
    'Speak in a natural Egyptian Arabic accent, casual conversation.',
    [
      ['أنا رايح الشغل دلوقتي وهرجع بالليل لو المواصلات مش زحمة أوي', ['everyday', 'dialect']],
      ['عايز كيلو طماطم وكيلو بصل وزجاجة زيت من فضلك يا أستاذ', ['everyday', 'dialect', 'numbers']],
      [
        'اشتريت عربية MG7 جديدة بمليون و200 ألف جنيه من المعرض في مدينة نصر',
        ['numbers', 'codeswitch', 'dialect', 'place'],
      ],
      ['إحنا هنقابل بعض قدام محطة مترو الدقي الساعة 6 ونروح سوا', ['numbers', 'place', 'dialect']],
      ['ابني بيذاكر كل يوم ساعتين بس لسه مش فاهم الحساب كويس', ['everyday', 'dialect', 'numbers']],
    ],
  ),
  ...G(
    'ar-gulf',
    'ar',
    'Arabic Gulf',
    'arabic',
    'ar-SA',
    'Speak in a natural Gulf Arabic accent, casual conversation.',
    [
      ['شلونك اليوم وشو سويت امس بعد ما رجعت من الدوام وانت تعبان', ['everyday', 'dialect']],
      ['ابغى اروح مجمع الرقعي مع الشباب بعد صلاة العصر ونتعشى هناك', ['dialect', 'place']],
      [
        'شريت سيارة Audi A3 موديل 2022 بسعر 85 الف درهم من وكالة دبي',
        ['numbers', 'codeswitch', 'dialect', 'place'],
      ],
      ['الطقس حار مرة هالايام والحرارة توصل 46 درجة في وقت الظهر', ['numbers', 'dialect']],
      [
        'وين الجوال تبعي لازم اتصل على امي قبل ما تنام الساعة 10',
        ['numbers', 'dialect', 'everyday'],
      ],
    ],
  ),
  ...G(
    'en-us',
    'en',
    'English US',
    'latin',
    'en-US',
    'Speak in a standard American English accent.',
    [
      [
        'I will pick up the kids from school at 3:30 and then we can stop by the grocery store',
        ['numbers', 'everyday'],
      ],
      [
        'The new laptop costs 1299 dollars and comes with a two year warranty from the manufacturer',
        ['numbers'],
      ],
      [
        'Please call me back at 415 555 0132 before noon because the meeting moved to Tuesday',
        ['numbers', 'everyday'],
      ],
      [
        'We drove from Chicago to Denver last summer and stopped in Omaha for the night',
        ['place', 'everyday'],
      ],
      [
        'She bought an iPhone 15 and a pair of wireless headphones for her brother birthday',
        ['numbers', 'brand'],
      ],
    ],
  ),
  ...G(
    'en-uk',
    'en',
    'English UK',
    'latin',
    'en-GB',
    'Speak in a British English accent, southern England.',
    [
      [
        'I am catching the 8:15 train from Manchester to London so I should arrive around eleven',
        ['numbers', 'place'],
      ],
      [
        'The flat on Baker Street costs 1800 pounds a month which is rather steep for two rooms',
        ['numbers', 'place'],
      ],
      [
        'Could you pop to the shop and fetch some milk biscuits and a loaf of bread please',
        ['everyday'],
      ],
      [
        'My mum has lived in Edinburgh since 1998 and she loves the castle and the old streets',
        ['numbers', 'place'],
      ],
      [
        'He ordered a Samsung Galaxy S24 online and it arrived at the house within three days',
        ['numbers', 'brand'],
      ],
    ],
  ),
  ...G('es-mx', 'es', 'Spanish Mexico', 'latin', 'es-MX', 'Habla con acento mexicano natural.', [
    [
      'Mañana voy al mercado de Coyoacán a comprar tortillas frescas y un kilo de jitomate',
      ['place', 'everyday'],
    ],
    [
      'El celular cuesta 8500 pesos y me lo entregan en la Ciudad de México el viernes',
      ['numbers', 'place'],
    ],
    [
      'Llámame al 55 1234 5678 si llegas tarde porque la reunión empieza a las 4',
      ['numbers', 'everyday'],
    ],
    [
      'Mi hermano compró un iPhone 15 para regalárselo a mi mamá el día de su cumpleaños',
      ['numbers', 'brand'],
    ],
    [
      'Fuimos a Guadalajara en 2019 y comimos tacos con toda la familia en la plaza',
      ['numbers', 'place'],
    ],
  ]),
  ...G('es-es', 'es', 'Spanish Spain', 'latin', 'es-ES', 'Habla con acento castellano de España.', [
    [
      'Esta tarde he quedado con mis amigos en la plaza mayor de Madrid para tomar un café',
      ['place', 'everyday'],
    ],
    [
      'El piso en Barcelona cuesta 950 euros al mes y tiene dos habitaciones muy luminosas',
      ['numbers', 'place'],
    ],
    [
      'Mi abuela nació en Sevilla en 1946 y todavía cocina el mejor gazpacho de toda la familia',
      ['numbers', 'place'],
    ],
    [
      'Necesito que me llames al 612 345 678 antes de las doce porque salgo de viaje',
      ['numbers', 'everyday'],
    ],
    [
      'Mi primo se ha comprado un Seat León nuevo y dice que gasta muy poca gasolina',
      ['brand', 'everyday'],
    ],
  ]),
  ...G('fr', 'fr', 'French', 'latin', 'fr-FR', 'Parle avec un accent français standard.', [
    [
      'Je vais prendre le train de 7 heures 45 pour Lyon et je reviendrai demain soir',
      ['numbers', 'place'],
    ],
    [
      'Ce téléphone coûte 649 euros et la livraison à Marseille prend environ trois jours',
      ['numbers', 'place'],
    ],
    [
      'Pouvez-vous me rappeler au 06 12 34 56 78 avant midi pour confirmer le rendez-vous',
      ['numbers', 'everyday'],
    ],
    [
      'Ma grand-mère habite à Bordeaux depuis 1985 et elle fait le meilleur gâteau du quartier',
      ['numbers', 'place'],
    ],
    [
      'Nous avons acheté une Renault Clio d occasion pour mon fils qui commence ses études',
      ['brand', 'everyday'],
    ],
  ]),
  ...G('de', 'de', 'German', 'latin', 'de-DE', 'Sprich mit einem Standard-Hochdeutsch Akzent.', [
    [
      'Ich fahre morgen um 8 Uhr 30 mit dem Zug von Berlin nach München zu meiner Schwester',
      ['numbers', 'place'],
    ],
    [
      'Die neue Waschmaschine kostet 549 Euro und wird am Donnerstag zu uns nach Hause geliefert',
      ['numbers'],
    ],
    [
      'Bitte rufen Sie mich unter 030 1234567 zurück weil der Termin auf Freitag verschoben wurde',
      ['numbers', 'everyday'],
    ],
    [
      'Mein Großvater wurde 1951 in Hamburg geboren und arbeitete vierzig Jahre lang im Hafen',
      ['numbers', 'place'],
    ],
    [
      'Er hat sich einen gebrauchten Volkswagen Golf gekauft und ist damit sehr zufrieden',
      ['brand', 'everyday'],
    ],
  ]),
  ...G('hi', 'hi', 'Hindi', 'devanagari', 'hi-IN', 'Speak in a natural Indian Hindi accent.', [
    ['मैं कल सुबह दिल्ली से मुंबई की ट्रेन पकड़ूंगा और शाम तक वहां पहुंच जाऊंगा', ['place', 'everyday']],
    ['इस नए फोन की कीमत 24999 रुपये है और दुकान शनिवार को दोपहर 2 बजे खुलती है', ['numbers']],
    ['कृपया मुझे 9876543210 पर फोन करें क्योंकि मीटिंग का समय बदल गया है', ['numbers', 'everyday']],
    ['मेरे भाई ने नया iPhone 15 खरीदा है और वह उसे बहुत पसंद आया', ['numbers', 'codeswitch']],
    ['हम 2018 में जयपुर घूमने गए थे और वहां का किला हमें बहुत सुंदर लगा', ['numbers', 'place']],
  ]),
  ...G('ja', 'ja', 'Japanese', 'cjk', 'ja-JP', 'Speak in a standard Tokyo Japanese accent.', [
    ['明日の朝8時に東京駅で友達と待ち合わせをして一緒に京都へ行く予定です', ['numbers', 'place']],
    ['この新しいパソコンは129800円で来週の水曜日に自宅へ届きます', ['numbers']],
    ['私の妹は先月iPhone 15を買ってとても喜んでいます', ['numbers', 'codeswitch']],
    ['電話番号は090の1234の5678ですので夕方までにご連絡ください', ['numbers', 'everyday']],
    ['祖父は1950年に大阪で生まれて長い間小さな工場で働いていました', ['numbers', 'place']],
  ]),
  ...G(
    'zh',
    'zh',
    'Mandarin Chinese',
    'cjk',
    'zh-CN',
    'Speak in standard Mandarin with a Beijing accent.',
    [
      ['明天早上八点我要坐高铁从上海去北京参加一个很重要的会议', ['numbers', 'place']],
      ['这台新电脑一共花了6999元而且下周三就可以送到我家', ['numbers']],
      ['我哥哥上个月买了一部iPhone 15他每天都用它拍照', ['numbers', 'codeswitch']],
      ['请你在中午之前打电话给我号码是13800138000因为会议改时间了', ['numbers', 'everyday']],
      ['我爷爷1952年出生在成都他在一家小工厂工作了四十年', ['numbers', 'place']],
    ],
  ),
  ...G('tr', 'tr', 'Turkish', 'latin', 'tr-TR', 'Speak in standard Istanbul Turkish.', [
    [
      'Yarın sabah saat 8 de İstanbul dan Ankara ya giden trene bineceğim ve akşam döneceğim',
      ['numbers', 'place'],
    ],
    ['Yeni aldığım telefon 25000 lira tuttu ve kargo ile iki gün içinde elime ulaştı', ['numbers']],
    [
      'Lütfen beni 0532 123 45 67 numaralı telefondan ara çünkü toplantı saati değişti',
      ['numbers', 'everyday'],
    ],
    ['Dedem 1948 yılında İzmir de doğdu ve uzun yıllar limanda çalıştı', ['numbers', 'place']],
    ['Kardeşim yeni bir Toyota Corolla aldı ve çok memnun kaldı', ['brand', 'everyday']],
  ]),
  ...G('ru', 'ru', 'Russian', 'cyrillic', 'ru-RU', 'Speak in a standard Moscow Russian accent.', [
    [
      'Завтра утром я поеду на поезде из Москвы в Санкт-Петербург к старому другу',
      ['place', 'everyday'],
    ],
    ['Новый телефон стоит 54990 рублей и курьер привезёт его в четверг после обеда', ['numbers']],
    [
      'Пожалуйста позвоните мне по номеру 8 916 123 45 67 до полудня потому что встреча перенесена',
      ['numbers', 'everyday'],
    ],
    [
      'Мой дедушка родился в 1949 году в Казани и всю жизнь работал на заводе',
      ['numbers', 'place'],
    ],
    ['Брат купил новый iPhone 15 и подарил старый телефон нашей маме', ['numbers', 'codeswitch']],
  ]),
  ...G(
    'pt-br',
    'pt',
    'Portuguese Brazil',
    'latin',
    'pt-BR',
    'Fale com sotaque brasileiro natural.',
    [
      [
        'Amanhã de manhã vou pegar o ônibus de São Paulo para o Rio de Janeiro visitar minha tia',
        ['place', 'everyday'],
      ],
      [
        'O celular novo custa 3499 reais e a entrega em Salvador demora uns quatro dias',
        ['numbers', 'place'],
      ],
      [
        'Me liga no 11 91234 5678 antes do meio dia porque a reunião mudou de horário',
        ['numbers', 'everyday'],
      ],
      [
        'Meu avô nasceu em 1947 em Recife e trabalhou a vida inteira numa pequena fábrica',
        ['numbers', 'place'],
      ],
      [
        'Meu irmão comprou um Volkswagen Gol usado e está muito feliz com o carro',
        ['brand', 'everyday'],
      ],
    ],
  ),
];
const cj = new Set(['ja', 'zh']);
const out = {
  version: 1,
  note: 'Original sentences written for the STT accuracy benchmark. Reference text is what is spoken.',
  metric: { cer: ['ja', 'zh'] },
  items,
};
writeFileSync(new URL('./corpus.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(items.length, 'items');
