/** Made-up tables with Arabic, Persian and Western digits as photos, the same ones on every run. */
const ARABIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';
const LABELS = ['ورق', 'حبر أسود', 'دباسة', 'أقلام', 'دفتر كبير', 'مجلد', 'ممحاة', 'مسطرة', 'مقص'];
const PERSIAN_LABELS = ['کاغذ', 'مداد', 'پوشه', 'دفتر', 'چسب', 'گیره', 'خودکار', 'جوهر', 'میز'];
const HEADS = { count: 'الكمية', price: 'السعر', amount: 'المبلغ' };
const LAST = { date: 'التاريخ', phone: 'الهاتف', percent: 'النسبة' };

/** One seed, one sequence: mulberry32. */
export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const written = (western, digits) =>
  digits === 'western'
    ? western
    : western
        .replaceAll(',', '٬')
        .replaceAll('.', '٫')
        .replaceAll('%', '٪')
        .replaceAll(/\d/gu, (digit) => (digits === 'persian' ? PERSIAN : ARABIC)[Number(digit)]);

function valueOf(kind, random) {
  const upTo = (most) => Math.floor(random() * most);
  const digits = (length) => Array.from({ length }, () => upTo(10)).join('');
  const whole = (length) => `${String(1 + upTo(9))}${digits(length - 1)}`;
  const grouped = (length) => whole(length).replaceAll(/\B(?=(\d{3})+$)/gu, ',');
  switch (kind) {
    case 'count': {
      return whole(1 + upTo(4));
    }
    case 'price': {
      return `${whole(1 + upTo(3))}.${digits(2)}`;
    }
    case 'amount': {
      return `${grouped(4 + upTo(4))}${random() < 0.3 ? `.${digits(2)}` : ''}`;
    }
    case 'date': {
      const two = (value) => String(value).padStart(2, '0');
      return `${String(2015 + upTo(15))}/${two(1 + upTo(12))}/${two(1 + upTo(28))}`;
    }
    case 'phone': {
      return `01${digits(9)}`;
    }
    default: {
      return `${whole(1 + upTo(2))}%`;
    }
  }
}

/** The table as it is written, and the same with Western digits. */
export function tableOf({ seed, digits, rows = 8, mixed = false }) {
  const random = randomFrom(seed);
  const last = Object.keys(LAST)[seed % 3];
  const kinds = ['count', 'price', 'amount', last];
  const labels = digits === 'persian' ? PERSIAN_LABELS : LABELS;
  const cells = [['الصنف', HEADS.count, HEADS.price, HEADS.amount, LAST[last]]];
  const truth = [cells[0].map(() => null)];
  for (let row = 0; row < rows; row += 1) {
    const values = kinds.map((kind) => valueOf(kind, random));
    const own = values.map((value) => written(value, mixed && random() < 0.3 ? 'western' : digits));
    cells.push([labels[Math.floor(random() * labels.length)], ...own]);
    truth.push([null, ...values]);
  }
  return { cells, truth };
}

const SENTENCES = {
  arabic: [
    ['بلغ عدد العملاء في الفرع الأول', 'عميلا خلال هذا العام'],
    ['وصل إجمالي المبيعات إلى', 'جنيه قبل خصم الضريبة'],
    ['تم توقيع العقد بتاريخ', 'بحضور الطرفين في القاهرة'],
    ['للاستفسار يرجى الاتصال على الرقم', 'طوال أيام الأسبوع'],
    ['زادت النسبة هذا الشهر إلى', 'مقارنة بالشهر الماضي'],
  ],
  persian: [
    ['تعداد مشتریان شعبه مرکزی به', 'نفر در این سال رسید'],
    ['جمع کل فروش به مبلغ', 'ریال پیش از مالیات رسید'],
    ['قرارداد در تاریخ', 'با حضور دو طرف امضا شد'],
    ['برای پرسش با شماره', 'در روزهای کاری تماس بگیرید'],
    ['درصد رشد این ماه به', 'در برابر ماه پیش رسید'],
  ],
};
const TEXT_KINDS = ['count', 'amount', 'date', 'phone', 'percent'];

/** Lines of running text with one number each, and those numbers with Western digits. */
export function textOf({ seed, digits, lines = 10 }) {
  const random = randomFrom(seed);
  const truth = Array.from({ length: lines }, (_, line) =>
    valueOf(TEXT_KINDS[line % TEXT_KINDS.length], random),
  );
  const text = truth.map((value, line) => {
    const [before, after] = SENTENCES[digits][line % TEXT_KINDS.length];
    return `${before} ${written(value, digits)} ${after}`;
  });
  return { text, truth };
}

const escapeXml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

/** A ruled right-to-left table drawn with one font. */
export function drawTable({ cells, font, size, bold = false }) {
  const widths = cells[0].map((_, column) =>
    Math.round(size * Math.max(5, ...cells.map((row) => (row[column] ?? '').length * 0.72 + 1.6))),
  );
  const high = Math.round(size * 2.3);
  const margin = size;
  const width = widths.reduce((sum, one) => sum + one, 0) + margin * 2;
  const height = cells.length * high + margin * 2;
  const line = `stroke="#222" stroke-width="${String(Math.max(1, Math.round(size / 14)))}"`;
  const parts = [];
  for (let row = 0; row <= cells.length; row += 1) {
    const y = margin + row * high;
    parts.push(`<path d="M${margin} ${y}H${width - margin}" ${line}/>`);
  }
  let right = width - margin;
  for (const [column, wide] of [...widths, 0].entries()) {
    parts.push(`<path d="M${right} ${margin}V${height - margin}" ${line}/>`);
    for (const [row, own] of cells.entries()) {
      const text = own[column];
      if (text === undefined) continue;
      const y = margin + (row + 0.66) * high;
      const weight = bold ? ' font-weight="bold"' : '';
      parts.push(
        `<text x="${right - size / 2}" y="${y}" font-size="${size}" font-family="${font}" direction="rtl"${weight}>${escapeXml(text)}</text>`,
      );
    }
    right -= wide;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${parts.join('')}</svg>`;
}

/** A page of right-to-left lines in one font. */
export function drawText({ text, font, size }) {
  const width = Math.round(size * 34);
  const height = Math.round(size * 2.4 * (text.length + 1));
  const lines = text.map(
    (line, index) =>
      `<text x="${width - size * 1.5}" y="${size * 2.4 * (index + 1)}" font-size="${size}" font-family="${font}" direction="rtl">${escapeXml(line)}</text>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${lines.join('')}</svg>`;
}

const CONDITIONS = {
  clean: {},
  tilted: { turn: 3 },
  shadowed: { shade: 0.45 },
  blurred: { blur: 1.1 },
  phone: { turn: -2, shade: 0.35, blur: 0.8, quality: 60 },
};
export const conditions = Object.keys(CONDITIONS);

/** The drawing as a camera or a scanner would give it. */
export async function photoOf(sharp, svg, condition) {
  const { turn, shade, blur, quality } = CONDITIONS[condition];
  let picture = await sharp(Buffer.from(svg)).png().toBuffer();
  if (shade !== undefined) {
    const { width, height } = await sharp(picture).metadata();
    const shadow = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="1" y2="0.6"><stop stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${shade}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    picture = await sharp(picture)
      .composite([{ input: Buffer.from(shadow) }])
      .png()
      .toBuffer();
  }
  if (turn !== undefined)
    picture = await sharp(picture).rotate(turn, { background: '#6b5a48' }).png().toBuffer();
  if (blur !== undefined) picture = await sharp(picture).blur(blur).png().toBuffer();
  return quality === undefined ? picture : sharp(picture).jpeg({ quality }).toBuffer();
}
