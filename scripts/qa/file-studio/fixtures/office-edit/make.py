"""Workbooks from three programs with the formulas of formulas.json, for cases/office-edit.formulas.mjs:

    docker run --rm -v "$PWD:/here" -w /here python:3.13-slim-bookworm sh -c "apt-get update -qq && \
      apt-get install -y -qq libreoffice-calc-nogui >/dev/null && \
      pip install -q openpyxl==3.1.5 XlsxWriter==3.2.9 && python make.py"

openpyxl saves formulas without results, XlsxWriter with a 0 in every one, LibreOffice with the real ones.
"""
import json
import subprocess
from pathlib import Path

import openpyxl
import xlsxwriter

data = json.loads(Path("formulas.json").read_text(encoding="utf8"))
SHEETS = {"Sales": data["sales"], "Tax rates": data["rates"]}


def results(kind):
    """Label, formula, and a formula that reads it."""
    formulas = [item["formula"] if isinstance(item, dict) else item for item in data[kind]]
    return [[f"'{formula}", f"={formula}", f"=B{at}"] for at, formula in enumerate(formulas, 1)]


for kind in ("known", "differs", "unknown"):
    sheets = {**SHEETS, "Results": results(kind)}
    name = f"openpyxl-{kind}.xlsx"
    book = openpyxl.Workbook()
    book.remove(book.active)
    for title, rows in sheets.items():
        sheet = book.create_sheet(title)
        for row in rows:
            sheet.append(row)
    book.save(name)

    with xlsxwriter.Workbook(f"xlsxwriter-{kind}.xlsx") as book:
        for title, rows in sheets.items():
            sheet = book.add_worksheet(title)
            for at, row in enumerate(rows):
                for column, value in enumerate(row):
                    if value is not None:
                        sheet.write(at, column, value)

    if kind == "differs":
        continue
    subprocess.run(["soffice", "--headless", "--convert-to", "xlsx", "--outdir", "made", name], check=True)
    Path("made", name).replace(f"libreoffice-{kind}.xlsx")
Path("made").rmdir()
