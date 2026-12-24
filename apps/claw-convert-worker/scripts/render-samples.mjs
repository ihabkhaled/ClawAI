/**
 * Real renders of the drawn-video (motion) and clip-joining (assemble) engines, through the real HTTP
 * protocol, inside a running worker container. It makes its own content (pictures, tones, clips),
 * measures seconds and peak container memory, and tests Stop. Everything is written to OUT.
 *
 *   docker exec -i -w /app -e OUT=/data/out ca-motion-worker node --input-type=module - < scripts/render-samples.mjs
 *
 * Optional: ONLY=en15,ar15,wide60,join,styles,stop picks the cases.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import { prepareJob, sendJob } from '@claw/shared-convert';

const sharp = createRequire('/app/dist/main.js')('sharp');
const baseUrl = process.env.CONVERT_WORKER_URL ?? 'http://127.0.0.1:4023';
const OUT = process.env.OUT ?? '/data/out';
const only = new Set((process.env.ONLY ?? 'en15,ar15,wide30,wide60,join,styles,stop').split(','));
const settings = { get: (definition) => definition.default };
const ASSETS = path.join(OUT, 'assets');
await mkdir(ASSETS, { recursive: true });

const tool = (name, args) =>
  execFileSync(name, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const ff = (...args) => tool('ffmpeg', ['-v', 'error', '-y', ...args]);

// Peak memory of the whole container (tmpfs scratch included), sampled while a job runs.
async function memory() {
  const read = async (file) => Number((await readFile(`/sys/fs/cgroup/${file}`, 'utf8')).trim());
  return read('memory.current');
}
function sampler() {
  let peak = 0;
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      peak = Math.max(peak, await memory());
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  })();
  return async () => {
    stopped = true;
    await loop;
    return peak;
  };
}

const MB = 1024 * 1024;

// ---- made-up content ------------------------------------------------------------------------
async function scenery(file, width, height, [sun, sky, far, near], sunHeight) {
  const hill = (base, amplitude, phase, colour, opacity) => {
    const points = Array.from({ length: 41 }, (_, i) => {
      const x = (i / 40) * width;
      const y =
        height * base +
        Math.sin((i / 40) * Math.PI * 2 + phase) * height * amplitude +
        Math.sin((i / 40) * Math.PI * 5 + phase * 2) * height * amplitude * 0.3;
      return `${x.toFixed(0)},${y.toFixed(0)}`;
    });
    return `<path d="M0,${height} L${points.join(' L')} L${width},${height} Z" fill="${colour}" opacity="${opacity}"/>`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${sun}" stop-opacity="0.55"/></linearGradient>
      <radialGradient id="sun"><stop offset="0" stop-color="#fffbe8"/><stop offset="0.35" stop-color="${sun}" stop-opacity="0.9"/><stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient>
      <filter id="soft"><feGaussianBlur stdDeviation="${Math.round(width / 160)}"/></filter>
    </defs>
    <rect width="100%" height="100%" fill="url(#sky)"/>
    <circle cx="${width * 0.68}" cy="${height * (1 - sunHeight) * 0.9}" r="${Math.min(width, height) * 0.32}" fill="url(#sun)"/>
    <g filter="url(#soft)">
      ${hill(0.62, 0.05, 0.4, far, 0.75)}
      ${hill(0.75, 0.06, 2.1, near, 0.9)}
    </g>
    ${hill(0.9, 0.04, 4.0, near, 1)}
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}

async function logoPicture(file) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6c8cff"/><stop offset="1" stop-color="#b06cff"/></linearGradient></defs><circle cx="200" cy="200" r="190" fill="url(#g)"/><path d="M110 250 L200 120 L290 250 Z" fill="#ffffff" opacity="0.92"/></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}

async function makeAssets() {
  const a = (name) => path.join(ASSETS, name);
  const lav = (src, ...rest) => ['-f', 'lavfi', '-i', src, ...rest];
  // Soft, natural-looking pictures: sky, sun, haze and rolling hills, drawn with sharp.
  await scenery(a('pic-test.png'), 1280, 720, ['#f6c177', '#f0e6d2', '#5d8a6b', '#2f5d50'], 0.7);
  await scenery(
    a('pic-fractal.png'),
    1024,
    768,
    ['#9ec5e8', '#e9f1f7', '#7aa37a', '#3d6b54'],
    0.35,
  );
  await scenery(a('pic-grad.png'), 800, 800, ['#f2a6a0', '#fbe4d8', '#8fb39a', '#4a7c6f'], 0.6);
  await scenery(a('pic-tall.png'), 720, 1280, ['#b6a5e0', '#efe6f6', '#7fa8b8', '#3f6f86'], 0.45);
  await logoPicture(a('logo.png'));
  // Voice and music are tones: a voice is a slow wobbling sine, music two chords.
  ff(...lav('sine=f=170:d=15', '-af', 'tremolo=f=3:d=0.7', a('voice15.wav')));
  ff(...lav('sine=f=170:d=58', '-af', 'tremolo=f=3:d=0.7', a('voice58.wav')));
  ff(...lav('sine=f=170:d=30', '-af', 'tremolo=f=3:d=0.7', a('voice30.wav')));
  ff(
    ...lav('sine=f=261:d=30'),
    ...lav('sine=f=392:d=30'),
    '-filter_complex',
    'amix=inputs=2',
    '-c:a',
    'libmp3lame',
    a('music.mp3'),
  );
  ff(...lav('sine=f=220:d=20', '-c:a', 'libmp3lame', a('music-short.mp3')));
  // A clip that fits a scene, with sound; clips of different sizes and rates for the join.
  ff(
    ...lav('gradients=s=640x360:r=25:d=5:n=3:seed=11:speed=0.03'),
    ...lav('sine=f=330:d=5'),
    '-shortest',
    '-pix_fmt',
    'yuv420p',
    a('scene-clip.mp4'),
  );
  ff(
    ...lav('testsrc2=s=1920x1080:r=30:d=5'),
    ...lav('sine=f=440:d=5'),
    '-shortest',
    '-pix_fmt',
    'yuv420p',
    a('join-1080.mp4'),
  );
  ff(
    ...lav('mandelbrot=s=640x480:r=24'),
    ...lav('sine=f=550:d=4'),
    '-t',
    '4',
    '-pix_fmt',
    'yuv420p',
    a('join-480-24fps.mp4'),
  );
  // No sound at all, vertical, odd frame rate.
  ff(...lav('rgbtestsrc=s=480x854:r=25:d=4'), '-pix_fmt', 'yuv420p', a('join-vertical-silent.mp4'));
  ff(
    ...lav('testsrc=s=320x240:r=15:d=3'),
    ...lav('sine=f=660:d=3'),
    '-shortest',
    '-pix_fmt',
    'yuv420p',
    a('join-small-15fps.mp4'),
  );
}

// ---- one job through the real protocol --------------------------------------------------------
async function job(engine, inputs, signal, outputFormat = 'mp4') {
  const outputDir = path.join(OUT, `tmp-${String(Date.now())}`);
  await mkdir(outputDir, { recursive: true });
  const sized = await Promise.all(
    inputs.map(async ({ path: at, format, name }) => ({
      format,
      name,
      bytes: (await stat(at)).size,
    })),
  );
  const prepared = prepareJob({ engine, inputs: sized, outputFormat, ops: [] }, settings);
  if (!prepared.ok) {
    return { ok: false, refusal: prepared };
  }
  const endSampling = sampler();
  const started = Date.now();
  const reply = await sendJob({
    baseUrl,
    header: prepared.header,
    inputPaths: inputs.map((input) => input.path),
    outputDir,
    ...(signal && { signal }),
  }).catch((error) => ({ aborted: String(error?.name ?? error) }));
  const seconds = (Date.now() - started) / 1000;
  const peak = await endSampling();
  if ('aborted' in reply) {
    return { ok: false, aborted: reply.aborted, seconds, peakMB: Math.round(peak / MB) };
  }
  if (!reply.header.ok) {
    return { ok: false, refusal: reply.header, seconds, peakMB: Math.round(peak / MB) };
  }
  return {
    ok: true,
    file: reply.files[0],
    seconds,
    peakMB: Math.round(peak / MB),
    limits: prepared.header.limits,
  };
}

const assetInput = (name, format) => ({
  path: path.join(ASSETS, `${name}`),
  format,
  name: name.replace(/\.[^.]+$/u, '').replace(/[^\w-]/gu, '-'),
});

const probe = (file) => {
  const text = tool('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name,width,height,r_frame_rate,duration:format=duration,size',
    '-of',
    'json',
    file,
  ]);
  return JSON.parse(text);
};

async function keep(name, outcome, sceneTimes) {
  const target = path.join(OUT, `${name}.mp4`);
  if (outcome.ok) {
    await writeFile(target, await readFile(outcome.file));
    const info = probe(target);
    const video = info.streams.find((s) => s.codec_type === 'video');
    const audio = info.streams.find((s) => s.codec_type === 'audio');
    const line = {
      name,
      seconds: Number(outcome.seconds.toFixed(1)),
      peakMB: outcome.peakMB,
      duration: Number(info.format.duration),
      size: `${video?.width}x${video?.height}`,
      fps: video?.r_frame_rate,
      audio: audio?.codec_name ?? 'none',
      MB: Number((Number(info.format.size) / MB).toFixed(2)),
    };
    console.log(JSON.stringify(line));
    await sheet(name, target, Number(info.format.duration), video, sceneTimes);
    return line;
  }
  console.log(JSON.stringify({ name, failed: outcome }));
  return null;
}

// A contact sheet: one frame in the middle of each scene (or evenly spaced), tiled with sharp.
async function sheet(name, target, duration, video, sceneTimes) {
  const times = sceneTimes ?? Array.from({ length: 12 }, (_, i) => ((i + 0.5) * duration) / 12);
  const tall = video && video.width < video.height;
  const columns = tall ? 6 : 4;
  const cell = tall ? { width: 240, height: 427 } : { width: 400, height: 225 };
  const frames = [];
  for (const [index, at] of times.entries()) {
    const file = path.join(OUT, `tmp-frame-${String(index)}.png`);
    ff(
      '-ss',
      String(at.toFixed(2)),
      '-i',
      target,
      '-frames:v',
      '1',
      '-vf',
      `scale=${String(cell.width)}:${String(cell.height)}`,
      file,
    );
    frames.push(file);
  }
  const rows = Math.ceil(frames.length / columns);
  const gap = 4;
  const composites = frames.map((input, index) => ({
    input,
    left: gap + (index % columns) * (cell.width + gap),
    top: gap + Math.floor(index / columns) * (cell.height + gap),
  }));
  await sharp({
    create: {
      width: gap + columns * (cell.width + gap),
      height: gap + rows * (cell.height + gap),
      channels: 3,
      background: '#808080',
    },
  })
    .composite(composites)
    .png()
    .toFile(path.join(OUT, `${name}-sheet.png`));
}

// ---- storyboards ---------------------------------------------------------------------------------
const content = {
  en: {
    title: 'Why cities grow',
    sub: 'Three ideas in fifteen seconds',
    pictureHead: 'Ideas travel',
    pictureBody: 'People meet where roads cross, and new work begins.',
    items: ['Trade needs a market', 'Markets need people', 'People need homes and water'],
    listHead: 'The loop',
    chartHead: 'Share of people in cities',
    chartLabels: ['1950', '1980', '2010', '2040'],
    numHead: 'Today',
    value: '57%',
    numBody: 'of the world lives in a city',
    endHead: 'Thank you',
    endBody: 'Made with ClawAI',
    say: [
      'Why do cities grow? It starts with trade.',
      'Ideas travel where people meet.',
      'Trade, people and homes feed each other.',
      'More and more of us live in cities.',
      'Fifty seven percent today.',
      'Thank you for watching.',
    ],
  },
  ar: {
    title: 'لماذا تنمو المدن',
    sub: 'ثلاث أفكار في خمس عشرة ثانية',
    pictureHead: 'الأفكار تسافر',
    pictureBody: 'يلتقي الناس حيث تتقاطع الطرق، ويبدأ عمل جديد.',
    items: ['التجارة تحتاج إلى سوق', 'الأسواق تحتاج إلى ناس', 'الناس يحتاجون إلى بيوت وماء'],
    listHead: 'الحلقة',
    chartHead: 'نسبة سكان المدن',
    chartLabels: ['١٩٥٠', '١٩٨٠', '٢٠١٠', '٢٠٤٠'],
    numHead: 'اليوم',
    value: '٥٧٪',
    numBody: 'من سكان العالم يعيشون في مدينة',
    endHead: 'شكرا لكم',
    endBody: 'صُنع بواسطة ClawAI',
    say: [
      'لماذا تنمو المدن؟ تبدأ القصة بالتجارة.',
      'الأفكار تسافر حيث يلتقي الناس.',
      'التجارة والناس والبيوت تغذي بعضها.',
      'يعيش المزيد منا في المدن.',
      'سبعة وخمسون في المئة اليوم.',
      'شكرا لكم على المشاهدة.',
    ],
  },
};

function short(language, style, shape, height, voice, music) {
  const c = content[language];
  const scenes = [
    {
      id: 's1',
      seconds: 2,
      kind: 'title',
      heading: c.title,
      body: c.sub,
      move: 'fade',
      say: c.say[0],
    },
    {
      id: 's2',
      seconds: 3,
      kind: 'picture-text',
      heading: c.pictureHead,
      body: c.pictureBody,
      assetId: 'pic-test',
      move: 'slide',
      say: c.say[1],
    },
    {
      id: 's3',
      seconds: 3,
      kind: 'list',
      heading: c.listHead,
      items: c.items,
      move: 'wipe',
      say: c.say[2],
    },
    {
      id: 's4',
      seconds: 3,
      kind: 'chart',
      heading: c.chartHead,
      chart: { type: 'bar', labels: c.chartLabels, values: [30, 39, 52, 68] },
      move: 'zoom',
      say: c.say[3],
    },
    {
      id: 's5',
      seconds: 2,
      kind: 'number',
      heading: c.numHead,
      value: c.value,
      body: c.numBody,
      move: 'fade',
      say: c.say[4],
    },
    {
      id: 's6',
      seconds: 2,
      kind: 'end',
      heading: c.endHead,
      body: c.endBody,
      move: 'fade',
      say: c.say[5],
    },
  ];
  return {
    version: 1,
    shape,
    height,
    fps: 30,
    style,
    language,
    scenes,
    captions: true,
    ...(voice && { voiceAssetId: voice }),
    ...(music && { musicAssetId: music }),
  };
}

function long60() {
  const kinds = [
    ['title', { heading: 'The year in numbers', body: 'A sixty second tour' }],
    [
      'text',
      {
        heading: 'Why it matters',
        body: 'Small steps add up when many people take them together, week after week, until the change is plain to see.',
      },
    ],
    ['picture', { assetId: 'pic-fractal' }],
    [
      'list',
      {
        heading: 'Three habits',
        items: ['Write it down', 'Check it weekly', 'Share what you learn'],
      },
    ],
    ['quote', { body: 'What gets measured gets improved.', heading: 'A common saying' }],
    [
      'chart',
      {
        heading: 'Weekly sign-ups',
        chart: {
          type: 'line',
          labels: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'],
          values: [12, 18, 26, 31, 44, 58],
        },
      },
    ],
    ['number', { heading: 'Total', value: '1,250', body: 'people joined' }],
    [
      'steps',
      {
        heading: 'How to start',
        items: ['Pick one goal', 'Set a small target', 'Check in every week', 'Celebrate the win'],
      },
    ],
    [
      'compare',
      {
        heading: 'Before and after',
        items: ['Before', 'Guessing', 'Late surprises', 'After', 'Clear numbers', 'Calm weeks'],
      },
    ],
    [
      'chart',
      {
        heading: 'Where time goes',
        chart: {
          type: 'pie',
          labels: ['Work', 'Sleep', 'Family', 'Rest'],
          values: [35, 33, 20, 12],
        },
      },
    ],
    [
      'picture-text',
      {
        heading: 'See it grow',
        body: 'A picture is worth a thousand rows of data.',
        assetId: 'pic-grad',
      },
    ],
    ['clip', { assetId: 'scene-clip' }],
    ['logo', { assetId: 'logo', heading: 'ClawAI' }],
    ['picture', { assetId: 'pic-test' }],
    ['number', { heading: 'Growth', value: '45%', body: 'in one quarter' }],
    ['list', { heading: 'Next steps', items: ['Try it', 'Tell a friend', 'Come back in a month'] }],
    [
      'text',
      { heading: 'Remember', body: 'You do not need a perfect plan. You need a first step.' },
    ],
    ['quote', { body: 'Begin where you are.', heading: 'To close' }],
    ['end', { heading: 'Thank you', body: 'See you next time' }],
  ];
  const moves = ['fade', 'slide', 'wipe', 'zoom', 'fade', 'slide'];
  // 19 scenes of 3 seconds, and three of them one second longer: 60 seconds.
  const seconds = kinds.map((_, index) => (index < 3 ? 4 : 3));
  const scenes = kinds.map(([kind, fields], index) => ({
    id: `s${String(index + 1)}`,
    seconds: seconds[index],
    kind,
    ...fields,
    move: moves[index % moves.length],
    say:
      kind === 'text' || kind === 'quote'
        ? (fields.body ?? '')
        : `Scene ${String(index + 1)} of the tour.`,
  }));
  return {
    version: 1,
    shape: '16:9',
    height: 720,
    fps: 30,
    style: 'night',
    language: 'en',
    scenes,
    captions: true,
    voiceAssetId: 'voice58',
    musicAssetId: 'music',
  };
}

// A 30 second 16:9 tour: ten of the sixty second scenes, three seconds each.
function long30() {
  const spec = long60();
  const keep = [
    'title',
    'text',
    'picture',
    'list',
    'chart',
    'number',
    'steps',
    'compare',
    'picture-text',
    'end',
  ];
  const seen = new Set();
  const scenes = [];
  for (const scene of spec.scenes) {
    if (!keep.includes(scene.kind) || seen.has(scene.kind)) continue;
    if (scene.kind === 'chart' && scene.chart.type !== 'line') continue;
    seen.add(scene.kind);
    scenes.push({ ...scene, seconds: 3, id: `s${String(scenes.length + 1)}` });
  }
  return { ...spec, scenes, voiceAssetId: 'voice30' };
}

async function storyboard(name, spec, assetFiles) {
  const specPath = path.join(OUT, `${name}.spec.json`);
  await writeFile(specPath, JSON.stringify(spec));
  return [{ path: specPath, format: 'json', name: 'spec' }, ...assetFiles];
}

const PICTURES = [
  assetInput('pic-test.png', 'png'),
  assetInput('pic-fractal.png', 'png'),
  assetInput('pic-grad.png', 'png'),
  assetInput('logo.png', 'png'),
];
const SOUND = (voice) => [assetInput(`${voice}.wav`, 'wav'), assetInput('music.mp3', 'mp3')];
const results = [];
async function run(name, engine, inputs, spec) {
  console.log(`-- ${name}`);
  let at = 0;
  const mids = spec?.scenes?.map((scene) => {
    const middle = at + scene.seconds / 2;
    at += scene.seconds;
    return middle;
  });
  results.push(await keep(name, await job(engine, inputs), mids));
}

await makeAssets();

if (only.has('en15')) {
  const spec = short('en', 'bold', '9:16', 720, 'voice15', 'music');
  await run(
    'motion-en-15s-9x16-720p',
    'motion',
    await storyboard('en15', spec, [PICTURES[0], ...SOUND('voice15')]),
    spec,
  );
}
if (only.has('ar15')) {
  const spec = short('ar', 'night', '9:16', 720, 'voice15', 'music');
  await run(
    'motion-ar-15s-9x16-720p',
    'motion',
    await storyboard('ar15', spec, [PICTURES[0], ...SOUND('voice15')]),
    spec,
  );
}
if (only.has('wide30')) {
  const spec = long30();
  await run(
    'motion-en-30s-16x9-720p',
    'motion',
    await storyboard('wide30', spec, [...PICTURES, ...SOUND('voice30')]),
    spec,
  );
}
if (only.has('styles')) {
  for (const style of ['clean', 'bold', 'night', 'paper', 'neon', 'story']) {
    const spec = short('en', style, '16:9', 480, undefined, undefined);
    await run(
      `style-${style}-480p`,
      'motion',
      await storyboard(`style-${style}`, spec, [PICTURES[0]]),
      spec,
    );
  }
}
if (only.has('wide60')) {
  const spec = long60();
  await run(
    'motion-en-60s-16x9-720p',
    'motion',
    await storyboard('wide60', spec, [
      ...PICTURES,
      assetInput('scene-clip.mp4', 'mp4'),
      ...SOUND('voice58'),
    ]),
    spec,
  );
}
if (only.has('join')) {
  const spec = {
    shape: '16:9',
    height: 720,
    fps: 30,
    clips: [
      { assetId: 'join-1080', keepSound: true },
      { assetId: 'join-480-24fps', keepSound: true, trimStartMs: 500, seconds: 3 },
      { assetId: 'join-vertical-silent', keepSound: true },
      { assetId: 'join-small-15fps', keepSound: false },
    ],
    voiceAssetId: 'voice15',
    musicAssetId: 'music-short',
    captions: [
      { startMs: 500, endMs: 4500, text: 'First clip, full high definition' },
      { startMs: 5500, endMs: 8500, text: 'مقطع ثان بحجم مختلف' },
      { startMs: 9500, endMs: 12500, text: 'Third clip has no sound at all' },
    ],
    fadeMs: 300,
  };
  const specPath = path.join(OUT, 'join.spec.json');
  await writeFile(specPath, JSON.stringify(spec));
  await run('assemble-join-4clips-720p', 'assemble', [
    { path: specPath, format: 'json', name: 'spec' },
    assetInput('join-1080.mp4', 'mp4'),
    assetInput('join-480-24fps.mp4', 'mp4'),
    assetInput('join-vertical-silent.mp4', 'mp4'),
    assetInput('join-small-15fps.mp4', 'mp4'),
    assetInput('voice15.wav', 'wav'),
    assetInput('music-short.mp3', 'mp3'),
  ]);
}

// ---- a short conversion is not held up by a long render ---------------------------------------------
if (only.has('lane')) {
  console.log('-- lane');
  const csv = path.join(OUT, 'lane.csv');
  await writeFile(csv, 'name,amount\nMona,30\nOmar,10\n');
  const small = [{ path: csv, format: 'csv', name: 'lane' }];
  const alone = await job('data', small, undefined, 'json');
  const heavyInputs = await storyboard('lane', long60(), [
    ...PICTURES,
    assetInput('scene-clip.mp4', 'mp4'),
    ...SOUND('voice58'),
  ]);
  const heavy = job('motion', heavyInputs);
  await new Promise((resolve) => setTimeout(resolve, 10000));
  const during = await job('data', small, undefined, 'json');
  const second = await job('motion', heavyInputs);
  const first = await heavy;
  console.log(
    JSON.stringify({
      lane: {
        shortAloneSeconds: alone.seconds,
        shortDuringRenderSeconds: during.seconds,
        secondHeavyWhileFirstRuns: second.ok
          ? 'accepted'
          : (second.refusal?.errorCode ?? second.aborted),
        secondHeavyWaitedSeconds: second.seconds,
        firstRenderOk: first.ok,
        firstRenderSeconds: first.seconds,
      },
    }),
  );
}

// ---- Stop in the middle leaves no process ---------------------------------------------------------
async function leftovers() {
  const found = [];
  for (const entry of await readdir('/proc')) {
    if (!/^\d+$/u.test(entry)) continue;
    try {
      const cmd = (await readFile(`/proc/${entry}/cmdline`, 'utf8')).split('\0').join(' ');
      if (/ffmpeg|ffprobe|job-child/u.test(cmd)) found.push(`${entry}: ${cmd.slice(0, 80)}`);
    } catch {
      /* gone */
    }
  }
  return found;
}
if (only.has('stop')) {
  console.log('-- stop');
  const spec = long60();
  const inputs = await storyboard('stop', spec, [
    ...PICTURES,
    assetInput('scene-clip.mp4', 'mp4'),
    ...SOUND('voice58'),
  ]);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 12000);
  const outcome = await job('motion', inputs, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const left = await leftovers();
  const health = await fetch(`${baseUrl}/api/v1/health`).then((r) => r.json());
  console.log(
    JSON.stringify({
      stop: {
        aborted: outcome.aborted ?? outcome,
        seconds: outcome.seconds,
        leftoverProcesses: left,
        health,
      },
    }),
  );
  results.push({ name: 'stop', leftover: left.length });
}
console.log('RESULTS', JSON.stringify(results));
