/** Shape bounds of the manifest; the admin limits are lower. */
export const MANIFEST_MAX_ENTRIES = 5000; // invariant(wire): parser bound above every setting maximum
export const MANIFEST_MAX_PATH_CHARS = 1000; // invariant(wire): parser bound above every setting maximum
export const MANIFEST_MAX_TEXT_CHARS = 2000; // invariant(wire): shape of a title or purpose line

export const FRAME_FILE_PREFIX = '<<<CLAW_FILE ';
export const FRAME_END_PREFIX = '<<<CLAW_END ';
export const FRAME_SUFFIX = '>>>';

export const PATH_SEGMENT_MAX_BYTES = 255; // invariant(wire): file system segment limit
export const ZIP_END_RECORD_SIGNATURE = 0x06054b50; // invariant(wire): ZIP format
export const ZIP_END_RECORD_BYTES = 22; // invariant(wire): ZIP format
export const ZIP_MAX_COMMENT_BYTES = 65_535; // invariant(wire): the ZIP comment length field is 16 bits
export const ZIP_SYMLINK_MODE = 0o120000;
export const ZIP_FILE_TYPE_MASK = 0o170000;
export const ZIP_ENTRY_DATE = new Date(Date.UTC(2000, 0, 1));

export const UNSAFE_PATH_CHARS = /[\p{C}\\<>:"|?*]/u;
export const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu;

export const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  'exe',
  'dll',
  'so',
  'dylib',
  'jar',
  'war',
  'apk',
  'aab',
  'ipa',
  'msi',
  'dmg',
  'com',
  'scr',
  'class',
  'pyc',
  'wasm',
  'bin',
  'o',
  'a',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'bmp',
  'pdf',
  'zip',
  '7z',
  'rar',
  'gz',
  'tar',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'mp3',
  'mp4',
  'wav',
  'webm',
]);
/** Any control character but tab and line breaks, or bytes that were not UTF-8. */
export const BINARY_CONTENT = /[^\P{Cc}\t\n\f\r]|\uFFFD/u;

export const LOCKFILES: ReadonlySet<string> = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'composer.lock',
  'poetry.lock',
  'pipfile.lock',
  'cargo.lock',
  'gemfile.lock',
  'go.sum',
]);

export const EMPTY_ALLOWED_NAMES: ReadonlySet<string> = new Set([
  '__init__.py',
  '.gitkeep',
  'py.typed',
]);
export const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set(['ps1', 'bat', 'cmd', 'sh', 'bash']);
/** Every script a plain `npm install` (or pnpm) runs without being asked, in the order it runs. */
export const INSTALL_HOOKS = [
  'pnpm:devPreinstall',
  'preinstall',
  'install',
  'postinstall',
  'prepublish',
  'preprepare',
  'prepare',
  'postprepare',
  'dependencies',
] as const;

/** Files that are Markdown or plain text: a code fence in them can be their own content. */
export const FENCE_KEEPING_NAME =
  /\.(?:md|mdx|markdown|txt|rst)$|^(?:readme|license|notice|changelog)$/iu;
/** The label of a fence that wraps such a whole file rather than a code block in it. */
export const DOCUMENT_FENCE_LABEL = /^(?:md|mdx|markdown|txt|text|plaintext|rst)$/iu;
export const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^`]*)$/u;

/** Every pattern is linear: no repeated group and no two overlapping quantifiers. */
export const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /rest of (?:the |your )?(?:code|file|implementation|styles|component)/iu,
  /(?:existing|previous|remaining) (?:code|content|styles) (?:here|goes here|remains|unchanged|stays)/iu,
  /(?:code|logic|implementation|content) goes here/iu,
  // Not "https://...", the usual example text of a URL field.
  /(?:(?<!:)\/\/|#|\/\*|<!--) ?\.\.\./u,
  /TODO:? (?:implement|add (?:your|the) (?:code|logic))/iu,
  /(?:add|write|put) your (?:code|logic|implementation) here/iu,
];
export const LOREM_PATTERN = /lorem ipsum/iu;

export const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/u,
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\bsk-[A-Za-z0-9_-]{20}/u,
  /\bgh[pousr]_[A-Za-z0-9]{36}/u,
  /\bxox[baprs]-[A-Za-z0-9-]{20}/u,
  /\bAIza[0-9A-Za-z_-]{35}/u,
  /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/u,
];
// eslint-disable-next-line security/detect-unsafe-regex -- anchored, one bounded optional part
export const ENV_EXAMPLE_NAME = /^\.env(?:\.[a-z]+)?\.(?:example|sample|template)$/iu;
export const ENV_FILE_NAME = /^\.env(?:\.|$)/iu;
export const SECRET_ASSIGNMENT_KEY = /(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD)$/u;
/** A compose or CI value written out instead of read from the environment. */
export const YAML_LITERAL_PASSWORD =
  /^[ \t-]{0,40}[A-Z0-9_]{0,60}(?:PASSWORD|SECRET|TOKEN)[ \t]{0,4}[:=][ \t]{0,4}["']?(?![$<{"' \t\r\n])[^\r\n]/mu;

export const NODE_EXTENSIONS: ReadonlySet<string> = new Set([
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'mts',
  'cts',
]);
export const IMPORT_RESOLUTION_SUFFIXES: readonly string[] = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.vue',
  '.svelte',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
  '/index.mjs',
];
/** Aliases and virtual modules that no package.json declares. */
export const UNDECLARABLE_IMPORT_PREFIXES: readonly string[] = [
  '@/',
  '~',
  '#',
  '$',
  'virtual:',
  'bun:',
  'node:',
  'http:',
  'https:',
  'npm:',
  'jsr:',
];
export const HOST_PROVIDED_MODULES: ReadonlySet<string> = new Set(['vscode', 'electron']);
export const WEB_ROOTS: readonly string[] = ['', 'public/', 'static/', 'src/'];
// eslint-disable-next-line security/detect-unsafe-regex -- anchored, one optional literal
export const BUILD_OUTPUT_PREFIX =
  /^(?:\.\/)?(?:dist|build|out|\.next|coverage|node_modules|target|bin)\//u;
/** A word in a script that means the project makes files before it runs. */
export const BUILD_TOOL =
  /\b(?:build|webpack|rollup|rolldown|esbuild|parcel|vite|tsc|tsup|swc|babel|browserify|ncc|tailwindcss|postcss|sass|lessc|stylus|gulp|grunt|cp|copyfiles)\b/u;
/** Names bundlers and minifiers give their output when no command says so. */
export const BUILD_OUTPUT_NAME = /^(?:bundle|output)\b|\.(?:bundle|min)\.(?:js|css)$/u;
export const BUILD_CONFIG_NAME =
  /^(?:webpack|rollup|rolldown|vite|esbuild|tsup|postcss|gulpfile|gruntfile|build|tsconfig|jsconfig)[\w.-]*\.(?:js|mjs|cjs|ts|json)$/iu;
export const QUOTED_FILE_NAME = /["'`]([\w@./[\]-]{1,200}\.(?:js|mjs|cjs|css))["'`]/gu;
export const OUT_DIR_SETTING =
  /\bout(?:Dir|dir|put)["']?\s{0,20}:\s{0,20}["']([\w@./-]{1,200})["']/gu;
export const OUTPUT_FLAG = /^(?:--out(?:file|put|dir|-file|-dir)?|--dist(?:-dir)?|-o|-d|>{1,2})$/iu;
/** Commands whose last word is the file they write. */
export const OUTPUT_LAST_COMMANDS: ReadonlySet<string> = new Set([
  'cp',
  'mv',
  'copyfiles',
  'sass',
  'node-sass',
  'lessc',
  'uglifyjs',
]);
export const SHELL_COMMAND_END = /&&|\|\||[;|\n]/u;
/** Products whose name looks like a file: "Install Node.js 20". */
export const PRODUCT_NAME =
  /^(?:node|next|nuxt|vue|react|express|nest|three|d3|chart|socket|alpine|ember|backbone|p5|discord|electron|deno|bun)\.js$/iu;
export const COMMAND_FILE_EXTENSION = /\.(?:js|mjs|cjs|ts|tsx|py|sh|rb|go|php|ps1|bat)$/u;
export const COMMAND_SEPARATOR = /[ \t"'=;&|()]+/u;
export const EXTENSION_MANIFEST_FILE = /^[\w./-]+\.(?:js|html|css|png|svg|json)$/u;
// eslint-disable-next-line security/detect-unsafe-regex -- anchored, one optional literal
export const EXTERNAL_URL = /^(?:https?:)?\/\//iu;
export const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/iu;
export const RTL_DECLARATION = /dir\s?=\s?["']?rtl/iu;
// invariant(security): a bound on the work a hostile file can make us do, not a business choice. TypeScript's
// pass over JavaScript grows with the square of the number of statements (56,000 imports took 9 s), so an
// operator must not be able to raise it into a denial of service. Above it the extra checks are left out; the
// linear parse check, which a hostile file cannot slow down, always runs.
export const SCRIPT_FULL_CHECK_MAX_STATEMENTS = 5000;
export const FATAL_HTML_ERRORS: ReadonlySet<string> = new Set([
  'eof-in-tag',
  'eof-in-comment',
  'eof-in-element-that-can-contain-only-text',
  'eof-in-script-html-comment-like-text',
]);
