/**
 * Audio and subtitle jobs. The sources are made here: tones whose pitch says which part of which file
 * a sound came from, so an output is judged by what is heard in it, not by its header.
 */
const FORMATS = ['mp3', 'wav', 'm4a', 'ogg', 'opus', 'flac'];
const RATE = 48_000;
const CODECS = {
  mp3: 'mp3',
  wav: 'pcm_s16le',
  m4a: 'aac',
  ogg: 'vorbis',
  opus: 'opus',
  flac: 'flac',
};
const SIX_CHANNELS = 'pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0';

export async function run(kit) {
  const { check, expects, ffmpeg, file, job, refuses, send, step, textOf, tool, toolText } = kit;
  const audio = (inputs, output, ops, options) => job('audio', inputs, output, ops, options);
  const tries = (inputs, output, ops, options) => send('audio', inputs, output, ops, options);

  const probe = (at) =>
    JSON.parse(
      toolText('ffprobe', ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', at]),
    );
  const pcm = (at) => {
    const args = ['-v', 'error', '-i', at, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE)];
    const bytes = tool('ffmpeg', [...args, '-f', 'f32le', '-']);
    return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  };
  const loudness = (samples) =>
    10 * Math.log10(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
  const peak = (samples) => samples.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
  /** The pitch of a pure tone, from its zero crossings. */
  const pitch = (samples) => {
    let crossings = 0;
    for (let at = 1; at < samples.length; at += 1) {
      if (samples[at - 1] < 0 && samples[at] >= 0) crossings += 1;
    }
    return crossings / (samples.length / RATE);
  };
  const near = (got, want, by, what) =>
    check(Math.abs(got - want) <= by, `${what}: wanted ${String(want)}, got ${String(got)}`);

  /** Length, codec and the pitches heard at the given seconds. */
  function hear(output, seconds, tones = {}) {
    const { streams, format } = probe(output.path);
    check(streams.length === 1, `${String(streams.length)} streams`);
    check(streams[0].codec_name === CODECS[output.format], `codec ${streams[0].codec_name}`);
    const samples = pcm(output.path);
    near(samples.length / RATE, seconds, 0.12, 'seconds');
    // An MP3 states its padding too: two frames, longer at a low sample rate.
    near(Number(format.duration), seconds, 0.2, 'stated seconds');
    for (const [at, tone] of Object.entries(tones)) {
      const heard = pitch(samples.subarray(Number(at) * RATE, (Number(at) + 0.4) * RATE));
      near(heard, tone, tone * 0.03, `pitch at ${at}`);
    }
    return { samples, stream: streams[0], format };
  }
  /** What the second look must find as well. */
  const same = (seconds, tone, index) => expects({ seconds, ...(tone && { tone }) }, index);

  const sine = (frequency, seconds) => [
    ...['-f', 'lavfi', '-i'],
    `sine=frequency=${String(frequency)}:duration=${String(seconds)}`,
  ];
  const tone = (name, frequency, seconds, extra = [], format = undefined) =>
    ffmpeg(name, [...sine(frequency, seconds), ...extra], format);
  /** 440 Hz, then 880 Hz, then 1320 Hz, two seconds each. */
  const scale = (name, extra = []) =>
    ffmpeg(name, [
      ...sine(440, 2),
      ...sine(880, 2),
      ...sine(1320, 2),
      ...['-filter_complex', '[0][1][2]concat=n=3:v=0:a=1,volume=4', ...extra],
    ]);

  // convert: every format to every format
  const sources = new Map(
    FORMATS.map((format) => [
      format,
      scale(`scale.${format}`, format === 'mp3' ? ['-ac', '2'] : []),
    ]),
  );
  const wav = sources.get('wav');
  for (const [from, source] of sources) {
    for (const to of FORMATS) {
      await step(`convert ${from} to ${to}`, async () => {
        const [out] = (await audio([source], to)).files;
        hear(out, 6, { 0.5: 440, 2.5: 880, 4.5: 1320 });
        same(6, 440);
      });
    }
  }

  // sound out of a video
  const clip = (name, extra) =>
    ffmpeg(name, [
      ...['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15:duration=5'],
      ...sine(660, 5),
      ...['-threads', '1', ...extra],
    ]);
  const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
  const vp8 = ['-c:v', 'libvpx', '-c:a', 'libopus'];
  for (const [ending, codecs, to] of [
    ['mp4', h264, 'mp3'],
    ['mov', h264, 'm4a'],
    ['webm', vp8, 'wav'],
    ['mkv', vp8, 'flac'],
  ]) {
    await step(`sound out of ${ending} to ${to}`, async () => {
      const [out] = (await audio([clip(`clip.${ending}`, codecs)], to)).files;
      hear(out, 5, { 1: 660, 4: 660 });
      same(5, 660);
    });
  }
  await refuses('a video without sound', 'NO_AUDIO_TRACK', () =>
    tries([clip('silent.mp4', ['-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'])], 'mp3'),
  );

  // trim
  const trims = [
    ['the middle', { startSec: 2, endSec: 4 }, 2, { 0.1: 880, 1.4: 880 }],
    ['from a second on', { startSec: 4 }, 2, { 0.1: 1320 }],
    ['the first seconds', { endSec: 1.5 }, 1.5, { 0.1: 440 }],
    ['across a change', { startSec: 1.5, endSec: 2.5 }, 1, { 0.05: 440, 0.55: 880 }],
  ];
  for (const [what, window, seconds, tones] of trims) {
    for (const format of ['mp3', 'm4a', 'opus']) {
      await step(`trim ${what}, ${format}`, async () => {
        const ops = [{ type: 'trim', ...window }];
        const [out] = (await audio([sources.get(format)], format, ops)).files;
        hear(out, seconds, tones);
        same(seconds);
      });
    }
  }
  await step('trim a fifth of a second', async () => {
    const ops = [{ type: 'trim', startSec: 2.4, endSec: 2.6 }];
    const [out] = (await audio([wav], 'wav', ops)).files;
    near(pcm(out.path).length / RATE, 0.2, 0.01, 'seconds');
    same(0.2);
  });
  for (const [what, window, limit] of [
    ['past the end', { startSec: 1, endSec: 60 }, 'trimEndSec'],
    ['that starts after the end', { startSec: 30 }, 'trimStartSec'],
    ['that ends before it starts', { startSec: 4, endSec: 2 }, 'trimEndSec'],
    ['from before the start', { startSec: -3, endSec: 2 }, 'trimStartSec'],
  ]) {
    await refuses(
      `a trim ${what}`,
      'LIMIT_EXCEEDED',
      () => tries([wav], 'mp3', [{ type: 'trim', ...window }]),
      { limit },
    );
  }

  // merge
  const low = tone('low.mp3', 300, 2, ['-ac', '1', '-ar', '22050']);
  const mid = tone('mid.flac', 600, 3, ['-af', 'volume=4', '-ac', '2', '-ar', '44100']);
  const high = tone('high.opus', 1200, 1.5);
  await step('merge three formats in the given order', async () => {
    const [out] = (await audio([low, mid, high], 'mp3', [{ type: 'merge' }])).files;
    hear(out, 6.5, { 1: 300, 3: 600, 5.5: 1200 });
    same(6.5);
  });
  await step('merge in another order, two of three', async () => {
    const [out] = (await audio([low, mid, high], 'm4a', [{ type: 'merge', order: [3, 1] }])).files;
    hear(out, 3.5, { 0.5: 1200, 2.5: 300 });
    check([...(out.sources ?? [])].sort().join() === '0,2', `sources ${String(out.sources)}`);
    same(3.5);
  });
  await step('merge keeps the best sample rate and both channels', async () => {
    const phone = tone('phone.wav', 300, 2, ['-ar', '8000', '-ac', '1']);
    const music = tone('music.wav', 6000, 2, ['-ar', '44100', '-ac', '2']);
    const [out] = (await audio([phone, music], 'flac', [{ type: 'merge' }])).files;
    const { stream } = hear(out, 4, { 0.5: 300, 2.5: 6000 });
    check(stream.sample_rate === '44100' && stream.channels === 2, JSON.stringify(stream));
    same(4);
  });
  await step('merge, trim, faster and louder in one job', async () => {
    const ops = [
      { type: 'merge' },
      { type: 'trim', startSec: 1, endSec: 4 },
      { type: 'speed', factor: 1.5 },
      { type: 'volume', gainDb: 6 },
    ];
    const [out] = (await audio([low, mid, high], 'ogg', ops)).files;
    hear(out, 2, { 0.1: 300, 1.4: 600 });
    same(2);
  });
  await refuses('a merge of one file', 'SOURCE_MISSING', () =>
    tries([low], 'mp3', [{ type: 'merge' }]),
  );
  await refuses('a merge of a file that is not there', 'SOURCE_MISSING', () =>
    tries([low, mid], 'mp3', [{ type: 'merge', order: [1, 5] }]),
  );
  await refuses('a merge with a broken part gives nothing', 'SOURCE_CORRUPT', async () => {
    const broken = await file('broken.mp3', 'not a sound at all'.repeat(40));
    return tries([low, broken], 'mp3', [{ type: 'merge' }]);
  });

  // Only the decoders real recordings need may run
  await refuses(
    'a WAV with a Yamaha ADPCM codec',
    'UNSUPPORTED_SOURCE',
    () =>
      tries([ffmpeg('odd.wav', ['-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'adpcm_yamaha'])], 'mp3'),
    { check: 'codec' },
  );

  // speed: the length changes, the pitch does not
  for (const factor of [0.5, 0.75, 1.25, 2, 3]) {
    await step(`speed ${String(factor)}`, async () => {
      const source = tone('steady.mp3', 500, 6);
      const [out] = (await audio([source], 'mp3', [{ type: 'speed', factor }])).files;
      hear(out, 6 / factor, { 1: 500 });
      same(6 / factor, 500);
    });
  }
  for (const factor of [8, 0.3, 0]) {
    await refuses(`speed ${String(factor)} is out of range`, 'LIMIT_EXCEEDED', () =>
      tries([low], 'mp3', [{ type: 'speed', factor }]),
    );
  }

  // volume
  const before = loudness(pcm(low.path));
  for (const gainDb of [-12, -3, 6, 12]) {
    await step(`volume ${String(gainDb)} dB`, async () => {
      const [out] = (await audio([low], 'wav', [{ type: 'volume', gainDb }])).files;
      near(loudness(hear(out, 2, { 1: 300 }).samples) - before, gainDb, 0.7, 'gain');
      same(2, 300);
    });
  }
  await step('the largest boost does not clip', async () => {
    const [out] = (await audio([wav], 'wav', [{ type: 'volume', gainDb: 30 }])).files;
    const { samples } = hear(out, 6, { 0.5: 440, 4.5: 1320 });
    check(peak(samples) <= 0.99, `peak ${String(peak(samples))}`);
    check(loudness(samples) > -6, `loudness ${String(loudness(samples))}`);
    same(6, 440);
  });
  await refuses('a volume over the limit', 'LIMIT_EXCEEDED', () =>
    tries([low], 'mp3', [{ type: 'volume', gainDb: 90 }]),
  );

  // silence is a sound too
  const quiet = ffmpeg('silence.wav', [
    ...['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '3'],
  ]);
  for (const format of FORMATS) {
    await step(`three silent seconds to ${format}, louder`, async () => {
      const [out] = (await audio([quiet], format, [{ type: 'volume', gainDb: 20 }])).files;
      check(peak(hear(out, 3).samples) < 0.001, 'noise in the silence');
      expects({ seconds: 3, isSilent: true });
    });
  }

  // unusual but real files
  for (const [what, name, extra, to] of [
    ['telephone', 'phone.wav', ['-ar', '8000', '-c:a', 'pcm_mulaw'], 'mp3'],
    ['8 kHz', 'phone.wav', ['-ar', '8000'], 'm4a'],
    ['8 kHz', 'phone.wav', ['-ar', '8000'], 'ogg'],
    ['8-bit', 'old.wav', ['-ar', '11025', '-c:a', 'pcm_u8'], 'mp3'],
    ['32-bit float', 'studio.wav', ['-c:a', 'pcm_f32le'], 'flac'],
    ['ADPCM', 'dictation.wav', ['-c:a', 'adpcm_ima_wav'], 'mp3'],
    ['96 kHz', 'hires.flac', ['-ar', '96000', '-sample_fmt', 's32'], 'mp3'],
    ['5.1', 'cinema.wav', ['-af', SIX_CHANNELS], 'mp3'],
    ['VBR', 'vbr.mp3', ['-q:a', '6'], 'wav'],
    ['Apple Lossless', 'alac.m4a', ['-c:a', 'alac'], 'mp3'],
    ['Opus named ogg', 'voice.ogg', ['-c:a', 'libopus'], 'mp3'],
    ['FLAC in Ogg', 'flac.ogg', ['-c:a', 'flac'], 'wav'],
  ]) {
    await step(`${what} source to ${to}`, async () => {
      const [out] = (await audio([tone(name, 500, 3, extra)], to)).files;
      hear(out, 3, { 1: 500 });
      same(3, 500);
    });
  }
  for (const to of ['flac', 'wav', 'mp3']) {
    await step(`a high resolution file made smaller by ${to} says so`, async () => {
      const extra = ['-af', SIX_CHANNELS, '-ar', '96000', '-sample_fmt', 's32'];
      const reply = await audio([tone('hires.flac', 500, 2, extra)], to);
      hear(reply.files[0], 2, { 1: 500 });
      same(2, 500);
      check(reply.lossNotes?.includes('quality'), `notes ${JSON.stringify(reply.lossNotes)}`);
    });
  }
  await step('a lossless copy is no loss', async () => {
    const reply = await audio([wav], 'flac');
    same(6, 440);
    check(!reply.lossNotes?.includes('quality'), JSON.stringify(reply.lossNotes));
    const stream = (at) => tool('ffmpeg', ['-v', 'error', '-i', at, '-f', 's16le', '-']);
    check(stream(wav.path).equals(stream(reply.files[0].path)), 'the samples changed');
  });
  for (const [name, muxer, codec] of [
    ['live.wav', 'wav', 'pcm_s16le'],
    ['live.flac', 'flac', 'flac'],
    ['live.mp3', 'mp3', 'libmp3lame'],
    ['live.ogg', 'ogg', 'libvorbis'],
  ]) {
    await step(`${name}, streamed without a length`, async () => {
      const encode = ['-c:a', codec, '-f', muxer, 'pipe:1'];
      const bytes = tool('ffmpeg', ['-v', 'error', ...sine(500, 3), ...encode]);
      const [out] = (await audio([await file(name, bytes)], 'mp3')).files;
      hear(out, 3, { 1: 500 });
      same(3, 500);
    });
  }
  await step('a wav whose recorder wrote two gigabytes as its length', async () => {
    const bytes = Buffer.from(await kit.bytesOf(tone('recorder.wav', 500, 3)));
    bytes.writeUInt32LE(0x7f_ff_f0_00, bytes.indexOf('data') + 4);
    const [out] = (await audio([await file('recorder.wav', bytes)], 'mp3')).files;
    hear(out, 3, { 1: 500 });
    same(3, 500);
  });

  // tags
  const cover = ffmpeg('cover.jpg', [
    ...['-f', 'lavfi', '-i', 'color=red:size=300x300', '-frames:v', '1'],
  ]);
  const song = ffmpeg('song.mp3', [
    ...['-i', wav.path, '-i', cover.path, '-map', '0', '-map', '1', '-c:v', 'copy'],
    ...['-disposition:v', 'attached_pic', '-metadata', 'title=أغنية', '-metadata', 'artist=Mona'],
    ...['-metadata', 'comment=GPS 30.0444,31.2357'],
  ]);
  const tagsOf = (at) => {
    const { streams, format } = probe(at);
    return JSON.stringify([format.tags ?? {}, ...streams.map((stream) => stream.tags ?? {})]);
  };
  for (const format of FORMATS) {
    await step(`tags leave ${format} and the reply says so`, async () => {
      const reply = await audio([song], format);
      hear(reply.files[0], 6, { 0.5: 440 });
      same(6, 440);
      const tags = tagsOf(reply.files[0].path);
      check(!/أغنية|Mona|GPS/u.test(tags), tags);
      check(reply.lossNotes?.includes('metadata'), JSON.stringify(reply.lossNotes));
    });
    await step(`tags stay in ${format} when asked`, async () => {
      const reply = await audio([song], format, [{ type: 'metadata', keep: true }]);
      hear(reply.files[0], 6);
      same(6, 440);
      const tags = tagsOf(reply.files[0].path);
      check(/أغنية/u.test(tags) && /Mona/u.test(tags), tags);
      check(!reply.lossNotes?.includes('metadata'), JSON.stringify(reply.lossNotes));
    });
  }

  // smaller
  const minute = tone('minute.mp3', 500, 60, ['-ac', '2', '-b:a', '256k']);
  for (const [quality, most] of [
    ['high', 200],
    ['medium', 136],
    ['low', 72],
  ]) {
    await step(`smaller, ${quality}`, async () => {
      const reply = await audio([minute], 'mp3', [{ type: 'compress', quality }]);
      hear(reply.files[0], 60, { 30: 500 });
      const kbps = (reply.files[0].bytes * 8) / 60_000;
      check(kbps <= most, `${String(kbps)} kbps`);
      check(reply.lossNotes?.includes('quality'), 'the loss is not told');
      same(60, 500);
    });
  }
  for (const [format, targetBytes] of [
    ['mp3', 500_000],
    ['m4a', 400_000],
    ['ogg', 600_000],
    ['ogg', 300_000],
    ['opus', 300_000],
  ]) {
    await step(`at most ${String(targetBytes)} bytes of ${format}`, async () => {
      const ops = [{ type: 'compress', targetBytes }];
      const [out] = (await audio([minute], format, ops)).files;
      hear(out, 60, { 30: 500 });
      check(out.bytes <= targetBytes, `${String(out.bytes)} bytes`);
      same(60, 500);
    });
  }
  for (const format of ['mp3', 'm4a', 'ogg', 'opus']) {
    await step(`an impossible size of ${format} names one that works`, async () => {
      // Noise uses the whole bitrate; a tone would fit by luck.
      const noise = ['-f', 'lavfi', '-i', 'anoisesrc=duration=60', '-ac', '2', '-b:a', '256k'];
      const source = ffmpeg('noise.mp3', noise);
      const least = (targetBytes) => tries([source], format, [{ type: 'compress', targetBytes }]);
      const reply = await least(20_000);
      check(reply.errorCode === 'TARGET_SIZE_UNREACHABLE', JSON.stringify(reply));
      const second = await least(reply.errorParams.minBytes);
      check(second.ok, `${JSON.stringify(reply)}, then ${JSON.stringify(second)}`);
    });
  }
  await step('"smaller" also works on a voice note that is already small', async () => {
    const note = tone('note.mp3', 500, 60, ['-b:a', '96k']);
    const bytes = (await kit.bytesOf(note)).length;
    const [out] = (await audio([note], 'mp3', [{ type: 'compress' }])).files;
    check(out.bytes < bytes, `${String(bytes)} became ${String(out.bytes)}`);
    hear(out, 60, { 30: 500 });
    same(60, 500);
  });
  for (const format of ['mp3', 'm4a', 'ogg', 'opus']) {
    await step(`the highest bitrate an admin can set, one channel of ${format}`, async () => {
      const settings = { 'convert.audio.bitrateKbps': 320, 'convert.audio.mediumBitrateKbps': 256 };
      const ops = [{ type: 'compress', quality: 'high' }];
      const [out] = (await audio([wav], format, ops, { settings })).files;
      hear(out, 6, { 2.5: 880 });
      same(6, 440);
    });
  }
  await refuses('a smaller file that would not be smaller', 'TARGET_SIZE_UNREACHABLE', () => {
    const tiny = tone('tiny.mp3', 500, 5, ['-b:a', '32k', '-ar', '22050']);
    return tries([tiny], 'mp3', [{ type: 'compress', quality: 'high' }]);
  });
  await refuses('a smaller wav', 'TARGET_SIZE_UNREACHABLE', () =>
    tries([wav], 'wav', [{ type: 'compress', quality: 'low' }]),
  );

  // limits
  await step('exactly five minutes', async () => {
    const [out] = (await audio([tone('five.mp3', 500, 300, ['-ac', '2'])], 'm4a')).files;
    hear(out, 300, { 150: 500, 299: 500 });
    same(300, 500);
  });
  const long = tone('long.mp3', 500, 330, ['-b:a', '64k']);
  await refuses('over five minutes', 'LIMIT_EXCEEDED', () => tries([long], 'wav'), {
    limit: 'durationSec',
    max: 300,
  });
  await step('over five minutes after an admin allowed ten', async () => {
    const settings = { 'convert.audio.maxDurationSec': 600 };
    const [out] = (await audio([long], 'opus', [], { settings })).files;
    hear(out, 330, { 320: 500 });
    same(330, 500);
  });
  await refuses(
    'two files that are too long together',
    'LIMIT_EXCEEDED',
    () => {
      const half = tone('half.mp3', 500, 160, ['-b:a', '64k']);
      return tries([half, half], 'mp3', [{ type: 'merge' }]);
    },
    { limit: 'durationSec', max: 300 },
  );
  await step('a slow speed may make a short file longer than five minutes', async () => {
    const source = tone('200s.mp3', 500, 200, ['-b:a', '64k']);
    const [out] = (await audio([source], 'mp3', [{ type: 'speed', factor: 0.5 }])).files;
    hear(out, 400, { 399: 500 });
    same(400, 500);
  });
  const heavy = ffmpeg('heavy.wav', [
    ...['-f', 'lavfi', '-i', 'anoisesrc=duration=100:sample_rate=48000', '-ac', '2'],
  ]);
  await refuses(
    'over fifteen megabytes, by the host',
    'LIMIT_EXCEEDED',
    () => tries([heavy], 'mp3'),
    { limit: 'inputBytes' },
  );
  await refuses('over fifteen megabytes, by the worker', 'LIMIT_EXCEEDED', () =>
    tries([heavy], 'mp3', [], {
      settings: { 'convert.audio.maxInputBytes': 50_000_000 },
      limits: { maxInputBytes: 15_728_640 },
    }),
  );
  await refuses(
    'a wav over the output limit',
    'LIMIT_EXCEEDED',
    () => tries([tone('five.opus', 500, 299, ['-ac', '2'])], 'wav'),
    { limit: 'outputBytes' },
  );
  for (const [to, max] of [
    ['flac', 2_000_000],
    ['mp3', 1_100_000],
  ]) {
    await refuses(
      `a ${to} over the output limit`,
      'LIMIT_EXCEEDED',
      () => {
        const noise = ['-f', 'lavfi', '-i', 'anoisesrc=duration=60:sample_rate=48000', '-ac', '2'];
        const settings = { 'convert.maxOutputBytes': max };
        return tries([ffmpeg('noise.mp3', noise)], to, [], { settings });
      },
      { limit: 'outputBytes', max },
    );
  }
  await refuses('more files than one job takes', 'LIMIT_EXCEEDED', () =>
    tries(Array(11).fill(high), 'mp3'),
  );
  await refuses('a job over its time', 'TIMEOUT', () =>
    tries([minute], 'mp3', [], { limits: { timeoutMs: 300 } }),
  );

  // damaged
  const cut = async (source, bytes) =>
    file(source.name, (await kit.bytesOf(source)).subarray(0, bytes));
  for (const format of ['mp3', 'wav', 'm4a', 'flac']) {
    await refuses(`${format} cut off half way`, 'SOURCE_CORRUPT', async () => {
      const source = tone(`whole.${format}`, 500, 20);
      const { length } = await kit.bytesOf(source);
      return tries([await cut(source, Math.floor(length / 2))], 'mp3');
    });
    await refuses(`${format} cut inside its header`, 'SOURCE_CORRUPT', async () =>
      tries([await cut(tone(`whole.${format}`, 500, 20), 40)], 'mp3'),
    );
  }
  const scratched = async (length) => {
    const source = tone('scratch.mp3', 500, 20, ['-b:a', '128k']);
    const bytes = Buffer.from(await kit.bytesOf(source));
    bytes.fill(0x5a, 100_000, 100_000 + length);
    return file('scratch.mp3', bytes);
  };
  await step('an mp3 with a scratch still plays', async () => {
    const [out] = (await audio([await scratched(1500)], 'mp3')).files;
    near(pcm(out.path).length / RATE, 20, 0.5, 'seconds');
  });
  await refuses(
    'an mp3 that lost a second in the middle',
    'SOURCE_CORRUPT',
    async () => tries([await scratched(16_000)], 'mp3'),
    { max: 20, got: 19 },
  );
  const noSound = Buffer.from((await kit.bytesOf(wav)).subarray(0, 78));
  for (const [what, name, bytes] of [
    [
      'noise',
      'noise.mp3',
      Buffer.from(Array.from({ length: 50_000 }, (_, at) => (at * 7919) % 251)),
    ],
    ['a text', 'song.mp3', 'these are only words\n'.repeat(200)],
    ['one byte', 'one.wav', 'R'],
    ['a wav with no samples', 'empty.wav', noSound],
    ['a web page', 'track.m4a', '<!doctype html><title>404</title>'],
    ['a playlist', 'list.mp3', '#EXTM3U\n#EXTINF:10,\nfile:///etc/passwd\n'],
    ['a concat script', 'list.wav', "ffconcat version 1.0\nfile '/etc/passwd'\n"],
    ['a picture', 'photo.mp3', await kit.bytesOf(cover)],
  ]) {
    await step(`${what} named ${name} is refused`, async () => {
      const reply = await tries([await file(name, bytes)], 'mp3');
      check(['SOURCE_CORRUPT', 'NO_AUDIO_TRACK'].includes(reply.errorCode), JSON.stringify(reply));
    });
  }

  // mislabelled: the sound decides, not the ending
  for (const [real, claimed] of [
    ['wav', 'mp3'],
    ['mp3', 'wav'],
    ['m4a', 'mp3'],
    ['opus', 'm4a'],
    ['flac', 'ogg'],
    ['mp3', 'mp4'],
  ]) {
    await step(`${real} bytes called ${claimed}`, async () => {
      const [out] = (await audio([{ ...sources.get(real), format: claimed }], 'mp3')).files;
      hear(out, 6, { 0.5: 440, 4.5: 1320 });
      same(6, 440);
    });
  }
  await step('raw AAC called m4a', async () => {
    const [out] = (await audio([tone('raw.aac', 500, 3, [], 'm4a')], 'mp3')).files;
    hear(out, 3, { 1: 500 });
    same(3, 500);
  });
  await step('a hostile name stays a label', async () => {
    const source = { ...low, name: '-i "; rm -rf ~ #$(id) ../../x.mp3' };
    const [out] = (await audio([source], 'mp3')).files;
    hear(out, 2, { 1: 300 });
    same(2, 300);
  });

  // several files, and what an admin set
  await step('three files, one broken: two outputs and one miss', async () => {
    const broken = await file('b.mp3', 'x'.repeat(999));
    const reply = await audio([low, broken, high], 'mp3');
    check(reply.files.length === 2, `${String(reply.files.length)} files`);
    hear(reply.files[0], 2, { 1: 300 });
    hear(reply.files[1], 1.5, { 1: 1200 });
    same(2, 300, -2);
    same(1.5, 1200);
    check(reply.files[1].sources?.join() === '2', `sources ${String(reply.files[1].sources)}`);
    const [miss] = reply.missed ?? [];
    const right = miss?.inputIndex === 1 && miss.errorCode === 'SOURCE_CORRUPT';
    check(right, JSON.stringify(reply.missed));
  });
  for (const [what, key] of [
    ['an output format', 'convert.audio.mp3.enabled'],
    ['all audio', 'convert.audio.enabled'],
  ]) {
    await refuses(`${what} switched off`, 'ENGINE_UNAVAILABLE', () =>
      tries([wav], 'mp3', [], { settings: { [key]: false } }),
    );
  }
  await step("an admin's bitrate is used", async () => {
    const settings = { 'convert.audio.bitrateKbps': 96 };
    const [out] = (await audio([minute], 'mp3', [], { settings })).files;
    near((out.bytes * 8) / 60_000, 96, 4, 'kbps');
    same(60, 500);
  });
  await refuses('an operation audio does not know', 'UNSUPPORTED_FORMAT', () =>
    tries([wav], 'mp3', [
      { type: 'trim', endSec: 1 },
      { type: 'rotate', degrees: 90 },
    ]),
  );
  await refuses('audio to a picture', 'UNSUPPORTED_FORMAT', () => tries([wav], 'png'));

  // the queue
  await step('four jobs at once all finish', async () => {
    const all = ['mp3', 'm4a', 'ogg', 'flac'].map((to) => tries([minute], to));
    const replies = await Promise.all(all);
    check(
      replies.every((reply) => reply.ok),
      JSON.stringify(replies),
    );
  });
  await step('a full queue answers busy', async () => {
    const queue = { queueMaxDepth: 0 };
    const all = [1, 2, 3].map(() => tries([minute], 'mp3', [], { queue }));
    const codes = (await Promise.all(all)).map((reply) => reply.errorCode ?? 'ok').sort();
    check(codes.join() === 'BUSY,BUSY,ok', codes.join());
  });
  await step('a cancelled job frees its place', async () => {
    const gone = await tries([minute], 'ogg', [], { signal: AbortSignal.timeout(400) }).then(
      () => 'finished',
      () => 'cancelled',
    );
    check(gone === 'cancelled', gone);
    const next = await tries([low], 'mp3', [], { queue: { queueWaitMs: 5000 } });
    check(next.ok, JSON.stringify(next));
  });

  await subtitles(kit, audio, tries);
}

/** Timed text. ffprobe reads back what the worker wrote. */
async function subtitles(kit, audio, tries) {
  const { check, file, refuses, step, textOf, toolText } = kit;
  const times = (at) =>
    JSON.stringify(
      JSON.parse(
        toolText('ffprobe', ['-v', 'error', '-of', 'json', '-show_packets', at]),
      ).packets.map(({ pts_time: from, duration_time: length }) => [Number(from), Number(length)]),
    );
  const make = async (name, content, to) => (await audio([await file(name, content)], to)).files[0];
  const holds = async (output, words) => {
    const text = await textOf(output);
    check(
      words.every((word) => text.includes(word)),
      text,
    );
  };

  const transcript =
    '[00:00] مرحبا بكم\n[00:03 - 00:05] Tom & Jerry\nsecond line\n[1:02:03] 日本語\n';
  const segments = [
    { start: 0.5, end: 1.25, text: ' Hello' },
    { start: 2, end: 3, text: 'world' },
  ];
  for (const format of ['srt', 'vtt']) {
    await step(`timed transcript to ${format}`, async () => {
      const out = await make('talk.txt', transcript, format);
      check(times(out.path) === '[[0,3],[3,2],[3723,4]]', times(out.path));
      await holds(out, ['مرحبا بكم', 'second line', '日本語']);
    });
    await step(`transcription segments to ${format}`, async () => {
      const out = await make('segments.json', JSON.stringify({ segments }), format);
      check(times(out.path) === '[[0.5,0.75],[2,1]]', times(out.path));
    });
  }
  const srt = [
    ...['1', '00:00:01,000 --> 00:00:02,500', '<i>Hi</i> there', ''],
    ...['2', '00:00:03,000 --> 00:00:04,000', 'مرحبا', ''],
  ].join('\r\n');
  await step('srt to vtt and back keeps times and words', async () => {
    const vtt = await make('film.srt', srt, 'vtt');
    check((await textOf(vtt)).startsWith('WEBVTT\n'), 'no header');
    const [back] = (await audio([{ ...vtt, name: 'film.vtt' }], 'srt')).files;
    check(times(back.path) === '[[1,1.5],[3,1]]', times(back.path));
    await holds(back, ['<i>Hi</i> there', 'مرحبا']);
  });
  await step('srt in UTF-16, as Windows writes it', async () => {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(srt, 'utf16le')]);
    await holds(await make('film.srt', bytes, 'vtt'), ['مرحبا']);
  });
  await step('srt in an old Arabic encoding', async () => {
    const [head, tail] = srt.split('مرحبا');
    const word = Buffer.from([0xe3, 0xd1, 0xcd, 0xc8, 0xc7]);
    const bytes = Buffer.concat([Buffer.from(head), word, Buffer.from(tail)]);
    const reply = await tries([await file('film.srt', bytes)], 'vtt');
    // Honest either way: the right words, or a refusal. Never other letters.
    if (reply.ok) await holds(reply.files[0], ['مرحبا']);
    else check(reply.errorCode === 'SOURCE_CORRUPT', JSON.stringify(reply));
  });
  await step('vtt markup does not reach the plain words', async () => {
    const vtt = [
      ...['WEBVTT', '', 'NOTE made up', '', 'intro', '00:01.000 --> 00:02.000 align:start'],
      ...['<v Bob>Tom &amp; Jerry</v>', '', '00:03.000 --> 00:04.000'],
      ...['<00:03.500><c.red>I &lt;3 you</c>', ''],
    ].join('\n');
    const text = await textOf(await make('talk.vtt', vtt, 'txt'));
    check(text === 'Tom & Jerry\nI <3 you\n', JSON.stringify(text));
  });
  await step('srt words with a bare less-than sign survive', async () => {
    const text = '1\n00:00:01,000 --> 00:00:02,000\nI <3 you & if a < b\n';
    const words = await textOf(await make('love.srt', text, 'txt'));
    check(words === 'I <3 you & if a < b\n', JSON.stringify(words));
    const vtt = await textOf(await make('love.srt', text, 'vtt'));
    check(vtt.includes('I &lt;3 you &amp; if a &lt; b'), vtt);
  });
  await step('a cue without a length does not lose the file', async () => {
    const text =
      '1\n00:00:01,000 --> 00:00:01,000\nflash\n\n2\n00:00:03,000 --> 00:00:04,000\nstays\n';
    const out = await make('film.srt', text, 'vtt');
    await holds(out, ['flash', 'stays']);
    check(JSON.parse(times(out.path)).length === 2, times(out.path));
  });
  await step('the subtitles of a whole film', async () => {
    const clock = (at) => new Date(at * 1000).toISOString().slice(11, 23).replace('.', ',');
    const cue = (at) =>
      `${String(at + 1)}\n${clock(at * 4)} --> ${clock(at * 4 + 3)}\nline ${String(at)}\n`;
    const text = Array.from({ length: 1800 }, (_, at) => cue(at)).join('\n');
    const out = await make('film.srt', text, 'vtt');
    const got = JSON.parse(times(out.path)).length;
    check(got === 1800, `${String(got)} cues`);
  });
  await refuses(
    'more subtitle lines than an admin allows',
    'LIMIT_EXCEEDED',
    async () => {
      const lines = Array.from(
        { length: 101 },
        (_, at) => `[00:${String(at % 60).padStart(2, '0')}] x`,
      );
      const settings = { 'convert.audio.maxCues': 100 };
      return tries([await file('long.txt', lines.join('\n'))], 'srt', [], { settings });
    },
    { limit: 'subtitleCues', max: 100, got: 101 },
  );
  for (const [what, name, content] of [
    ['a text without times', 'notes.txt', 'just some words\nand more\n'],
    ['json that is something else', 'data.json', '{"a":1}'],
    ['an srt that ends before it starts', 'back.srt', '00:00:05,000 --> 00:00:02,000\nhi\n'],
    ['an srt with broken times', 'bad.srt', '1\n99:99:99 --> soon\nhi\n'],
  ]) {
    await refuses(`${what} is no subtitle`, 'NO_SUBTITLE_TRACK', async () =>
      tries([await file(name, content)], 'vtt'),
    );
  }
  await refuses('a binary file called srt', 'SOURCE_CORRUPT', async () =>
    tries([await file('film.srt', Buffer.from([0, 255, 254, 1, 200, 0, 7]))], 'vtt'),
  );
}
