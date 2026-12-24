/**
 * Repeatable cases of the file-generation modules niche-formats, visuals, project-bundle and
 * document-translation, plus the worker's QR code. Run: `node scripts/qa/file-studio/niche/run.mjs`.
 *
 * Each case makes one file from the JSON or text a model would hand over; `niche/readers.py` opens
 * it with a program we did not write, and `expect` is compared with what that program found.
 * `contains` and `lacks` look at the text it read. `refused` cases must end with that reason.
 */

const cairo = { title: 'Dentist', start: '2026-12-29T15:00', timeZone: 'Africa/Cairo' };
const niche = (id, out, spec, rest = {}) => ({ id, engine: 'niche', out, spec, ...rest });
const written = (id, out, text, rest = {}) => ({
  id,
  engine: 'niche',
  from: 'md',
  out,
  text,
  ...rest,
});
const visual = (id, out, spec, rest = {}) => ({ id, engine: 'visual', out, spec, ...rest });
const translate = (id, out, rest) => ({ id, engine: 'translation', out, ...rest });

const BOOK = `# The Lighthouse

A short story about **light** & patience.

## The storm

The wind *never* slept. See [the club](https://example.com/club) and [chapter two](#the-calm).

| Night | Waves |
| --- | ---: |
| one | 3 < 5 |

\`\`\`js
if (a < b && c) { run(); }
# not a heading
\`\`\`

## The calm

1. Sweep
2. Paint

> Nobody came.
`;

const REPORT = `# Trip plan

We leave on **Friday** and return on *Sunday*. Budget: 1,500 EGP.

## What to pack

- Water
- Sun cream
  - factor 50

1. Lock the door
2. Call Sara

| City | Nights |
| --- | --- |
| Aswan | 2 |
| Luxor | 1 |

> Drink a lot.

Use \`npm run trip\` and read [the map](https://example.com/map).

---

End.
`;

const ARABIC = `# خطة الرحلة

نسافر يوم **الجمعة** ونعود الأحد.

- ماء
- واقي شمس

| المدينة | الليالي |
| --- | --- |
| أسوان | 2 |
`;

const flow = {
  type: 'flowchart',
  title: 'Refund request',
  nodes: [
    { id: 'a', label: 'Customer asks', shape: 'round' },
    { id: 'b', label: 'Within 14 days?', shape: 'diamond' },
    { id: 'c', label: 'Refund the card' },
    { id: 'd', label: 'Offer store credit' },
    { id: 'e', label: 'Close the ticket', shape: 'round' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'yes' },
    { from: 'b', to: 'd', label: 'no' },
    { from: 'c', to: 'e' },
    { from: 'd', to: 'e' },
  ],
};
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const chart = (kind, series, rest = {}) => ({
  type: 'chart',
  chart: kind,
  title: 'Sales by month',
  dataOrigin: 'user',
  data: { categories: months, series },
  ...rest,
});
const north = { name: 'North', values: [120, 180, 90, 240, 310, 280] };
const south = { name: 'South', values: [80, 60, 130, 150, 90, 200] };

const SITE_FILES = {
  'index.html':
    '<!doctype html>\n<html lang="ar" dir="rtl">\n<head><meta charset="utf-8"><title>مخبز نور</title><link rel="stylesheet" href="css/style.css"></head>\n<body><h1>مخبز نور</h1><a href="menu.html">القائمة</a><img src="img/bread.svg" alt="خبز"><script src="js/app.js"></script></body>\n</html>\n',
  'menu.html':
    '<!doctype html>\n<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>القائمة</title></head><body><p>خبز بلدي 5 جنيه</p><a href="index.html">رجوع</a></body></html>\n',
  'css/style.css':
    'body { font-family: sans-serif; }\n.hero { background: url("../img/bread.svg"); }\n',
  'js/app.js': "document.querySelector('h1').addEventListener('click', () => alert('أهلا'));\n",
  'img/bread.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>\n',
  'README.md': '# مخبز نور\n\nافتح `index.html` في المتصفح.\n\n```bash\nnpx serve .\n```\n',
};
const NODE_FILES = {
  'package.json':
    '{\n  "name": "todo-api",\n  "type": "module",\n  "scripts": { "start": "node src/server.js", "test": "node --test" },\n  "dependencies": { "express": "^5.0.0" }\n}\n',
  'src/server.js':
    "import express from 'express';\nimport { todos } from './store.js';\n\nconst app = express();\napp.get('/todos', (_request, response) => response.json(todos));\napp.listen(3000);\n",
  'src/store.js': "export const todos = [{ id: 1, text: 'Buy milk', done: false }];\n",
  'test/store.test.js':
    "import assert from 'node:assert';\nimport test from 'node:test';\nimport { todos } from '../src/store.js';\n\ntest('has a first todo', () => assert.equal(todos[0].id, 1));\n",
  '.env.example': 'PORT=3000\nAPI_KEY=\n',
  '.gitignore': 'node_modules\n.env\n',
  'README.md': '# Todo API\n\n```bash\nnpm install\nnpm start\n```\n',
};
const PYTHON_FILES = {
  'main.py':
    "from app.greeting import greet\n\nif __name__ == '__main__':\n    print(greet('Sara'))\n",
  'app/__init__.py': '',
  'app/greeting.py': "def greet(name: str) -> str:\n    return f'Hello {name}'\n",
  'requirements.txt': '',
  'README.md': '# Greeting\n\n```bash\npython main.py\n```\n',
};
const project = (id, files, manifest, rest = {}) => ({
  id,
  engine: 'project',
  out: 'zip',
  files,
  manifest: { title: id, stack: '', entry: Object.keys(files)[0], ...manifest },
  ...rest,
});
const namesOf = (files) => ({ damaged: null, names: Object.keys(files).sort() });

/** What the scripted model answers; anything else comes back as `⟪text⟫`, so it is easy to see. */
const TO_ARABIC = {
  'Quarterly report': 'تقرير ربع سنوي',
  'Sales summary': 'ملخص المبيعات',
  '⟦1⟧Sales grew by ⟦/1⟧⟦2⟧12 percent⟦/2⟧⟦3⟧ in Cairo.⟦/3⟧':
    '⟦1⟧نمت المبيعات بنسبة ⟦/1⟧⟦2⟧12 بالمئة⟦/2⟧⟦3⟧ في القاهرة.⟦/3⟧',
  'Sales grew by': 'نمت المبيعات بنسبة',
  '12 percent': '12 بالمئة',
  'in Cairo.': 'في القاهرة.',
  'Big italic line': 'سطر كبير مائل',
  'Read https://claw-ai.co/report first.': 'اقرأ https://claw-ai.co/report أولا.',
  'Then call the client.': 'ثم اتصل بالعميل.',
  City: 'المدينة',
  Total: 'الإجمالي',
  Cairo: 'القاهرة',
  Paris: 'باريس',
  Sum: 'المجموع',
  'Our plan': 'خطتنا',
  'Open two shops': 'افتتاح متجرين',
  'Hire ten people': 'توظيف عشرة أشخاص',
  'Speak slowly here.': 'تحدث ببطء هنا.',
  Budget: 'الميزانية',
  Item: 'البند',
  Cost: 'التكلفة',
  Rent: 'الإيجار',
};
const TO_ENGLISH = {
  'Hallo & willkommen!': 'Hello & welcome!',
  'Wie geht es dir?\nGut.': 'How are you?\nFine.',
  '<i>Tschüss</i>': '<i>Bye</i>',
  Tschüss: 'Bye',
};

const SRT =
  '1\n00:00:01,000 --> 00:00:03,500\nHallo & willkommen!\n\n2\n00:00:04,000 --> 00:00:06,000\nWie geht es dir?\nGut.\n\n3\n01:02:03,004 --> 01:02:05,000\n<i>Tschüss</i>\n';
const SRT_TIMES = [
  [1000, 3500],
  [4000, 6000],
  [3_723_004, 3_725_000],
];

const calendars = [
  niche(
    'ics-single',
    'ics',
    { events: [{ ...cairo, reminderMinutes: 30, location: 'Clinic; 5, Nile St' }] },
    {
      expect: {
        events: 1,
        summaries: ['Dentist'],
        locations: ['Clinic; 5, Nile St'],
        alarms: 1,
        starts: ['2026-12-29T13:00Z'],
        ends: ['2026-12-29T14:00Z'],
      },
    },
  ),
  niche(
    'ics-weekly-dst',
    'ics',
    {
      events: [
        {
          title: 'Standup',
          start: '2027-03-15T09:00',
          durationMinutes: 15,
          timeZone: 'Europe/Paris',
          recurrence: { frequency: 'WEEKLY', byDay: ['MO'], count: 4 },
        },
      ],
    },
    {
      expect: {
        starts: [
          '2027-03-15T08:00Z',
          '2027-03-22T08:00Z',
          '2027-03-29T07:00Z',
          '2027-04-05T07:00Z',
        ],
      },
    },
  ),
  niche(
    'ics-january-series',
    'ics',
    {
      events: [
        {
          title: 'Gym',
          start: '2027-01-04T18:00',
          timeZone: 'America/New_York',
          recurrence: { frequency: 'WEEKLY', byDay: ['MO'], count: 2 },
        },
      ],
    },
    { expect: { starts: ['2027-01-04T23:00Z', '2027-01-11T23:00Z'] } },
  ),
  niche(
    'ics-two-years-one-zone',
    'ics',
    {
      events: ['2027-07-01T10:00', '2028-12-01T10:00'].map((start) => ({
        title: start,
        start,
        timeZone: 'Europe/London',
        recurrence: { frequency: 'DAILY', count: 1 },
      })),
    },
    { expect: { starts: ['2027-07-01T09:00Z', '2028-12-01T10:00Z'] } },
  ),
  niche(
    'ics-casablanca-ramadan',
    'ics',
    {
      events: [
        {
          title: 'Class',
          start: '2027-01-15T09:00',
          timeZone: 'Africa/Casablanca',
          recurrence: { frequency: 'MONTHLY', count: 26 },
        },
      ],
    },
    {
      // Clocks go back for Ramadan, which moves every year: 23 January to 5 March in 2028.
      read: { range: ['2028-01-20', '2028-04-01'] },
      expect: { starts: ['2028-02-15T09:00Z', '2028-03-15T08:00Z'] },
    },
  ),
  niche(
    'ics-half-hour-zone',
    'ics',
    {
      events: [
        {
          title: 'Surf',
          start: '2027-10-02T10:00',
          timeZone: 'Australia/Lord_Howe',
          recurrence: { frequency: 'DAILY', count: 3 },
        },
      ],
    },
    { expect: { starts: ['2027-10-01T23:30Z', '2027-10-02T23:00Z', '2027-10-03T23:00Z'] } },
  ),
  niche(
    'ics-offset-zone',
    'ics',
    {
      events: [
        {
          title: 'Call',
          start: '2027-02-01T10:00',
          timeZone: '+03:00',
          recurrence: { frequency: 'DAILY', count: 2 },
        },
      ],
    },
    { expect: { starts: ['2027-02-01T07:00Z', '2027-02-02T07:00Z'] } },
  ),
  niche(
    'ics-all-day-birthday',
    'ics',
    {
      events: [
        {
          title: 'عيد ميلاد ماما',
          start: '2027-05-12',
          recurrence: { frequency: 'YEARLY', until: '2029-05-12' },
        },
      ],
    },
    {
      expect: {
        summaries: ['عيد ميلاد ماما'],
        starts: ['2027-05-12', '2028-05-12', '2029-05-12'],
      },
    },
  ),
  niche(
    'ics-until-last-day',
    'ics',
    {
      events: [
        {
          title: 'Course',
          start: '2026-06-01T20:00',
          timeZone: 'America/Los_Angeles',
          recurrence: { frequency: 'DAILY', until: '2026-06-03' },
        },
      ],
    },
    { expect: { starts: ['2026-06-02T03:00Z', '2026-06-03T03:00Z', '2026-06-04T03:00Z'] } },
  ),
  niche(
    'ics-first-monday',
    'ics',
    {
      events: [
        {
          title: 'Rent',
          start: '2027-01-04',
          recurrence: { frequency: 'MONTHLY', byDay: ['1MO'], count: 3 },
        },
      ],
    },
    { expect: { starts: ['2027-01-04', '2027-02-01', '2027-03-01'] } },
  ),
  niche(
    'ics-start-off-pattern',
    'ics',
    {
      events: [
        {
          title: 'Yoga',
          start: '2027-01-01T08:00',
          timeZone: 'Africa/Cairo',
          recurrence: { frequency: 'WEEKLY', byDay: ['TU', 'TH'], count: 3 },
        },
      ],
    },
    { expect: { starts: ['2027-01-05T06:00Z', '2027-01-07T06:00Z', '2027-01-12T06:00Z'] } },
  ),
  niche(
    'ics-no-zone',
    'ics',
    { events: [{ title: 'x', start: '2026-12-29T15:00' }] },
    { refused: 'unknownTimeZone' },
  ),
];

const contacts = [
  niche(
    'vcf-two',
    'vcf',
    {
      contacts: [
        {
          fullName: 'Sara Ali',
          familyName: 'Ali',
          givenName: 'Sara',
          phones: [{ number: '+20 100 123 4567', type: 'WORK' }],
          emails: ['sara@example.com'],
          organization: 'Nile; Co, Ltd',
          title: 'CEO',
          address: '5 Nile St, Cairo',
          url: 'https://example.com/a,b;c?x=1',
          note: 'Line one\nLine two, with \\ and ;',
        },
        { fullName: 'أحمد محمود', phones: [{ number: '٠١٠٠١٢٣٤٥٦٧' }] },
      ],
    },
    {
      expect: {
        cards: [
          {
            name: 'Sara Ali',
            given: 'Sara',
            family: 'Ali',
            phones: ['+20 100 123 4567'],
            emails: ['sara@example.com'],
            org: 'Nile; Co, Ltd',
            url: 'https://example.com/a,b;c?x=1',
            street: '5 Nile St, Cairo',
            note: 'Line one\nLine two, with \\ and ;',
          },
          { name: 'أحمد محمود', phones: ['01001234567'] },
        ],
      },
    },
  ),
];

const subtitles = [
  niche(
    'srt-arabic',
    'srt',
    {
      cues: [
        { startMs: 0, endMs: 1500, text: 'مرحبا بكم' },
        { startMs: 1500, endMs: 4000, text: 'سطر\nثان & أخير' },
      ],
    },
    {
      expect: {
        cues: 2,
        times: [
          [0, 1500],
          [1500, 4000],
        ],
      },
      contains: ['مرحبا بكم', 'ثان & أخير'],
    },
  ),
  niche(
    'vtt-signs',
    'vtt',
    { cues: [{ startMs: 250, endMs: 1500, text: 'if x < 5 & y > 3' }] },
    { expect: { cues: 1, times: [[250, 1500]] }, contains: ['if x < 5 & y > 3'] },
  ),
  {
    id: 'srt-to-vtt',
    engine: 'niche',
    from: 'srt',
    out: 'vtt',
    text: SRT,
    expect: { cues: 3, times: SRT_TIMES },
    contains: ['Hallo & willkommen!', 'Tschüss'],
  },
  {
    id: 'vtt-to-srt',
    engine: 'niche',
    from: 'vtt',
    out: 'srt',
    text: 'WEBVTT - demo\n\nNOTE made by hand\n\nintro\n00:01.000 --> 00:02.000 align:start\n<v Sara>Use the &lt;b&gt; tag</v>\n\n00:03.000 --> 00:04.000\nEnd\n',
    expect: {
      cues: 2,
      times: [
        [1000, 2000],
        [3000, 4000],
      ],
    },
    contains: ['tag', 'End'],
    lacks: ['Sara', '&lt;'],
  },
  {
    id: 'srt-to-txt',
    engine: 'niche',
    from: 'srt',
    out: 'txt',
    text: SRT,
    contains: ['Wie geht es dir?\nGut.'],
    lacks: ['-->', '<i>'],
  },
];

const tex = [
  niche(
    'tex-article',
    'tex',
    {
      language: 'en',
      title: 'Energy & 100% "proof"',
      author: 'Sara_Ali',
      blocks: [
        { kind: 'heading', text: 'Intro #1' },
        {
          kind: 'paragraph',
          text: 'Costs $5 ~ 10% of {all} \\ x^2 <= y_1 | "quoted" — naïve café.\n\nA second paragraph.',
        },
        { kind: 'equation', math: 'E = mc^2 + \\sum_{i=1}^{n} \\frac{1}{i^2}' },
        {
          kind: 'equation',
          math: '\\begin{aligned} a &= b \\\\ c &= \\text{done} \\end{aligned}',
        },
        { kind: 'list', items: ['[one] item', 'two'] },
      ],
    },
    {
      expect: { missingCharacters: 0, pages: 1 },
      contains: ['Energy & 100%', 'Sara_Ali', 'Costs $5', '[one] item', 'naïve café'],
    },
  ),
  niche(
    'tex-arabic',
    'tex',
    {
      language: 'ar',
      title: 'تقرير الطاقة',
      blocks: [
        { kind: 'heading', text: 'مقدمة' },
        { kind: 'paragraph', text: 'هذا نص عربي قصير مع Open Source 100% في وسطه.' },
        { kind: 'equation', math: 'a^2 + b^2 = c^2' },
      ],
    },
    { expect: { missingCharacters: 0 } },
  ),
  niche(
    'tex-russian',
    'tex',
    {
      language: 'ru',
      title: 'Отчёт',
      blocks: [{ kind: 'paragraph', text: 'Привет, мир. Ελληνικά.' }],
    },
    { expect: { missingCharacters: 0 }, contains: ['Привет, мир'] },
  ),
  niche(
    'tex-chinese',
    'tex',
    { language: 'zh', title: '报告', blocks: [{ kind: 'paragraph', text: '你好，世界。' }] },
    { expect: { missingCharacters: 0 }, contains: ['你好'] },
  ),
  niche(
    'tex-shell',
    'tex',
    { blocks: [{ kind: 'equation', math: '\\input{/etc/passwd}' }] },
    { refused: 'bannedCommand' },
  ),
];

const notebooks = [
  niche(
    'ipynb-python',
    'ipynb',
    {
      language: 'python',
      cells: [
        { type: 'markdown', source: '# Totals\nأرقام' },
        { type: 'code', source: 'values = [1, 2, 3]\ntotal = sum(values)' },
        { type: 'code', source: "print(f'total={total}')", outputs: [{ fake: true }] },
      ],
    },
    {
      expect: {
        cells: ['markdown', 'code', 'code'],
        storedOutputs: 0,
        kernel: 'python3',
        ran: 'total=6\n',
      },
      contains: ['أرقام'],
    },
  ),
];

/** Books and documents, written from the Markdown a model hands over. */
const documents = [
  written('epub-book', 'epub', BOOK, {
    expect: {
      epubcheck: 0,
      problems: [],
      title: 'The Lighthouse',
      chapters: 3,
      toc: ['The Lighthouse', 'The storm', 'The calm'],
      tables: 1,
      direction: 'ltr',
    },
    contains: ['The storm', 'if (a < b && c)', 'Sweep', 'Nobody came.'],
    lacks: ['**', '## '],
  }),
  written(
    'epub-arabic',
    'epub',
    '# حكاية المنارة\n\nمقدمة قصيرة.\n\n## العاصفة\n\nهبت **الرياح**.\n\n## الهدوء\n\nانتهى.\n',
    {
      expect: {
        epubcheck: 0,
        title: 'حكاية المنارة',
        language: 'ar',
        direction: 'rtl',
        chapters: 3,
      },
    },
  ),
  written('epub-no-heading', 'epub', 'Just a few words about bread.\n\nAnd a second line.\n', {
    expect: { epubcheck: 0, title: 'Just a few words about bread.', chapters: 1 },
  }),
  written('epub-english-with-arabic', 'epub', '# Greetings\n\nIn Cairo people say مرحبا first.\n', {
    expect: { epubcheck: 0, direction: 'ltr' },
  }),
  niche(
    'epub-spec',
    'epub',
    {
      title: 'Two <tales> & more',
      language: 'fr',
      author: 'Zoé',
      chapters: [
        {
          title: 'Un',
          markdown: 'Voir [ceci](autre.md) et [cela](#rien).\n\n![x](http://e/x.png)',
        },
        { title: 'Deux', markdown: '# Deux\n\n- a & b' },
      ],
    },
    {
      expect: {
        epubcheck: 0,
        title: 'Two <tales> & more',
        language: 'fr',
        chapters: 2,
        toc: ['Un', 'Deux'],
      },
      contains: ['a & b', 'ceci'],
    },
  ),
  written('odt-report', 'odt', REPORT, {
    expect: { headings: ['Trip plan', 'What to pack'], tables: 1 },
    contains: ['Aswan', 'Sun cream', 'npm run trip', 'Drink a lot.'],
    lacks: ['**', '| ---', '## '],
  }),
  written('odt-arabic', 'odt', ARABIC, {
    expect: { headings: ['خطة الرحلة'], tables: 1, drawnBold: true, firstLine: 'right' },
    contains: ['أسوان'],
    lacks: ['**', '| '],
  }),
  written('rtf-report', 'rtf', REPORT, {
    contains: ['Trip plan', 'Friday', 'Aswan', 'Sun cream', 'Drink a lot.'],
    lacks: ['**', '| ---', '## '],
  }),
  written('rtf-arabic', 'rtf', ARABIC, {
    expect: { drawnBold: true, firstLine: 'right' },
    contains: ['خطة الرحلة', 'أسوان'],
    lacks: ['**', '| ---'],
  }),
  {
    id: 'odt-plain-text',
    engine: 'niche',
    from: 'txt',
    out: 'odt',
    text: 'Dear Sara,\n\n  two  spaces\tand *stars* stay\n# 5 is a number\n',
    contains: ['  two  spaces', '*stars*', '# 5 is a number'],
    expect: { headings: [] },
  },
  {
    id: 'docx-to-txt',
    engine: 'niche',
    from: 'docx',
    fixture: 'report.docx',
    out: 'txt',
    contains: ['Sales grew by 12 percent in Cairo.', 'Cairo', '1500'],
  },
  {
    id: 'epub-to-txt',
    engine: 'niche',
    from: 'epub',
    output: 'epub-book.epub',
    out: 'txt',
    contains: ['The storm', 'if (a < b && c) { run(); }', 'Sweep'],
  },
  {
    id: 'odt-to-txt',
    engine: 'niche',
    from: 'odt',
    output: 'odt-report.odt',
    out: 'txt',
    contains: ['What to pack', 'Aswan\t2', 'Call Sara'],
  },
  {
    id: 'rtf-to-txt',
    engine: 'niche',
    from: 'rtf',
    output: 'rtf-arabic.rtf',
    out: 'txt',
    contains: ['خطة الرحلة', 'أسوان\t2'],
  },
];

const shapes = [
  niche(
    'stl-open-box',
    'stl',
    {
      bodies: [
        {
          kind: 'solid',
          boxes: [
            { at: [0, 0, 0], size: [40, 30, 20] },
            { at: [2, 2, 2], size: [36, 26, 18], cut: true },
          ],
        },
      ],
    },
    { expect: { watertight: true, volume: 7152, size: [40, 30, 20], bodies: 1 } },
  ),
  niche(
    'stl-tube-and-peg',
    'stl',
    {
      bodies: [
        { kind: 'tube', at: [0, 0, 0], radius: 10, innerRadius: 5, height: 5 },
        { kind: 'cylinder', at: [30, 0, 0], radius: 4, height: 12 },
      ],
    },
    { expect: { watertight: true, bodies: 2, size: [44, 20, 12] } },
  ),
  niche(
    'stl-shapes-cross',
    'stl',
    {
      bodies: [
        { kind: 'cylinder', at: [0, 0, 0], radius: 5, height: 5 },
        { kind: 'cylinder', at: [1, 0, 0], radius: 5, height: 5 },
      ],
    },
    { refused: 'bodiesOverlap' },
  ),
];

const diagrams = [
  visual('flow-refund', 'png', flow),
  visual('flow-refund-svg', 'svg', flow, { expect: { root: 'svg' } }),
  visual('flow-refund-pdf', 'pdf', flow, {
    expect: { pages: 1 },
    contains: ['Refund request', 'Within 14 days?'],
  }),
  visual('flow-arabic', 'png', {
    type: 'flowchart',
    title: 'طلب إجازة',
    direction: 'across',
    nodes: [
      { id: '1', label: 'الموظف يقدم الطلب' },
      { id: '2', label: 'موافقة المدير؟', shape: 'diamond' },
      { id: '3', label: 'تسجيل الإجازة' },
    ],
    edges: [
      { from: '1', to: '2' },
      { from: '2', to: '3', label: 'نعم' },
      { from: '2', to: '1', label: 'لا، عدل الطلب' },
    ],
  }),
  visual('state-self-loop', 'png', {
    type: 'flowchart',
    title: 'Job states',
    nodes: [
      { id: 'q', label: 'Queued', shape: 'round' },
      { id: 'r', label: 'Running', shape: 'round' },
      { id: 'd', label: 'Done', shape: 'round' },
    ],
    edges: [
      { from: 'q', to: 'r', label: 'start' },
      { from: 'r', to: 'r', label: 'retry' },
      { from: 'r', to: 'q', label: 'pause' },
      { from: 'r', to: 'd', label: 'finish' },
    ],
  }),
  ...['down', 'across'].map((direction) =>
    visual(`flow-long-labels-${direction}`, 'png', {
      type: 'flowchart',
      direction,
      nodes: ['Ask', 'Pay', 'Refuse', 'Wait'].map((label) => ({ id: label, label })),
      edges: [
        { from: 'Ask', to: 'Pay', label: 'the customer already paid' },
        { from: 'Ask', to: 'Refuse', label: 'the customer never paid' },
        { from: 'Refuse', to: 'Wait', label: 'asked for more time' },
        { from: 'Wait', to: 'Ask', label: 'one week later' },
        { from: 'Ask', to: 'Ask', label: 'again' },
      ],
    }),
  ),
  visual('org-chart', 'png', {
    type: 'flowchart',
    title: 'Company',
    nodes: [
      'CEO',
      'CTO',
      'CFO',
      'COO',
      'Backend team',
      'Frontend team',
      'Accounting',
      'Support',
      'Logistics',
    ].map((label, index) => ({ id: String(index), label })),
    edges: ['01', '02', '03', '14', '15', '26', '37', '38'].map(([from, to]) => ({ from, to })),
  }),
  visual('er-diagram', 'png', {
    type: 'flowchart',
    title: 'Shop database',
    direction: 'across',
    nodes: [
      { id: 'u', label: 'users\nid, email, name' },
      { id: 'o', label: 'orders\nid, user_id, total' },
      { id: 'i', label: 'order_items\norder_id, product_id, quantity' },
      { id: 'p', label: 'products\nid, title, price' },
    ],
    edges: [
      { from: 'u', to: 'o', label: '1..n' },
      { from: 'o', to: 'i', label: '1..n' },
      { from: 'p', to: 'i', label: '1..n' },
    ],
  }),
  visual('mindmap', 'png', {
    type: 'mindmap',
    title: 'Launch',
    root: {
      label: 'Launch',
      children: [
        { label: 'Marketing', children: [{ label: 'Blog' }, { label: 'Ads' }] },
        { label: 'Product', children: [{ label: 'Beta' }] },
        { label: 'Legal' },
        {
          label: 'Support',
          children: [
            { label: 'Docs' },
            { label: 'Chat' },
            { label: 'A longer sentence that has to wrap in its box' },
          ],
        },
      ],
    },
  }),
  visual('timeline', 'png', {
    type: 'timeline',
    title: 'History',
    events: [
      {
        when: '2021',
        label:
          'Founded in a small flat in Cairo by three friends who wanted to make every model available in one place',
      },
      { when: 'March 2023', label: 'First customers' },
      { when: '2026', label: 'File studio' },
    ],
  }),
  visual('timeline-arabic', 'svg', {
    type: 'timeline',
    title: 'تاريخ',
    events: [
      { when: '١٩٥٢', label: 'الثورة' },
      { when: '١٩٧٣', label: 'حرب أكتوبر' },
    ],
  }),
];

const pie = (kind, categories, values, rest = {}) => ({
  type: 'chart',
  chart: kind,
  data: { categories, series: [{ name: 's', values }] },
  ...rest,
});

const charts = [
  visual('chart-bar', 'png', chart('bar', [north, south], { xLabel: 'Month', yLabel: 'Units' })),
  visual('chart-stacked', 'png', chart('stacked_bar', [north, south])),
  visual(
    'chart-line',
    'png',
    chart('line', [north, { ...south, values: [80, null, 130, 150, -40, 200] }]),
  ),
  visual('chart-area', 'png', chart('area', [north])),
  visual(
    'chart-pie',
    'png',
    pie('pie', ['إيجار', 'أكل', 'مواصلات'], [5000, 3500, 1500], {
      title: 'ميزانية البيت',
      dataOrigin: 'user',
    }),
  ),
  visual('chart-donut', 'pdf', pie('donut', ['A', 'B'], [1, 2]), {
    contains: ['66.7%', 'Illustrative figures, not verified'],
  }),
  visual('chart-scatter', 'png', {
    type: 'chart',
    chart: 'scatter',
    title: 'Height and weight',
    dataOrigin: 'user',
    data: {
      categories: ['150', '160', '171.5', '180'],
      series: [{ name: 'kg', values: [50, 61, 70, 82] }],
    },
  }),
  visual(
    'chart-tiny-values',
    'pdf',
    pie('bar', ['a', 'b'], [0.00001, 0.00004], { title: 'Error rate', dataOrigin: 'user' }),
    { contains: ['0.00001', '0.00004'] },
  ),
  visual(
    'chart-big-values',
    'png',
    chart(
      'bar',
      [
        {
          name: 'Revenue',
          values: [
            1_250_000_000, 980_000_000, 2_400_000_000, 1_900_000_000, 3_100_000_000, 2_750_000_000,
          ],
        },
      ],
      { yLabel: 'EGP' },
    ),
  ),
  visual(
    'chart-csv',
    'pdf',
    {
      type: 'chart',
      chart: 'bar',
      title: 'Orders',
      table: { category: 'City', values: [{ column: 'Amount', aggregate: 'sum' }] },
    },
    {
      csv: 'City;Amount\nCairo;1.500\nParis;2.000,50\nCairo;500\nRome;none\n',
      contains: ['2000', '2000.5', 'Rows left out'],
    },
  ),
  visual('chart-pie-negative', 'png', pie('pie', ['a', 'b'], [1, -2]), {
    refused: 'pie_negative',
  }),
];

/** Codes a phone or a till reads. */
const codes = [
  {
    id: 'qr-link',
    engine: 'qr',
    out: 'png',
    text: 'https://claw-ai.co/?a=1&b=2',
    expect: { codes: ['QR-Code:https://claw-ai.co/?a=1&b=2'] },
  },
  {
    id: 'qr-wifi',
    engine: 'qr',
    out: 'svg',
    text: 'WIFI:T:WPA;S:Home;P:pass1234;;',
    expect: { codes: ['QR-Code:WIFI:T:WPA;S:Home;P:pass1234;;'] },
  },
  {
    id: 'qr-arabic',
    engine: 'qr',
    out: 'png',
    text: 'أهلا بكم',
    expect: { codes: ['QR-Code:أهلا بكم'] },
  },
  visual(
    'barcode-ean13',
    'png',
    { type: 'barcode', text: '590123412345', format: 'ean13' },
    { expect: { codes: ['EAN-13:5901234123457'] } },
  ),
  visual(
    'barcode-ean8',
    'svg',
    { type: 'barcode', text: '96385074' },
    { expect: { codes: ['EAN-8:96385074'] } },
  ),
  visual(
    'barcode-upca',
    'png',
    { type: 'barcode', text: '036000291452' },
    { expect: { codes: ['EAN-13:0036000291452'] } },
  ),
  visual(
    'barcode-code128',
    'png',
    { type: 'barcode', title: 'Shelf 4', text: 'ABC-abc 1234567' },
    { expect: { codes: ['CODE-128:ABC-abc 1234567'] } },
  ),
  visual(
    'barcode-arabic-title',
    'png',
    { type: 'barcode', title: 'خبز بلدي', text: '5901234123457' },
    { expect: { codes: ['EAN-13:5901234123457'] } },
  ),
  visual(
    'barcode-pairs-of-digits',
    'pdf',
    { type: 'barcode', text: '20261222' },
    { contains: ['20261222'] },
  ),
  visual(
    'barcode-bad-check-digit',
    'png',
    { type: 'barcode', text: '5901234123450' },
    { refused: 'barcode' },
  ),
];

const projects = [
  project(
    'site-arabic',
    SITE_FILES,
    { runCommands: ['npx serve .'] },
    {
      options: { rtl: true, offline: true },
      expect: namesOf(SITE_FILES),
      contains: ['مخبز نور', 'خبز بلدي'],
    },
  ),
  project(
    'node-api',
    NODE_FILES,
    { entry: 'src/server.js', runCommands: ['npm install', 'npm start'] },
    { expect: namesOf(NODE_FILES) },
  ),
  project(
    'python-app',
    PYTHON_FILES,
    {
      runCommands: ['python main.py'],
      files: Object.keys(PYTHON_FILES).map((path) => ({
        path,
        allowEmpty: path === 'requirements.txt',
      })),
    },
    { expect: namesOf(PYTHON_FILES) },
  ),
  project(
    'site-edit',
    {
      'menu.html': SITE_FILES['menu.html'].replace('5 جنيه', '7 جنيه'),
      'about.html':
        '<!doctype html><html lang="ar" dir="rtl"><head><title>عنا</title></head><body><a href="index.html">رجوع</a></body></html>\n',
    },
    { entry: 'index.html', delete: ['README.md'] },
    {
      output: 'site-arabic.zip',
      expect: {
        damaged: null,
        names: [
          'about.html',
          ...Object.keys(SITE_FILES).filter((name) => name !== 'README.md'),
        ].sort(),
      },
      contains: ['7 جنيه', 'عنا'],
      lacks: ['5 جنيه'],
    },
  ),
  project(
    'site-broken-link',
    {
      ...SITE_FILES,
      'menu.html': '<!doctype html><html dir="rtl"><body><a href="gone.html">x</a></body></html>\n',
    },
    {},
    { refused: 'VERIFY_FAILED' },
  ),
  project(
    'node-install-hook',
    {
      ...NODE_FILES,
      'package.json':
        '{"name":"x","dependencies":{"express":"5"},"scripts":{"postinstall":"node src/store.js"}}\n',
    },
    { entry: 'src/server.js' },
    { refused: 'REFUSED_UNSAFE' },
  ),
];

/** Whole documents translated by a scripted model. */
const translations = [
  translate('docx-to-arabic', 'docx', {
    fixture: 'report.docx',
    language: 'ar',
    answers: TO_ARABIC,
    expect: {
      headers: ['تقرير ربع سنوي'],
      bold: ['12 بالمئة'],
      cells: ['المدينة', 'الإجمالي', 'القاهرة', '1500'],
      drawnBold: true,
      firstLine: 'right',
    },
    contains: [
      'نمت المبيعات بنسبة 12 بالمئة في القاهرة.',
      'https://claw-ai.co/report',
      '2026-12-22',
    ],
    lacks: ['⟦', '⟪', 'Sales'],
  }),
  translate('xlsx-to-arabic', 'xlsx', {
    fixture: 'sales.xlsx',
    language: 'ar',
    answers: TO_ARABIC,
    expect: {
      rtl: [true],
      rows: {
        Sales: [
          ['المدينة', 'الإجمالي'],
          ['القاهرة', 1500],
          ['باريس', 900],
          ['المجموع', '=SUM(B2:B3)'],
        ],
      },
    },
  }),
  translate('pptx-to-arabic', 'pptx', {
    fixture: 'plan.pptx',
    language: 'ar',
    answers: TO_ARABIC,
    expect: {
      slides: [
        { texts: ['خطتنا', 'افتتاح متجرين\nتوظيف عشرة أشخاص'], notes: 'تحدث ببطء هنا.' },
        { texts: ['الميزانية', 'البند', 'التكلفة', 'الإيجار', '4000'] },
      ],
    },
  }),
  translate('docx-messy-model', 'docx', {
    // The first answer loses segments and every answer loses its marks; the file is still whole.
    fixture: 'report.docx',
    language: 'ar',
    answers: TO_ARABIC,
    faults: { dropFirst: 2, stripMarks: true },
    expect: { bold: ['12 بالمئة'] },
    contains: ['نمت المبيعات بنسبة 12 بالمئة في القاهرة.', 'ثم اتصل بالعميل.'],
    lacks: ['⟦', '⟪'],
  }),
  translate('srt-to-english', 'srt', {
    text: SRT,
    language: 'en',
    answers: TO_ENGLISH,
    expect: { cues: 3, times: SRT_TIMES },
    contains: ['Hello & welcome!', 'How are you?\nFine.', '<i>Bye</i>'],
  }),
  translate('vtt-to-english', 'vtt', {
    text: 'WEBVTT\n\nNOTE nicht anfassen\n\n00:01.000 --> 00:02.000 align:start\nTschüss\n',
    language: 'en',
    answers: TO_ENGLISH,
    expect: { cues: 1, times: [[1000, 2000]] },
    contains: ['Bye'],
  }),
  translate('md-to-english', 'md', {
    text: '# Hallo\r\n\r\n- [ ] Eins mit `npm run dev`\r\n\r\n| Stadt | Preis |\r\n| --- | ---: |\r\n| Köln | 5 |\r\n\r\n```sh\r\necho Hallo\r\n```\r\n',
    language: 'en',
    answers: {
      Hallo: 'Hello',
      'Eins mit `npm run dev`': 'One with `npm run dev`',
      Stadt: 'City',
      Preis: 'Price',
      Köln: 'Cologne',
    },
    contains: [
      '# Hello\r\n',
      '- [ ] One with `npm run dev`',
      '| City | Price |',
      '| Cologne | 5 |',
      'echo Hallo',
    ],
  }),
  translate('txt-model-echo', 'txt', {
    text: 'eins\nzwei\ndrei\nvier\nfünf\nsechs\n',
    language: 'en',
    faults: { echo: true },
    refused: 'UNCHANGED',
  }),
];

export const cases = [
  ...calendars,
  ...contacts,
  ...subtitles,
  ...tex,
  ...notebooks,
  ...documents,
  ...shapes,
  ...diagrams,
  ...charts,
  ...codes,
  ...projects,
  ...translations,
];
