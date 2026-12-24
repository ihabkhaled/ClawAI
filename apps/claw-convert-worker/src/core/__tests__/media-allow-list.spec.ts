import { MEDIA_DECODERS, MEDIA_DEMUXERS } from '../constants/media.constants';

const demuxers = MEDIA_DEMUXERS.split(',');
const decoders = MEDIA_DECODERS.split(',');

describe('what ffmpeg may open', () => {
  it('reads no container that opens other files or the network', () => {
    const reads = [
      'hls',
      'concat',
      'ffconcat',
      'dash',
      'image2',
      'rtsp',
      'sdp',
      'rtp',
      'tee',
      'lavfi',
    ];
    for (const name of reads) {
      expect(demuxers).not.toContain(name);
    }
  });

  it('reads the containers of old clips the chat takes: AVI, MPEG program and transport stream, OGV', () => {
    for (const name of ['avi', 'mpeg', 'mpegts', 'mpegvideo', 'ogg']) {
      expect(demuxers).toContain(name);
    }
  });

  it('opens the decoders of those clips and not the long tail', () => {
    for (const name of ['mpeg1video', 'mp2', 'theora', 'msmpeg4v2', 'msmpeg4', 'aac_latm']) {
      expect(decoders).toContain(name);
    }
    for (const name of ['ffv1', 'dca', 'truehd', 'wmav2', 'vc1', 'wmv3', 'cinepak', 'speex']) {
      expect(decoders).not.toContain(name);
    }
  });

  it('lists every name once', () => {
    expect(new Set(decoders).size).toBe(decoders.length);
    expect(new Set(demuxers).size).toBe(demuxers.length);
  });
});
