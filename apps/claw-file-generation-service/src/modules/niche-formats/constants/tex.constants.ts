/**
 * The only commands a model may use inside an equation. An allow-list, so `\input`, `\write18`,
 * `\def`, `\catcode` and every other way to reach files or the shell is refused by default.
 */
export const TEX_MATH_COMMANDS: ReadonlySet<string> = new Set(
  (
    'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi ' +
    'pi varpi rho varrho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi ' +
    'Pi Sigma Upsilon Phi Psi Omega frac dfrac tfrac sqrt sum prod int iint iiint oint lim limsup ' +
    'liminf sup inf max min log ln lg exp sin cos tan cot sec csc arcsin arccos arctan sinh cosh ' +
    'tanh det dim ker deg gcd Pr arg infty partial nabla pm mp times div cdot cdots ldots vdots ' +
    'ddots dots ast star circ bullet oplus otimes leq le geq ge neq ne approx equiv sim simeq ' +
    'cong propto ll gg subset supset subseteq supseteq in notin ni cup cap setminus emptyset ' +
    'varnothing forall exists nexists neg lnot land lor wedge vee to rightarrow leftarrow ' +
    'leftrightarrow Rightarrow Leftarrow Leftrightarrow mapsto implies iff uparrow downarrow ' +
    'left right big Big bigg Bigg langle rangle lfloor rfloor lceil rceil lvert rvert lVert ' +
    'rVert vert Vert mid parallel perp angle triangle hat widehat bar overline underline vec ' +
    'dot ddot tilde widetilde overbrace underbrace binom mathbb mathbf mathit mathrm mathcal ' +
    'mathsf mathfrak boldsymbol text operatorname quad qquad prime ell hbar Re Im aleph ' +
    'begin end over choose not limits nolimits displaystyle'
  ).split(' '),
);

export const TEX_MATH_ENVIRONMENTS: ReadonlySet<string> = new Set([
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'cases',
  'aligned',
  'gathered',
  'split',
  'array',
]);

export const TEX_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\\', String.raw`\textbackslash{}`],
  ['{', String.raw`\{`],
  ['}', String.raw`\}`],
  ['$', String.raw`\$`],
  ['&', String.raw`\&`],
  ['#', String.raw`\#`],
  ['%', String.raw`\%`],
  ['_', String.raw`\_`],
  ['^', String.raw`\textasciicircum{}`],
  ['~', String.raw`\textasciitilde{}`],
]);

/** A phrase of one direction inside text of the other, with the signs and spaces between its words. */
export const TEX_LTR_PHRASE =
  // eslint-disable-next-line security/detect-unsafe-regex -- one class run, then one character of it
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}](?:[^\p{Script=Arabic}\p{Script=Hebrew}\n]*[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\d]%?)?/gu;
export const TEX_RTL_PHRASE =
  // eslint-disable-next-line security/detect-unsafe-regex -- one class run, then one character of it
  /[\p{Script=Arabic}\p{Script=Hebrew}](?:[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\n]*[\p{Script=Arabic}\p{Script=Hebrew}\p{M}])?/gu;

/**
 * Fonts for letters the default Latin Modern lacks: ones that come with TeX Live, Windows or macOS and
 * hold Latin letters too. A name ending in `.otf` or `.ttf` is found by TeX when the system does not
 * list the font. `breaks` is the language whose lines may break between any two characters.
 */
export const TEX_SCRIPT_FONTS: readonly {
  letters: RegExp;
  fonts: readonly string[];
  options: string;
  breaks?: string;
}[] = [
  {
    letters: /[\u3040-\u30FF]/u,
    fonts: ['Noto Serif CJK JP', 'Yu Mincho', 'MS Mincho', 'HaranoAjiMincho-Regular.otf'],
    options: '',
    breaks: 'ja',
  },
  {
    letters: /[\u1100-\u11FF\uAC00-\uD7AF]/u,
    fonts: ['Noto Serif CJK KR', 'Batang', 'AppleMyungjo', 'UnBatang.ttf'],
    options: '',
    breaks: 'ko',
  },
  {
    letters: /\p{Script=Han}/u,
    fonts: ['Noto Serif CJK SC', 'SimSun', 'Songti SC', 'FandolSong-Regular.otf'],
    options: '',
    breaks: 'zh',
  },
  {
    letters: /\p{Script=Arabic}/u,
    fonts: ['Amiri', 'Times New Roman', 'Amiri-Regular.ttf', 'FreeSerif.otf'],
    options: '[Script=Arabic]',
  },
  {
    letters: /\p{Script=Hebrew}/u,
    fonts: ['Times New Roman', 'FreeSerif', 'DejaVu Sans', 'FreeSerif.otf'],
    options: '[Script=Hebrew]',
  },
  {
    letters: /\p{Script=Devanagari}/u,
    fonts: ['Nirmala UI', 'FreeSerif', 'FreeSerif.otf'],
    options: '[Script=Devanagari]',
  },
  {
    letters: /\p{Script=Thai}/u,
    fonts: ['Tahoma', 'FreeSerif', 'FreeSerif.otf'],
    options: '[Script=Thai]',
    breaks: 'th',
  },
  {
    letters: /[\p{Script=Cyrillic}\p{Script=Greek}]/u,
    fonts: ['CMU Serif', 'Times New Roman', 'FreeSerif', 'DejaVu Serif', 'cmunrm.otf'],
    options: '',
  },
];
