/**
 * Pictures: real jobs for the image engine. Run with
 *   node scripts/qa/file-studio/run-worker-cases.mjs images
 * What each output must hold is given to `look()`; cases/images.inspect.mjs then opens it with
 * programs the engine does not use (ImageMagick, ExifTool, ZBar, poppler, icoutils).
 */
const RED = [220, 30, 30];
const GREEN = [30, 160, 60];
const BLUE = [40, 70, 210];
const YELLOW = [240, 200, 40];
const WHITE = [255, 255, 255];
const hex = ([r, g, b]) => `rgb(${String(r)},${String(g)},${String(b)})`;

export async function run(kit) {
  const { load, check, step, refuses, file, ffmpeg, madeBy, job, send, expects, bytesOf } = kit;
  const sharp = load('sharp');

  /** Red, green, blue and yellow corners: says at once whether a picture was turned or mirrored. */
  function quadrants(width = 400, height = 200) {
    const part = (colour, left, top) => ({
      input: {
        create: { width: width / 2, height: height / 2, channels: 3, background: hex(colour) },
      },
      left,
      top,
    });
    return sharp({ create: { width, height, channels: 3, background: '#000' } }).composite([
      part(RED, 0, 0),
      part(GREEN, width / 2, 0),
      part(BLUE, 0, height / 2),
      part(YELLOW, width / 2, height / 2),
    ]);
  }
  /** Points well inside the four corners, in reading order. */
  const corners = (width, height, colours) => {
    const at = [
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
      [0.8, 0.8],
    ];
    return at.map(([x, y], index) => [
      Math.floor(width * x),
      Math.floor(height * y),
      colours[index],
    ]);
  };
  const upright = (width = 400, height = 200) => corners(width, height, [RED, GREEN, BLUE, YELLOW]);

  /** One output, its loss notes, and the facts the second look must confirm. */
  async function look(facts, inputs, output, ops = [], extra = {}) {
    const reply = await job('image', inputs, output, ops, extra);
    check(reply.files.length === 1, `${String(reply.files.length)} files`);
    expects(facts);
    return { ...reply.files[0], notes: reply.lossNotes ?? [] };
  }
  const notes = (made, ...wanted) =>
    check(
      JSON.stringify([...made.notes].sort()) === JSON.stringify([...wanted].sort()),
      `loss notes ${JSON.stringify(made.notes)}, wanted ${JSON.stringify(wanted)}`,
    );

  const png = await file('corners.png', await quadrants().png().toBuffer());
  const photo = ffmpeg('photo.jpg', [
    ...['-f', 'lavfi', '-i', 'mandelbrot=size=1600x1200:start_scale=0.4'],
    ...['-frames:v', '1', '-vf', 'noise=alls=18:allf=t', '-q:v', '2'],
  ]);
  const logo = await file(
    'logo.png',
    await sharp({ create: { width: 200, height: 200, channels: 4, background: '#0000' } })
      .composite([
        {
          input: { create: { width: 100, height: 100, channels: 4, background: hex(RED) } },
          left: 50,
          top: 50,
        },
      ])
      .png()
      .toBuffer(),
  );

  // Convert
  for (const format of ['jpg', 'webp', 'gif', 'tiff', 'bmp', 'png']) {
    await step(`convert png to ${format}`, async () => {
      const made = await look({ width: 400, height: 200, pixels: upright() }, [png], format);
      notes(made, ...(['jpg', 'webp', 'gif'].includes(format) ? ['quality'] : []));
    });
  }
  await step('convert jpg to png and webp', async () => {
    const jpg = await file('a.jpg', await quadrants().jpeg({ quality: 95 }).toBuffer());
    for (const format of ['png', 'webp'])
      await look({ width: 400, height: 200, pixels: upright() }, [jpg], format);
  });
  for (const [format, make] of [
    ['webp', (picture) => picture.webp({ quality: 95 })],
    ['tiff', (picture) => picture.tiff({ compression: 'lzw' })],
    ['gif', (picture) => picture.gif()],
  ]) {
    await step(`convert ${format} to jpg`, async () => {
      const source = await file(`a.${format}`, await make(quadrants()).toBuffer());
      await look({ width: 400, height: 200, pixels: upright() }, [source], 'jpg');
    });
  }
  await step('convert bmp to png: 24 bit, 32 bit and 8 bit with a palette', async () => {
    for (const pixels of ['bgr24', 'bgra', 'pal8']) {
      const bmp = ffmpeg('a.bmp', ['-i', png.path, '-pix_fmt', pixels]);
      const tolerance = pixels === 'pal8' ? 60 : 12;
      await look({ width: 400, height: 200, tolerance, pixels: upright() }, [bmp], 'png');
    }
  });
  await step('convert a transparent png to jpg on white, and say so', async () => {
    const pixels = [
      [10, 10, WHITE],
      [100, 100, RED],
    ];
    notes(
      await look({ width: 200, height: 200, pixels }, [logo], 'jpg'),
      'transparency',
      'quality',
    );
  });
  for (const format of ['webp', 'gif', 'tiff', 'png']) {
    await step(`convert a transparent png to ${format} and stay transparent`, () =>
      look({ transparentAt: [10, 10], pixels: [[100, 100, RED]] }, [logo], format),
    );
  }
  await step('convert a 16 bit, a grey, an interlaced and a palette png', async () => {
    const kinds = [
      [quadrants().toColourspace('rgb16').png(), upright()],
      [quadrants().png({ progressive: true }), upright()],
      [quadrants().png({ palette: true }), upright()],
      [quadrants().greyscale().png(), []],
    ];
    for (const [picture, pixels] of kinds) {
      const source = await file('kind.png', await picture.toBuffer());
      await look({ width: 400, height: 200, pixels }, [source], 'jpg');
    }
  });
  await step('convert a cmyk jpg without inverted colours', async () => {
    const cmyk = await file('print.jpg', await quadrants().toColourspace('cmyk').jpeg().toBuffer());
    // Ink cannot show this blue, so the source itself is off.
    const facts = { width: 400, height: 200, tolerance: 85, pixels: upright() };
    await look(facts, [cmyk], 'png');
    await look({ ...facts, pages: [[300, 150]] }, [cmyk], 'pdf');
  });
  await step('convert a photo that has the wrong ending', async () => {
    const jpegCalledPng = await file('photo.png', await quadrants().jpeg().toBuffer());
    await look({ width: 400, height: 200, pixels: upright() }, [jpegCalledPng], 'webp');
    const webpCalledJpg = await file('photo.jpg', await quadrants().webp().toBuffer());
    await look({ width: 400, height: 200, pixels: upright() }, [webpCalledJpg], 'png');
  });

  // Resize, crop, rotate
  for (const [name, op, width, height] of [
    ['to a width', { width: 200 }, 200, 100],
    ['to a height', { height: 50 }, 100, 50],
    ['into a box', { width: 100, height: 100 }, 100, 50],
    ['to fill a box', { width: 100, height: 100, fit: 'cover' }, 100, 100],
    ['stretched', { width: 100, height: 300, fit: 'stretch' }, 100, 300],
    ['three times larger', { width: 1200 }, 1200, 600],
    ['to one pixel', { width: 1 }, 1, 1],
  ]) {
    await step(`resize ${name}`, async () => {
      const pixels = width > 50 ? upright(width, height) : [];
      await look({ width, height, pixels }, [png], 'png', [{ type: 'resize', ...op }]);
    });
  }
  await step('crop the bottom right corner', () =>
    look({ width: 200, height: 100, pixels: [[5, 5, YELLOW]] }, [png], 'jpg', [
      { type: 'crop', x: 200, y: 100, width: 200, height: 100 },
    ]),
  );
  for (const [degrees, width, height, colours] of [
    [90, 200, 400, [BLUE, RED, YELLOW, GREEN]],
    [180, 400, 200, [YELLOW, BLUE, GREEN, RED]],
    [270, 200, 400, [GREEN, YELLOW, RED, BLUE]],
  ]) {
    await step(`rotate ${String(degrees)} degrees`, async () => {
      const facts = { width, height, pixels: corners(width, height, colours) };
      await look(facts, [png], 'png', [{ type: 'rotate', degrees }]);
    });
  }
  await step('crop, turn and shrink in the order asked', () =>
    look(
      {
        width: 50,
        height: 100,
        pixels: [
          [25, 20, BLUE],
          [25, 80, YELLOW],
        ],
      },
      [png],
      'webp',
      [
        { type: 'crop', x: 0, y: 100, width: 400, height: 100 },
        { type: 'rotate', degrees: 90 },
        { type: 'resize', height: 100, width: 50, fit: 'stretch' },
      ],
    ),
  );
  await step('several edits on a phone photo that lies on its side', async () => {
    // What the camera stores for a portrait photo: turned pixels and "turn me by 90 degrees".
    const stored = await quadrants()
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 95 })
      .toBuffer();
    const phone = await file('IMG_1.jpg', stored);
    const colours = [BLUE, RED, YELLOW, GREEN];
    await look({ width: 200, height: 400, pixels: corners(200, 400, colours) }, [phone], 'png');
    await look({ width: 100, height: 200, pixels: corners(100, 200, colours) }, [phone], 'jpg', [
      { type: 'metadata', keep: true },
      { type: 'resize', width: 100 },
    ]);
    await look(
      {
        width: 200,
        height: 200,
        pixels: [
          [20, 100, BLUE],
          [180, 100, RED],
        ],
      },
      [phone],
      'jpg',
      [{ type: 'crop', x: 0, y: 0, width: 200, height: 200 }],
    );
  });

  await step('watermark on a photo, a light, a dark and a see-through picture', async () => {
    const mark = [{ type: 'watermark', text: 'مسودة Draft नमूना' }];
    const flat = (background) =>
      sharp({ create: { width: 600, height: 400, channels: 3, background } })
        .png()
        .toBuffer();
    const made = await look({ width: 1600, height: 1200 }, [photo], 'jpg', mark);
    notes(made, 'quality');
    for (const [name, colour] of [
      ['white.png', WHITE],
      ['black.png', [0, 0, 0]],
    ]) {
      const facts = { width: 600, height: 400, pixels: [[3, 3, colour]], marked: colour };
      await look(facts, [await file(name, await flat(hex(colour)))], 'png', mark);
    }
    await look({ transparentAt: [2, 2], pixels: [[60, 140, RED]] }, [logo], 'png', mark);
  });
  await step('watermark after a resize, on a phone photo and in a pdf', async () => {
    const ops = [
      { type: 'resize', width: 800 },
      { type: 'watermark', text: 'Sample' },
    ];
    await look({ width: 800, height: 600 }, [photo], 'webp', ops);
    await look({ pages: [[600, 450]] }, [photo], 'pdf', ops);
  });
  await refuses(
    'a watermark with too many words',
    'LIMIT_EXCEEDED',
    () => send('image', [png], 'png', [{ type: 'watermark', text: 'word '.repeat(40) }]),
    { limit: 'characters' },
  );

  // Compress
  const size = async (source) => (await bytesOf(source)).length;
  await step('make a photo smaller with no number', async () => {
    const made = await look({ width: 1600, height: 1200 }, [photo], 'jpg', [{ type: 'compress' }]);
    check((await size(made)) < (await size(photo)) * 0.8, `${String(await size(made))} bytes`);
  });
  for (const [format, target] of [
    ['jpg', 200_000],
    ['webp', 100_000],
    ['png', 900_000],
  ]) {
    await step(`compress a photo to ${String(target)} bytes of ${format}`, async () => {
      const facts = { width: 1600, height: 1200, atMost: target };
      const made = await look(facts, [photo], format, [{ type: 'compress', targetBytes: target }]);
      const got = await size(made);
      check(
        got <= target && got > target * 0.5,
        `${String(got)} bytes, far from ${String(target)}`,
      );
    });
  }
  await refuses(
    'a target nobody can reach names the smallest size',
    'TARGET_SIZE_UNREACHABLE',
    () => send('image', [photo], 'jpg', [{ type: 'compress', targetBytes: 2000 }]),
    { limit: 2000 },
  );
  await step('shrink the sides and then hit a size', () =>
    look({ width: 400, height: 300, atMost: 20_000 }, [photo], 'jpg', [
      { type: 'resize', width: 400 },
      { type: 'compress', targetBytes: 20_000 },
    ]),
  );
  await step('low, medium and high quality differ', async () => {
    const sizes = [];
    for (const quality of ['low', 'medium', 'high']) {
      const made = await look({}, [photo], 'webp', [{ type: 'compress', quality }]);
      sizes.push(await size(made));
    }
    check(sizes[0] < sizes[1] && sizes[1] < sizes[2], JSON.stringify(sizes));
  });

  // Metadata
  const located = await file(
    'beach.jpg',
    await quadrants()
      .withExif({
        IFD0: { Make: 'SecretPhone', Model: 'X100', Artist: 'Mona' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '30/1 2/1 3/1',
          GPSLongitudeRef: 'E',
          GPSLongitude: '31/1 14/1 0/1',
        },
      })
      .withIccProfile('p3')
      .jpeg({ quality: 95 })
      .toBuffer(),
  );
  for (const format of ['jpg', 'png', 'webp', 'tiff', 'pdf']) {
    await step(`take place and phone out of a photo by default: ${format}`, async () => {
      const made = await look(
        { without: ['GPS', 'SecretPhone', 'X100', 'Mona'] },
        [located],
        format,
      );
      check(made.notes.includes('metadata'), JSON.stringify(made.notes));
    });
  }
  for (const format of ['jpg', 'png', 'webp']) {
    await step(`keep place and phone when asked: ${format}`, async () => {
      const facts = {
        width: 400,
        height: 200,
        tags: { GPSLatitude: '30.03', Make: 'SecretPhone' },
      };
      const made = await look(facts, [located], format, [{ type: 'metadata', keep: true }]);
      check(!made.notes.includes('metadata'), JSON.stringify(made.notes));
    });
  }
  await step('say so when a tiff cannot keep them', async () => {
    const made = await look({}, [located], 'tiff', [{ type: 'metadata', keep: true }]);
    check(made.notes.includes('metadata'), JSON.stringify(made.notes));
  });
  await step('keep the colour profile when the rest goes', () =>
    look({ tags: { ProfileDescription: 'P3' } }, [located], 'webp'),
  );

  // Animation
  const frameOf = (colour) =>
    sharp({ create: { width: 120, height: 80, channels: 3, background: hex(colour) } })
      .composite([
        {
          input: { create: { width: 60, height: 80, channels: 3, background: '#000' } },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
  const moving = async (write) =>
    write(
      sharp(await Promise.all([RED, GREEN, BLUE].map(frameOf)), { join: { animated: true } }),
    ).toBuffer();
  const timing = { delay: [100, 200, 300], loop: 3 };
  const gif = await file('dance.gif', await moving((picture) => picture.gif(timing)));
  const webp = await file(
    'dance.webp',
    await moving((picture) => picture.webp({ ...timing, lossless: true })),
  );
  const still = { width: 120, height: 80, pixels: [[90, 40, RED]] };
  const motion = {
    ...still,
    frames: 3,
    delays: timing.delay,
    frameColours: [90, 40, [RED, GREEN, BLUE]],
  };
  for (const [from, to] of [
    [gif, 'webp'],
    [webp, 'gif'],
    [gif, 'gif'],
    [webp, 'webp'],
  ]) {
    await step(`animated ${from.format} to ${to} keeps every frame and its time`, async () => {
      const made = await look(motion, [from], to);
      check(!made.notes.includes('animation'), JSON.stringify(made.notes));
    });
  }
  await step('animated gif resized, cropped and made smaller', async () => {
    await look({ width: 60, height: 40, frames: 3, delays: timing.delay }, [gif], 'gif', [
      { type: 'resize', width: 60 },
    ]);
    await look({ width: 60, height: 40, frames: 3, pixels: [[30, 20, RED]] }, [gif], 'webp', [
      { type: 'crop', x: 60, y: 0, width: 60, height: 40 },
    ]);
    const busy = ffmpeg('busy.gif', [
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x240:rate=10:duration=2',
    ]);
    const made = await look({ width: 320, height: 240, frames: 20 }, [busy], 'gif', [
      { type: 'compress' },
    ]);
    check((await size(made)) < (await size(busy)), `${String(await size(made))} bytes`);
  });
  await step('watermark on every frame', () =>
    look({ width: 120, height: 80, frames: 3, delays: timing.delay }, [gif], 'gif', [
      { type: 'watermark', text: 'Copy' },
    ]),
  );
  for (const degrees of [90, 180]) {
    await step(`animated gif turned ${String(degrees)} degrees`, () =>
      look(
        degrees === 90
          ? {
              width: 80,
              height: 120,
              frames: 3,
              delays: timing.delay,
              frameColours: [40, 90, [RED, GREEN, BLUE]],
            }
          : {
              width: 120,
              height: 80,
              frames: 3,
              delays: timing.delay,
              frameColours: [30, 40, [RED, GREEN, BLUE]],
            },
        [gif],
        'gif',
        [{ type: 'rotate', degrees }],
      ),
    );
  }
  for (const format of ['png', 'jpg', 'pdf']) {
    await step(`animated gif to ${format} is the first frame, and says so`, async () => {
      const made = await look(format === 'pdf' ? { pages: [[90, 60]] } : still, [gif], format);
      check(made.notes.includes('animation'), JSON.stringify(made.notes));
    });
  }

  // SVG
  const svg = (body, head = 'width="300" height="150"', before = '') =>
    file('drawing.svg', `${before}<svg xmlns="http://www.w3.org/2000/svg" ${head}>${body}</svg>`);
  const drawing =
    '<rect width="150" height="150" fill="rgb(220,30,30)"/><circle cx="225" cy="75" r="50" fill="rgb(40,70,210)"/>';
  const drawn = [
    [20, 20, RED],
    [225, 75, BLUE],
  ];
  await step('svg to png keeps transparency, to jpg gets white', async () => {
    const source = await svg(drawing);
    await look(
      { width: 300, height: 150, pixels: drawn, transparentAt: [295, 5] },
      [source],
      'png',
    );
    await look({ pixels: [...drawn, [295, 5, WHITE]] }, [source], 'jpg');
    await look({ pages: [[225, 112.5]], pixels: drawn }, [source], 'pdf');
  });
  await step('svg to a large png is drawn sharp, not enlarged', () =>
    svg(drawing).then((source) =>
      look({ width: 3000, height: 1500, sharpEdgeAt: [1500, 200] }, [source], 'png', [
        { type: 'resize', width: 3000 },
      ]),
    ),
  );
  await step('svg from Illustrator, Inkscape and a browser', async () => {
    const illustrator =
      '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator 24.0 -->\n' +
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n';
    const style = '<style type="text/css">\n\t/* logo */\n\t.st0{fill:rgb(220,30,30);}\n</style>';
    const old = await svg(
      `${style}<rect class="st0" width="300" height="150"/>`,
      undefined,
      illustrator,
    );
    await look({ width: 300, height: 150, pixels: [[20, 20, RED]] }, [old], 'png');
    const boxOnly = await svg(drawing, 'viewBox="0 0 300 150"');
    await look({ width: 300, height: 150, pixels: drawn }, [boxOnly], 'png');
    const percent = await svg(drawing, 'width="100%" height="100%" viewBox="0 0 300 150"');
    await look({ width: 300, height: 150, pixels: drawn }, [percent], 'png');
    const millimetres = await svg(
      drawing,
      'width="79.375mm" height="39.6875mm" viewBox="0 0 300 150"',
    );
    await look({ width: 300, height: 150, pixels: drawn }, [millimetres], 'png');
  });
  await step('svg with Arabic, Hindi and Chinese words', async () => {
    const words = ['مرحبا بالعالم', 'नमस्ते दुनिया', '你好世界'];
    const lines = words.map(
      (word, index) =>
        `<text x="150" y="${String(40 + index * 40)}" font-size="28" text-anchor="middle">${word}</text>`,
    );
    await look({ width: 900, height: 450, ink: 200 }, [await svg(lines.join(''))], 'png', [
      { type: 'resize', width: 900 },
    ]);
  });
  await step('svg with two scripts on one line draws letters, not boxes', async () => {
    const pairs = [
      ['नमक क्षेत्र', 'बतख त्रिशूल'],
      ['الله', 'اللغ'],
      ['বাংলা', 'মাংসা'],
    ];
    for (const words of pairs) {
      const drawn = [];
      for (const word of words) {
        const line = `<text x="10" y="60" font-size="30">${word} Hello 2026</text>`;
        drawn.push(await bytesOf(await look({ ink: 60 }, [await svg(line)], 'png')));
      }
      // Boxes look the same for every word.
      check(!drawn[0].equals(drawn[1]), `${words.join(' and ')} came out the same`);
    }
  });
  await step('svg to a clean svg', async () => {
    const source = await svg(
      `<g inkscape:label="/home/mona/secret">${drawing}</g>`,
      'width="300" height="150" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"',
    );
    const made = await look({ without: ['mona'] }, [source], 'svg');
    notes(made, 'metadata');
  });
  for (const [name, body, code] of [
    ['a local file', '<image href="file:///etc/passwd" width="9" height="9"/>', 'REFUSED_UNSAFE'],
    [
      'a web address',
      '<image href="http://169.254.169.254/" width="9" height="9"/>',
      'REFUSED_UNSAFE',
    ],
    ['a script', '<script>alert(1)</script>', 'REFUSED_UNSAFE'],
    ['nothing drawn', '', 'VERIFY_FAILED'],
  ]) {
    await refuses(`svg with ${name} is refused`, code, async () =>
      send('image', [await svg(body)], 'png'),
    );
  }
  await refuses('svg with entities is refused', 'REFUSED_UNSAFE', async () =>
    send(
      'image',
      [await svg('&a;', undefined, '<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///etc/passwd">]>')],
      'png',
    ),
  );

  // HEIC
  const heicOf = (source, ...options) =>
    madeBy('heif-enc', 'IMG_2.heic', (target) => [...options, '-o', target, source.path]);
  await step('heic to jpg, png and pdf', async () => {
    const heic = heicOf(png, '-q', '90');
    const facts = { width: 400, height: 200, tolerance: 30, pixels: upright() };
    for (const format of ['jpg', 'png']) await look(facts, [heic], format);
    await look({ pages: [[300, 150]] }, [heic], 'pdf');
  });
  await step('heic: place and phone out by default, kept on request', async () => {
    const heic = heicOf(located);
    await look({ without: ['GPS', 'SecretPhone'] }, [heic], 'jpg');
    await look({ tags: { GPSLatitude: '30.03', Make: 'SecretPhone' } }, [heic], 'jpg', [
      { type: 'metadata', keep: true },
    ]);
  });
  await step('heic with a transparent background', () =>
    look(
      { transparentAt: [10, 10], tolerance: 30, pixels: [[100, 100, RED]] },
      [heicOf(logo)],
      'png',
    ),
  );
  await refuses('a cut-off heic is refused', 'SOURCE_CORRUPT', async () => {
    const whole = await bytesOf(heicOf(photo));
    return send('image', [await file('cut.heic', whole.subarray(0, whole.length / 2))], 'jpg');
  });

  // PDF
  await step('three pictures to one pdf, in the asked order', () =>
    look(
      {
        pages: [
          [1200, 900],
          [300, 150],
          [150, 150],
        ],
      },
      [png, logo, photo],
      'pdf',
      [{ type: 'merge', order: [3, 1, 2] }],
    ),
  );
  await step('a transparent logo in a pdf', () =>
    look(
      {
        pages: [[150, 150]],
        pixels: [
          [100, 100, RED],
          [10, 10, WHITE],
        ],
      },
      [logo],
      'pdf',
    ),
  );
  await step('a phone photo stands upright in a pdf', async () => {
    const stored = await quadrants()
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 95 })
      .toBuffer();
    const facts = { pages: [[150, 300]], pixels: corners(200, 400, [BLUE, RED, YELLOW, GREEN]) };
    await look(facts, [await file('IMG_3.jpg', stored)], 'pdf');
  });
  await step('photos to a pdf of a wanted size', async () => {
    const facts = { pages: [[1200, 900]], atMost: 200_000 };
    await look(facts, [photo], 'pdf', [{ type: 'compress', targetBytes: 200_000 }]);
  });
  await step('a scan of three pages to a pdf', async () => {
    const pages = await Promise.all([RED, GREEN, BLUE].map(frameOf));
    const scan = await sharp(pages, { join: { animated: true } })
      .tiff({ compression: 'lzw' })
      .toBuffer();
    await look(
      {
        pages: [
          [90, 60],
          [90, 60],
          [90, 60],
        ],
      },
      [await file('scan.tiff', scan)],
      'pdf',
    );
  });

  // Icons and QR
  await step('ico and a favicon set', async () => {
    await look({ icons: [16, 32, 48] }, [logo], 'ico');
    await look({ entries: ['favicon.ico', 'icon-512.png', 'site.webmanifest'] }, [logo], 'zip');
  });
  for (const payload of [
    'https://claw-ai.co/files?id=7&lang=ar',
    'WIFI:T:WPA;S:home;P:example-pass;;',
    'مرحبا بكم في المتجر',
    `BEGIN:VCARD\nVERSION:3.0\nFN:Mona\nTEL:+201000000000\nNOTE:${'long '.repeat(60)}\nEND:VCARD`,
  ]) {
    await step(
      `qr code a scanner reads: ${payload.slice(0, 20).replaceAll('\n', ' ')}`,
      async () => {
        const text = await file('payload.txt', payload);
        for (const format of ['png', 'jpg']) await look({ qr: payload }, [text], format);
        await look({ qr: payload }, [text], 'png', [{ type: 'resize', width: 400 }]);
      },
    );
  }

  // Limits and broken files
  const limits = (key, value) => ({ settings: { [key]: value } });
  await refuses(
    'a picture over the pixel limit',
    'LIMIT_EXCEEDED',
    async () => {
      const bomb = sharp({
        create: { width: 12_000, height: 12_000, channels: 3, background: '#fff' },
        limitInputPixels: false,
      });
      return send('image', [await file('bomb.png', await bomb.png().toBuffer())], 'jpg');
    },
    { limit: 'pixels', got: 144_000_000 },
  );
  await refuses(
    'too many frames',
    'LIMIT_EXCEEDED',
    () => send('image', [gif], 'webp', [], limits('convert.image.maxFrames', 2)),
    { limit: 'frames', got: 3 },
  );
  await refuses(
    'too much enlargement',
    'LIMIT_EXCEEDED',
    () => send('image', [png], 'png', [{ type: 'resize', width: 8000 }]),
    { limit: 'upscaleFactor', got: 20 },
  );
  await refuses(
    'a crop outside the picture',
    'LIMIT_EXCEEDED',
    () => send('image', [png], 'png', [{ type: 'crop', x: 300, y: 0, width: 200, height: 50 }]),
    { limit: 'cropRight', got: 500 },
  );
  await refuses('an output over the size limit', 'LIMIT_EXCEEDED', () =>
    send('image', [photo], 'bmp', [], limits('convert.maxOutputBytes', 1_048_576)),
  );
  await refuses('image jobs switched off', 'ENGINE_UNAVAILABLE', () =>
    send('image', [png], 'jpg', [], limits('convert.image.enabled', false)),
  );
  await refuses('images to pdf switched off', 'ENGINE_UNAVAILABLE', () =>
    send('image', [png], 'pdf', [], limits('convert.image.pdfEnabled', false)),
  );
  for (const [name, make] of [
    ['cut-off jpg', async () => file('cut.jpg', (await bytesOf(photo)).subarray(0, 60_000))],
    ['text called png', () => file('fake.png', 'this is not a picture')],
    ['pdf called jpg', () => file('fake.jpg', '%PDF-1.7\n%junk')],
    ['svg called png', () => file('fake.png', '<svg xmlns="http://www.w3.org/2000/svg"/>')],
    [
      'png with noise in the middle',
      async () => {
        const broken = Buffer.from(
          await quadrants(800, 800).png({ compressionLevel: 0 }).toBuffer(),
        );
        broken.fill(0x5a, broken.length / 2, broken.length / 2 + 400);
        return file('noise.png', broken);
      },
    ],
  ]) {
    await refuses(`${name} is refused`, 'SOURCE_CORRUPT', async () =>
      send('image', [await make()], 'webp'),
    );
  }
  await step('one broken picture of three is named, the others are delivered', async () => {
    const reply = await job('image', [png, await file('bad.png', 'nope'), logo], 'webp');
    check(reply.files.length === 2, `${String(reply.files.length)} files`);
    check(
      reply.missed?.[0]?.inputIndex === 1 && reply.missed.length === 1,
      JSON.stringify(reply.missed),
    );
  });
  await refuses('an unknown wish is refused', 'UNSUPPORTED_FORMAT', () =>
    send('image', [png], 'heic'),
  );

  // Size and load: the largest picture allowed, several edits, two jobs at once.
  await step('two 39 megapixel photos at once', async () => {
    const large = ffmpeg('large.jpg', [
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=7200x5400',
      '-frames:v',
      '1',
      '-vf',
      'noise=alls=12:allf=t',
      '-q:v',
      '3',
    ]);
    const ops = [
      { type: 'crop', x: 0, y: 0, width: 7000, height: 5000 },
      { type: 'rotate', degrees: 90 },
      { type: 'resize', width: 3000 },
    ];
    await Promise.all([
      job('image', [large], 'webp', ops),
      job('image', [large], 'png', [{ type: 'compress', targetBytes: 9_000_000 }]),
    ]);
    // The small one is done long before.
    expects({ large: '7200x5400', atMost: 9_000_000 });
  });
}
