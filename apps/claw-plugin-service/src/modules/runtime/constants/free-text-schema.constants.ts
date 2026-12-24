/** The JSON types that can never hold text we could be asked to carry out. */
export const NO_TEXT_TYPES: readonly string[] = [
  'number',
  'integer',
  'boolean',
  'null',
  'object',
  'array',
];
/** Keywords that hold a list of subschemas; any one of them may be the shape a value takes. */
export const SCHEMA_LIST_KEYWORDS: readonly string[] = ['anyOf', 'oneOf', 'allOf', 'prefixItems'];
/** Keywords that hold a map of name to subschema. */
export const SCHEMA_MAP_KEYWORDS: readonly string[] = [
  'properties',
  'patternProperties',
  'dependentSchemas',
];
/** Keywords that hold one subschema (or `true` / `false`) for values the schema does not name. */
export const SCHEMA_SINGLE_KEYWORDS: readonly string[] = [
  'additionalProperties',
  'additionalItems',
  'unevaluatedProperties',
  'unevaluatedItems',
  'contains',
  'then',
  'else',
];
/** A schema that says nothing about its type must say something about its parts, or it takes anything. */
export const SCHEMA_PART_KEYWORDS: readonly string[] = [
  ...SCHEMA_LIST_KEYWORDS,
  ...SCHEMA_MAP_KEYWORDS,
  ...SCHEMA_SINGLE_KEYWORDS,
  'items',
];
