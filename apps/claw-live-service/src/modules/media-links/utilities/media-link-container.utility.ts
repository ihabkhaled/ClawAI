import { extname } from 'node:path';

/** The container that holds both streams without re-encoding: mp4, webm, else matroska. */
export function mediaLinkOutputExtension(files: readonly string[]): string {
  const [video = '', audio = ''] = files.map((file) => extname(file).slice(1).toLowerCase());
  if (['mp4', 'm4v'].includes(video) && ['m4a', 'mp4', 'aac'].includes(audio)) return 'mp4';
  return video === 'webm' && audio === 'webm' ? 'webm' : 'mkv';
}
