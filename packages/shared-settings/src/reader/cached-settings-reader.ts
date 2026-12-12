import {
  MILLISECONDS_PER_SECOND,
  SETTING_DEFAULT_TTL_SECONDS,
  SETTING_FAILURE_LOG_INTERVAL_MS,
  SETTING_METRIC_INVALID,
  SETTING_METRIC_LOAD_FAILURES,
  SETTING_METRIC_STALE_SECONDS,
  SETTING_RETRY_SECONDS,
  SETTING_TTL_JITTER_RATIO,
} from '../constants/setting.constants';
import { SettingFailMode, type SettingType } from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingSource } from '../enums/setting-state.enum';
import { SettingsError } from '../errors/settings.error';
import type {
  AnySettingDefinition,
  SettingDefinition,
  SettingRelation,
  SettingValue,
  SettingValueByType,
} from '../types/setting-definition.types';
import type {
  CachedSettingsReaderOptions,
  SettingInspection,
  SettingsLoadedVersion,
  StoredSettingRow,
} from '../types/setting-reader.types';
import { hashSettingText } from '../utilities/setting-hash.utility';
import { describeRelation, findRelationViolations } from '../utilities/setting-relations.utility';
import { validateValue } from '../utilities/setting-value.utility';

type Entry = SettingInspection & { expiresAt: number };

/**
 * Serves settings from memory. The whole table is loaded in one query (single-flight), every
 * `get` is synchronous, and a reload happens in the background once a key's lifetime is over.
 *
 * It never invents a value. A stored value that fails validation is NOT clamped: the reader
 * keeps the last valid value it had, else the registry default, counts `settings_invalid{key}`
 * and logs once. A broken relation sends both keys back to their defaults. When the load fails
 * it keeps serving the last good table indefinitely, counts `settings_stale_seconds` and logs
 * at most once a minute. Before any load has worked a key serves its default, or throws when
 * its failMode is `refuse`.
 */
export class CachedSettingsReader {
  private readonly definitions = new Map<string, AnySettingDefinition>();
  private readonly relations: SettingRelation[] = [];
  private readonly loggedInvalid = new Map<string, string>();
  private readonly createdAt: number;
  private readonly random: () => number;
  private readonly defaultTtlSeconds: number;
  private readonly retrySeconds: number;
  private entries = new Map<string, Entry>();
  private inflight: Promise<boolean> | null = null;
  private loadedAt: number | null = null;
  private nextAttemptAt = 0;
  private lastFailureLogAt: number | null = null;
  private rowCount = 0;
  private maxVersion = 0;
  private fingerprint = '';
  private failing = false;

  constructor(private readonly options: CachedSettingsReaderOptions) {
    for (const registry of options.registries) {
      for (const definition of registry.definitions) {
        if (this.definitions.has(definition.key)) {
          throw new SettingsError(
            SettingErrorCode.DefinitionInvalid,
            `The key "${definition.key}" is in more than one registry`,
            definition.key,
          );
        }
        this.definitions.set(definition.key, definition);
      }
      this.relations.push(...registry.relations);
    }
    this.createdAt = options.clock.now();
    this.random = options.random ?? Math.random;
    this.defaultTtlSeconds = options.defaultTtlSeconds ?? SETTING_DEFAULT_TTL_SECONDS;
    this.retrySeconds = options.retrySeconds ?? SETTING_RETRY_SECONDS;
  }

  /** The current value of a defined setting. Synchronous; starts a background reload when due. */
  get<T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T];
  get(key: string): SettingValue;
  get(target: string | { key: string }): SettingValue {
    return this.resolve(typeof target === 'string' ? target : target.key);
  }

  /** Value, where it came from and its version; for health pages and tests. */
  inspect(key: string): SettingInspection {
    const definition = this.definitionOf(key);
    const entry = this.entries.get(key);
    return entry === undefined
      ? { value: definition.default, source: SettingSource.Default, version: 0 }
      : { value: entry.value, source: entry.source, version: entry.version };
  }

  /** Loads the table now. Resolves true on success, false on failure (never rejects). */
  refresh(): Promise<boolean> {
    this.inflight ??= this.runLoad().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** Resolves once a load has worked at least once; the call a service makes on boot. */
  async ensureLoaded(): Promise<boolean> {
    return this.loadedAt === null ? this.refresh() : true;
  }

  /**
   * Marks keys (all when none are named) stale and reloads. A reload already in flight may have
   * read the table before the change that prompted this, so a fresh one follows it.
   */
  invalidate(keys?: readonly string[]): Promise<boolean> {
    for (const [key, entry] of this.entries) {
      if (keys === undefined || keys.includes(key)) {
        entry.expiresAt = 0;
      }
    }
    this.nextAttemptAt = 0;
    const pending = this.inflight;
    return pending === null ? this.refresh() : pending.then(() => this.refresh());
  }

  /** What a health endpoint reports about the table state this process serves. */
  loadedVersion(): SettingsLoadedVersion {
    const now = this.options.clock.now();
    const stale = this.failing
      ? (now - (this.loadedAt ?? this.createdAt)) / MILLISECONDS_PER_SECOND
      : 0;
    return {
      loadedAt: this.loadedAt,
      rowCount: this.rowCount,
      maxVersion: this.maxVersion,
      fingerprint: this.fingerprint,
      staleSeconds: stale,
      invalidKeys: [...this.entries]
        .filter(([, entry]) => entry.source === SettingSource.InvalidStored)
        .map(([key]) => key),
    };
  }

  private definitionOf(key: string): AnySettingDefinition {
    const definition = this.definitions.get(key);
    if (definition === undefined) {
      throw new SettingsError(SettingErrorCode.UnknownKey, `Unknown setting "${key}"`, key);
    }
    return definition;
  }

  private resolve(key: string): SettingValue {
    const definition = this.definitionOf(key);
    const entry = this.entries.get(key);
    this.reloadWhenDue(entry);
    if (entry !== undefined) {
      return entry.value;
    }
    if (definition.failMode === SettingFailMode.Refuse) {
      throw new SettingsError(
        SettingErrorCode.Unavailable,
        `Setting "${key}" cannot be served before the settings table has loaded`,
        key,
      );
    }
    return definition.default;
  }

  private reloadWhenDue(entry: Entry | undefined): void {
    const now = this.options.clock.now();
    if (this.inflight !== null || now < this.nextAttemptAt) {
      return;
    }
    if (entry === undefined || now >= entry.expiresAt) {
      void this.refresh();
    }
  }

  private jitter(base: number): number {
    return base * (1 + (this.random() * 2 - 1) * SETTING_TTL_JITTER_RATIO);
  }

  private async runLoad(): Promise<boolean> {
    let rows: StoredSettingRow[];
    try {
      rows = await this.options.load();
    } catch (error) {
      this.onLoadFailure(error);
      return false;
    }
    this.apply(rows);
    return true;
  }

  private onLoadFailure(error: unknown): void {
    const now = this.options.clock.now();
    this.failing = true;
    this.nextAttemptAt = now + this.jitter(this.retrySeconds * MILLISECONDS_PER_SECOND);
    this.options.metrics.increment(SETTING_METRIC_LOAD_FAILURES);
    this.options.metrics.gauge(
      SETTING_METRIC_STALE_SECONDS,
      (now - (this.loadedAt ?? this.createdAt)) / MILLISECONDS_PER_SECOND,
    );
    if (
      this.lastFailureLogAt === null ||
      now - this.lastFailureLogAt >= SETTING_FAILURE_LOG_INTERVAL_MS
    ) {
      this.lastFailureLogAt = now;
      const reason = error instanceof Error ? error.message : 'unknown error';
      const serving = this.loadedAt === null ? 'registry defaults' : 'the last good values';
      this.options.logger.error(`settings load failed, serving ${serving}: ${reason}`);
    }
  }

  private apply(rows: readonly StoredSettingRow[]): void {
    const now = this.options.clock.now();
    const byKey = new Map(rows.map((row): [string, StoredSettingRow] => [row.key, row]));
    const next = new Map<string, Entry>();
    for (const definition of this.definitions.values()) {
      next.set(definition.key, this.resolveEntry(definition, byKey.get(definition.key), now));
    }
    this.enforceRelations(next);
    this.forgetRecovered(next);
    this.entries = next;
    this.loadedAt = now;
    this.failing = false;
    this.nextAttemptAt = 0;
    this.rowCount = rows.length;
    this.maxVersion = rows.reduce((highest, row) => Math.max(highest, row.version), 0);
    this.fingerprint = hashSettingText(
      rows
        .map((row) => `${row.key}:${row.version}`)
        .sort()
        .join('|'),
    );
    this.options.metrics.gauge(SETTING_METRIC_STALE_SECONDS, 0);
  }

  private expiryFor(definition: AnySettingDefinition, now: number): number {
    const seconds = definition.ttlSeconds ?? this.defaultTtlSeconds;
    return now + this.jitter(seconds * MILLISECONDS_PER_SECOND);
  }

  private resolveEntry(
    definition: AnySettingDefinition,
    row: StoredSettingRow | undefined,
    now: number,
  ): Entry {
    const expiresAt = this.expiryFor(definition, now);
    if (row === undefined) {
      return { value: definition.default, source: SettingSource.Default, version: 0, expiresAt };
    }
    const parsed = validateValue(definition, row.value);
    if (parsed.ok) {
      return { value: parsed.value, source: SettingSource.Stored, version: row.version, expiresAt };
    }
    this.reportInvalid(definition.key, row.value, parsed.message);
    const previous = this.entries.get(definition.key);
    return {
      value: previous?.value ?? definition.default,
      source: SettingSource.InvalidStored,
      version: previous?.version ?? 0,
      expiresAt,
    };
  }

  private reportInvalid(key: string, signature: string, detail: string): void {
    this.options.metrics.increment(SETTING_METRIC_INVALID, { key });
    if (this.loggedInvalid.get(key) !== signature) {
      this.loggedInvalid.set(key, signature);
      this.options.logger.warn(
        `setting "${key}" holds an invalid value and is not used: ${detail}`,
      );
    }
  }

  private enforceRelations(entries: Map<string, Entry>): void {
    for (let pass = 0; pass <= this.relations.length; pass += 1) {
      const values = new Map<string, SettingValue>(
        [...entries].map(([key, entry]): [string, SettingValue] => [key, entry.value]),
      );
      const broken = findRelationViolations(this.relations, values);
      if (broken.length === 0) {
        return;
      }
      for (const relation of broken) {
        this.revertPair(entries, relation);
      }
    }
  }

  private revertPair(entries: Map<string, Entry>, relation: SettingRelation): void {
    for (const key of [relation.left, relation.right]) {
      const entry = entries.get(key);
      const definition = this.definitions.get(key);
      if (
        entry !== undefined &&
        definition !== undefined &&
        entry.source !== SettingSource.Default
      ) {
        entries.set(key, {
          ...entry,
          value: definition.default,
          source: SettingSource.InvalidStored,
        });
        this.reportInvalid(
          key,
          `relation:${describeRelation(relation)}`,
          describeRelation(relation),
        );
      }
    }
  }

  /** A key that is valid again may be logged again if it breaks again. */
  private forgetRecovered(entries: ReadonlyMap<string, Entry>): void {
    for (const key of [...this.loggedInvalid.keys()]) {
      if (entries.get(key)?.source !== SettingSource.InvalidStored) {
        this.loggedInvalid.delete(key);
      }
    }
  }
}
