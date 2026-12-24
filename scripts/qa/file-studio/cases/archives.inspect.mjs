/** Python's zipfile, tarfile and py7zr, unar and p7zip open every archive the worker packed. */
export const packages = ['python3', 'python3-py7zr', 'unar', 'p7zip-full'];

export async function run({ format, entries, password }, at, tool) {
  // Files taken out of an archive were compared byte for byte by the case itself.
  if (entries === undefined) return;
  tool('python3', [
    '/qa/cases/archives.check.py',
    at,
    format,
    JSON.stringify({ entries, password }),
  ]);
}
