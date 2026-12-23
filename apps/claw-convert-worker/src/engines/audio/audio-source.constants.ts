// invariant(wire): an ID3v2 tag has a 10-byte header; its size is four 7-bit bytes from the seventh
export const ID3_HEADER_BYTES = 10;
// invariant(wire): the length header of an MP3 sits in its first frame, which is never longer
export const MP3_FRAME_MAX_BYTES = 2048;
// invariant(wire): 'RIFF', a size and 'WAVE' come before the first chunk of a WAV
export const RIFF_HEADER_BYTES = 12;
// invariant(wire): a RIFF chunk starts with four letters and a 32-bit size
export const RIFF_CHUNK_BYTES = 8;
// invariant(wire): recorders that stream cannot know the size and write 4 GiB, or about 2 GiB
export const RIFF_UNKNOWN_SIZE = 0x7fff0000;
