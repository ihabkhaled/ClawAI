// rules/71: a model is chosen from the chat dropdown. Nobody types one, and no screen builds its own list.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const FRONTEND = fileURLToPath(new URL('../../apps/claw-frontend/src/', import.meta.url));
const HELP =
  'Use components/chat/model-picker.tsx (see skills/pick-a-model-with-the-chat-dropdown.md).';

/** Boxes that may hold such a value, each with the reason it is not a model choice. */
const TYPED_ALLOWED = new Map([
  ['app/(portal)/models/local/page.tsx', 'pulls a new local model that no list holds yet'],
  ['app/(portal)/admin/webhook-deliveries/page.tsx', 'filters the delivery history'],
]);

/** Files that may walk a model list themselves, each with the reason. */
const LIST_ALLOWED = new Map([
  ['components/highlights/highlight-progress.tsx', 'prints the names a job already uses'],
  ['components/marketing/features/features-providers-section.tsx', 'public marketing copy'],
  ['components/observability/explorer/explorer-filters.tsx', 'filters recorded usage'],
  ['components/observability/pages/observability-filter-bar.tsx', 'filters recorded usage'],
]);

const TEXT_BOX = /<(?:Input|Textarea|input|textarea)\b[\s\S]*?\/>/gu;
const BOUND_VALUE = /\bvalue=\{\s*([A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*)/u;
const MODEL_FIELD = /^(?:\w*model(?:id|name|key)?|connector(?:id)?|provider(?:id|name)?|deploymentid)$/iu;
const OWN_LIST = /\b(?:groupedModels|modelOptions|availableModels)\b[\w\s.()=>!'"]{0,80}?\.map\(|\.models\.map\(/u;

export function typedModelBoxes(source) {
  return [...source.matchAll(TEXT_BOX)]
    .map((match) => BOUND_VALUE.exec(match[0])?.[1].split('.').at(-1))
    .filter((field) => field !== undefined && MODEL_FIELD.test(field));
}

export function buildsOwnModelList(source) {
  return OWN_LIST.test(source);
}

function screens(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : screens(path);
    return entry.name.endsWith('.tsx') ? [path] : [];
  });
}

const files = screens(FRONTEND).map((path) => ({
  name: relative(FRONTEND, path).replaceAll('\\', '/'),
  source: readFileSync(path, 'utf8'),
}));

describe('a model is chosen from the chat dropdown (rules/71)', () => {
  it('catches the typed model box the watchdog page shipped with', () => {
    const bad = `<Input dir="ltr" value={form.model} onChange={(e) => onChange({ model: e.target.value })} />`;
    assert.deepEqual(typedModelBoxes(bad), ['model']);
  });

  it('catches a hand-built model list', () => {
    assert.equal(buildsOwnModelList('{ctrl.groupedModels.map((group) => ('), true);
    assert.equal(buildsOwnModelList('{group.models.map((entry) => ('), true);
    assert.equal(buildsOwnModelList('<ModelPicker groups={picker.groups} />'), false);
  });

  it('leaves search boxes, names and prices alone', () => {
    const fine = `<Input value={filters.search} /><Input value={name} /><Input value={state.providerRegex} />`;
    assert.deepEqual(typedModelBoxes(fine), []);
  });

  it('no screen asks anyone to type a model, connector or provider', () => {
    const offenders = files
      .filter((file) => !TYPED_ALLOWED.has(file.name) && typedModelBoxes(file.source).length > 0)
      .map((file) => file.name);
    assert.deepEqual(offenders, [], HELP);
  });

  it('no screen builds its own model list', () => {
    const offenders = files
      .filter((file) => !LIST_ALLOWED.has(file.name) && buildsOwnModelList(file.source))
      .map((file) => file.name);
    assert.deepEqual(offenders, [], HELP);
  });

  it('keeps no allow-list entry that is no longer needed', () => {
    const byName = new Map(files.map((file) => [file.name, file.source]));
    const stale = [
      ...[...TYPED_ALLOWED.keys()].filter(
        (name) => typedModelBoxes(byName.get(name) ?? '').length === 0,
      ),
      ...[...LIST_ALLOWED.keys()].filter((name) => !buildsOwnModelList(byName.get(name) ?? '')),
    ];
    assert.deepEqual(stale, []);
  });
});
