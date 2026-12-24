/**
 * Video and slideshow jobs. Run them with run-worker-cases.mjs; every source is made here.
 *
 * Pictures of known colours prove more than a probe: `quad` clips have a red, green, blue and yellow
 * corner (turning, cropping, stretching), `clock` clips change colour every second (cutting, order).
 */
const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const YELLOW = [255, 255, 0];
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const SECONDS = [RED, GREEN, BLUE, YELLOW, WHITE, BLACK];
const UPRIGHT = [RED, GREEN, BLUE, YELLOW];
const CORNERS = [
  [0.2, 0.2],
  [0.8, 0.2],
  [0.2, 0.8],
  [0.8, 0.8],
];
const MIDDLE = [0.5, 0.5];

const hex = (rgb) => `0x${rgb.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
const lavfi = (graph) => ['-f', 'lavfi', '-i', graph];
const tone = (seconds) => lavfi(`sine=frequency=440:sample_rate=48000:duration=${String(seconds)}`);
const H264 = ['-threads', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'];
const AAC = ['-c:a', 'aac'];

/** Quarter colours from the top left, row by row. */
function quadInput(size, seconds) {
  const box = (x, y, rgb) => `drawbox=x=${x}:y=${y}:w=iw/2:h=ih/2:color=${hex(rgb)}:t=fill`;
  const boxes = [box('iw/2', '0', GREEN), box('0', 'ih/2', BLUE), box('iw/2', 'ih/2', YELLOW)];
  const base = `color=${hex(RED)}:s=${size}:r=25:d=${String(seconds)},format=rgb24`;
  return lavfi(`${base},${boxes.join(',')}`);
}

/** One colour per second. */
function clockInput(size, seconds) {
  const parts = Array.from({ length: seconds }, (_, at) => {
    const colour = hex(SECONDS[at % SECONDS.length]);
    return `color=${colour}:s=${size}:r=25:d=1[c${String(at)}]`;
  });
  const labels = parts.map((_, at) => `[c${String(at)}]`).join('');
  return lavfi(`${parts.join(';')};${labels}concat=n=${String(seconds)}`);
}

const near = (got, wanted, within) => Math.abs(got - wanted) <= within;

const u16 = (number) => Buffer.from([number & 255, (number >> 8) & 255]);
const u32 = (number) => Buffer.concat([u16(number), u16(number >>> 16)]);
const riff = (tag, data) =>
  Buffer.concat([Buffer.from(tag), u32(data.length), data, Buffer.alloc(data.length % 2)]);
const riffList = (kind, parts) => riff('LIST', Buffer.concat([Buffer.from(kind), ...parts]));

/** An AVI whose only stream is a GAB2 subtitle: ffmpeg opens its text as a file of its own kind. */
function avi(text) {
  const header = Buffer.concat([u32(40_000), ...Array.from({ length: 13 }, () => u32(0))]);
  const stream = Buffer.concat([
    ...[Buffer.from('txts'), u32(0), u32(0), u16(0), u16(0), u32(0), u32(1), u32(1)],
    ...[u32(0), u32(1), u32(0), u32(0), u32(0), u32(0), u32(0)],
  ]);
  const words = Buffer.from(text);
  const packet = Buffer.concat([
    Buffer.from('GAB2\0'),
    u16(2),
    u32(0),
    u16(0),
    u32(words.length),
    words,
  ]);
  const strl = riffList('strl', [riff('strh', stream), riff('strf', Buffer.alloc(4))]);
  const body = Buffer.concat([
    Buffer.from('AVI '),
    riffList('hdrl', [riff('avih', header), strl]),
    riffList('movi', [riff('00tx', packet)]),
  ]);
  return Buffer.concat([Buffer.from('RIFF'), u32(body.length), body]);
}

export async function run(kit) {
  const { step, refuses, send, check, ffmpeg, file, tool, toolText } = kit;

  /** Where each output stands in the list that video.inspect.mjs gets, and what it must confirm. */
  const listed = new Map();
  let outputs = 0;
  async function job(...args) {
    const reply = await kit.job(...args);
    for (const [index, output] of reply.files.entries()) {
      listed.set(output.path, { at: outputs + index, spots: [] });
    }
    outputs += reply.files.length;
    return reply;
  }
  function confirm(output, facts) {
    const entry = listed.get(output.path);
    if (entry) kit.expects(facts, entry.at);
  }

  const probe = (at) =>
    JSON.parse(
      toolText('ffprobe', ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', at]),
    );

  /** The output's own facts, checked with ffprobe here and by other programs afterwards. */
  function shows(output, wanted) {
    const { streams, format } = probe(output.path);
    const video = streams.find((stream) => stream.codec_type === 'video');
    const audio = streams.find((stream) => stream.codec_type === 'audio');
    const got = {
      width: video?.width,
      height: video?.height,
      sec: Number(format.duration),
      video: video?.codec_name ?? null,
      audio: audio?.codec_name ?? null,
    };
    for (const [name, value] of Object.entries(wanted)) {
      const right = name === 'sec' ? near(got.sec, value, 0.25) : got[name] === value;
      check(right, `${name} is ${String(got[name])}, wanted ${String(value)}`);
    }
    confirm(output, wanted);
    return { streams, video };
  }

  /** The colour at a relative spot (0 to 1) of the frame shown at a time. */
  function colourAt(output, [x, y], atSec = 0) {
    const raw = tool('ffmpeg', [
      ...['-v', 'error', '-ss', String(atSec), '-i', output.path, '-frames:v', '1'],
      ...['-vf', 'scale=40:40:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
    ]);
    const start = (Math.floor(y * 40) * 40 + Math.floor(x * 40)) * 3;
    return [...raw.subarray(start, start + 3)];
  }

  function coloured(output, spot, rgb, atSec = 0) {
    const got = colourAt(output, spot, atSec);
    const right = got.length === 3 && got.every((part, index) => near(part, rgb[index], 60));
    const where = `${String(spot)}, ${String(atSec)} s`;
    check(right, `colour at ${where} is ${String(got)}, wanted ${String(rgb)}`);
    const spots = listed.get(output.path)?.spots;
    spots?.push({ x: spot[0], y: spot[1], atSec, rgb });
    confirm(output, { spots });
  }

  function corners(output, wanted, atSec = 0) {
    for (const [index, rgb] of wanted.entries()) coloured(output, CORNERS[index], rgb, atSec);
  }

  function volumeOf(at) {
    const log = toolText('sh', ['-c', 'ffmpeg -i "$0" -af volumedetect -f null - 2>&1', at]);
    return Number(/mean_volume: (-?[\d.]+) dB/u.exec(log)?.[1]);
  }

  const srtOf = (output) =>
    toolText('ffmpeg', ['-v', 'error', '-i', output.path, '-map', '0:s:0', '-f', 'srt', '-']);

  function noted(reply, note) {
    const notes = reply.lossNotes ?? [];
    check(notes.includes(note), `no ${note} note: ${JSON.stringify(notes)}`);
  }
  const lossless = (reply) =>
    check(!reply.lossNotes, `loss noted: ${JSON.stringify(reply.lossNotes)}`);

  const quad = ffmpeg('quad.mp4', [...quadInput('640x360', 5), ...tone(5), ...H264, ...AAC]);
  const clock = ffmpeg('clock.mp4', [...clockInput('640x360', 6), ...tone(6), ...H264, ...AAC]);
  const busy = ffmpeg('busy.mp4', [
    ...lavfi('testsrc2=size=1280x720:rate=30:duration=20'),
    ...[...tone(20), ...H264, '-crf', '18', ...AAC],
  ]);
  const silent = ffmpeg('silent.mp4', [...quadInput('640x360', 3), ...H264]);
  const longSound = ffmpeg('long-sound.mp4', [
    ...[...clockInput('320x180', 3), ...tone(6), ...H264, ...AAC],
  ]);

  // Change of container
  await step('mp4 to webm', async () => {
    const reply = await job('video', [quad], 'webm');
    shows(reply.files[0], { width: 640, height: 360, sec: 5, video: 'vp9', audio: 'opus' });
    corners(reply.files[0], UPRIGHT, 2);
    noted(reply, 'quality');
  });
  await step('mp4 to mov and mkv copies the picture without loss', async () => {
    for (const format of ['mov', 'mkv']) {
      const reply = await job('video', [quad], format);
      shows(reply.files[0], { width: 640, height: 360, sec: 5, video: 'h264', audio: 'aac' });
      corners(reply.files[0], UPRIGHT);
      lossless(reply);
    }
  });
  await step('webm to mp4', async () => {
    const webm = ffmpeg('in.webm', [
      ...[...quadInput('640x360', 4), ...tone(4), '-c:v', 'libvpx-vp9', '-cpu-used', '8'],
      ...['-deadline', 'realtime', '-c:a', 'libopus'],
    ]);
    const { files } = await job('video', [webm], 'mp4');
    shows(files[0], { width: 640, height: 360, sec: 4, video: 'h264', audio: 'aac' });
    corners(files[0], UPRIGHT, 1);
  });
  await step('mkv with ac3 sound and a subtitle track to mp4', async () => {
    const words = await file('words.srt', '1\n00:00:01,000 --> 00:00:02,000\nمرحبا\n');
    const mkv = ffmpeg('in.mkv', [
      ...[...quadInput('640x360', 4), ...tone(4), '-i', words.path, '-map', '0', '-map', '1'],
      ...['-map', '2', ...H264, '-c:a', 'ac3', '-c:s', 'srt'],
    ]);
    const reply = await job('video', [mkv], 'mp4');
    shows(reply.files[0], { width: 640, height: 360, sec: 4, video: 'h264', audio: 'aac' });
    noted(reply, 'formatting');
  });
  await step('phone mov, 10-bit HEVC, to an mp4 every player opens', async () => {
    const mov = ffmpeg('phone.mov', [
      ...[...quadInput('1280x720', 3), ...tone(3), '-c:v', 'libx265', '-preset', 'ultrafast'],
      ...['-x265-params', 'log-level=none:pools=2', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1'],
      ...AAC,
    ]);
    const { files } = await job('video', [mov], 'mp4');
    const wanted = { width: 1280, height: 720, sec: 3, video: 'h264', audio: 'aac' };
    const { video } = shows(files[0], wanted);
    check(video.pix_fmt === 'yuv420p', `pixels ${video.pix_fmt}`);
    corners(files[0], UPRIGHT, 1);
  });
  await step('av1 and vp8 sources', async () => {
    const av1 = ffmpeg('av1.mp4', [
      ...[
        ...quadInput('320x180', 2),
        ...tone(2),
        '-c:v',
        'libsvtav1',
        '-preset',
        '12',
        '-svtav1-params',
        'lp=2',
        ...AAC,
      ],
    ]);
    const vp8 = ffmpeg('vp8.webm', [
      ...[...quadInput('320x180', 2), ...tone(2), '-c:v', 'libvpx', '-c:a', 'libvorbis'],
    ]);
    for (const source of [av1, vp8]) {
      const { files } = await job('video', [source], 'mp4');
      shows(files[0], { width: 320, height: 180, sec: 2, video: 'h264', audio: 'aac' });
      corners(files[0], UPRIGHT, 1);
    }
  });
  await step('browser recording (webm without a length) to mp4', async () => {
    const bytes = tool('ffmpeg', [
      ...['-v', 'error', ...quadInput('640x360', 4), ...tone(4), '-c:v', 'libvpx'],
      ...['-c:a', 'libopus', '-live', '1', '-f', 'webm', '-'],
    ]);
    const { files } = await job('video', [await file('recording.webm', bytes)], 'mp4');
    shows(files[0], { width: 640, height: 360, sec: 4, video: 'h264', audio: 'aac' });
  });
  await step('six-channel sound to webm and opus', async () => {
    const same = [0, 1, 2, 3, 4, 5].map((at) => `c${String(at)}=c0`).join('|');
    const surround = ffmpeg('surround.mov', [
      ...[...quadInput('320x180', 3), ...lavfi(`sine=440:d=3:r=48000,pan=5.1(side)|${same}`)],
      ...[...H264, '-c:a', 'ac3'],
    ]);
    const { files } = await job('video', [surround], 'webm');
    shows(files[0], { sec: 3, video: 'vp9', audio: 'opus' });
    const [sound] = (await job('video', [surround], 'opus')).files;
    shows(sound, { sec: 3, audio: 'opus' });
    check(volumeOf(sound.path) > -40, 'silent');
    for (const format of ['mp4', 'mp3', 'ogg', 'm4a']) {
      shows((await job('video', [surround], format)).files[0], { sec: 3 });
    }
  });

  // Cutting
  await step('trim keeps exactly the asked seconds', async () => {
    const ops = [{ type: 'trim', startSec: 1, endSec: 4 }];
    const { files } = await job('video', [clock], 'mp4', ops);
    shows(files[0], { width: 640, height: 360, sec: 3, video: 'h264', audio: 'aac' });
    for (const [at, rgb] of [GREEN, BLUE, YELLOW].entries()) {
      coloured(files[0], MIDDLE, rgb, at + 0.1);
    }
  });
  await step('first two seconds, and the end left open', async () => {
    const [start] = (await job('video', [clock], 'webm', [{ type: 'trim', endSec: 2 }])).files;
    shows(start, { sec: 2 });
    coloured(start, MIDDLE, GREEN, 1.8);
    const [end] = (await job('video', [clock], 'mp4', [{ type: 'trim', startSec: 4 }])).files;
    shows(end, { sec: 2 });
    coloured(end, MIDDLE, WHITE, 0.1);
  });
  await refuses(
    'trim that starts after the end',
    'LIMIT_EXCEEDED',
    () => send('video', [clock], 'mp4', [{ type: 'trim', startSec: 9 }]),
    { limit: 'startSec', max: 6 },
  );
  await step('split into parts of two seconds', async () => {
    const { files } = await job('video', [clock], 'mp4', [{ type: 'split', every: 2 }]);
    check(files.length === 3, `${String(files.length)} parts`);
    for (const [index, part] of files.entries()) {
      shows(part, { sec: 2 });
      coloured(part, MIDDLE, SECONDS[index * 2], 0.1);
    }
  });

  // Sound
  await step('mute', async () => {
    const reply = await job('video', [quad], 'mp4', [{ type: 'mute' }]);
    shows(reply.files[0], { sec: 5, video: 'h264', audio: null });
    lossless(reply);
  });
  await step('sound out of a video, by the audio engine and by this one', async () => {
    for (const format of ['mp3', 'm4a', 'wav']) {
      shows((await job('audio', [quad], format)).files[0], { sec: 5, video: null });
      const [out] = (await job('video', [quad], format)).files;
      shows(out, { sec: 5, video: null });
      check(volumeOf(out.path) > -40, 'silent');
    }
  });
  await refuses('sound out of a silent video', 'NO_AUDIO_TRACK', () =>
    send('video', [silent], 'mp3'),
  );
  await step('louder', async () => {
    const [out] = (await job('video', [quad], 'mp4', [{ type: 'volume', gainDb: 6 }])).files;
    const gain = volumeOf(out.path) - volumeOf(quad.path);
    check(near(gain, 6, 1), `gain ${String(gain)} dB`);
  });

  // Stills and GIF
  await step('thumbnail', async () => {
    const [png] = (await job('video', [clock], 'png')).files;
    shows(png, { width: 640, height: 360 });
    coloured(png, MIDDLE, RED);
    const ops = [{ type: 'frames', atSec: 3.5 }];
    const [jpg] = (await job('video', [clock], 'jpg', ops)).files;
    shows(jpg, { width: 640, height: 360 });
    coloured(jpg, MIDDLE, YELLOW);
  });
  await step('a still every second', async () => {
    const { files } = await job('video', [clock], 'jpg', [{ type: 'frames', everySec: 1 }]);
    check(files.length === 6, `${String(files.length)} stills`);
    for (const [at, still] of files.entries()) coloured(still, MIDDLE, SECONDS[at]);
  });
  await step('a still near the end of one picture a second', async () => {
    const slow = ffmpeg('slow.mp4', [
      ...clockInput('320x180', 5),
      '-vf',
      'fps=1:round=down',
      ...H264,
    ]);
    const [last] = (await job('video', [slow], 'png', [{ type: 'frames', atSec: 4.8 }])).files;
    coloured(last, MIDDLE, WHITE);
  });
  await step('a still after the picture ended but the sound did not', async () => {
    const [last] = (await job('video', [longSound], 'png', [{ type: 'frames', atSec: 5 }])).files;
    coloured(last, MIDDLE, BLUE);
  });
  await step('gif', async () => {
    const reply = await job('video', [clock], 'gif');
    shows(reply.files[0], { width: 640, height: 360, sec: 6, video: 'gif' });
    coloured(reply.files[0], MIDDLE, BLUE, 2.5);
  });
  await step('gif of a video whose sound outlasts the picture', async () => {
    shows((await job('video', [longSound], 'gif')).files[0], { sec: 3 });
  });
  await step('portrait gif of fifteen seconds stays inside the memory cap', async () => {
    const tall = ffmpeg('tall.mp4', [
      ...[...lavfi('testsrc2=size=720x1280:rate=30:duration=15'), ...H264],
    ]);
    const [out] = (await job('video', [tall], 'gif')).files;
    const { video } = shows(out, { sec: 15, video: 'gif' });
    const { width, height } = video;
    check(near(width / height, 720 / 1280, 0.01), `${String(width)}x${String(height)}`);
  });
  await refuses('gif of twenty seconds', 'LIMIT_EXCEEDED', () => send('video', [busy], 'gif'), {
    limit: 'gifDurationSec',
    got: 20,
    max: 15,
  });
  await step('gif to mp4 and webm, odd size', async () => {
    const gif = ffmpeg('in.gif', quadInput('321x181', 3));
    for (const format of ['mp4', 'webm']) {
      const [out] = (await job('video', [gif], format)).files;
      shows(out, { width: 320, height: 180, sec: 3 });
      corners(out, UPRIGHT, 1);
    }
  });
  await step('see-through gif to mp4 says what became of the clear part', async () => {
    const half = 'geq=r=0:g=0:b=255:a=255*lt(X\\,100)';
    const palette = 'split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse';
    const clear = ffmpeg('clear.gif', [
      ...lavfi(`color=blue:s=200x100:r=10:d=2,format=rgba,${half},${palette}`),
    ]);
    const reply = await job('video', [clear], 'mp4');
    coloured(reply.files[0], [0.2, 0.5], BLUE, 1);
    coloured(reply.files[0], [0.8, 0.5], WHITE, 1);
    noted(reply, 'transparency');
  });
  await step('gif of a single picture to mp4', async () => {
    const still = ffmpeg('still.gif', [...quadInput('200x100', 1), '-frames:v', '1']);
    corners((await job('video', [still], 'mp4')).files[0], UPRIGHT);
  });

  // Smaller
  await step('compress to 500 KB, and to 2 MB in webm', async () => {
    const wanted = [
      ['mp4', 500_000],
      ['webm', 2_000_000],
    ];
    for (const [format, targetBytes] of wanted) {
      const [out] = (await job('video', [busy], format, [{ type: 'compress', targetBytes }])).files;
      check(out.bytes <= targetBytes, `${String(out.bytes)} bytes`);
      check(out.bytes > targetBytes * 0.4, `only ${String(out.bytes)} bytes`);
      shows(out, { sec: 20 });
    }
  });
  await step('"make it smaller" without a number', async () => {
    const [out] = (await job('video', [busy], 'mp4', [{ type: 'compress' }])).files;
    check(out.bytes < (await kit.bytesOf(busy)).length * 0.8, `${String(out.bytes)} bytes`);
    shows(out, { width: 1280, height: 720, sec: 20 });
  });
  await step('a second "make it smaller" still gets smaller', async () => {
    const low = [{ type: 'compress', quality: 'low' }];
    const [first] = (await job('video', [busy], 'mp4', low)).files;
    const [out] = (await job('video', [first], 'mp4', [{ type: 'compress' }])).files;
    check(out.bytes < first.bytes, `${String(first.bytes)} to ${String(out.bytes)}`);
  });
  await step('a file already under the asked size is not made worse', async () => {
    const ops = [{ type: 'compress', targetBytes: 20_000_000 }];
    const reply = await job('video', [quad], 'mp4', ops);
    shows(reply.files[0], { width: 640, height: 360, sec: 5 });
    lossless(reply);
  });
  await step('a named size stays when the file must be small', async () => {
    const ops = [
      { type: 'resize', height: 720 },
      { type: 'compress', targetBytes: 900_000 },
    ];
    const [out] = (await job('video', [busy], 'mp4', ops)).files;
    shows(out, { width: 1280, height: 720, sec: 20 });
    check(out.bytes <= 900_000, `${String(out.bytes)} bytes`);
  });
  await refuses('a size no twenty seconds fit in', 'TARGET_SIZE_UNREACHABLE', () =>
    send('video', [busy], 'mp4', [{ type: 'compress', targetBytes: 40_000 }]),
  );

  // Subtitles
  const srt = await file(
    'talk.srt',
    [
      '1\n00:00:00,500 --> 00:00:02,000\nI <3 you <i>so</i> much\n',
      '2\n00:00:02,500 --> 00:00:04,000\nصباح الخير\n',
      '3\n00:00:20,000 --> 00:00:25,000\nafter the end\n',
    ].join('\n'),
  );
  await step('subtitles longer than the clip go in as a track', async () => {
    const wanted = [
      ['mp4', 'mov_text'],
      ['mov', 'mov_text'],
      ['mkv', 'subrip'],
      ['webm', 'webvtt'],
    ];
    for (const [format, codec] of wanted) {
      const [out] = (await job('video', [quad, srt], format)).files;
      const { streams } = shows(out, { sec: 5 });
      check(
        streams.some((stream) => stream.codec_name === codec),
        `no ${codec} track`,
      );
      const words = srtOf(out);
      check(words.includes('I <3 you') && words.includes('صباح الخير'), `words: ${words}`);
      if (format !== 'mov') confirm(out, { words: ['3 you so much', 'صباح الخير'] });
    }
  });
  await step('subtitles saved as Windows Arabic and as UTF-16', async () => {
    const words = [
      '1\r\n00:00:00,500 --> 00:00:02,000\r\nصباح الخير يا أصدقاء\r\n',
      '2\r\n00:00:02,500 --> 00:00:04,000\r\nأهلا وسهلا بكم في هذا الفيديو\r\n',
    ].join('\r\n');
    const iconv = kit.load('iconv-lite');
    const sources = [
      await file('windows.srt', iconv.encode(words, 'win1256')),
      await file('notepad.srt', iconv.encode(words, 'utf16le', { addBOM: true })),
    ];
    for (const source of sources) {
      const got = srtOf((await job('video', [quad, source], 'mkv')).files[0]);
      check(got.includes('صباح الخير يا أصدقاء'), `${source.name}: ${got}`);
    }
  });
  await step('subtitles out of a video, of a trimmed part too', async () => {
    const [mkv] = (await job('video', [quad, srt], 'mkv')).files;
    const all = await kit.textOf((await job('video', [mkv], 'vtt')).files[0]);
    check(all.startsWith('WEBVTT') && all.includes('I &lt;3 you so much'), all);
    const cut = await job('video', [mkv], 'srt', [{ type: 'trim', startSec: 2 }]);
    const part = await kit.textOf(cut.files[0]);
    // Copying an MP4's sound moves everything by one sound frame, so a few milliseconds are free.
    check(/^1\n00:00:00,5\d\d --> 00:00:02,0\d\d\nصباح الخير/u.test(part), part);
  });
  await step('words that look like markup survive every subtitle track', async () => {
    const odd = await file('odd.srt', '1\n00:00:01,000 --> 00:00:03,000\nR&D <3 or 5 > 4\n');
    for (const format of ['mp4', 'mkv', 'webm']) {
      const [out] = (await job('video', [quad, odd], format)).files;
      for (const kind of ['srt', 'vtt']) {
        const text = await kit.textOf((await job('video', [out], kind)).files[0]);
        const plain = kind === 'srt' ? 'R&D <3 or 5 > 4' : 'R&amp;D &lt;3 or 5 &gt; 4';
        check(text.includes(plain), `${format} to ${kind}: ${text}`);
      }
    }
  });
  await refuses('subtitles that all come after the end', 'CONVERSION_FAILED', async () => {
    const late = await file('late.srt', '1\n00:01:00,000 --> 00:01:03,000\nlate\n');
    return send('video', [quad, late], 'mp4');
  });
  await refuses('subtitles out of a video that has none', 'NO_SUBTITLE_TRACK', () =>
    send('video', [quad], 'srt'),
  );
  await refuses('a subtitle file without one timed line', 'SOURCE_CORRUPT', async () =>
    send('video', [quad, await file('notes.srt', 'just some words')], 'mp4'),
  );

  // Turning, sizes, shapes
  await step('rotate right, upside down and left', async () => {
    const wanted = [
      [90, [BLUE, RED, YELLOW, GREEN]],
      [180, [YELLOW, BLUE, GREEN, RED]],
      [270, [GREEN, YELLOW, RED, BLUE]],
    ];
    for (const [degrees, colours] of wanted) {
      const [out] = (await job('video', [quad], 'mp4', [{ type: 'rotate', degrees }])).files;
      shows(out, degrees === 180 ? { width: 640, height: 360 } : { width: 360, height: 640 });
      corners(out, colours, 1);
    }
  });
  await step('sideways phone video stays upright in every output', async () => {
    const sideways = kit.place('sideways.mov');
    const turn = ['-c', 'copy', '-metadata:s:v:0', 'rotate=90'];
    tool('ffmpeg', ['-v', 'error', '-i', quad.path, ...turn, sideways.path]);
    // The player turns the stored picture by its tag, so the source is seen as 360x640.
    const seen = CORNERS.map((spot) => colourAt(sideways, spot));
    check(!near(seen[0][0], RED[0], 60), `source seen as ${JSON.stringify(seen)}`);
    for (const format of ['mov', 'mp4', 'mkv', 'webm', 'png', 'gif']) {
      const [out] = (await job('video', [sideways], format)).files;
      const [stream] = probe(out.path).streams;
      const tags = stream.side_data_list ?? [];
      const turned = tags.some((data) => Math.abs(data.rotation ?? 0) === 90);
      const size = `${String(stream.width)}x${String(stream.height)}`;
      check(
        turned !== stream.height > stream.width,
        `${format} is ${size}, turned: ${String(turned)}`,
      );
      corners(out, seen);
    }
  });
  await step('portrait video keeps its shape', async () => {
    const tall = ffmpeg('tall.mp4', [...quadInput('1080x1920', 2), ...tone(2), ...H264, ...AAC]);
    for (const format of ['mp4', 'webm']) {
      shows((await job('video', [tall], format)).files[0], { width: 720, height: 1280, sec: 2 });
    }
  });
  for (const size of ['321x181', '16x16', '3x3', '1920x64', '50x1200']) {
    await step(`${size} becomes something a player opens`, async () => {
      // Lossless and of any size: PNG pictures in a Matroska file (FFV1 is not a decoder we allow)
      const lossy = ['-c:v', 'png'];
      const odd = ffmpeg('odd.mkv', [...quadInput(size, 1), ...lossy]);
      for (const format of ['mp4', 'webm']) {
        const [out] = (await job('video', [odd], format)).files;
        const { width, height } = probe(out.path).streams[0];
        check(width % 2 === 0 && height % 2 === 0, `${String(width)}x${String(height)}`);
        if (size !== '3x3') corners(out, UPRIGHT);
      }
    });
  }
  await step('wide-pixel video (dvd) is not squashed', async () => {
    const dvd = ffmpeg('dvd.mkv', [...quadInput('720x480', 2), '-vf', 'setsar=32/27', ...H264]);
    for (const format of ['png', 'gif']) {
      const [out] = (await job('video', [dvd], format)).files;
      const { width, height } = probe(out.path).streams[0];
      const size = `${format} ${String(width)}x${String(height)}`;
      check(near(width / height, 16 / 9, 0.03), size);
    }
    const box = [{ type: 'resize', width: 640, height: 360 }];
    const [boxed] = (await job('video', [dvd], 'mp4', box)).files;
    coloured(boxed, [0.03, 0.2], RED);
    const [joined] = (await job('video', [quad, dvd], 'mp4', [{ type: 'merge' }])).files;
    coloured(joined, [0.03, 0.2], RED, 6);
  });
  for (const [name, transfer] of [
    ['HLG, as phones record it', 'arib-std-b67'],
    ['HDR10', 'smpte2084'],
  ]) {
    await step(`${name}: colours are not washed out`, async () => {
      // Six flat colours, put into HDR the way a camera would and back by the engine.
      const flat = [
        [128, 128, 128],
        [198, 136, 99],
        [79, 122, 50],
        [90, 143, 208],
        RED,
        [32, 32, 32],
      ];
      const boxes = flat.map(
        (rgb, at) => `drawbox=x=${String(at * 100)}:y=0:w=100:h=200:color=${hex(rgb)}:t=fill`,
      );
      const toHdr = [
        'scale=out_range=tv:out_color_matrix=bt709,format=yuv444p',
        'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
        'zscale=t=linear:npl=203,format=gbrpf32le',
        `zscale=p=2020:t=${transfer}:m=2020_ncl:r=tv:npl=203,format=yuv420p10le`,
      ];
      const tags = `colorprim=bt2020:transfer=${transfer}:colormatrix=bt2020nc`;
      const hdr = ffmpeg('hdr.mov', [
        ...lavfi(['color=black:s=600x200:r=25:d=2,format=rgb24', ...boxes, ...toHdr].join(',')),
        ...['-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1'],
        ...['-x265-params', `log-level=none:pools=2:${tags}`, '-color_primaries', 'bt2020'],
        ...['-color_trc', transfer, '-colorspace', 'bt2020nc'],
      ]);
      for (const format of ['mp4', 'webm', 'png', 'gif']) {
        const [out] = (await job('video', [hdr], format)).files;
        for (const [at, rgb] of flat.entries()) {
          const got = colourAt(out, [(at + 0.5) / 6, 0.5]);
          const off = Math.max(...got.map((part, index) => Math.abs(part - rgb[index])));
          // The brightest colours give a little to leave room for highlights.
          check(off < (rgb === RED ? 45 : 22), `${format}: ${String(got)}, wanted ${String(rgb)}`);
        }
      }
      const [joined] = (await job('video', [hdr, quad], 'mp4', [{ type: 'merge' }])).files;
      coloured(joined, [1 / 12, 0.5], flat[0], 1);
    });
  }
  await step('resize: one side, fitted, filled and stretched', async () => {
    const wanted = [
      [{ height: 180 }, 320, 180],
      [{ width: 300, height: 300, fit: 'contain' }, 300, 300],
      [{ width: 300, height: 300, fit: 'cover' }, 300, 300],
      [{ width: 300, height: 300, fit: 'stretch' }, 300, 300],
    ];
    for (const [resize, width, height] of wanted) {
      const ops = [{ type: 'resize', ...resize }];
      const [out] = (await job('video', [quad], 'mp4', ops)).files;
      shows(out, { width, height, sec: 5 });
      if (resize.fit === 'contain') coloured(out, [0.5, 0.05], BLACK, 1);
      else corners(out, UPRIGHT, 1);
    }
  });
  await refuses(
    'resize above the cap',
    'LIMIT_EXCEEDED',
    () => send('video', [quad], 'mp4', [{ type: 'resize', height: 1080 }]),
    { limit: 'videoHeight', got: 1080, max: 720 },
  );
  await step('crop the lower right corner', async () => {
    const ops = [{ type: 'crop', x: 320, y: 180, width: 320, height: 180 }];
    const [out] = (await job('video', [quad], 'mp4', ops)).files;
    shows(out, { width: 320, height: 180 });
    corners(out, [YELLOW, YELLOW, YELLOW, YELLOW], 1);
  });
  await refuses(
    'crop outside the picture',
    'LIMIT_EXCEEDED',
    () => send('video', [quad], 'mp4', [{ type: 'crop', x: 600, y: 0, width: 100, height: 100 }]),
    { limit: 'cropWidth', max: 640 },
  );
  await step('twice as fast and half as fast, sound with it', async () => {
    const [fast] = (await job('video', [clock], 'mp4', [{ type: 'speed', factor: 2 }])).files;
    shows(fast, { sec: 3, audio: 'aac' });
    coloured(fast, MIDDLE, WHITE, 2.1);
    const [slow] = (await job('video', [clock], 'mp4', [{ type: 'speed', factor: 0.5 }])).files;
    shows(slow, { sec: 12, audio: 'aac' });
  });
  await step('several edits in one job', async () => {
    const ops = [
      { type: 'trim', startSec: 1, endSec: 3 },
      { type: 'rotate', degrees: 90 },
      { type: 'mute' },
      { type: 'compress', targetBytes: 150_000 },
    ];
    const [out] = (await job('video', [busy], 'mp4', ops)).files;
    shows(out, { sec: 2, audio: null });
    check(out.bytes <= 150_000, `${String(out.bytes)} bytes`);
  });

  // Location and device data
  const tagged = kit.place('located.mov');
  tool('ffmpeg', [
    ...['-v', 'error', '-i', quad.path, '-c', 'copy', '-movflags', 'use_metadata_tags'],
    ...['-metadata', 'com.apple.quicktime.location.ISO6709=+30.0444+031.2357/'],
    ...['-metadata', 'com.apple.quicktime.model=iPhone 15'],
    ...['-metadata', 'creation_time=2026-01-02T03:04:05Z', tagged.path],
  ]);
  await step('location and device data are removed', async () => {
    for (const format of ['mov', 'mp4', 'mkv', 'webm']) {
      const [out] = (await job('video', [tagged], format)).files;
      const raw = (await kit.bytesOf(out)).toString('latin1');
      check(!/30\.0444|iPhone/u.test(raw), `${format} still tells`);
      const about = JSON.stringify(probe(out.path));
      check(!about.includes('2026-01-02'), `${format} still has the time`);
    }
  });
  await step('they are kept when asked, copied and re-encoded', async () => {
    const wanted = [
      ['mov', []],
      ['mp4', []],
      ['mp4', [{ type: 'resize', height: 180 }]],
      ['mkv', []],
    ];
    for (const [format, ops] of wanted) {
      const all = [...ops, { type: 'metadata', keep: true }];
      const [out] = (await job('video', [tagged], format, all)).files;
      const raw = (await kit.bytesOf(out)).toString('latin1');
      check(raw.includes('30.0444') && raw.includes('iPhone 15'), `${format} lost it`);
    }
  });

  // Joining
  await step('join clips of other shapes, one silent, in the asked order', async () => {
    const tall = ffmpeg('tall.webm', [...quadInput('180x320', 2), '-c:v', 'libvpx']);
    const ops = [{ type: 'merge', order: [3, 2, 1] }];
    const { files } = await job('video', [clock, tall, quad], 'mp4', ops);
    shows(files[0], { width: 640, height: 360, sec: 13, audio: 'aac' });
    corners(files[0], UPRIGHT, 1);
    coloured(files[0], [0.05, 0.5], BLACK, 6);
    coloured(files[0], MIDDLE, RED, 7.2);
  });
  await step('ten 720p clips joined stay inside the memory cap', async () => {
    const clips = Array.from({ length: 10 }, (_, at) =>
      ffmpeg(`clip-${String(at)}.mp4`, [
        ...[...lavfi('testsrc2=size=1280x720:rate=30:duration=5'), ...tone(5)],
        ...[...H264, '-crf', '30', ...AAC],
      ]),
    );
    const { files } = await job('video', clips, 'mp4', [{ type: 'merge' }]);
    shows(files[0], { width: 1280, height: 720, sec: 50 });
  });
  await refuses(
    'joined clips over a minute',
    'LIMIT_EXCEEDED',
    () => {
      const small = ffmpeg('small.mp4', [...lavfi('testsrc=size=320x180:rate=10:d=25'), ...H264]);
      return send('video', [small, small, small], 'mp4', [{ type: 'merge' }]);
    },
    { limit: 'durationSec', got: 75, max: 60 },
  );
  await step('two videos in one request, one broken', async () => {
    const junk = await file('junk.mp4', 'not a video at all');
    const reply = await job('video', [quad, junk], 'mkv');
    const [miss] = reply.missed ?? [];
    check(reply.files.length === 1 && miss?.inputIndex === 1, JSON.stringify(reply.missed));
  });

  // Limits
  const minute = ffmpeg('minute.mp4', [
    ...[...lavfi('testsrc2=size=1920x1080:rate=60:duration=59'), ...tone(59)],
    ...[...H264, '-crf', '30', ...AAC],
  ]);
  for (const format of ['mp4', 'webm']) {
    await step(`a full minute of 1080p60 to ${format}`, async () => {
      const [out] = (await job('video', [minute], format)).files;
      shows(out, { width: 1280, height: 720, sec: 59 });
    });
  }
  const long = ffmpeg('long.mp4', [
    ...[...lavfi('testsrc=size=320x180:rate=10:duration=75'), ...H264],
  ]);
  await refuses('longer than a minute', 'LIMIT_EXCEEDED', () => send('video', [long], 'webm'), {
    limit: 'durationSec',
    got: 75,
    max: 60,
  });
  await step('longer than a minute once an admin allows it', async () => {
    const settings = { 'convert.video.maxDurationSec': 120 };
    shows((await job('video', [long], 'mov', [], { settings })).files[0], { sec: 75 });
  });
  await refuses(
    'larger than 25 MB',
    'LIMIT_EXCEEDED',
    async () => send('video', [await file('heavy.mp4', Buffer.alloc(26 * 1_048_576, 1))], 'mp4'),
    { limit: 'inputBytes', max: 26_214_400 },
  );
  await refuses(
    'more pixels than allowed',
    'LIMIT_EXCEEDED',
    () => {
      const wall = ffmpeg('wall.mkv', [...lavfi('color=red:s=8000x6000:d=0.1'), '-c:v', 'mjpeg']);
      return send('video', [wall], 'webm');
    },
    { limit: 'pixels', max: 40_000_000 },
  );
  await refuses('a job that takes too long', 'TIMEOUT', () =>
    send('video', [busy], 'webm', [], { settings: { 'convert.timeoutMs': 2000 } }),
  );
  await refuses('gif switched off by an admin', 'ENGINE_UNAVAILABLE', () =>
    send('video', [quad], 'gif', [], { settings: { 'convert.video.gif.enabled': false } }),
  );

  // Broken and hostile inputs
  await refuses('text called mp4', 'SOURCE_CORRUPT', async () =>
    send('video', [await file('a.mp4', 'hello')], 'webm'),
  );
  await refuses('mp4 cut off before its index', 'SOURCE_CORRUPT', async () =>
    send('video', [await file('cut.mp4', (await kit.bytesOf(busy)).subarray(0, 500_000))], 'webm'),
  );
  await step('mp4 cut off at a third is not passed off as whole', async () => {
    const front = kit.place('front.mp4');
    const index = ['-c', 'copy', '-movflags', '+faststart'];
    tool('ffmpeg', ['-v', 'error', '-i', busy.path, ...index, front.path]);
    const bytes = await kit.bytesOf(front);
    const cut = await file('third.mp4', bytes.subarray(0, Math.floor(bytes.length / 3)));
    for (const format of ['mp4', 'webm', 'mp3']) {
      const reply = await send('video', [cut], format);
      const right = !reply.ok && reply.errorCode === 'SOURCE_CORRUPT';
      check(right, `${format}: ${JSON.stringify(reply)}`);
    }
  });
  await refuses('sound only, called mp4', 'SOURCE_CORRUPT', () =>
    send('video', [ffmpeg('sound.mp4', [...tone(3), ...AAC])], 'webm'),
  );
  // Only the decoders real clips need may run: another codec in a normal container is not our source
  const unusual = [
    [
      'lossless FFV1 video in a Matroska file',
      'ffv1.mkv',
      [...quadInput('64x64', 2), '-c:v', 'ffv1'],
    ],
    ['Huffyuv video in a Matroska file', 'huff.mkv', [...quadInput('64x64', 2), '-c:v', 'huffyuv']],
  ];
  for (const [label, name, args] of unusual) {
    await refuses(label, 'UNSUPPORTED_SOURCE', () => send('video', [ffmpeg(name, args)], 'webm'), {
      check: 'codec',
    });
    await refuses(
      `${label}, as sound`,
      'UNSUPPORTED_SOURCE',
      () => send('audio', [ffmpeg(`s-${name}`, args)], 'mp3'),
      {
        check: 'codec',
      },
    );
  }
  await refuses('a playlist that points at a file of the server', 'SOURCE_CORRUPT', async () => {
    const list = '#EXTM3U\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n';
    return send('video', [await file('list.mp4', list)], 'mp4');
  });
  // Old clips the chat takes: read, never written
  const OLD_CLIPS = [
    ['AVI with MPEG-4 and MP3', 'old.avi', 'avi', ['-c:v', 'mpeg4', '-c:a', 'libmp3lame']],
    ['AVI with DivX 3 and ADPCM', 'div3.avi', 'avi', ['-c:v', 'msmpeg4', '-c:a', 'adpcm_ms']],
    ['AVI with DivX 2 and MP3', 'div2.avi', 'avi', ['-c:v', 'msmpeg4v2', '-c:a', 'libmp3lame']],
    ['MPG with MPEG-1 and MP2', 'old.mpg', 'mpg', ['-c:v', 'mpeg1video', '-c:a', 'mp2']],
    ['MPG with MPEG-2 and AC-3', 'dvd.mpg', 'mpg', ['-c:v', 'mpeg2video', '-c:a', 'ac3']],
    ['TS with H.264 and AAC', 'cam.ts', 'mpg', [...H264, ...AAC, '-f', 'mpegts']],
    ['TS with MPEG-2 and MP2', 'dvb.ts', 'mpg', ['-c:v', 'mpeg2video', '-c:a', 'mp2']],
    [
      'OGV with Theora and Vorbis',
      'web.ogv',
      'ogv',
      ['-c:v', 'libtheora', '-q:v', '7', '-g', '1', '-c:a', 'libvorbis'],
    ],
    ['3GP with MPEG-4 and AAC', 'phone.3gp', 'mp4', ['-c:v', 'mpeg4', ...AAC]],
  ];
  for (const [label, name, format, args] of OLD_CLIPS) {
    await step(`${label} to mp4, gif and mp3`, async () => {
      const clip = ffmpeg(name, [...quadInput('320x180', 3), ...tone(3), ...args], format);
      const [movie] = (await job('video', [clip], 'mp4')).files;
      shows(movie, { width: 320, height: 180, sec: 3, video: 'h264', audio: 'aac' });
      corners(movie, UPRIGHT, 1);
      check(volumeOf(movie.path) > -40, 'silent mp4');
      const [loop] = (await job('video', [clip], 'gif')).files;
      shows(loop, { video: 'gif', sec: 3 });
      for (const engine of ['video', 'audio']) {
        const [song] = (await job(engine, [clip], 'mp3')).files;
        shows(song, { sec: 3, audio: 'mp3' });
        check(volumeOf(song.path) > -40, `silent mp3 from the ${engine} engine`);
      }
    });
  }
  await step('a raw AAC file to mp3', async () => {
    const raw = ffmpeg('old.aac', [...tone(3), ...AAC, '-f', 'adts'], 'aac');
    const [song] = (await job('audio', [raw], 'mp3')).files;
    shows(song, { sec: 3, audio: 'mp3' });
    check(volumeOf(song.path) > -40, 'silent');
  });

  // A track nobody asked for is never opened and the rest still converts
  const silence = lavfi('anullsrc=r=48000:cl=stereo');
  const withTrack = (name, extra) =>
    ffmpeg(name, [...quadInput('320x180', 3), ...tone(3), ...silence, ...extra, '-t', '3']);
  const leftOut = (reply, notes) =>
    check(
      JSON.stringify(reply.info?.notes) === JSON.stringify(notes),
      `notes ${JSON.stringify(reply.info?.notes)}, wanted ${JSON.stringify(notes)}`,
    );
  await step('a Matroska file with a silent DTS track before the AAC one', async () => {
    const mkv = withTrack('dts-first.mkv', [
      ...['-map', '0', '-map', '2', '-map', '1', ...H264, '-c:a:0', 'dca', '-strict', '-2'],
      ...['-c:a:1', 'aac'],
    ]);
    for (const format of ['mp4', 'gif', 'mp3']) {
      const reply = await job('video', [mkv], format);
      leftOut(reply, ['trackLeftOut']);
      if (format !== 'gif')
        check(volumeOf(reply.files[0].path) > -40, `the tone is lost in ${format}`);
    }
    const reply = await job('audio', [mkv], 'mp3');
    leftOut(reply, ['trackLeftOut']);
    check(volumeOf(reply.files[0].path) > -40, 'the tone is lost in the audio engine');
    shows(reply.files[0], { sec: 3, audio: 'mp3' });
  });
  await step('a Matroska file with AAC and a TrueHD second track', async () => {
    const mkv = withTrack('thd.mkv', [
      ...['-map', '0', '-map', '1', '-map', '2', ...H264, '-c:a:0', 'aac'],
      ...['-c:a:1', 'truehd', '-strict', '-2'],
    ]);
    const reply = await job('video', [mkv], 'mp4');
    leftOut(reply, ['trackLeftOut']);
    shows(reply.files[0], { width: 320, height: 180, sec: 3, video: 'h264', audio: 'aac' });
    corners(reply.files[0], UPRIGHT, 1);
  });
  await step(
    'a Matroska file whose only sound is DTS keeps its picture and says the sound is lost',
    async () => {
      const mkv = withTrack('dts-only.mkv', [
        ...['-map', '0', '-map', '1', ...H264, '-c:a', 'dca', '-strict', '-2'],
      ]);
      const reply = await job('video', [mkv], 'mp4');
      leftOut(reply, ['soundUnreadable']);
      shows(reply.files[0], { width: 320, height: 180, sec: 3, video: 'h264', audio: null });
      corners(reply.files[0], UPRIGHT, 1);
      for (const [engine, format] of [
        ['video', 'mp3'],
        ['audio', 'mp3'],
      ]) {
        await refuses(
          `DTS-only sound as ${format} from the ${engine} engine`,
          'UNSUPPORTED_SOURCE',
          () => send(engine, [mkv], format),
          {
            check: 'codec',
          },
        );
      }
    },
  );
  await step('a file with nothing unreadable adds no note', async () => {
    const reply = await job('video', [quad], 'mp4');
    check(reply.info === undefined, `unexpected info ${JSON.stringify(reply.info)}`);
  });
  await refuses(
    'a Matroska file whose only picture is FFV1',
    'UNSUPPORTED_SOURCE',
    () =>
      send(
        'video',
        [ffmpeg('ffv1-pic.mkv', [...quadInput('64x64', 2), ...tone(2), '-c:v', 'ffv1', ...AAC])],
        'mp4',
      ),
    {
      check: 'codec',
    },
  );

  // Nested files and playlists inside the old containers
  for (const [label, text] of [
    [
      'a playlist',
      '#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n',
    ],
    ['a concat list', 'ffconcat version 1.0\nfile /etc/passwd\n'],
    [
      'a stream description',
      'v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio 5004 RTP/AVP 0\n',
    ],
  ]) {
    await refuses(`an AVI whose subtitle stream is ${label}`, 'SOURCE_CORRUPT', async () =>
      send('video', [await file('gab.avi', avi(text))], 'mp4'),
    );
    for (const format of ['avi', 'mpg', 'ogv']) {
      await refuses(`${label} called ${format}`, 'SOURCE_CORRUPT', async () =>
        send('video', [await file(`list.${format}`, text, format)], 'mp4'),
      );
    }
  }
  await refuses('a picture called avi', 'SOURCE_CORRUPT', async () => {
    const picture = ffmpeg('p2.png', [...quadInput('64x64', 1), '-frames:v', '1']);
    return send('video', [{ ...picture, format: 'avi' }], 'webm');
  });
  await refuses('a picture called mp4', 'SOURCE_CORRUPT', async () => {
    const picture = ffmpeg('p.png', [...quadInput('64x64', 1), '-frames:v', '1']);
    return send('video', [{ ...picture, format: 'mp4' }], 'webm');
  });

  // Slideshows
  const still = (name, size, extra = []) =>
    ffmpeg(name, [...quadInput(size, 1), '-frames:v', '1', ...extra]);
  await step('three pictures of other shapes as a video', async () => {
    const pictures = [
      still('a.png', '800x600'),
      still('b.jpg', '600x800'),
      still('c.webp', '1601x901', ['-c:v', 'libwebp']),
    ];
    for (const format of ['mp4', 'webm', 'mov', 'mkv']) {
      const [out] = (await job('video', pictures, format, [{ type: 'merge' }])).files;
      shows(out, { width: 800, height: 600, sec: 9, audio: null });
      corners(out, UPRIGHT, 1);
      coloured(out, [0.03, 0.5], BLACK, 4.5);
      coloured(out, [0.2, 0.4], RED, 8.8);
    }
  });
  await step('pictures with a song that has a cover', async () => {
    const cover = still('cover.jpg', '300x300');
    const song = ffmpeg('song.mp3', [
      ...[...tone(8), '-i', cover.path, '-map', '0', '-map', '1', '-c:a', 'libmp3lame'],
      ...['-c:v', 'copy', '-disposition:v', 'attached_pic'],
    ]);
    const pictures = [still('a.png', '640x360'), still('b.png', '640x360')];
    const [out] = (await job('video', [...pictures, song], 'mp4')).files;
    shows(out, { width: 640, height: 360, sec: 8, audio: 'aac' });
    check(volumeOf(out.path) > -40, 'silent');
  });
  await step('a sideways photo is turned upright', async () => {
    const photo = kit.place('photo.jpg');
    const flat = await kit.bytesOf(still('p.png', '900x600'));
    const sharp = kit.load('sharp');
    await sharp(flat).withMetadata({ orientation: 6 }).jpeg().toFile(photo.path);
    const [out] = (await job('video', [photo], 'mp4')).files;
    shows(out, { width: 600, height: 900, sec: 3 });
    corners(out, [BLUE, RED, YELLOW, GREEN], 1);
  });
  await step('nineteen phone photos with sound', async () => {
    const photos = Array.from({ length: 19 }, (_, at) =>
      still(`p${String(at)}.jpg`, '4000x3000', ['-q:v', '6']),
    );
    const sound = ffmpeg('sound.m4a', [...tone(57), ...AAC]);
    const { files } = await job('video', [...photos, sound], 'mp4');
    shows(files[0], { width: 960, height: 720, sec: 57, audio: 'aac' });
  });
  await step('"four seconds in all" with the last picture first', async () => {
    const white = ffmpeg('w.png', [...lavfi('color=white:s=640x360'), '-frames:v', '1']);
    const ops = [
      { type: 'merge', order: [2, 1] },
      { type: 'trim', endSec: 4 },
    ];
    const [out] = (await job('video', [still('a.png', '640x360'), white], 'mp4', ops)).files;
    shows(out, { sec: 4 });
    coloured(out, [0.2, 0.2], WHITE, 1);
    corners(out, UPRIGHT, 3);
  });
  await step('a photo and a clip in one video', async () => {
    const photo = still('a.png', '640x360');
    const [out] = (await job('video', [photo, clock], 'mp4', [{ type: 'merge' }])).files;
    shows(out, { sec: 9, audio: 'aac' });
    corners(out, UPRIGHT, 1);
    coloured(out, MIDDLE, RED, 3.2);
  });
  await refuses(
    'more sound than a video may last',
    'LIMIT_EXCEEDED',
    () => send('video', [still('a.png', '640x360'), ffmpeg('l.mp3', tone(90))], 'mp4'),
    { limit: 'durationSec', max: 60 },
  );
  await refuses('a broken picture among good ones', 'SOURCE_CORRUPT', async () => {
    const good = still('a.png', '640x360');
    const bad = await file('bad.png', (await kit.bytesOf(good)).subarray(0, 400));
    return send('video', [good, bad], 'mp4');
  });
  await refuses('a sound cut off at a third', 'SOURCE_CORRUPT', async () => {
    const whole = ffmpeg('whole.m4a', [
      ...[...lavfi('anoisesrc=d=30'), ...AAC, '-movflags', '+faststart'],
    ]);
    const bytes = await kit.bytesOf(whole);
    const cut = await file('cut.m4a', bytes.subarray(0, Math.floor(bytes.length / 3)));
    return send('video', [still('a.png', '640x360'), cut], 'mp4');
  });
}
