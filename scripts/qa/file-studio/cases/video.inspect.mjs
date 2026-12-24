/** The second look at every video and still: MediaInfo, GStreamer (OpenH264, libvpx) and ImageMagick. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const packages = [
  'mediainfo',
  'imagemagick',
  'mkvtoolnix',
  'gstreamer1.0-tools',
  'gstreamer1.0-plugins-base',
  'gstreamer1.0-plugins-good',
  'gstreamer1.0-plugins-bad',
];

const CONTAINERS = {
  mp4: 'MPEG-4',
  mov: 'MPEG-4',
  mkv: 'Matroska',
  webm: 'WebM',
  gif: 'GIF',
  png: 'PNG',
  jpg: 'JPEG',
};
const CODECS = { h264: 'AVC', vp9: 'VP9', aac: 'AAC', opus: 'Opus', gif: 'GIF' };
const DECODERS = { AVC: ['h264parse', '!', 'openh264dec'], VP9: ['vp9dec'] };
const SIDE = 40;
const RATE = 25;

/** Every frame at 40x40, turned the way a player turns it, 25 in a second. */
function framesOf(at, format, codec, tool) {
  const demuxer = format === 'mp4' || format === 'mov' ? 'qtdemux' : 'matroskademux';
  const size = `width=${String(SIDE)},height=${String(SIDE)}`;
  tool('gst-launch-1.0', [
    ...['-q', 'filesrc', `location=${at}`, '!', demuxer, '!', ...DECODERS[codec]],
    ...['!', 'videoconvert', '!', 'videoflip', 'video-direction=auto'],
    ...['!', 'videoscale', 'add-borders=false', '!', 'videorate'],
    ...['!', `video/x-raw,format=RGB,${size},framerate=${String(RATE)}/1`],
    ...['!', 'filesink', 'location=/tmp/frames.raw'],
  ]);
  return readFileSync('/tmp/frames.raw');
}

function stillOf(at, tool) {
  const size = `${String(SIDE)}x${String(SIDE)}!`;
  return tool('convert', [`${at}[0]`, '-sample', size, '-depth', '8', 'rgb:-']).stdout;
}

function checkSpots(output, codec, at, tool) {
  const isMoving = DECODERS[codec] !== undefined;
  // ImageMagick shows only what a later GIF picture changed, so of a GIF the first one is read.
  const spots = output.spots.filter(({ atSec }) => isMoving || atSec === 0);
  if (spots.length === 0) return;
  const pixels = isMoving ? framesOf(at, output.format, codec, tool) : stillOf(at, tool);
  for (const { x, y, atSec, rgb } of spots) {
    const frame = Math.round(atSec * RATE) * SIDE * SIDE;
    const from = (frame + Math.floor(y * SIDE) * SIDE + Math.floor(x * SIDE)) * 3;
    const got = [...pixels.subarray(from, from + 3)];
    const right = got.length === 3 && got.every((part, index) => Math.abs(part - rgb[index]) <= 60);
    assert.ok(right, `colour at ${String([x, y, atSec])} is ${String(got)}, wanted ${String(rgb)}`);
  }
}

function secondsOf(output, at, general, tool) {
  if (output.format !== 'gif') return Number(general.Duration);
  // MediaInfo gives no length for a GIF; ImageMagick counts in hundredths of a second.
  const delays = tool('identify', ['-format', '%T ', at]).stdout.toString('utf8');
  return delays
    .trim()
    .split(' ')
    .reduce((sum, delay) => sum + Number(delay) / 100, 0);
}

function checkTracks(output, at, tracks, tool) {
  const [general] = tracks;
  const kind = (name) => tracks.find((track) => track['@type'] === name);
  const picture = kind('Video') ?? kind('Image');
  assert.equal(general.Format, CONTAINERS[output.format]);
  for (const [fact, track, field] of [
    ['width', picture, 'Width'],
    ['height', picture, 'Height'],
  ]) {
    if (output[fact] !== undefined) assert.equal(Number(track?.[field]), output[fact], fact);
  }
  if (output.sec !== undefined) {
    const seconds = secondsOf(output, at, general, tool);
    assert.ok(Math.abs(seconds - output.sec) <= 0.3, `${String(seconds)} seconds`);
  }
  for (const [fact, name] of [
    ['video', 'Video'],
    ['audio', 'Audio'],
  ]) {
    if (output[fact] === undefined) continue;
    const found = (kind(name) ?? (name === 'Video' ? picture : undefined))?.Format ?? null;
    assert.equal(found, CODECS[output[fact]] ?? null, fact);
  }
  return picture;
}

/** The words of the subtitle track, read by another Matroska program. */
function checkWords(output, at, tool) {
  // It does not take WebVTT out of a WebM, whose blocks hold the plain bytes.
  if (output.format === 'webm') {
    const bytes = readFileSync(at);
    for (const word of output.words) assert.ok(bytes.includes(word), `${word} is not in it`);
    return;
  }
  const target = '/tmp/words.txt';
  const { tracks } = JSON.parse(tool('mkvmerge', ['-J', at]).stdout.toString('utf8'));
  const { id } = tracks.find((track) => track.type === 'subtitles');
  tool('mkvextract', [at, 'tracks', `${String(id)}:${target}`]);
  const text = readFileSync(target, 'utf8');
  for (const word of output.words) assert.ok(text.includes(word), `${word} is not in ${text}`);
}

export async function run(output, at, tool) {
  if (CONTAINERS[output.format] === undefined) return;
  const said = JSON.parse(tool('mediainfo', ['--Output=JSON', at]).stdout.toString('utf8'));
  const picture = checkTracks(output, at, said.media.track, tool);
  // OpenH264 shows a picture only when another follows.
  if (output.spots && picture.FrameCount !== '1') checkSpots(output, picture.Format, at, tool);
  if (output.words && output.format !== 'mp4') checkWords(output, at, tool);
}
