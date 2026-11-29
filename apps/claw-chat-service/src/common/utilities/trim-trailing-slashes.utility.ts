/**
 * `value` without the `/` characters it ends with: what `value.replace(/\/+$/u, '')`
 * returned, in one pass from the end. The regex retried a run of slashes from
 * every position inside it whenever the run did not reach the end, which took
 * ~17 s on 200,000 characters (2026-11-29 ReDoS triage).
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charAt(end - 1) === '/') {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}
