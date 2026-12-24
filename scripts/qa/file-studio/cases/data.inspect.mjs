/** Python's own readers, openpyxl, pyarrow, SQLite and LibreOffice open every output (data.check.py). */
export const packages = [
  ...['python3-openpyxl', 'python3-yaml', 'python3-docx', 'python3-pip'],
  'libreoffice-calc-nogui',
];

let problems;

export async function run(output, at, tool) {
  if (problems === undefined) {
    // Debian has no pyarrow package.
    tool('pip', ['install', '-q', '--break-system-packages', '--target', '/tmp/py', 'pyarrow']);
    problems = JSON.parse(
      tool('python3', ['/qa/cases/data.check.py', '/out']).stdout.toString('utf8'),
    );
  }
  if (output.file in problems) throw new Error(problems[output.file]);
}
