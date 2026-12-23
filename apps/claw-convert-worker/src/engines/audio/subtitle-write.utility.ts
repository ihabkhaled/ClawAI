import { FileFormat } from '@claw/shared-types';

import { MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from './audio.constants';
import type { SubtitleCue } from './audio.types';
import { writeCueText } from './subtitle-text.utility';

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

export function formatClock(seconds: number, separator: ',' | '.'): string {
  const ms = Math.round(seconds * MS_PER_SECOND);
  const hours = Math.floor(ms / MS_PER_HOUR);
  const minutes = Math.floor((ms % MS_PER_HOUR) / MS_PER_MINUTE);
  const rest = Math.floor((ms % MS_PER_MINUTE) / MS_PER_SECOND);
  return `${pad(hours)}:${pad(minutes)}:${pad(rest)}${separator}${pad(ms % MS_PER_SECOND, 3)}`;
}

/** SRT, VTT, or the words alone. The words are copied, never rewritten. */
export function writeCues(cues: readonly SubtitleCue[], format: FileFormat): string {
  if (format === FileFormat.TXT) {
    return `${cues.map((cue) => writeCueText(cue.text, format)).join('\n')}\n`;
  }
  const separator = format === FileFormat.SRT ? ',' : '.';
  const blocks = cues.map((cue, index) => {
    const from = formatClock(cue.startSec, separator);
    const to = formatClock(cue.endSec, separator);
    const number = format === FileFormat.SRT ? `${String(index + 1)}\n` : '';
    return `${number}${from} --> ${to}\n${writeCueText(cue.text, format)}\n`;
  });
  const header = format === FileFormat.VTT ? 'WEBVTT\n\n' : '';
  return `${header}${blocks.join('\n')}`;
}
