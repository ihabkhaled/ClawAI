/** The month by its name: "05/12" is two days. UTC, so one file has one day whichever server answers. */
export const DAY_FORMAT = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
} as const;

/** The units a size is told in, largest first, and what each is worth. */
// invariant(unit): bytes in the units people read a file size in
export const BYTE_UNITS = [
  ['gigabyte', 1_000_000_000],
  ['megabyte', 1_000_000],
  ['kilobyte', 1_000],
] as const;

// invariant(unit): milliseconds in a minute
export const MS_PER_MINUTE = 60_000;
/** The units an age is told in, largest first, in minutes. */
// invariant(unit): minutes in the units people tell an age in
export const TIME_UNITS = [
  ['day', 1_440],
  ['hour', 60],
  ['minute', 1],
] as const;
