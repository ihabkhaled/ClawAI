// TRANSCRIBE and OBSERVE limits (03-vision.md, 04-audio.md). Which models answer is policy
// data (platformModelChains.vision); nothing here names one.

import { TranscribeChunkPayer } from '@claw/shared-types';

/** A tail of the source shorter than this holds nothing to hear. */
export const HIGHLIGHT_MIN_TAIL_MS = 1_000;

export const HIGHLIGHT_TRANSCRIBE_UNIT_PREFIX = 'chunk:';
export const HIGHLIGHT_TRANSCRIBE_CONCURRENCY = 4;
/** file-service refuses a chunk over 30 s, so a chunk is at most 29 s. */
export const HIGHLIGHT_STT_MAX_CHUNK_MS = 29_000;
/** A pause is only used as a cut after this much of the chunk. */
export const HIGHLIGHT_STT_MIN_CHUNK_MS = 12_000;
/** A cut with no pause starts the next chunk this much earlier, so no word is lost. */
export const HIGHLIGHT_STT_OVERLAP_MS = 1_500;
/**
 * A chunk goes to speech-to-text in pieces of at most this long, cut at its pauses (ADR-247): each
 * edge is a known second. Shorter pieces cost the same seconds of audio and about 2.7 times the
 * calls.
 */
export const HIGHLIGHT_STT_PIECE_MAX_MS = 12_000;
/** A pause only cuts a piece after this much of it. */
export const HIGHLIGHT_STT_PIECE_MIN_MS = 5_000;
export const HIGHLIGHT_STT_PIECE_OVERLAP_MS = 1_500;
/** The most pieces one chunk can make: what a stored unit result may hold. */
export const HIGHLIGHT_STT_PIECES_PER_CHUNK = 6;
/** Pieces of one unit that run at once (with 4 units at once, 8 calls). */
export const HIGHLIGHT_STT_PIECE_CONCURRENCY = 2;
/** Piece rows are numbered `BASE + chunk * STRIDE + index`: older one-row-a-chunk rows count from 0. */
export const HIGHLIGHT_STT_PIECE_SEQ_BASE = 10_000;
export const HIGHLIGHT_STT_PIECE_SEQ_STRIDE = 10;
/** Silence at least this long is not sent to speech-to-text. */
export const HIGHLIGHT_STT_SKIP_QUIET_SECONDS = 3;
export const HIGHLIGHT_STT_MAX_WAV_BYTES = 2 * 1024 * 1024;
export const HIGHLIGHT_STT_AUDIO_PREFIX = 'transcribe-';
export const HIGHLIGHT_STT_MIME = 'audio/wav';
export const HIGHLIGHT_STT_PATH = '/api/v1/internal/files/transcribe-chunk';
/** file-service's payer label for this producer. */
export const HIGHLIGHT_STT_PAYER = TranscribeChunkPayer.HIGHLIGHT_STUDIO;
export const HIGHLIGHT_STT_TIMEOUT_MS = 60_000;
/** The one ffprobe TRANSCRIBE runs while planning, when no loudness was measured. */
export const HIGHLIGHT_STT_PROBE_TIMEOUT_MS = 60_000;
export const HIGHLIGHT_STT_REQUEST_PREFIX = 'hl';
export const HIGHLIGHT_STT_COST_PREFIX = 'hl-stt';
/** A billed call that gave no transcript. */
export const HIGHLIGHT_STT_FAILED_COST_PREFIX = 'hl-stt-failed';
/** The same for a permanently blocked piece: its rows are also how a retried chunk knows it. */
export const HIGHLIGHT_STT_BLOCKED_COST_PREFIX = 'hl-stt-blocked';
export const HIGHLIGHT_SEGMENT_MAX_CHARS = 2_000;
/** Repeated words the overlap of two chunks may produce, at most and at least. */
export const HIGHLIGHT_STITCH_MAX_WORDS = 12;
export const HIGHLIGHT_STITCH_MIN_WORDS = 2;
/** The same for text written without spaces, in characters. */
export const HIGHLIGHT_STITCH_MAX_CHARS = 24;
export const HIGHLIGHT_STITCH_MIN_CHARS = 4;
/** file-service starts every sung line with this sign. */
export const HIGHLIGHT_SUNG_LINE_MARK = '♪';

/** The first three bytes of a JPEG file. */
export const HIGHLIGHT_JPEG_MAGIC_HEX = 'ffd8ff';

export const HIGHLIGHT_OBSERVE_UNIT_PREFIX = 'window:';
export const HIGHLIGHT_OBSERVE_CONCURRENCY = 2;
/** Sheet requests of one block that run at once. */
export const HIGHLIGHT_OBSERVE_REQUEST_CONCURRENCY = 2;
export const HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST = 8;
export const HIGHLIGHT_OBSERVE_ATTEMPTS = 2;
/**
 * Every model call of a block ends before this. It stays under HIGHLIGHT_ANALYSIS_BLOCK_MAX_MS, so
 * the block's hold is settled inside its lifetime.
 */
export const HIGHLIGHT_OBSERVE_DEADLINE_MS = 9.5 * 60_000;
/** A block is charged only when at least this share of its sheets was viewed. */
export const HIGHLIGHT_OBSERVE_MIN_COVERAGE = 0.8;
export const HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS = 4_000;
export const HIGHLIGHT_OBSERVE_REQUEST_PREFIX = 'hlp';
export const HIGHLIGHT_OBSERVE_SUMMARY_MAX_CHARS = 600;
/** `highlight_observations.model_key` of the events the local signal detectors found. */
export const HIGHLIGHT_LOCAL_MODEL_KEY = 'local:signals';
export const HIGHLIGHT_LOCAL_SUMMARY =
  'Moments the local audio and picture measurements stand out.';
export const HIGHLIGHT_LOCAL_ROW_SUFFIX = 'local';
/** Transcript rows one block's prompts are built from. */
export const HIGHLIGHT_OBSERVE_MAX_SEGMENTS = 400;
export const HIGHLIGHT_OBSERVE_SPEECH_MAX_CHARS = 12_000;
export const HIGHLIGHT_OBSERVE_BRIEF_MAX_CHARS = 6_000;
export const HIGHLIGHT_OBSERVE_NOTE_MAX_CHARS = 500;
export const HIGHLIGHT_OBSERVE_BRIEF_TERMS = 25;
export const HIGHLIGHT_OBSERVE_BRIEF_PLAYS = 12;
export const HIGHLIGHT_OBSERVE_BRIEF_RULES = 8;
