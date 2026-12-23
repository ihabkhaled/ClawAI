"""Makes the source files of cases/data.mjs with programs that are not ours: openpyxl, pandas, pyarrow, LibreOffice.

  docker run --rm -v "$PWD/scripts/qa/file-studio/fixtures/data:/out" <image with those> python /out/make.py
"""
import datetime as dt
import decimal
import subprocess
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
from openpyxl import Workbook

OUT = Path("/out")


def workbook():
    book = Workbook()
    sales = book.active
    sales.title = "المبيعات"
    sales.append(["المنتج", "Qty", "Price", "Total", "Day", "Seen at", "Paid", "Share"])
    rows = [
        ("شاي", 3, 19.99, dt.date(2024, 1, 5), dt.datetime(2024, 1, 5, 14, 30), True, 0.15),
        ("Coffee", 10, 5.5, dt.date(2023, 12, 31), dt.datetime(2023, 12, 31, 8, 0, 5), False, 0.5),
        ("Sugar", 2, 100, dt.date(2024, 2, 29), dt.datetime(2024, 2, 29, 23, 59, 59), True, 0.35),
    ]
    for at, (name, qty, price, day, seen, paid, share) in enumerate(rows, start=2):
        sales.append([name, qty, price, f"=B{at}*C{at}", day, seen, paid, share])
        sales.cell(at, 8).number_format = "0%"
    hours = book.create_sheet("Hours")
    hours.append(["Who", "Start", "Phone"])
    hours.append(["Mona", dt.time(9, 15), "+201001234567"])
    hours.append(["Omar", dt.time(17, 0), "0100555"])
    return book


book = workbook()
book.save(OUT / "openpyxl-formulas.xlsx")
work = Path("/tmp/made")
work.mkdir(exist_ok=True)
for target, name in (("xlsx", "libreoffice.xlsx"), ("ods", "libreoffice.ods")):
    subprocess.run(
        ["soffice", "--headless", "--convert-to", target, "--outdir", str(work), str(OUT / "openpyxl-formulas.xlsx")],
        check=True,
    )
    (OUT / name).write_bytes((work / f"openpyxl-formulas.{target}").read_bytes())

frame = pd.DataFrame(
    {
        "id": pd.array([1, 2, None], dtype="Int64"),
        "الاسم": ["منى", "Omar", None],
        "amount": [19.99, 5.0, 0.1],
        "day": [dt.date(2024, 1, 5), dt.date(2024, 2, 29), None],
        "seen": pd.to_datetime(["2024-01-05 14:30:00", "2024-02-29 23:59:59", None]),
        "price": [decimal.Decimal("12.50"), decimal.Decimal("0.05"), decimal.Decimal("7.00")],
        "big": [9007199254740993, 2, 3],
        "tags": [["a", "b"], [], ["ج"]],
    }
)
table = pa.Table.from_pandas(frame, preserve_index=False)
for codec in ("snappy", "gzip", "zstd", "brotli", "lz4", "none"):
    pq.write_table(table, OUT / f"pandas-{codec}.parquet", compression=codec)
