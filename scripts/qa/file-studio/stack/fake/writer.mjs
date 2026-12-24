// The scripted writer: short, valid, non-empty content for every shape a service asks a model for. What it writes
// is the same few sentences whatever the topic, plus the user's own words, so a tester can find them in the file.

const isArabic = (text) => /\p{Script=Arabic}/u.test(text);
const clip = (text, size) => text.replaceAll(/\s+/gu, ' ').trim().slice(0, size);

/** The user's request without the wrapping a surface may put around it. */
function topicOf(user) {
  return clip(user.replaceAll(/\[Platform note[^\]]*\]/gu, ' ').replaceAll(/<[^>]{1,200}>/gu, ' '), 90).replaceAll(/["\\|#`]/gu, '') || 'Untitled';
}

function markdown(user) {
  const topic = topicOf(user);
  return isArabic(topic)
    ? `# تقرير تجريبي\n\nملخص قصير عن: ${topic}.\n\n## النقاط\n\n- النقطة الأولى تشرح الفكرة.\n- النقطة الثانية تذكر مثالا واضحا.\n\n| البند | الكمية | السعر |\n| --- | --- | --- |\n| قلم | 3 | 12 |\n| دفتر | 5 | 40 |\n\n## الخلاصة\n\nهذا نص كتبه نموذج تجريبي للاختبار.\n`
    : `# Scripted Report\n\nA short summary about: ${topic}.\n\n## Points\n\n- The first point explains the idea.\n- The second point gives a clear example.\n\n| Item | Quantity | Price |\n| --- | --- | --- |\n| Pen | 3 | 12 |\n| Notebook | 5 | 40 |\n\n## Conclusion\n\nThis text was written by the scripted test model.\n`;
}

const TABLE = {
  en: '| Item | Quantity | Price |\n| --- | --- | --- |\n| Pen | 3 | 12 |\n| Notebook | 5 | 40 |\n| Ruler | 2 | 9 |',
  ar: '| البند | الكمية | السعر |\n| --- | --- | --- |\n| قلم | 3 | 12 |\n| دفتر | 5 | 40 |\n| مسطرة | 2 | 9 |',
};

/** The pasted or attached material a "use that content" writer has to carry over, when there is any. */
function given(system, user) {
  return /use that content, complete|complete new version with only/iu.test(system) && user.length > 60 ? user : null;
}

function specFor(format, user) {
  const title = topicOf(user);
  const specs = {
    ICS: { events: [{ title, start: '2027-01-10T10:00', durationMinutes: 60, timeZone: 'Africa/Cairo', location: 'Cairo' }] },
    VCF: { contacts: [{ fullName: 'Sample Person', emails: ['sample@example.com'], organization: 'Example' }] },
    SRT: { cues: [{ startMs: 0, endMs: 2000, text: 'First line' }, { startMs: 2100, endMs: 4000, text: 'Second line' }] },
    IPYNB: { language: 'python', cells: [{ type: 'markdown', source: `# ${title}` }, { type: 'code', source: 'print(1 + 1)' }] },
    TEX: { language: 'en', title, author: 'Scripted model', blocks: [{ kind: 'heading', text: 'Intro' }, { kind: 'paragraph', text: 'A short paragraph.' }, { kind: 'equation', math: 'a^2 + b^2 = c^2' }] },
    STL: { bodies: [{ kind: 'solid', boxes: [{ at: [0, 0, 0], size: [20, 20, 10], cut: false }] }] },
    PNG: { type: 'flowchart', title, direction: 'down', nodes: [{ id: 'a', label: 'Start', shape: 'round' }, { id: 'b', label: 'Work', shape: 'box' }, { id: 'c', label: 'Done', shape: 'round' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] },
  };
  return JSON.stringify(specs[{ VTT: 'SRT', SVG: 'PNG', PDF: 'PNG' }[format] ?? format] ?? specs.PNG);
}

function project(user) {
  const title = topicOf(user);
  const files = {
    'index.html': `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${title}</title><link rel="stylesheet" href="style.css"></head>\n<body><main><h1>${title}</h1><p>A small page made for a test.</p></main><script src="app.js"></script></body>\n</html>`,
    'style.css': 'body { font-family: sans-serif; margin: 2rem; }',
    'app.js': "document.querySelector('h1').addEventListener('click', () => { document.body.classList.toggle('on'); });",
    'README.md': `# ${title}\n\nOpen index.html in a browser.`,
  };
  const plan = {
    title,
    stack: 'html',
    entry: 'index.html',
    runCommands: [],
    files: Object.keys(files).map((path) => ({ path, purpose: `The ${path} file` })),
  };
  return [
    JSON.stringify(plan),
    ...Object.entries(files).map(([path, body]) => `<<<CLAW_FILE ${path}>>>\n${body}\n<<<CLAW_END ${path}>>>`),
  ].join('\n');
}

/** `Hello` becomes `[fr] Hello`: a change a tester can see, with every mark kept. */
function translate(user) {
  const { targetLanguage, segments } = JSON.parse(user);
  return JSON.stringify({ segments: segments.map(({ id, text }) => ({ id, text: `[${targetLanguage}] ${text}` })) });
}

function officeEdits(prompt) {
  const request = /^REQUEST: (.*)$/mu.exec(prompt)?.[1] ?? '""';
  const asked = JSON.parse(request);
  const swap = /(?:replace|change|بدل|غير)\s+["'“]?(.+?)["'”]?\s+(?:with|to|by|الى|إلى|ب)\s+["'“]?(.+?)["'”]?\s*$/iu.exec(asked);
  if (swap !== null) {
    return JSON.stringify({ operations: [{ kind: 'replace_text', find: swap[1], replace: swap[2] }] });
  }
  const cell = /\b([A-Z]{1,2}\d{1,4})\b\s*(?:=|to)\s*(\S+)/u.exec(asked);
  return JSON.stringify({
    operations: cell === null ? [] : [{ kind: 'set_cell', cell: cell[1], value: Number.isNaN(Number(cell[2])) ? cell[2] : Number(cell[2]) }],
  });
}

const NO_WEB = { action: 'answer', urls: [], query: null, maxPages: 1, render: null, thinking: 'Nothing to look up.', narration: 'I can answer directly.', needsWeb: false, reason: 'scripted' };

/** What a prompt is asking for, first match wins: `[what it is called in the log, test, answer]`. */
const LANES = [
  ['translation', (all) => all.includes('You translate document text'), ({ user }) => translate(user)],
  ['office-edit', (all) => all.includes('Turn the request into exact edits of an Office file'), ({ all }) => officeEdits(all)],
  ['project', (all) => all.includes('You write a complete, working project') || all.includes('in the middle of writing this project'), ({ user }) => project(user)],
  ['spec', (all) => /You prepare the (\S+) file/u.test(all), ({ all, user }) => specFor(/You prepare the (\S+) file/u.exec(all)[1].toUpperCase(), user)],
  [
    'writer',
    (all) => /You write the content of an? (\S+) file/u.test(all),
    ({ all, system, user }) => {
      const format = /You write the content of an? (\S+) file/u.exec(all)[1].toUpperCase();
      const table = TABLE[isArabic(user) ? 'ar' : 'en'];
      if (format === 'CSV') return table;
      if (format === 'XLSX') return `# Scripted Sheet\n\n## Items\n\n${table}`;
      if (['JSON', 'YAML', 'XML', 'TOML', 'TSV', 'PARQUET'].includes(format)) {
        return JSON.stringify([{ item: 'Pen', quantity: 3, price: 12 }, { item: 'Notebook', quantity: 5, price: 40 }]);
      }
      return given(system, user) ?? markdown(user);
    },
  ],
  ['no-web', (all) => /"needsWeb"|You plan how to answer|"subQuestions"/u.test(all), () => JSON.stringify(NO_WEB)],
  ['about-app', (all) => all.includes('"aboutThisApp"'), () => '{"textTask": false, "aboutThisApp": false}'],
];

/** `{ lane, text }`. A JSON-only question nobody scripted gets `{}`, which callers read as "no answer". */
export function writeAnswer({ system, user }) {
  const all = `${system}\n${user}`;
  const lane = LANES.find(([, matches]) => matches(all));
  if (lane !== undefined) return { lane: lane[0], text: lane[2]({ all, system, user }) };
  if (/(?:reply|answer|return|respond)[^.\n]{0,40}\b(?:JSON|json)\b/iu.test(all)) return { lane: 'json-unscripted', text: '{}' };
  const topic = topicOf(user);
  return {
    lane: 'chat',
    text: isArabic(topic) ? `هذه إجابة تجريبية عن: ${topic}. الفكرة الأولى واضحة، والثانية تكملها.` : `Scripted answer about: ${topic}. The first idea is simple and the second completes it.`,
  };
}
