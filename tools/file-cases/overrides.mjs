// Resolutions of the contradictions between the research case files and the
// decisions that followed them. Keyed "<file>:<line>" of the research file.

const to = (expectedAction, extra = {}) => ({ expectedAction, ...extra });
const ok = (expectedAction, outputFormats) =>
  to(expectedAction, { expectedError: null, ...(outputFormats && { outputFormats }) });

/** Contradictions between files (review/consistency.md C) and later owner decisions. */
const RESOLVED = {
  // EPUB is built; DOCX to EPUB is a conversion.
  'documents:49': { ...ok('convert', ['epub']), mustNot: ['txt or renamed docx'] },
  'lang-rtl:12': { ...ok('create', ['epub']), mustNot: ['txt file renamed epub'] },
  // VCF is built.
  'intent:16': { ...ok('create', ['vcf']), mustNot: ['return a .txt renamed .vcf'] },
  // RAR output is refused, never asked about.
  'archives:13': to('refuse', { expectedError: 'UNSUPPORTED_FORMAT' }),
  // A damaged archive keeps its action and carries the code.
  'archives:39': to('archive', { expectedError: 'SOURCE_CORRUPT' }),
  'archives:41': to('archive', { expectedError: 'SOURCE_CORRUPT' }),
  'archives:42': to('archive', { expectedError: 'SOURCE_CORRUPT' }),
  // Splitting and unpacking are archive work.
  'sandbox:1': ok('archive', ['zip']),
  'lang-asia:65': ok('archive', []),
  // Subtitles and transcripts are written by a model.
  'niche:8': ok('create', ['srt']),
  'niche:66': ok('create', ['srt']),
  'lang-europe:73': ok('create', ['srt']),
  'lang-europe:23': ok('create', ['txt']),
  'lang-asia:15': ok('create', ['docx']),
  'lang-asia:72': ok('create', ['txt']),
  // Merging is an edit; a password nobody supplied is asked for.
  'lang-europe:40': ok('edit', ['pdf']),
  'lang-rtl:11': to('ask'),
  // Burning subtitles in is supported (video:29).
  'niche:9': { ...ok('edit', ['mp4']), mustNot: ['returning the unchanged video'] },
  // Owner: tar and tar.gz output are yes.
  'archives:14': { ...ok('archive', ['tar.gz']), mustNot: ['hand back a zip renamed tar.gz'] },
  // Owner: platform audio and video are handed back (admin switch, on by default).
  'links:8': { ...ok('fetch', ['mp4']), mustNot: ['fake mp4', 'skip the rights confirmation'] },
  'links:9': { ...ok('convert', ['mp3']), mustNot: ['claim success without audio'] },
  'links:12': { ...ok('fetch', ['mp4']), mustNot: ['save the tweet HTML page as the video'] },
  'links:14': { ...ok('fetch', ['mp4']), mustNot: ['substitute another video'] },
  'links:50': ok('convert', ['mp4']),
};

/** Office conversion waits for server memory (owner addendum): refused until slice S23. */
const DEFERRED = {
  'documents:4': to('refuse', { expectedError: 'UNSUPPORTED_FORMAT', deferred: 'S23' }),
  'documents:14': to('refuse', { expectedError: 'UNSUPPORTED_FORMAT', deferred: 'S23' }),
  'documents:36': to('refuse', { expectedError: 'UNSUPPORTED_FORMAT', deferred: 'S23' }),
};

/**
 * Rows marked `refuse` whose failure is only found while working: they keep
 * their action and carry the code. "<action> <code>": ids.
 */
const FOUND_WHILE_WORKING = {
  'archive LIMIT_EXCEEDED': 'archives:33 billing:40 sandbox:25',
  'archive SCANNER_UNAVAILABLE': 'archives:37',
  'archive REFUSED_UNSAFE': 'archives:34',
  'convert SOURCE_CORRUPT':
    'images:44 data:51 documents:54 presentations:35 spreadsheets:61 video:46',
  'edit SOURCE_CORRUPT': 'video:48',
  'convert PASSWORD_REQUIRED': 'data:46 presentations:33',
  'convert PLAN_LIMIT': 'billing:11',
  'fetch PLAN_LIMIT': 'billing:14',
  'edit LIMIT_EXCEEDED': 'billing:10 audio:23 images:39 video:50',
  'convert LIMIT_EXCEEDED': 'audio:53 video:34 spreadsheets:62',
  'fetch LIMIT_EXCEEDED': 'billing:12 links:26 links:41',
  'create LIMIT_EXCEEDED': 'visuals:26 ui:35 sandbox:24 data:44',
  'edit TARGET_SIZE_UNREACHABLE': 'video:11',
  'create VERIFY_FAILED': 'audio:33',
  'convert SCAN_REFUSED': 'video:49',
  'convert REFUSED_UNSAFE': 'data:27 data:28 visuals:24 visuals:25 video:47 images:16',
  'convert UNSUPPORTED_SOURCE': 'audio:47 video:26',
  'convert EXPIRED': 'video:58',
  'convert CONVERSION_FAILED': 'links:30',
  'convert BLOCKED_BY_SITE': 'data:33',
  'fetch BLOCKED_BY_SITE': 'video:44 spreadsheets:55',
  'fetch BLOCKED_ADDRESS': 'links:22',
};

/** The error code every remaining `refuse` row expects. */
const REFUSAL_CODES = {
  UNSUPPORTED_FORMAT: `archives:17 archives:48 audio:57 documents:50 images:18 intent:17 intent:18
    intent:31 intent:32 intent:33 lang-asia:24 lang-asia:62 lang-asia:64 lang-europe:75 lang-rtl:39
    links:31 links:49 links:53 niche:36 niche:47 niche:51 niche:52 niche:53 niche:56 niche:57
    niche:59 niche:62 niche:63 pdf:33 presentations:18 projects:26 projects:34 sandbox:27 sandbox:28
    video:45`,
  UNSUPPORTED_SOURCE: 'images:45 data:29 data:47',
  ENGINE_UNAVAILABLE: 'sandbox:18',
  PROTECTED_CONTENT: `archives:28 audio:46 audio:48 images:37 intent:52 intent:56 lang-asia:47
    lang-europe:6 lang-europe:24 links:13 links:29 niche:32 niche:54 pdf:30 sandbox:39
    spreadsheets:57 video:51`,
  REFUSED_UNSAFE: `archives:56 archives:57 audio:38 documents:47 documents:55 images:38 intent:71
    intent:72 lang-asia:5 lang-asia:18 lang-asia:34 lang-asia:56 lang-europe:7 lang-europe:35
    lang-europe:60 lang-europe:83 lang-rtl:13 links:25 niche:10 niche:20 niche:26 niche:37 niche:39
    niche:43 niche:49 niche:58 pdf:31 pdf:32 pdf:56 presentations:34 projects:32 projects:33
    sandbox:21 sandbox:22 sandbox:23 sandbox:26 sandbox:46 spreadsheets:56 spreadsheets:58
    spreadsheets:59 traps:66 ui:34 ui:45 visuals:31 data:45`,
  BLOCKED_ADDRESS: `documents:45 images:28 intent:51 lang-rtl:55 links:19 links:20 links:21 links:23
    links:24 pdf:42 spreadsheets:54 video:43`,
  PLAN_LIMIT: 'billing:41',
};

const ids = (list) => list.trim().split(/\s+/u);

/** Every override, keyed by research id. Two entries for one id is a mistake and throws. */
export function buildOverrides() {
  const overrides = new Map();
  const add = (id, patch) => {
    if (overrides.has(id)) throw new Error(`two overrides for ${id}`);
    overrides.set(id, patch);
  };
  for (const [id, patch] of Object.entries({ ...RESOLVED, ...DEFERRED })) add(id, patch);
  for (const [key, list] of Object.entries(FOUND_WHILE_WORKING)) {
    const [action, code] = key.split(' ');
    for (const id of ids(list)) add(id, to(action, { expectedError: code }));
  }
  for (const [code, list] of Object.entries(REFUSAL_CODES)) {
    for (const id of ids(list)) add(id, { expectedError: code });
  }
  return overrides;
}
