/* oxlint-disable security/detect-object-injection -- indexes are positions inside arrays this file sized itself; keys come from our own tables */
import {
  MOTION_ASSET_ID_MAX,
  MOTION_ASSET_ID_PATTERN,
  MOTION_CHART_LABEL_LETTERS,
  MOTION_CHART_POINTS_MAX,
  MOTION_CHART_POINTS_MIN,
  MOTION_CHART_VALUE_ABS_MAX,
  MOTION_DEFAULT_CAPTIONS,
  MOTION_DEFAULT_MOVE,
  MOTION_DEFAULT_STYLE,
  MOTION_ICON_PATTERN,
  MOTION_ID_PATTERN,
  MOTION_MAX_ITEM_LETTERS,
  MOTION_MAX_ITEMS,
  MOTION_MAX_VALUE_LETTERS,
  MOTION_RAW_TEXT_MAX,
  MOTION_SCENE_SECONDS_MAX,
  MOTION_SCENE_SECONDS_MIN,
  MOTION_VERSION,
} from './motion.constants';
import {
  MotionChangeCode,
  MotionChartType,
  MotionMove,
  MotionSceneKind,
  MotionStyle,
} from './motion.enums';
import type {
  MotionChange,
  MotionChart,
  MotionNormaliseOptions,
  MotionNormaliseResult,
  MotionScene,
  MotionSpec,
} from './motion.types';
import { allocateSeconds } from './motion-seconds.utility';
import { motionSpecSchema, sceneHasWhatItNeeds } from './motion-spec.schema';
import { cleanText, shortenAtWord } from './motion-text.utility';

type Loose = Record<string, unknown>;

const SCENE_KEYS = new Set([
  'id',
  'seconds',
  'kind',
  'heading',
  'body',
  'items',
  'value',
  'chart',
  'assetId',
  'move',
  'say',
  'icon',
]);
const TOP_KEYS = new Set([
  'version',
  'shape',
  'height',
  'fps',
  'style',
  'language',
  'scenes',
  'voiceAssetId',
  'musicAssetId',
  'captions',
]);
const CHART_KEYS = new Set(['type', 'labels', 'values']);
const FENCE = /^\s*```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```\s*$/;

const isLoose = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const guessKind = (scene: Loose): MotionSceneKind | undefined => {
  if (Array.isArray(scene['items'])) return MotionSceneKind.List;
  if (scene['body'] !== undefined) return MotionSceneKind.Text;
  return scene['heading'] === undefined ? undefined : MotionSceneKind.Title;
};

const readFlag = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  return value === 'false' ? false : undefined;
};

const enumValue = <T extends string>(set: Record<string, T>, value: unknown): T | undefined => {
  if (typeof value !== 'string') return undefined;
  const wanted = value.trim().toLowerCase();
  return Object.values(set).find((candidate) => candidate === wanted);
};

const parseRaw = (raw: unknown, changes: MotionChange[]): unknown => {
  if (typeof raw !== 'string') return raw;
  if (raw.length > MOTION_RAW_TEXT_MAX) return undefined;
  const fenced = FENCE.exec(raw);
  try {
    const parsed: unknown = JSON.parse(fenced?.[1] ?? raw);
    if (fenced) changes.push({ code: MotionChangeCode.Parsed, path: '$' });
    return parsed;
  } catch {
    return undefined;
  }
};

class Run {
  readonly changes: MotionChange[] = [];
  readonly problems: string[] = [];
  private pictures = 0;
  private readonly assets: ReadonlySet<string> | undefined;

  constructor(private readonly options: MotionNormaliseOptions) {
    this.assets = options.assetIds ? new Set(options.assetIds) : undefined;
  }

  note(code: MotionChangeCode, path: string, detail?: string): void {
    this.changes.push(detail === undefined ? { code, path } : { code, path, detail });
  }

  dropUnknown(source: Loose, known: ReadonlySet<string>, path: string): void {
    const extra = Object.keys(source).filter((key) => !known.has(key)).length;
    if (extra > 0) this.note(MotionChangeCode.UnknownFieldDropped, path, `${extra}`);
  }

  text(value: unknown, max: number, path: string): string | undefined {
    if (typeof value !== 'string' && typeof value !== 'number') return undefined;
    const cleaned = cleanText(String(value));
    if (cleaned.changed && typeof value === 'string') {
      this.note(MotionChangeCode.TextCleaned, path);
    }
    if (cleaned.text === '') return undefined;
    const cut = shortenAtWord(cleaned.text, max);
    if (cut.shortened) {
      this.note(MotionChangeCode.TextShortened, path, `${max}`);
    }
    return cut.text;
  }

  asset(value: unknown, path: string): string | undefined {
    if (value === undefined || value === null) return undefined;
    const known =
      typeof value === 'string' &&
      value.length <= MOTION_ASSET_ID_MAX &&
      MOTION_ASSET_ID_PATTERN.test(value) &&
      (this.assets === undefined || this.assets.has(value));
    if (known) return value;
    this.note(MotionChangeCode.AssetDropped, path);
    return undefined;
  }

  items(value: unknown, path: string): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const max = Math.min(this.options.limits.maxTextPerScene, MOTION_MAX_ITEM_LETTERS);
    const out: string[] = [];
    for (const [index, entry] of value.entries()) {
      const text = this.text(entry, max, `${path}[${index}]`);
      if (text !== undefined) out.push(text);
    }
    const kept = out.slice(0, MOTION_MAX_ITEMS);
    if (kept.length !== value.length) {
      this.note(MotionChangeCode.ItemsTrimmed, path, `${value.length}>${kept.length}`);
    }
    return kept.length > 0 ? kept : undefined;
  }

  chart(value: unknown, path: string): MotionChart | undefined {
    if (!isLoose(value)) return undefined;
    this.dropUnknown(value, CHART_KEYS, path);
    const type = enumValue(MotionChartType, value['type']) ?? MotionChartType.Bar;
    const labels = Array.isArray(value['labels']) ? value['labels'] : [];
    const numbers = Array.isArray(value['values']) ? value['values'] : [];
    const points: { label: string; value: number }[] = [];
    const length = Math.min(labels.length, numbers.length, MOTION_CHART_POINTS_MAX);
    for (let index = 0; index < length; index += 1) {
      const label = this.text(
        labels[index],
        MOTION_CHART_LABEL_LETTERS,
        `${path}.labels[${index}]`,
      );
      const raw: unknown = numbers[index];
      const number = typeof raw === 'string' ? Number(raw.replaceAll(',', '').trim()) : raw;
      if (
        label !== undefined &&
        typeof number === 'number' &&
        Number.isFinite(number) &&
        Math.abs(number) <= MOTION_CHART_VALUE_ABS_MAX
      ) {
        points.push({ label, value: number });
      }
    }
    if (points.length !== labels.length || points.length !== numbers.length) {
      this.note(MotionChangeCode.ChartRepaired, path, `${points.length}`);
    }
    if (points.length < MOTION_CHART_POINTS_MIN) return undefined;
    return {
      type,
      labels: points.map((point) => point.label),
      values: points.map((point) => point.value),
    };
  }

  private fillKind(scene: Loose, path: string): MotionSceneKind | undefined {
    const given = enumValue(MotionSceneKind, scene['kind']);
    if (given) return given;
    const guess = guessKind(scene);
    if (guess) this.note(MotionChangeCode.SceneKindRepaired, path, guess);
    return guess;
  }

  scene(raw: unknown, index: number): MotionScene | undefined {
    const path = `scenes[${index}]`;
    if (!isLoose(raw)) {
      this.note(MotionChangeCode.SceneDropped, path, 'not-an-object');
      return undefined;
    }
    this.dropUnknown(raw, SCENE_KEYS, path);
    const kind = this.fillKind(raw, path);
    if (!kind) {
      this.note(MotionChangeCode.SceneDropped, path, 'unknown-kind');
      return undefined;
    }
    const max = this.options.limits.maxTextPerScene;
    const headingMax = Math.min(max, MOTION_MAX_ITEM_LETTERS);
    const seconds = Number(raw['seconds']);
    const value =
      raw['value'] === undefined
        ? undefined
        : this.text(raw['value'], MOTION_MAX_VALUE_LETTERS, `${path}.value`);
    const draft: Partial<MotionScene> = {
      id: typeof raw['id'] === 'string' ? raw['id'] : '',
      seconds: Number.isFinite(seconds) ? seconds : MOTION_SCENE_SECONDS_MIN,
      kind,
      heading: this.text(raw['heading'], headingMax, `${path}.heading`),
      body: this.text(raw['body'], max, `${path}.body`),
      items: this.items(raw['items'], `${path}.items`),
      value,
      chart: this.chart(raw['chart'], `${path}.chart`),
      assetId: this.asset(raw['assetId'], `${path}.assetId`),
      move: enumValue(MotionMove, raw['move']) ?? MOTION_DEFAULT_MOVE,
      say: this.text(raw['say'], max, `${path}.say`),
      icon:
        typeof raw['icon'] === 'string' && MOTION_ICON_PATTERN.test(raw['icon'])
          ? raw['icon']
          : undefined,
    };
    return this.repair(draft, path);
  }

  private repair(draft: Partial<MotionScene>, path: string): MotionScene | undefined {
    let kind = draft.kind ?? MotionSceneKind.Text;
    const usesPicture = kind === MotionSceneKind.Picture || kind === MotionSceneKind.PictureText;
    if (usesPicture && draft.assetId !== undefined) {
      if (this.pictures >= this.options.limits.maxPictures) {
        this.note(MotionChangeCode.AssetDropped, path, 'too-many-pictures');
        draft.assetId = undefined;
      } else {
        this.pictures += 1;
      }
    }
    if (!sceneHasWhatItNeeds(kind, draft)) {
      const text = draft.body !== undefined;
      const title = draft.heading !== undefined;
      if (text || title) {
        const next = text ? MotionSceneKind.Text : MotionSceneKind.Title;
        this.note(MotionChangeCode.SceneDowngraded, path, `${kind}>${next}`);
        kind = next;
      } else {
        this.note(MotionChangeCode.SceneDropped, path, 'missing-content');
        return undefined;
      }
    }
    return {
      id: draft.id ?? '',
      seconds: draft.seconds ?? MOTION_SCENE_SECONDS_MIN,
      kind,
      move: draft.move ?? MOTION_DEFAULT_MOVE,
      ...(draft.heading === undefined ? {} : { heading: draft.heading }),
      ...(draft.body === undefined ? {} : { body: draft.body }),
      ...(draft.items === undefined ? {} : { items: draft.items }),
      ...(draft.value === undefined ? {} : { value: draft.value }),
      ...(draft.chart === undefined ? {} : { chart: draft.chart }),
      ...(draft.assetId === undefined ? {} : { assetId: draft.assetId }),
      ...(draft.say === undefined ? {} : { say: draft.say }),
      ...(draft.icon === undefined ? {} : { icon: draft.icon }),
    };
  }
}

const dropToCount = (scenes: MotionScene[], count: number): number => {
  let dropped = 0;
  while (scenes.length > count) {
    const last = scenes.at(-1);
    scenes.splice(last?.kind === MotionSceneKind.End && scenes.length > 1 ? -2 : -1, 1);
    dropped += 1;
  }
  return dropped;
};

const uniqueIds = (scenes: MotionScene[], run: Run): void => {
  const seen = new Set<string>();
  for (const [index, scene] of scenes.entries()) {
    let id = scene.id;
    if (!MOTION_ID_PATTERN.test(id) || seen.has(id)) {
      id = `s${index + 1}`;
      for (let n = 2; seen.has(id); n += 1) id = `s${index + 1}-${n}`;
      run.note(MotionChangeCode.SceneIdRepaired, `scenes[${index}].id`);
      scene.id = id;
    }
    seen.add(id);
  }
};

const settleSeconds = (scenes: MotionScene[], total: number, run: Run): boolean => {
  const before = scenes.map((scene) => scene.seconds);
  const fit = allocateSeconds(
    before.map((value) => Math.max(MOTION_SCENE_SECONDS_MIN, value)),
    total,
    MOTION_SCENE_SECONDS_MIN,
    MOTION_SCENE_SECONDS_MAX,
  );
  if (!fit) {
    run.problems.push(`${scenes.length} scenes cannot fill ${total} seconds`);
    return false;
  }
  for (const [index, scene] of scenes.entries()) {
    scene.seconds = fit[index] ?? scene.seconds;
  }
  if (fit.some((value, index) => value !== before[index])) {
    run.note(MotionChangeCode.SecondsAdjusted, 'scenes', `${total}`);
  }
  return true;
};

const topLevelValue = <T>(given: unknown, wanted: T, run: Run, path: string): T => {
  const same = typeof given === 'string' ? given.trim().toLowerCase() === wanted : given === wanted;
  if (given !== undefined && !same) {
    run.note(MotionChangeCode.ValueReplaced, path);
  }
  return wanted;
};

export const normaliseMotionSpec = (
  raw: unknown,
  options: MotionNormaliseOptions,
): MotionNormaliseResult => {
  const run = new Run(options);
  const fail = (problem: string): MotionNormaliseResult => ({
    ok: false,
    changes: run.changes,
    problems: [...run.problems, problem],
  });
  const source = parseRaw(raw, run.changes);
  if (!isLoose(source)) return fail('the storyboard is not an object');
  run.dropUnknown(source, TOP_KEYS, '$');
  if (!Array.isArray(source['scenes'])) return fail('the storyboard has no scenes');

  const { limits, totalSeconds } = options;
  const scenes: MotionScene[] = [];
  for (const [index, entry] of (source['scenes'] as unknown[]).entries()) {
    const scene = run.scene(entry, index);
    if (scene) scenes.push(scene);
  }

  const room = Math.min(limits.maxScenes, Math.floor(totalSeconds / MOTION_SCENE_SECONDS_MIN));
  const dropped = dropToCount(scenes, room);
  if (dropped > 0) run.note(MotionChangeCode.SceneDropped, 'scenes', `${dropped} extra`);
  if (scenes.length === 0) return fail('no usable scene is left');
  uniqueIds(scenes, run);
  if (!settleSeconds(scenes, totalSeconds, run)) return fail('the length cannot be met');

  const voiceAssetId = run.asset(source['voiceAssetId'], 'voiceAssetId');
  const musicAssetId = run.asset(source['musicAssetId'], 'musicAssetId');
  const requested = enumValue(MotionStyle, source['style']);
  const style = requested ?? options.style ?? MOTION_DEFAULT_STYLE;
  if (source['style'] !== undefined && !requested)
    run.note(MotionChangeCode.ValueReplaced, 'style');
  const captions = readFlag(source['captions']) ?? MOTION_DEFAULT_CAPTIONS;

  const candidate: MotionSpec = {
    version: MOTION_VERSION,
    shape: topLevelValue(source['shape'], options.shape, run, 'shape'),
    height: topLevelValue(source['height'], options.height, run, 'height'),
    fps: topLevelValue(source['fps'], options.fps, run, 'fps'),
    style,
    language: topLevelValue(source['language'], options.language, run, 'language'),
    scenes,
    captions,
    ...(voiceAssetId === undefined ? {} : { voiceAssetId }),
    ...(musicAssetId === undefined ? {} : { musicAssetId }),
  };
  const checked = motionSpecSchema.safeParse(candidate);
  return checked.success
    ? { ok: true, spec: checked.data, changes: run.changes, problems: run.problems }
    : fail(`the repaired storyboard is still invalid at ${checked.error.issues.length} place(s)`);
};
