import { z } from 'zod';

import {
  GENERIC_AUTH_SCHEME_PATTERN,
  GENERIC_ENCODED_PATH_PATTERN,
  GENERIC_FIELD_PATH_MAX_CHARS,
  GENERIC_FIELD_PATH_MAX_DEPTH,
  GENERIC_FIRST_PAGE_MAX,
  GENERIC_FIXED_MAX_ENTRIES,
  GENERIC_FIXED_VALUE_MAX_CHARS,
  GENERIC_FORBIDDEN_HEADERS,
  GENERIC_FORBIDDEN_NAMES,
  GENERIC_HEADER_NAME_PATTERN,
  GENERIC_MAPPING_VERSION,
  GENERIC_MAX_PAGES_MAX,
  GENERIC_PARAM_NAME_PATTERN,
  GENERIC_PATH_MAX_CHARS,
  GENERIC_PATH_PATTERN,
  GENERIC_PATH_SEGMENT_PATTERN,
  GENERIC_PER_PAGE_MAX,
  GENERIC_STATUS_LIST_MAX,
} from '../constants/generic-http.constants';

/**
 * The mapping of a GENERIC_HTTP provider row (`publicConfig.mapping`, CONTRACTS section 7). It is the
 * only thing that drives the adapter, so it is strict: an unknown key is refused, a field path is a
 * plain dotted property path (never an expression), and no name may reach the prototype chain. It is
 * checked when a provider is saved and again every time the adapter uses it.
 */
const paramName = z
  .string()
  .regex(GENERIC_PARAM_NAME_PATTERN)
  .refine((name) => !GENERIC_FORBIDDEN_NAMES.has(name), 'a reserved name');

const requestPath = z
  .string()
  .max(GENERIC_PATH_MAX_CHARS)
  .regex(GENERIC_PATH_PATTERN)
  .refine((path) => !path.startsWith('//') && !path.includes('..'), 'no dot segments')
  .refine((path) => !GENERIC_ENCODED_PATH_PATTERN.test(path), 'no encoded dot, slash or backslash');

function isPlainDottedPath(path: string): boolean {
  const segments = path.split('.');
  return (
    segments.length <= GENERIC_FIELD_PATH_MAX_DEPTH &&
    segments.every(
      (segment) =>
        GENERIC_PATH_SEGMENT_PATTERN.test(segment) && !GENERIC_FORBIDDEN_NAMES.has(segment),
    )
  );
}

/** A dotted property path such as `results.organic`. Never evaluated: it only names properties. */
const fieldPath = z.string().min(1).max(GENERIC_FIELD_PATH_MAX_CHARS).refine(isPlainDottedPath, {
  message: 'a plain dotted property path',
});
const optionalFieldPath = fieldPath.optional();

const statuses = z
  .array(z.number().int().min(100).max(599))
  .max(GENERIC_STATUS_LIST_MAX)
  .optional();

const requestSchema = z.strictObject({
  method: z.enum(['GET', 'POST']),
  path: requestPath,
  queryParam: paramName,
  countParam: paramName.optional(),
  countMax: z.number().int().min(1).max(GENERIC_PER_PAGE_MAX).optional(),
  countryParam: paramName.optional(),
  languageParam: paramName.optional(),
  freshnessParam: paramName.optional(),
  /** POST only: `ARRAY` sends the parameters as the one object of a JSON array (DataForSEO's task list). Default: the object. */
  bodyShape: z.enum(['OBJECT', 'ARRAY']).optional(),
  fixed: z
    .record(
      paramName,
      z.union([z.string().max(GENERIC_FIXED_VALUE_MAX_CHARS), z.number().finite(), z.boolean()]),
    )
    .refine((fixed) => Object.keys(fixed).length <= GENERIC_FIXED_MAX_ENTRIES, 'too many entries')
    .optional(),
});

const authSchema = z
  .strictObject({
    in: z.enum(['HEADER', 'QUERY', 'NONE']),
    name: z.string().optional(),
    scheme: z.string().regex(GENERIC_AUTH_SCHEME_PATTERN).optional(),
  })
  .superRefine((auth, ctx) => {
    if (auth.in === 'NONE') {
      if (auth.name !== undefined || auth.scheme !== undefined) {
        ctx.addIssue({ code: 'custom', message: 'auth NONE takes no name or scheme' });
      }
      return;
    }
    const name = auth.name ?? '';
    const valid =
      auth.in === 'HEADER'
        ? GENERIC_HEADER_NAME_PATTERN.test(name) &&
          !GENERIC_FORBIDDEN_HEADERS.has(name.toLowerCase())
        : GENERIC_PARAM_NAME_PATTERN.test(name) && !GENERIC_FORBIDDEN_NAMES.has(name);
    if (!valid) {
      ctx.addIssue({
        code: 'custom',
        path: ['name'],
        message: 'a valid, allowed name is required',
      });
    }
    if (auth.in === 'QUERY' && auth.scheme !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['scheme'], message: 'a scheme belongs to a header' });
    }
  });

const responseSchema = z.strictObject({
  /** The list of results. An empty string means the reply itself is the list. */
  itemsPath: z
    .string()
    .max(GENERIC_FIELD_PATH_MAX_CHARS)
    .refine((path) => path === '' || isPlainDottedPath(path), 'a plain dotted property path'),
  fields: z.strictObject({
    title: fieldPath,
    url: fieldPath,
    snippet: optionalFieldPath,
    publishedAt: optionalFieldPath,
  }),
});

const pagingSchema = z
  .strictObject({
    style: z.enum(['NONE', 'PAGE', 'OFFSET', 'PAGES_IN_ONE_CALL']),
    param: paramName.optional(),
    perPage: z.number().int().min(1).max(GENERIC_PER_PAGE_MAX),
    maxPages: z.number().int().min(1).max(GENERIC_MAX_PAGES_MAX),
    firstPage: z.number().int().min(0).max(GENERIC_FIRST_PAGE_MAX).optional(),
  })
  .superRefine((paging, ctx) => {
    if (paging.style === 'NONE') {
      if (paging.param !== undefined || paging.firstPage !== undefined) {
        ctx.addIssue({ code: 'custom', message: 'paging NONE takes no param or firstPage' });
      }
      return;
    }
    if (paging.param === undefined) {
      ctx.addIssue({ code: 'custom', path: ['param'], message: 'this paging style needs a param' });
    }
    if (paging.firstPage !== undefined && paging.style !== 'PAGE') {
      ctx.addIssue({ code: 'custom', path: ['firstPage'], message: 'firstPage is for PAGE only' });
    }
  });

const healthSchema = z.strictObject({
  path: requestPath.optional(),
  query: z.string().min(1).max(GENERIC_FIXED_VALUE_MAX_CHARS),
});

/**
 * Some vendors answer HTTP 200 and put the real outcome in a number inside the reply (DataForSEO's task `status_code`).
 * The number is read at a plain dotted path and compared with these lists; nothing else of the reply is trusted or kept.
 */
const bodyCodeSchema = z.strictObject({
  path: fieldPath,
  outOfCredit: z
    .array(z.number().int().min(0).max(999_999))
    .max(GENERIC_STATUS_LIST_MAX)
    .optional(),
  rateLimited: z
    .array(z.number().int().min(0).max(999_999))
    .max(GENERIC_STATUS_LIST_MAX)
    .optional(),
});

const errorsSchema = z.strictObject({
  outOfCredit: statuses,
  rateLimited: statuses,
  retryable: statuses,
  bodyCode: bodyCodeSchema.optional(),
});

const mappingObject = z
  .strictObject({
    version: z.literal(GENERIC_MAPPING_VERSION),
    request: requestSchema,
    auth: authSchema,
    response: responseSchema,
    paging: pagingSchema,
    errors: errorsSchema.optional(),
    health: healthSchema.optional(),
  })
  .superRefine((mapping, ctx) => {
    const request = mapping.request;
    const names = [
      request.queryParam,
      request.countParam,
      request.countryParam,
      request.languageParam,
      request.freshnessParam,
      mapping.paging.param,
      mapping.auth.in === 'QUERY' ? mapping.auth.name : undefined,
    ].filter((name): name is string => name !== undefined);
    const clash =
      new Set(names).size !== names.length ||
      names.some((name) => Object.hasOwn(request.fixed ?? {}, name));
    if (clash) {
      ctx.addIssue({
        code: 'custom',
        path: ['request'],
        message: 'two parameters share one name',
      });
    }
  });

/** True when no object anywhere in the value has an own key that reaches the prototype chain. */
function hasNoReservedKeys(value: unknown, depth = 0): boolean {
  if (depth > GENERIC_FIELD_PATH_MAX_DEPTH * 2) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.every((item) => hasNoReservedKeys(item, depth + 1));
  }
  if (typeof value !== 'object' || value === null) {
    return true;
  }
  return Reflect.ownKeys(value).every(
    (key) =>
      typeof key === 'string' &&
      !GENERIC_FORBIDDEN_NAMES.has(key) &&
      hasNoReservedKeys(Reflect.get(value, key) as unknown, depth + 1),
  );
}

/** The mapping as it arrives: an own `__proto__`, `prototype` or `constructor` key anywhere is refused before anything else is read. */
export const genericHttpMappingSchema = z
  .unknown()
  .refine((value) => hasNoReservedKeys(value), 'a reserved name')
  .pipe(mappingObject);

export type GenericHttpMapping = z.infer<typeof mappingObject>;
