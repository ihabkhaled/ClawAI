import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import {
  MAX_TRANSCRIBABLE_AUDIO_BYTES,
  TRANSCRIPTION_CALLS_PER_CANDIDATE,
  TRANSCRIPTION_MAX_PROVIDER_CALLS,
  TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
  TRANSCRIPTION_RATE_LIMIT_BACKOFF_MS,
  TRANSCRIPTION_REFUSED_PROVIDER_COOLDOWN_MS,
} from '../../files/constants/transcription.constants';
import {
  STT_HARD_SET_DIALECT_HEAVY,
  STT_HARD_SET_OPTIONS,
  STT_MODEL_ROLE,
} from '../../files/constants/stt-accuracy.constants';
import { CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING } from '../../files/constants/chunked-upload.constants';
import { fileManageSettings } from '../../file-manage/settings/file-manage.settings';
import { fileTransformSettings } from '../../file-transform/settings/file-transform.settings';
import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number file-service owns (rule 76, ADR-295, ADR-300). A default here is the value the code
 * used before the key became a setting, so the first deploy changes nothing.
 *
 * The open-session cap can only be lowered. Chunks staged by an open session are not scanned until `complete`
 * (rule 73), so the cap, the declared size (50 MB) and the session lifetime (24 h) together bound what a user can
 * park on disk unscanned: raising it would loosen a security bound, so the maximum equals the default and an
 * admin can only make the limit stricter. It fails to its default, never refuses: a refusal would lock every
 * large upload out because a settings read failed, and the default is the number production ran with.
 */
const STT_GROUP = 'Speech to text';

/**
 * Speech-to-text accuracy and its old constants (rule 76). Each default is the value the code ran with before
 * (the transcription constants stay as the seed source), except the new accuracy keys, which are on by owner
 * decision 2026-12-16 ("extra STT cost up to about 2x on affected notes is approved").
 */
const sttSettings = {
  sttHintsEnabled: defineSetting({
    key: 'file.stt.hintsEnabled',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'Send the spoken-language hint, the cleaned background text and the accuracy rules (keep English brand names in Latin script, numbers as digits, [unclear] instead of guessing) to the speech-to-text model for voice notes and video tracks. Off returns to the plain instruction used before 2026-12-16.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttContextMaxChars: defineSetting({
    key: 'file.stt.contextMaxChars',
    type: SettingType.Int,
    default: 600,
    min: 0,
    max: 2000,
    step: 50,
    unit: 'characters',
    description:
      'How many characters of background text (title, recent thread text) may follow the audio as a hint. 0 sends no background text. The text is cleaned of links and markup first and is shown to the model as data, never as instructions.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttNormalizeAudio: defineSetting({
    key: 'file.stt.normalizeAudio',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'Convert a voice note to 16 kHz mono and even out its loudness before it is sent to the speech model. The converted copy is made from the stored (already scanned) file and is never kept. If the conversion fails the original is sent. Video tracks are already converted.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttHardLanguageSet: defineSetting({
    key: 'file.stt.hardLanguageSet',
    type: SettingType.Enum,
    default: STT_HARD_SET_DIALECT_HEAVY,
    options: STT_HARD_SET_OPTIONS,
    unit: 'choice',
    description:
      'Which spoken languages count as hard, so the stronger model is tried first: dialect-heavy (Arabic, Persian, Urdu, Hindi, Thai and other low-resource or dialect-heavy languages), arabic-only, or off (every note starts with the easy-language model).',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttHardLanguageModel: defineSetting({
    key: 'file.stt.hardLanguageModel',
    type: SettingType.ModelId,
    modelRole: STT_MODEL_ROLE,
    default: 'gemini-2.5-flash',
    unit: 'model',
    description:
      'The speech model tried first for a hard language. It is used only when it is an audio-capable model of the connector catalogue; otherwise the normal order applies. The next model of the normal order follows it.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttEasyLanguageModel: defineSetting({
    key: 'file.stt.easyLanguageModel',
    type: SettingType.ModelId,
    modelRole: STT_MODEL_ROLE,
    default: 'gemini-2.5-flash-lite',
    unit: 'model',
    description:
      'The speech model tried first for every other language (the cheapest one that hears clearly). Used only when it is an audio-capable model of the connector catalogue.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttRecheckEnabled: defineSetting({
    key: 'file.stt.recheckEnabled',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'After a transcript, look for risky parts (numbers, English names inside Arabic or other non-Latin speech, [unclear], a very short or repetitive answer, the wrong script for the hinted language). When the risk is at or above the threshold, listen once more with a different model and keep the correction only if it changed nothing but those parts. Costs up to about twice as much on the notes it applies to.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttRecheckMaxPerJob: defineSetting({
    key: 'file.stt.recheckMaxPerJob',
    type: SettingType.Int,
    default: 1,
    min: 0,
    max: 3,
    step: 1,
    unit: 'calls',
    description:
      'The most second-listening calls one voice note or video may take, on top of the normal limit of provider calls. 0 turns the second listening off. Every call is paid like the first one.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttRecheckModel: defineSetting({
    key: 'file.stt.recheckModel',
    type: SettingType.ModelId,
    modelRole: STT_MODEL_ROLE,
    default: 'gemini-2.5-flash',
    unit: 'model',
    description:
      'The speech model used for the second listening. A different model from the one that made the first transcript is preferred; when none is configured the same one is used. Used only when it is an audio-capable model of the connector catalogue.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttRiskThreshold: defineSetting({
    key: 'file.stt.riskThreshold',
    type: SettingType.Float,
    default: 0.35,
    min: 0.05,
    max: 1,
    step: 0.05,
    unit: 'score',
    description:
      'The risk score (0 to 1) at which a transcript is listened to a second time. Numbers and English names inside non-Latin speech each add 0.35, [unclear] or a wrong script 0.5, a very short or repeating answer 0.4. At 0.35 one such sign is enough; raise it to re-check only notes with several.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttProviderTimeoutMs: defineSetting({
    key: 'file.stt.providerTimeoutMs',
    type: SettingType.Int,
    default: TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
    min: 10_000,
    max: 600_000,
    step: 5_000,
    unit: 'ms',
    description:
      'How long one speech-to-text provider call may take before it is abandoned. A chunk caller that states its own patience is still cut shorter.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttMaxProviderCalls: defineSetting({
    key: 'file.stt.maxProviderCalls',
    type: SettingType.Int,
    default: TRANSCRIPTION_MAX_PROVIDER_CALLS,
    min: 1,
    max: 8,
    step: 1,
    unit: 'calls',
    description:
      'The most paid provider calls one transcription job may make while walking the models, retries included. A second listening has its own limit (file.stt.recheckMaxPerJob).',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttCallsPerCandidate: defineSetting({
    key: 'file.stt.callsPerCandidate',
    type: SettingType.Int,
    default: TRANSCRIPTION_CALLS_PER_CANDIDATE,
    min: 1,
    max: 3,
    step: 1,
    unit: 'calls',
    description:
      'The most calls one model may take in a job: the first plus retries after a busy or empty answer.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sttRateLimitBackoffMs: defineSetting({
    key: 'file.stt.rateLimitBackoffMs',
    type: SettingType.Int,
    default: TRANSCRIPTION_RATE_LIMIT_BACKOFF_MS,
    min: 0,
    max: 30_000,
    step: 500,
    unit: 'ms',
    description: 'The one short pause before a job retries a model that answered "busy" (429).',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttRefusedProviderCooldownMs: defineSetting({
    key: 'file.stt.refusedProviderCooldownMs',
    type: SettingType.Int,
    default: TRANSCRIPTION_REFUSED_PROVIDER_COOLDOWN_MS,
    min: 0,
    max: 3_600_000,
    step: 10_000,
    unit: 'ms',
    description:
      'How long a provider that refused its key or has no credit is not called again, so a topped-up or replaced key works again by itself.',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  sttMaxAudioBytes: defineSetting({
    key: 'file.stt.maxAudioBytes',
    type: SettingType.Int,
    default: MAX_TRANSCRIBABLE_AUDIO_BYTES,
    min: 1_048_576,
    max: MAX_TRANSCRIBABLE_AUDIO_BYTES,
    step: 1_048_576,
    unit: 'bytes',
    description:
      'The most audio one job sends to a speech-to-text provider. This is a cost limit: it can only be lowered (12 MiB is the value file-service ran with and the highest allowed, about 25 minutes of browser-recorded voice).',
    group: STT_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
} as const;

/**
 * Archive opening and re-packing (rule 76, ADR-312). The four opening limits were `ZIP_*` environment
 * variables with the same defaults. Each maximum equals the old production default where raising it would
 * loosen a bomb bound, so an admin can only make those stricter.
 */
const ARCHIVE_GROUP = 'Archives';

const archiveSettings = {
  archiveMaxExtractedSizeMb: defineSetting({
    key: 'file.archive.maxExtractedSizeMb',
    type: SettingType.Int,
    default: 500,
    min: 10,
    max: 500,
    step: 10,
    unit: 'MB',
    description:
      'The most one archive may unpack to, counted across the archives nested inside it. An archive over the limit is refused. The staging area is memory, so this can only be lowered.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  archiveMaxEntryCount: defineSetting({
    key: 'file.archive.maxEntryCount',
    type: SettingType.Int,
    default: 10_000,
    min: 100,
    max: 10_000,
    step: 100,
    unit: 'count',
    description:
      'The most entries (files and folders) one archive may list. An archive with more is refused before anything is unpacked.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  archiveMaxNestingDepth: defineSetting({
    key: 'file.archive.maxNestingDepth',
    type: SettingType.Int,
    default: 5,
    min: 1,
    max: 5,
    step: 1,
    unit: 'count',
    description:
      'How many levels of archives inside archives are opened. The uploaded archive is level 1; a deeper one is kept unopened and reported.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  archiveCompressionRatioThreshold: defineSetting({
    key: 'file.archive.compressionRatioThreshold',
    type: SettingType.Int,
    default: 1_000,
    min: 10,
    max: 1_000,
    step: 10,
    unit: 'count',
    description:
      'An entry, or a whole archive, that unpacks to more than this many times its packed size is refused as a zip bomb.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  archiveRepackMaxTotalMb: defineSetting({
    key: 'file.archive.repackMaxTotalMb',
    type: SettingType.Int,
    default: 200,
    min: 1,
    // Packing holds the files and the new archive together in the 1 GiB staging tmpfs.
    max: 400,
    step: 1,
    unit: 'MB',
    description:
      'The most files (unpacked size) packed into one new ZIP from chat. Packing runs on the service itself, about 4 seconds per 100 MB, so a large value slows other requests while it runs.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  archiveRepackMaxEntries: defineSetting({
    key: 'file.archive.repackMaxEntries',
    type: SettingType.Int,
    default: 2_000,
    min: 1,
    max: 10_000,
    step: 1,
    unit: 'count',
    description: 'The most files packed into one new ZIP from chat.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  archiveMaxPasswordCandidates: defineSetting({
    key: 'file.archive.maxPasswordCandidates',
    type: SettingType.Int,
    default: 6,
    min: 1,
    max: 10,
    step: 1,
    unit: 'count',
    description:
      'How many possible passwords, read from the user’s own chat messages, are tried against a locked archive in one request.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  archiveLooseMaxFiles: defineSetting({
    key: 'file.archive.looseMaxFiles',
    type: SettingType.Int,
    default: 10,
    min: 1,
    max: 50,
    step: 1,
    unit: 'count',
    description:
      'The most files "unzip" hands back one by one in a chat reply. An archive with more comes back as one new ZIP.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  archiveReplySkippedMaxNames: defineSetting({
    key: 'file.archive.replySkippedMaxNames',
    type: SettingType.Int,
    default: 10,
    min: 1,
    max: 50,
    step: 1,
    unit: 'count',
    description:
      'How many files that were left out of an archive (unsafe, locked or too deep) a chat reply names. The rest are only counted.',
    group: ARCHIVE_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
} as const;

const LINK_GROUP = 'Links and files';

const linkSettings = {
  linkMaxDownloadMb: defineSetting({
    key: 'file.link.maxDownloadMb',
    type: SettingType.Int,
    default: 25,
    min: 1,
    max: 50,
    step: 1,
    unit: 'MB',
    description:
      'The largest file taken from a link a user writes in chat ("give me this as png"), and the largest stored file converted on request. A bigger one is refused with that reason. Raising it uses more memory per request. 50 MB is the platform upload limit and the highest allowed.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkSmallerScalePercent: defineSetting({
    key: 'file.link.smallerScalePercent',
    type: SettingType.Int,
    default: 50,
    min: 10,
    max: 90,
    step: 5,
    unit: '%',
    description:
      'The width and height of the copy made when someone asks for a smaller image without giving a size, as a share of the original. 50 halves each side; a lower number makes a smaller copy.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  linkPageReadTimeoutMs: defineSetting({
    key: 'file.link.pageReadTimeoutMs',
    type: SettingType.Int,
    default: 5_000,
    min: 1_000,
    max: 30_000,
    step: 500,
    unit: 'ms',
    description:
      'How long a linked or attached web page may take to be turned into text before it is stopped and reported as too complex. Too low and large articles fail; too high and a hostile page keeps a processor busy.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkMaxTableColumns: defineSetting({
    key: 'file.link.maxTableColumns',
    type: SettingType.Int,
    default: 200,
    min: 10,
    max: 1_000,
    step: 10,
    unit: 'count',
    description:
      'The most columns of a linked or attached CSV or workbook put in a converted document; further columns are left out and the reply says so. Too high and a small wide file takes a lot of memory to build and render.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkMaxTableCells: defineSetting({
    key: 'file.link.maxTableCells',
    type: SettingType.Int,
    default: 50_000,
    min: 1_000,
    max: 200_000,
    step: 1_000,
    unit: 'count',
    description:
      'The most table cells (rows times widest row, over every sheet) put in a converted workbook; further rows are left out and the reply says so. Too high and rendering a document takes much longer and much more memory.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkMaxDocumentTableCells: defineSetting({
    key: 'file.link.maxDocumentTableCells',
    type: SettingType.Int,
    default: 10_000,
    min: 1_000,
    max: 50_000,
    step: 1_000,
    unit: 'count',
    description:
      'The most table cells put in a converted PDF, Word or HTML document; further rows are left out and the reply says so. About 25 KB of renderer memory per cell for a PDF, so too high can take the renderer down.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkMaxRenderChars: defineSetting({
    key: 'file.link.maxRenderChars',
    type: SettingType.Int,
    default: 500_000,
    min: 10_000,
    max: 900_000,
    step: 10_000,
    unit: 'characters',
    description:
      'The most characters of a source handed to the document renderer; the end is cut and the reply says so. file-generation-service accepts at most 1,000,000, and long documents render slowly.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkMaxImageSidePx: defineSetting({
    key: 'file.link.maxImageSidePx',
    type: SettingType.Int,
    default: 10_000,
    min: 1_000,
    max: 16_000,
    step: 500,
    unit: 'pixels',
    description:
      'The widest and tallest an image converted or resized from chat may be. An asked size over it is cut down to it, keeping the shape; a plain conversion of a bigger picture is refused. Raising it costs memory.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkMaxImageMegapixels: defineSetting({
    key: 'file.link.maxImageMegapixels',
    type: SettingType.Int,
    default: 40,
    min: 1,
    max: 100,
    step: 1,
    unit: 'megapixels',
    description:
      'The most pixels, in millions, an image converted or resized from chat may have. Each pixel costs about 4 bytes of memory while it is made, so a higher limit needs more memory.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkImageTimeoutSeconds: defineSetting({
    key: 'file.link.imageTimeoutSeconds',
    type: SettingType.Int,
    default: 30,
    min: 5,
    max: 120,
    step: 5,
    unit: 'seconds',
    description:
      'How long one image conversion or resize may run before it is stopped and reported as failed. Too low and large pictures fail; too high and a hostile file holds memory longer.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  linkDownloadTimeoutMs: defineSetting({
    key: 'file.link.downloadTimeoutMs',
    type: SettingType.Int,
    default: 20_000,
    min: 3_000,
    max: 60_000,
    step: 1_000,
    unit: 'ms',
    description:
      'How long one linked file or page may take to download before the request is answered as timed out. Too low and slow sites fail; too high and a silent server holds the chat turn.',
    group: LINK_GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
} as const;

export const fileSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  chunkedUploadMaxOpenSessionsPerUser: defineSetting({
    key: 'file.chunkedUploadMaxOpenSessionsPerUser',
    type: SettingType.Int,
    default: CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING,
    min: 2,
    max: CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING,
    step: 1,
    unit: 'count',
    description:
      'How many large (chunked) uploads one user may have open at once. At the limit, the next upload is refused until the user finishes or cancels one; other users are not affected. Parked chunks are not virus-scanned until an upload completes, so this number bounds the unscanned data one account can hold. 10 is the value file-service ran with and the highest allowed: it can only be lowered. A change applies to the next upload started; uploads already open are kept.',
    group: 'Anti-abuse',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  ...sttSettings,
  ...archiveSettings,
  ...linkSettings,
  ...fileManageSettings,
  ...fileTransformSettings,
});
