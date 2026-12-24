"""Opens every output of cases/data.mjs with programs that did not make it. Prints {file: problem} as JSON."""
import csv
import datetime as dt
import io
import json
import sqlite3
import subprocess
import sys
import tomllib
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, "/tmp/py")
import docx
import openpyxl
import pyarrow.parquet as pq
import yaml

OUT = Path(sys.argv[1])
csv.field_size_limit(10**9)


def table(records):
    """Records or lists of records, as rows with their header first."""
    while isinstance(records, dict):
        records = next(iter(records.values()))
    names = list(dict.fromkeys(name for record in records for name in record))
    return [names, *([record.get(name) for name in names] for record in records)]


def delimited(path, delimiter):
    text = path.read_bytes().decode("utf-8-sig")
    return list(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True))


def xml(path):
    root = ET.parse(path).getroot()
    names = list(dict.fromkeys(cell.tag for row in root for cell in row))
    return [names, *([row.findtext(name) for name in names] for row in root)]


def sql(path):
    db = sqlite3.connect(":memory:")
    db.executescript(path.read_text("utf-8"))
    [name] = db.execute("select name from sqlite_master").fetchone()
    found = db.execute(f'select * from "{name}"')
    return [[column[0] for column in found.description], *map(list, found.fetchall())]


def sheet(path):
    book = openpyxl.load_workbook(path)
    for page in book:
        for row in page.iter_rows():
            for cell in row:
                assert cell.data_type != "f", f"{page.title}!{cell.coordinate} is a live formula"
    return [list(row) for row in book.worksheets[0].iter_rows(values_only=True)]


def calc(path):
    """The first sheet as LibreOffice shows it."""
    done = subprocess.run(
        ["soffice", "--headless", "--convert-to", "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,false,false",
         "--outdir", "/tmp/calc", str(path)],
        capture_output=True, text=True, env={"HOME": "/tmp", "PATH": "/usr/bin:/bin"},
    )
    made = Path("/tmp/calc") / f"{path.stem}.csv"
    assert made.exists(), f"LibreOffice cannot open it: {done.stderr[:200]}"
    rows = delimited(made, ",")
    made.unlink()
    return rows


def parquet(path):
    found = pq.read_table(path)
    return [found.column_names, *([row[name] for name in found.column_names] for row in found.to_pylist())]


def text(path):
    words = path.read_text("utf-8")
    assert words.strip(), "empty"
    return None


def html(path):
    words = path.read_text("utf-8")
    assert words.lstrip().lower().startswith("<!doctype html"), words[:60]
    assert "<script" not in words.lower(), "a script"
    return None


def pdf(path):
    assert path.read_bytes().startswith(b"%PDF-"), "not a PDF"
    return None


def word(path):
    assert any(part.text.strip() for part in docx.Document(path).paragraphs), "no text"
    return None


READERS = {
    "csv": lambda path: delimited(path, ","),
    "tsv": lambda path: delimited(path, "\t"),
    "json": lambda path: json.loads(path.read_text("utf-8")),
    "yaml": lambda path: yaml.load(path.read_text("utf-8"), Loader=yaml.BaseLoader),
    "toml": lambda path: tomllib.loads(path.read_text("utf-8")),
    "xml": xml, "sql": sql, "xlsx": sheet, "ods": calc, "parquet": parquet,
    "html": html, "docx": word, "pdf": pdf, "md": text, "txt": text,
}


def spelled(cell):
    """One spelling per value, so 5.00, 5 and '5' agree while '007' stays itself."""
    if cell is None:
        return ""
    if isinstance(cell, dt.datetime):
        return cell.date().isoformat() if cell.time() == dt.time() else cell.isoformat()
    words = str(cell)
    leading_zero = words.lstrip("-").startswith("0") and not words.lstrip("-").startswith("0.") and words != "0"
    try:
        return words if leading_zero or len(words) > 15 else repr(float(words))
    except ValueError:
        return words


def check(output):
    path = OUT / output["file"]
    if "rows" not in output and output["bytes"] > 1_000_000 and "count" not in output:
        return
    got = READERS[output["format"]](path)
    if "rows" not in output and "count" not in output:
        return
    if got and isinstance(got, dict) or isinstance(got[0], dict):
        got = table(got)
    if "count" in output:
        assert len(got) - 1 == output["count"], f"{len(got) - 1} rows"
        return
    tables = [got] + ([calc(path)] if output["format"] == "xlsx" else [])
    want = [[spelled(cell) for cell in row] for row in output["rows"]]
    for found in tables:
        seen = [[spelled(cell) for cell in row] for row in found]
        assert seen == want, f"{seen} is not {want}"


problems = {}
for item in json.loads((OUT / "manifest.json").read_text("utf-8")):
    try:
        check(item)
    except Exception as error:  # noqa: BLE001 - any failure to open the file is the finding
        problems[item["file"]] = f"{item.get('label', '')} {type(error).__name__}: {error}"[:500]
print(json.dumps(problems, ensure_ascii=False))
