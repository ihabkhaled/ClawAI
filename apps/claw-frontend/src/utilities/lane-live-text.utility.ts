import type { LaneLiveText } from '@/types';

/**
 * A run of several models (Compare, Consensus, escalation) streams every lane on
 * one thread channel. A single live bubble keeps each model's words under its own
 * name, in the order the lanes started, instead of interleaving them.
 */
export function composeLaneText(
  lanes: ReadonlyMap<string, LaneLiveText>,
  field: 'content' | 'reasoning',
): string {
  return [...lanes.values()]
    .filter((lane) => lane[field].length > 0)
    .map((lane) => `**${lane.label}**\n\n${closeOpenFence(lane[field])}`)
    .join('\n\n---\n\n');
}

/** A code block still being written would swallow every lane below it. */
function closeOpenFence(text: string): string {
  let open = '';
  for (const [, fence = '', rest = ''] of text.matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gm)) {
    if (open === '') {
      open = fence;
    } else if (fence.startsWith(open) && rest.trim() === '') {
      open = '';
    }
  }
  return open === '' ? text : `${text}\n${open}`;
}

export function appendLaneDelta(
  lanes: Map<string, LaneLiveText>,
  event: { laneId: string; provider?: string; model?: string },
  field: 'content' | 'reasoning',
  delta: string,
): string {
  const lane = lanes.get(event.laneId) ?? {
    label: `${event.provider ?? ''} / ${displayModelName(event.model ?? '')}`,
    content: '',
    reasoning: '',
  };
  lanes.set(event.laneId, { ...lane, [field]: lane[field] + delta });
  return composeLaneText(lanes, field);
}

/** Some providers name a model `models/<id>`; people read the id. */
export function displayModelName(model: string): string {
  return model.replace(/^models\//, '');
}
