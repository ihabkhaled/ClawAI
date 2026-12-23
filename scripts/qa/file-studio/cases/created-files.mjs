/**
 * New files made from a written answer: docx, xlsx, pptx, pdf, csv, md, html and txt in seven
 * languages, plus the shapes that broke before and the answers that must never become a file.
 *
 * This file is data only. `../created-files/run.mjs` renders it with the real builders and verifier, and
 * `../created-files/read.py` opens every file with readers this project does not ship.
 *
 * A case: { id, format, lang, title, prompt, content, expect }
 *   expect.texts  strings the finished file must show, in any order
 *   expect.rows   the exact cells of the first sheet or CSV, header first
 *   expect.rtl    the direction the file must open in
 *   expect.numbered [number, step] pairs as drawn; expect.lines texts with a line of their own
 *   expect.drawn  texts a sheet must also show when it is drawn, not only hold in a cell
 *   expect.absent strings that must not be visible (raw Markdown or HTML)
 */
const MARKDOWN_LEFTOVERS = ['**', '##', '|--', '<br'];

/** One short business report per language: prose with a Latin brand and digits, lists and a table. */
export const LANGUAGES = {
  en: {
    rtl: false,
    prompt: 'make a sales report',
    title: 'Quarterly sales report',
    intro: 'Sales of **iPhone 17** grew by 12.5% in 2026, and the northern branch led the growth.',
    listTitle: 'What changed',
    items: ['Two new branches opened', 'Returns fell to 3%', 'Delivery takes one day'],
    nested: 'The second branch is open on Fridays',
    stepsTitle: 'Next steps',
    steps: ['Hire four sellers', 'Renew the warehouse lease', 'Review prices in March'],
    tableTitle: 'Sales by city',
    table: [
      ['City', 'Units', 'Income', 'Note'],
      ['Cairo', '1200', '45000.5', 'Best month: May'],
      ['London', '860', '39120', 'New team'],
      ['Tokyo', '640', '28750.25', 'Stock was late'],
    ],
    quote: 'Good service sells more than a low price.',
    closing: 'Questions go to the sales office before Friday.',
  },
  ar: {
    rtl: true,
    prompt: 'اعمل تقرير مبيعات',
    title: 'تقرير المبيعات الفصلي',
    intro:
      'ارتفعت مبيعات **iPhone 17** بنسبة 12.5% خلال عام 2026، وكان الفرع الشمالي هو الأفضل (للمرة الثانية).',
    listTitle: 'أهم التغييرات',
    items: ['افتتاح فرعين جديدين', 'انخفاض المرتجعات إلى 3%', 'التوصيل خلال يوم واحد'],
    nested: 'الفرع الثاني يعمل يوم الجمعة',
    stepsTitle: 'الخطوات القادمة',
    steps: ['تعيين أربعة بائعين', 'تجديد عقد المستودع', 'مراجعة الأسعار في مارس'],
    tableTitle: 'المبيعات حسب المدينة',
    table: [
      ['المدينة', 'الوحدات', 'الدخل', 'ملاحظة'],
      ['القاهرة', '1200', '45000.5', 'أفضل شهر: مايو'],
      ['لندن', '860', '39120', 'فريق جديد'],
      ['طوكيو', '640', '28750.25', 'تأخر المخزون'],
    ],
    quote: 'الخدمة الجيدة تبيع أكثر من السعر المنخفض.',
    closing: 'تُرسل الأسئلة إلى مكتب المبيعات قبل يوم الجمعة.',
  },
  fa: {
    rtl: true,
    prompt: 'گزارش فروش بساز',
    title: 'گزارش فروش فصلی',
    intro:
      'فروش **iPhone 17** در سال ۱۴۰۵ حدود ۱۲٫۵ درصد رشد کرد و شعبهٔ شمال پیشتاز بود؛ گزارش کامل می‌آید.',
    listTitle: 'چه چیزی تغییر کرد',
    items: ['دو شعبهٔ جدید باز شد', 'مرجوعی‌ها به ۳ درصد رسید', 'تحویل یک‌روزه شد'],
    nested: 'شعبهٔ دوم جمعه‌ها باز است',
    stepsTitle: 'گام‌های بعدی',
    steps: ['استخدام چهار فروشنده', 'تمدید اجارهٔ انبار', 'بازبینی قیمت‌ها در فروردین'],
    tableTitle: 'فروش بر اساس شهر',
    table: [
      ['شهر', 'تعداد', 'درآمد', 'یادداشت'],
      ['قاهره', '1200', '45000.5', 'بهترین ماه: اردیبهشت'],
      ['لندن', '860', '39120', 'گروه جدید'],
      ['توکیو', '640', '28750.25', 'کالا دیر رسید'],
    ],
    quote: 'خدمات خوب بیش از قیمت پایین می‌فروشد.',
    closing: 'پرسش‌ها را پیش از جمعه به دفتر فروش بفرستید.',
  },
  hi: {
    rtl: false,
    prompt: 'बिक्री रिपोर्ट बनाओ',
    title: 'तिमाही बिक्री रिपोर्ट',
    intro: '2026 में **iPhone 17** की बिक्री 12.5% बढ़ी और उत्तरी शाखा सबसे आगे रही।',
    listTitle: 'क्या बदला',
    items: ['दो नई शाखाएँ खुलीं', 'वापसी घटकर 3% हुई', 'डिलीवरी एक दिन में'],
    nested: 'दूसरी शाखा शुक्रवार को खुली रहती है',
    stepsTitle: 'अगले कदम',
    steps: ['चार विक्रेता नियुक्त करें', 'गोदाम का पट्टा नवीनीकृत करें', 'मार्च में कीमतों की समीक्षा करें'],
    tableTitle: 'शहर के अनुसार बिक्री',
    table: [
      ['शहर', 'इकाइयाँ', 'आय', 'टिप्पणी'],
      ['काहिरा', '1200', '45000.5', 'सर्वश्रेष्ठ महीना: मई'],
      ['लंदन', '860', '39120', 'नई टीम'],
      ['टोक्यो', '640', '28750.25', 'स्टॉक देर से आया'],
    ],
    quote: 'अच्छी सेवा कम कीमत से ज़्यादा बेचती है।',
    closing: 'प्रश्न शुक्रवार से पहले बिक्री कार्यालय को भेजें।',
  },
  th: {
    rtl: false,
    prompt: 'ทำรายงานยอดขาย',
    title: 'รายงานยอดขายรายไตรมาส',
    intro:
      'ยอดขาย **iPhone 17** เพิ่มขึ้น 12.5% ในปี 2026 และสาขาภาคเหนือเติบโตมากที่สุดเพราะเปิดบริการส่งสินค้าถึงบ้านลูกค้าทุกวันโดยไม่คิดค่าใช้จ่ายเพิ่มเติม',
    listTitle: 'สิ่งที่เปลี่ยนไป',
    items: ['เปิดสองสาขาใหม่', 'การคืนสินค้าลดลงเหลือ 3%', 'จัดส่งภายในหนึ่งวัน'],
    nested: 'สาขาที่สองเปิดวันศุกร์',
    stepsTitle: 'ขั้นตอนต่อไป',
    steps: ['จ้างพนักงานขายสี่คน', 'ต่อสัญญาเช่าคลังสินค้า', 'ทบทวนราคาในเดือนมีนาคม'],
    tableTitle: 'ยอดขายตามเมือง',
    table: [
      ['เมือง', 'จำนวน', 'รายได้', 'หมายเหตุ'],
      ['ไคโร', '1200', '45000.5', 'เดือนที่ดีที่สุด: พฤษภาคม'],
      ['ลอนดอน', '860', '39120', 'ทีมใหม่'],
      ['โตเกียว', '640', '28750.25', 'สินค้ามาช้า'],
    ],
    quote: 'บริการที่ดีขายได้มากกว่าราคาถูก',
    closing: 'ส่งคำถามไปที่ฝ่ายขายก่อนวันศุกร์',
  },
  ja: {
    rtl: false,
    prompt: '売上レポートを作って',
    title: '四半期売上レポート',
    intro:
      '2026年の**iPhone 17**の売上は12.5%増加し、北部支店が最も伸びました。直接配送を始めたことが成長の理由です。',
    listTitle: '変更点',
    items: ['新しい支店を二つ開設', '返品率は3%に低下', '配送は一日で完了'],
    nested: '第二支店は金曜日も営業',
    stepsTitle: '次のステップ',
    steps: ['販売員を四名採用する', '倉庫の契約を更新する', '三月に価格を見直す'],
    tableTitle: '都市別の売上',
    table: [
      ['都市', '数量', '収入', '備考'],
      ['カイロ', '1200', '45000.5', '最高の月：五月'],
      ['ロンドン', '860', '39120', '新チーム'],
      ['東京', '640', '28750.25', '在庫が遅れた'],
    ],
    quote: '良いサービスは安い価格よりも売れる。',
    closing: '質問は金曜日までに営業部へお送りください。',
  },
  zh: {
    rtl: false,
    prompt: '做一份销售报告',
    title: '季度销售报告',
    intro: '2026年**iPhone 17**的销售额增长了12.5%，北部分店增长最快，因为我们开始直接送货。',
    listTitle: '主要变化',
    items: ['新开两家分店', '退货率降至3%', '一天内送达'],
    nested: '第二家分店周五营业',
    stepsTitle: '下一步',
    steps: ['招聘四名销售员', '续签仓库租约', '三月重新审核价格'],
    tableTitle: '各城市销售额',
    table: [
      ['城市', '数量', '收入', '备注'],
      ['开罗', '1200', '45000.5', '最佳月份：五月'],
      ['伦敦', '860', '39120', '新团队'],
      ['东京', '640', '28750.25', '库存延迟'],
    ],
    quote: '好的服务比低价更能带来销售。',
    closing: '有问题请在周五之前联系销售部。',
  },
};

const plain = (text) => text.replaceAll('**', '');
const pipeTable = (rows) =>
  [rows[0], rows[0].map(() => '---'), ...rows.slice(1)]
    .map((row) => `| ${row.join(' | ')} |`)
    .join('\n');

function report(kit) {
  return [
    `# ${kit.title}`,
    kit.intro,
    `## ${kit.listTitle}`,
    `- ${kit.items[0]}\n  - ${kit.nested}\n- ${kit.items[1]}\n- ${kit.items[2]}`,
    `## ${kit.stepsTitle}`,
    kit.steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
    `## ${kit.tableTitle}`,
    pipeTable(kit.table),
    `> ${kit.quote}`,
    kit.closing,
  ].join('\n\n');
}

const reportTexts = (kit) => [
  kit.title,
  plain(kit.intro),
  kit.listTitle,
  ...kit.items,
  kit.nested,
  kit.stepsTitle,
  ...kit.steps,
  kit.tableTitle,
  ...kit.table.flat(),
  kit.quote,
  kit.closing,
];

/** What a writer hands over for each format, and what the finished file must hold. */
const FORMATS = {
  DOCX: (kit) => ({ content: report(kit), texts: reportTexts(kit), absent: MARKDOWN_LEFTOVERS }),
  PDF: (kit) => ({ content: report(kit), texts: reportTexts(kit), absent: MARKDOWN_LEFTOVERS }),
  HTML: (kit) => ({ content: report(kit), texts: reportTexts(kit), absent: MARKDOWN_LEFTOVERS }),
  PPTX: (kit) => ({ content: report(kit), texts: reportTexts(kit), absent: MARKDOWN_LEFTOVERS }),
  MD: (kit) => ({ content: report(kit), texts: [`# ${kit.title}`, kit.intro, kit.closing] }),
  XLSX: (kit) => ({
    content: `# ${kit.title}\n\n${plain(kit.intro)}\n\n## ${kit.tableTitle}\n\n${pipeTable(kit.table)}`,
    texts: [],
    rows: kit.table,
    sheets: [kit.tableTitle],
  }),
  CSV: (kit) => ({ content: pipeTable(kit.table), texts: [], rows: kit.table }),
  TXT: (kit) => {
    const lines = [kit.title, plain(kit.intro), ...kit.items, ...kit.steps, kit.closing];
    return { content: lines.join('\n\n'), texts: lines };
  },
};

const languageCases = Object.entries(FORMATS).flatMap(([format, make]) =>
  Object.entries(LANGUAGES).map(([lang, kit]) => {
    const { content, ...expect } = make(kit);
    return {
      id: `${format.toLowerCase()}-${lang}-report`,
      format,
      lang,
      title: null,
      prompt: kit.prompt,
      content,
      expect: { rtl: kit.rtl, ...expect },
    };
  }),
);

const LONG_ROWS = Array.from({ length: 1500 }, (_, index) => [
  String(index + 1),
  `Item ${index + 1}`,
  `${(index * 7) % 100}.5`,
  index % 2 === 0 ? 'متاح' : 'In stock',
]);
const LONG_TABLE = [['No', 'Name', 'Price', 'State'], ...LONG_ROWS];

const LONG_PROSE = Array.from({ length: 60 }, (_, index) => ({
  heading: `Chapter ${index + 1}`,
  body: `Paragraph ${index + 1} of the long report. ${'The warehouse kept its promise and every order left on time. '.repeat(12).trim()}`,
}));

const WIDE_HEADER = Array.from({ length: 14 }, (_, index) => `Measure${index + 1}`);
const WIDE_TABLE = [
  WIDE_HEADER,
  ...Array.from({ length: 6 }, (_, row) =>
    WIDE_HEADER.map((_name, column) => `value ${row + 1}-${column + 1}`),
  ),
];

const LONG_URL = `https://example.com/${'a-very-long-path-without-any-space-'.repeat(6)}end`;

/** Shapes a writer really produces that a simple report does not show. */
const SHAPES = {
  steps: {
    lang: 'en',
    prompt: 'installation guide',
    content: [
      '# Install guide',
      'Follow the steps in order.',
      '## Steps',
      '1. Download the tool.\n\n   It is about 40 MB.\n\n2. Run the installer:\n\n   ```bash\n   npm install --global demo-tool\n   ```\n\n3. Check the version.',
      '## Later steps',
      '4. Open the settings.\n5. Turn the switch on.',
    ].join('\n\n'),
    texts: [
      'Download the tool.',
      'It is about 40 MB.',
      'npm install --global demo-tool',
      'Check the version.',
      'Open the settings.',
      'Turn the switch on.',
    ],
    numbered: [
      ['1.', 'Download the tool.'],
      ['2.', 'Run the installer:'],
      ['3.', 'Check the version.'],
      ['4.', 'Open the settings.'],
      ['5.', 'Turn the switch on.'],
    ],
    formats: ['DOCX', 'PDF', 'HTML', 'PPTX'],
  },
  letter: {
    lang: 'en',
    prompt: 'cover letter',
    content:
      '# Cover letter\n\nMona Adel\n12 Nile Street\nCairo\n\nDear Ms Brown,\n\nI am writing about the open accountant position. I have six years of experience with monthly closing, payroll and audits in two\nsoftware companies.\n\nKind regards,\nMona Adel',
    texts: ['12 Nile Street', 'Dear Ms Brown,', 'Kind regards,'],
    lines: [
      ['Mona Adel', '12 Nile Street', 'Cairo'],
      ['Kind regards,', 'Mona Adel'],
    ],
    formats: ['DOCX', 'PDF', 'HTML', 'PPTX'],
  },
  'letter-ar': {
    lang: 'ar',
    prompt: 'خطاب استقالة',
    content:
      '# خطاب استقالة\n\nالسيد مدير الموارد البشرية\nشركة النيل للتجارة\nالقاهرة\n\nتحية طيبة وبعد،\n\nأتقدم باستقالتي من منصبي اعتبارًا من 1 يناير 2027.\n\nمع خالص التحية،\nمنى عادل',
    texts: ['شركة النيل للتجارة', 'تحية طيبة وبعد،', 'منى عادل'],
    lines: [
      ['السيد مدير الموارد البشرية', 'شركة النيل للتجارة', 'القاهرة'],
      ['مع خالص التحية،', 'منى عادل'],
    ],
    formats: ['DOCX', 'PDF'],
  },
  cells: {
    lang: 'en',
    prompt: 'compare the plans',
    content: [
      '# Plans',
      'How the plans differ.',
      '## Compare',
      '| Plan | Includes | Formula |\n| --- | --- | --- |\n| Free | Chat<br>Files<br/>Search | =1+1 |\n| Pro | **Everything** in Free &amp; more | a \\| b |\n| Team | [Site](https://claw-ai.co) and `code` | -5 |',
    ].join('\n\n'),
    texts: [
      'Chat',
      'Files',
      'Search',
      'Everything in Free & more',
      'a | b',
      'Site and code',
      '=1+1',
    ],
    drawn: ['Chat', 'Files', 'Search'],
    absent: ['<br', '**', '&amp;', '`'],
    formats: ['DOCX', 'PDF', 'HTML', 'PPTX', 'XLSX', 'CSV'],
  },
  wide: {
    lang: 'en',
    prompt: 'measures table',
    content: `# Measures\n\nAll measures.\n\n## Table\n\n${pipeTable(WIDE_TABLE)}\n\nThe link is ${LONG_URL} and it is long.`,
    texts: [...WIDE_HEADER, 'value 6-14', LONG_URL],
    formats: ['DOCX', 'PDF', 'PPTX', 'HTML'],
  },
  symbols: {
    lang: 'en',
    prompt: 'launch checklist',
    content:
      '# Launch checklist 🚀\n\nEverything we need.\n\n- ✅ Domain ready\n- ❌ Budget not signed\n- ⚠️ Price in € £ ₹ ﷼ ¥\n- Arrow → and math ≤ ≥ ≠ × ÷ π √ ∑\n- 👩‍💻 Team of 5 ★★★☆☆\n\nTemperature −5 °C, “quoted” — done…',
    texts: ['Domain ready', 'Budget not signed', 'Team of 5', '→', '≤ ≥ ≠ × ÷ π √ ∑', '★★★☆☆', '₹'],
    formats: ['DOCX', 'PDF', 'HTML', 'PPTX'],
  },
  mixed: {
    lang: 'ar',
    prompt: 'دليل البرمجة',
    content: [
      '# دليل استخدام Python',
      'لغة **Python** سهلة التعلم، ويمكن تثبيتها من الموقع [python.org](https://python.org) مباشرة.',
      '## مثال',
      '```python\nprint("مرحبا")\nfor i in range(3):\n    print(i)\n```',
      'This paragraph is in English, inside an Arabic document.',
      '1. افتح الملف `main.py`\n2. شغّل الأمر `python main.py`',
    ].join('\n\n'),
    texts: [
      'for i in range(3):',
      'This paragraph is in English, inside an Arabic document.',
      'افتح الملف',
      'main.py',
    ],
    formats: ['DOCX', 'PDF', 'HTML', 'PPTX'],
  },
  'long-table': {
    lang: 'en',
    prompt: 'stock list',
    content: `# Stock\n\nAll items.\n\n## Stock\n\n${pipeTable(LONG_TABLE)}`,
    texts: ['Item 1', 'Item 750', 'Item 1500'],
    rows: LONG_TABLE,
    formats: ['DOCX', 'PDF', 'XLSX', 'CSV', 'HTML'],
  },
  'long-text': {
    lang: 'en',
    prompt: 'long report',
    content: `# Long report\n\nA long one.\n\n${LONG_PROSE.map((part) => `## ${part.heading}\n\n${part.body}`).join('\n\n')}`,
    texts: LONG_PROSE.flatMap((part) => [part.heading, part.body]),
    formats: ['DOCX', 'PDF', 'HTML', 'MD', 'TXT'],
  },
  notes: {
    lang: 'en',
    prompt: 'budget workbook',
    content: [
      '# Home budget',
      'Income and costs of one month.',
      '## Income',
      pipeTable([
        ['Source', 'Amount'],
        ['Salary', '3000'],
        ['Rent income', '450.75'],
      ]),
      '## Costs',
      pipeTable([
        ['Item', 'Amount', 'Paid on'],
        ['Rent', '1200', '2026-12-01'],
        ['Phone', '0201234567', '15%'],
      ]),
      '## Notes',
      '- Tax is not included\n- Rent goes up in June',
    ].join('\n\n'),
    texts: ['Tax is not included', 'Rent goes up in June', '0201234567', '2026-12-01'],
    sheets: ['Income', 'Costs'],
    formats: ['XLSX'],
  },
  'csv-ragged': {
    lang: 'en',
    prompt: 'contacts csv',
    content: 'name,phone,city\nMona,0100,Cairo\nOmar,0111\nSara,0122,"Alexandria, Egypt"',
    texts: ['Alexandria, Egypt'],
    rows: [
      ['name', 'phone', 'city'],
      ['Mona', '0100', 'Cairo'],
      ['Omar', '0111', ''],
      ['Sara', '0122', 'Alexandria, Egypt'],
    ],
    formats: ['CSV', 'XLSX'],
  },
  'csv-two-tables': {
    lang: 'en',
    prompt: 'team csv',
    content: `${pipeTable([
      ['Name', 'Role'],
      ['Mona', 'Lead'],
    ])}\n\n${pipeTable([
      ['Name', 'Role'],
      ['Omar', 'Seller'],
    ])}`,
    texts: ['Mona', 'Omar'],
    rows: [
      ['Name', 'Role'],
      ['Mona', 'Lead'],
      ['Omar', 'Seller'],
    ],
    formats: ['CSV'],
  },
  'deck-dense': {
    lang: 'en',
    prompt: 'dense deck',
    content: [
      '# A plan for growing the business in three regions during the next two years with one small team',
      'One sentence.',
      '## How the team will grow the business in the northern region without raising the yearly budget again',
      LONG_PROSE.slice(0, 3)
        .map((part) => `- ${part.body.slice(0, 380).trim()}`)
        .join('\n'),
      '## Comparison',
      pipeTable([
        ['Region', 'Plan', 'Risk'],
        ...Array.from({ length: 12 }, (_, index) => [
          `Region ${index + 1}`,
          'Open two branches, hire four sellers and move the stock closer to the customers before summer',
          'The lease can cost more than planned and the permits may take longer than three months',
        ]),
      ]),
    ].join('\n\n'),
    texts: ['Region 1', 'Region 12', 'without raising the yearly budget again'],
    formats: ['PPTX'],
  },
};

const shapeCases = Object.entries(SHAPES).flatMap(
  ([name, { formats, lang, prompt, content, ...expect }]) =>
    formats.map((format) => ({
      id: `${format.toLowerCase()}-${name}`,
      format,
      lang,
      title: null,
      prompt,
      content,
      expect: { rtl: LANGUAGES[lang].rtl, ...expect },
    })),
);

/** Answers that must end as a refusal: nothing is stored and nothing is delivered. */
export const refusals = [
  ['empty', ['DOCX', 'XLSX', 'PPTX', 'PDF', 'CSV', 'MD', 'HTML', 'TXT'], ''],
  ['blank', ['DOCX', 'XLSX', 'PPTX', 'PDF', 'CSV', 'MD', 'HTML', 'TXT'], ' \n\t\n\u00A0'],
  [
    'hidden-only',
    ['DOCX', 'XLSX', 'PPTX', 'PDF', 'CSV', 'MD', 'HTML', 'TXT'],
    '\u200B\u200F\uFEFF',
  ],
  ['rule-only', ['DOCX', 'PDF', 'HTML', 'PPTX', 'XLSX', 'MD'], '---'],
  [
    'no-words',
    ['DOCX', 'PDF', 'HTML', 'PPTX', 'XLSX', 'MD'],
    '#\n\n-\n\n![](picture.png)\n\n```\n\n```',
  ],
  [
    'cut-code',
    ['DOCX', 'PPTX', 'PDF', 'MD', 'HTML'],
    '# Guide\n\nRun it.\n\n```js\nconst a = 1;\nfunction x() {',
  ],
  [
    'cut-table',
    ['DOCX', 'XLSX', 'PPTX', 'PDF', 'CSV', 'MD', 'HTML'],
    '# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | tot',
  ],
  [
    'cut-table-ar',
    ['DOCX', 'XLSX', 'PDF', 'CSV'],
    '# جدول\n\n| الاسم | السعر |\n|---|---|\n| قلم | 5 |\n| دفتر | عش',
  ],
  ['header-only', ['CSV'], '| a | b |\n|---|---|'],
  [
    'placeholder',
    ['DOCX', 'PPTX', 'PDF', 'MD', 'HTML', 'TXT'],
    '# Letter\n\nDear [insert name],\n\nThank you for your order.',
  ],
  [
    'lorem',
    ['DOCX', 'PPTX', 'PDF', 'MD', 'HTML', 'TXT'],
    '# Page\n\nLorem ipsum dolor sit amet, consectetur adipiscing elit.',
  ],
  ['braces', ['DOCX', 'PDF', 'TXT'], '# Invoice\n\nInvoice for {{customer name}}, due on Friday.'],
  ['refused', ['DOCX', 'XLSX', 'PPTX', 'PDF', 'CSV', 'TXT'], 'CANNOT: missing_source'],
  [
    'echo',
    ['DOCX', 'PDF', 'TXT', 'MD', 'HTML', 'XLSX', 'PPTX'],
    'write me a report about the quarterly sales of the company',
  ],
].flatMap(([name, formats, content]) =>
  formats.map((format) => ({
    id: `refuse-${name}-${format.toLowerCase()}`,
    format,
    prompt:
      name === 'echo' ? 'write me a report about the quarterly sales of the company' : 'make it',
    content,
  })),
);

export const cases = [...languageCases, ...shapeCases];
