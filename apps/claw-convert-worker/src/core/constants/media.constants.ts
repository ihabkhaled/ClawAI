/** ffmpeg may read local files and pipes only. */
export const MEDIA_PROTOCOLS = 'file,pipe';
/**
 * Containers we open: exactly those of the supported inputs of the video and audio engines (MP4, MOV, M4A,
 * MKV, WEBM, GIF, MP3, WAV, OGG and OPUS and OGV, FLAC, and SRT and VTT files, and raw AAC, which a user may
 * call M4A) plus the old clips the chat takes: `avi`; `mpeg` (program stream: .mpg, .mpeg, VCD, DVD),
 * `mpegts` (transport stream: camera and broadcast .ts) and `mpegvideo` (bare MPEG video). No `hls`,
 * `concat`, `dash` or `image2` (those read other files), and none of the containers no engine accepts
 * (`ass`). The `avi` reader opens a GAB2 subtitle as a nested file; it inherits this list, so the nested
 * file can only be SRT or WebVTT, never a playlist (a real case proves it).
 */
// invariant(security): ffmpeg can open hundreds of containers; an input that is not one of ours is refused
export const MEDIA_DEMUXERS =
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg,flac,aac,gif,srt,webvtt,avi,mpeg,mpegts,mpegvideo';

/**
 * The only decoders ffmpeg and ffprobe may open for an input (`-codec_whitelist`, by decoder name, which is
 * not always the codec name: AV1 is read by `libdav1d`, MP3 by `mp3float`). Every codec of the output
 * formats is here too, because outputs are decoded again to be checked. Each input carries it, so a stream
 * that changes its codec half way is stopped as well as the one the header names.
 *
 * Long tail kept out: lossless and archive video (FFV1, HuffYUV, Ut Video, Lagarith), old web video (VC-1,
 * WMV, Cinepak, Sorenson, Indeo, RealVideo), Dolby TrueHD, DTS, Windows Media Audio, Speex, Monkey's
 * Audio, WavPack, GSM, 8-bit and 64-bit float PCM, and any cover art that is not JPEG or PNG. A track with
 * one of them is left out and the rest is converted (`readableCopy`); a file with nothing else of the kind
 * asked for is refused as an unsupported source. Add a name only with a real file that needs it.
 */
// invariant(security): a decoder is a parser of hostile bytes; only the ones real clips need may run
export const MEDIA_DECODERS = [
  // video
  'h264,hevc,vp8,vp9,libdav1d,mpeg4,mpeg2video,h263,prores,dnxhd,dvvideo',
  // video of old clips: MPEG-1 (VCD, .mpg), Theora (.ogv), DivX 3 and 4 style MPEG-4 of Microsoft (.avi)
  'mpeg1video,theora,msmpeg4v2,msmpeg4',
  // pictures: GIF, still frames, cover art, slideshow frames
  'gif,png,mjpeg,webp',
  // sound: AAC, MP3, Opus, Vorbis, FLAC, ALAC, Dolby Digital, AMR (3GP phones)
  'aac,mp3float,opus,vorbis,flac,alac,ac3,eac3,amrnb,amrwb',
  // sound of old clips: MP2 (.mpg, broadcast .ts, some .avi), AAC LATM (DVB broadcast .ts)
  'mp2,aac_latm',
  // sound: the PCM and ADPCM that WAV, MOV and AIFF-in-MOV files hold
  'pcm_s16le,pcm_s24le,pcm_s32le,pcm_u8,pcm_f32le,pcm_s16be,pcm_s24be,pcm_alaw,pcm_mulaw,adpcm_ima_wav,adpcm_ms',
  // subtitles: text ones are read; picture ones (DVD, Blu-ray) are only dropped, the engine says so
  'subrip,srt,ass,ssa,webvtt,mov_text,dvdsub,pgssub',
].join(',');

/** What ffmpeg and ffprobe print when `-codec_whitelist` stops a decoder. */
export const UNLISTED_CODEC = /Codec \([^)]*\) not on whitelist/u;

// invariant(security): no real clip has more tracks of one kind; the rest are left out unopened
export const MEDIA_MAX_TRACKS = 16;

/** `FileJobInfo.notes` codes of the media engines; the chat says them in the user's language. */
export const TRACK_LEFT_OUT_NOTE = 'trackLeftOut';
export const SOUND_UNREADABLE_NOTE = 'soundUnreadable';

/** What ffmpeg says of `-map 0:a:5` when there is no sixth sound track. */
export const NO_SUCH_TRACK = /matches no streams/u;
/** What ffmpeg says of a mapped track whose decoder cannot be opened. */
export const DECODER_NOT_OPENED = /Error while opening decoder/u;
