"""Runs inside the reader image: opens every made file with outside programs and judges it.

Every file is read twice: once by a library for its format (content and structure), and once as
pages drawn by LibreOffice, Poppler or Chromium (what a person sees). Sheets of the first pages go
to /out/sheets for the eye.
"""
import csv
import io
import json
import pathlib
import re
import subprocess
import sys
import unicodedata
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import docx
import openpyxl
import pptx
from lxml import etree, html
from PIL import Image

OUT = pathlib.Path("/out")
PAGES = OUT / "pages"
SHEETS = OUT / "sheets"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
RTL = re.compile(r"[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]")
HIDDEN = re.compile(r"[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufe0e\ufe0f]")
PAGE_NUMBER = re.compile(r"^\s*\d+\s*$")
SHEET_PAGES = 4


def fold(text):
    """Text without the differences a reader may add: spaces, shaping forms, invisible marks."""
    return re.sub(r"\s+", "", HIDDEN.sub("", unicodedata.normalize("NFKC", text)))


def words(text):
    return [fold(word) for word in text.split() if fold(word)]


def is_rtl(text):
    letters = [char for char in text if char.isalpha()]
    return sum(bool(RTL.match(char)) for char in letters) * 2 > len(letters)


def switched_on(element):
    """A Word on/off property: present, and not turned off by its value."""
    return element is not None and element.get(f"{W}val") not in ("0", "false", "off")


def run(*command, timeout=180):
    return subprocess.run(command, capture_output=True, timeout=timeout, check=False)


def letters(text):
    """Folded text without its marks: a drawn page stores them before, after or apart from the letter."""
    return "".join(char for char in unicodedata.normalize("NFKD", fold(text)) if not unicodedata.combining(char)
                   and unicodedata.category(char) not in ("Mn", "Mc"))


def follows(haystack, needle, gap=6):
    """Whether every letter of `needle` comes in order, with at most `gap` strangers between two."""
    start = haystack.find(needle[0])
    while start != -1:
        position = start
        for char in needle[1:]:
            position = haystack.find(char, position + 1, position + 2 + gap)
            if position == -1:
                break
        else:
            return True
        start = haystack.find(needle[0], start + 1)
    return False


def has(haystack, needle, visual):
    """
    In drawn pages a line breaks anywhere, right-to-left words are stored in drawing order with the
    letters of a joined pair swapped, and Poppler repeats Thai and Hindi clusters. The exact order
    of the letters is judged in the formats that store text (docx, xlsx, pptx, html, csv).
    """
    if fold(needle) in haystack["folded"]:
        return True
    if not visual:
        return False
    if RTL.search(needle):
        return all(holds(haystack["words"], word) for word in split_words(needle))
    return not needle.isascii() and follows(haystack["letters"], letters(needle))


def holds(found, word):
    """The letters of a word, in any order, and at most two more that a marked letter brought along."""
    wanted = Counter(letters(word))
    return any(
        len(entry) <= sum(wanted.values()) + 2 and not wanted - Counter(entry) for entry in found
    )


def split_words(text):
    return [word for word in re.findall(r"\d+|[^\W\d_]+", unicodedata.normalize("NFKC", HIDDEN.sub("", strip_marks(text))))]


def strip_marks(text):
    return "".join(char for char in text if not unicodedata.combining(char))


def searchable(*texts):
    """Several readings of one page: what one tears apart, another keeps together."""
    text = "\n".join(texts)
    return {
        "folded": fold(text) + "\n" + "\n".join(fold(entry) for entry in texts),
        "letters": letters(text),
        "words": {letters(word) for word in split_words(text)},
    }


# --- one reader per format: visible text and structure problems ---------------------------------


def read_docx(path, case, problems):
    document = docx.Document(str(path))
    lines = []
    for paragraph in document.element.body.iter(f"{W}p"):
        text = "".join(
            node.text or "" if node.tag == f"{W}t" else "\n"
            for node in paragraph.iter(f"{W}t", f"{W}br")
        )
        lines.append(text)
        # A command inside a sentence is Latin and says nothing about the sentence.
        prose = "".join(
            node.text or ""
            for run_ in paragraph.iter(f"{W}r")
            if (fonts := run_.find(f"{W}rPr/{W}rFonts")) is None or fonts.get(f"{W}ascii") != "Consolas"
            for node in run_.iter(f"{W}t")
        )
        bidi = switched_on(paragraph.find(f"{W}pPr/{W}bidi"))
        if is_rtl(prose) != bidi and any(char.isalpha() for char in prose):
            problems.append(f"paragraph direction is wrong: {text[:40]!r}")
    if case["expect"]["rtl"]:
        for table in document.tables:
            if not switched_on(table._tbl.find(f".//{W}bidiVisual")):
                problems.append("an Arabic-script table is laid out left to right")
    return "\n".join(lines)


def read_xlsx(path, case, problems):
    book = openpyxl.load_workbook(path)
    expect = case["expect"]
    if any(name not in book.sheetnames for name in expect.get("sheets", [])):
        problems.append(f"sheets are {book.sheetnames}")
    first = book.worksheets[0]
    if bool(first.sheet_view.rightToLeft) != expect["rtl"]:
        problems.append("the sheet opens in the wrong direction")
    if "rows" in expect:
        rows = [["" if cell is None else cell for cell in row] for row in first.iter_rows(values_only=True)]
        check_rows([[str(cell) for cell in row] for row in rows], expect["rows"], problems, numeric=True)
        if expect["rows"][1][1].isdigit() and expect["rows"][1][1][0] != "0":
            if not isinstance(rows[1][1], (int, float)):
                problems.append("a number is stored as text")
    if any(cell.data_type == "f" for sheet in book for row in sheet.iter_rows() for cell in row):
        problems.append("a cell is a formula")
    return "\n".join(
        str(cell) for sheet in book for row in sheet.iter_rows(values_only=True) for cell in row if cell is not None
    )


def read_pptx(path, case, problems):
    deck = pptx.Presentation(str(path))
    lines = []
    for number, slide in enumerate(deck.slides, 1):
        for paragraph in slide.element.iter(f"{A}p"):
            text = "".join(node.text or "" for node in paragraph.iter(f"{A}t"))
            lines.append(text)
            properties = paragraph.find(f"{A}pPr")
            rtl = properties is not None and properties.get("rtl") == "1"
            if text.strip() and is_rtl(text) and not rtl:
                problems.append(f"slide {number}: right-to-left text without its direction: {text[:40]!r}")
    return "\n".join(lines)


def read_html(path, case, problems):
    page = html.document_fromstring(path.read_bytes().decode("utf-8"))
    if (page.get("dir") == "rtl") != case["expect"]["rtl"]:
        problems.append("the page opens in the wrong direction")
    if case["lang"] != "en" and page.get("lang") != case["lang"]:
        problems.append(f"the page says its language is {page.get('lang')!r}")
    if not page.findtext(".//title"):
        problems.append("the page has no title")
    return page.body.text_content()


def read_csv(path, case, problems):
    raw = path.read_bytes()
    if any(byte > 127 for byte in raw) != raw.startswith(b"\xef\xbb\xbf"):
        problems.append("Excel would not read the letters: the UTF-8 mark is missing")
    rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    if len({len(row) for row in rows}) != 1:
        problems.append("rows have different numbers of cells")
    if "rows" in case["expect"]:
        check_rows(rows, case["expect"]["rows"], problems)
    return "\n".join(cell for row in rows for cell in row)


def read_text(path, case, problems):
    text = path.read_bytes().decode("utf-8")
    if text.strip() != case["content"].strip():
        problems.append("the text is not the text that was written")
    return text


def readings(path):
    """The pages as Poppler reads them by line, by block and by drawing order, page numbers left out."""
    texts = [
        run("pdftotext", *mode, str(path), "-").stdout.decode("utf-8", "replace")
        for mode in (["-layout"], [], ["-raw"])
    ]
    return ["\n".join(line for line in text.splitlines() if not PAGE_NUMBER.match(line)) for text in texts]


def read_pdf(path, case, problems):
    info = run("pdfinfo", str(path)).stdout.decode()
    if "Pages:" not in info:
        problems.append("Poppler cannot open it")
    return "\n".join(readings(path))


def check_rows(rows, expected, problems, numeric=False):
    def same(left, right):
        if left == right:
            return True
        try:
            return numeric and float(left) == float(right)
        except ValueError:
            return False

    if len(rows) != len(expected):
        problems.append(f"{len(rows)} rows, expected {len(expected)}")
    for index, (row, wanted) in enumerate(zip(rows, expected)):
        if len(row) != len(wanted) or not all(same(a, b) for a, b in zip(row, wanted)):
            problems.append(f"row {index + 1} is {row}, expected {wanted}")
            return


READERS = {
    "DOCX": read_docx,
    "XLSX": read_xlsx,
    "PPTX": read_pptx,
    "PDF": read_pdf,
    "HTML": read_html,
    "CSV": read_csv,
    "MD": read_text,
    "TXT": read_text,
}

# --- what a person sees -------------------------------------------------------------------------


def draw(case, path):
    """The file as a PDF drawn by an outside program, or None for plain text."""
    if case["format"] == "PDF":
        return path
    target = PAGES / f"{path.name}.pdf"
    if case["format"] == "HTML":
        run(
            "chromium", "--headless", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer",
            f"--user-data-dir=/tmp/chrome-{path.stem}", f"--print-to-pdf={target}", f"file://{path}",
        )
    elif case["format"] in ("DOCX", "XLSX", "PPTX"):
        folder = PAGES / path.stem
        run(
            "soffice", f"-env:UserInstallation=file:///tmp/lo-{path.stem}", "--headless",
            "--convert-to", "pdf", "--outdir", str(folder), str(path),
        )
        made = folder / f"{path.stem}.pdf"
        if made.exists():
            made.rename(target)
    else:
        return None
    return target if target.exists() else False


def check_drawing(case, drawing, problems):
    expect = case["expect"]
    layout = run("pdftotext", "-layout", str(drawing), "-").stdout.decode("utf-8", "replace")
    lines = [line.strip() for line in layout.splitlines()]
    joined = searchable(*readings(drawing))
    for text in expect["texts"]:
        if case["format"] != "XLSX" and not has(joined, text, True):
            problems.append(f"not visible on the page: {text[:60]!r}")
    for text in expect.get("drawn", []):
        if not has(joined, text, True):
            problems.append(f"hidden in its cell: {text!r}")
    for number, text in expect.get("numbered", []):
        if not any(re.match(rf"^{re.escape(number)}\s*{re.escape(text)}", line) for line in lines):
            problems.append(f"step {number} {text!r} lost its number")
    for group in expect.get("lines", []):
        for text in group:
            wanted = sorted(words(text))
            if not any(sorted(words(line)) == wanted or fold(line)[::-1] == fold(text) for line in lines):
                problems.append(f"does not have its own line: {text!r}")
    fonts = run("pdffonts", str(drawing)).stdout.decode().splitlines()[2:]
    for line in fonts:
        if line.split()[-5:-4] != ["yes"]:
            problems.append(f"font is not embedded: {line}")
    # Words that run off the page are cut when it is printed or shown.
    boxes = run("pdftotext", "-bbox", str(drawing), "-").stdout.decode("utf-8", "replace")
    page = (0.0, 0.0)
    outside = []
    for tag, attributes, text in re.findall(r"<(page|word) ([^>]*)>([^<]*)", boxes):
        sizes = {name: float(value) for name, value in re.findall(r'(\w+)="([-\d.]+)"', attributes)}
        if tag == "page":
            page = (sizes["width"], sizes["height"])
        # The box of an emoji is the one of its whole font, far taller than the picture.
        elif not re.search(r"\w", text):
            continue
        elif sizes["xMin"] < -1 or sizes["yMin"] < -1 or sizes["xMax"] > page[0] + 1 or sizes["yMax"] > page[1] + 1:
            outside.append(text)
    if outside and case["format"] != "XLSX":
        problems.append(f"{len(outside)} words run off the page: {outside[:5]}")


def font_gaps(case):
    """Characters of a PDF that no font of the production image can draw."""
    gaps = []
    for char in sorted(set(HIDDEN.sub("", case["content"]))):
        if char.isspace() or char.isascii():
            continue
        files = run("fc-list", f":charset={ord(char):x}", "file").stdout.decode()
        if "/noto/Noto" not in files:
            gaps.append(f"{char} U+{ord(char):04X}")
    return gaps


def picture(case, drawing):
    folder = PAGES / f"{case['id']}-png"
    folder.mkdir(exist_ok=True)
    run("pdftoppm", "-r", "60", "-l", str(SHEET_PAGES), "-png", str(drawing), str(folder / "p"))
    pages = [Image.open(file).convert("RGB") for file in sorted(folder.glob("*.png"))]
    if not pages:
        return
    sheet = Image.new("RGB", (sum(p.width + 8 for p in pages), max(p.height for p in pages) + 8), "gray")
    left = 4
    for page in pages:
        sheet.paste(page, (left, 4))
        left += page.width + 8
    sheet.save(SHEETS / f"{case['id']}.png")


def judge(case):
    path = OUT / "files" / case["file"]
    problems = []
    try:
        if case["format"] in ("DOCX", "XLSX", "PPTX"):
            with zipfile.ZipFile(path) as package:
                if package.testzip() is not None:
                    problems.append("the package is damaged")
                for name in package.namelist():
                    if name.endswith((".xml", ".rels")):
                        etree.fromstring(package.read(name))
        text = READERS[case["format"]](path, case, problems)
        joined = searchable(text)
        for wanted in case["expect"]["texts"]:
            if not has(joined, wanted, case["format"] == "PDF"):
                problems.append(f"missing text: {wanted[:60]!r}")
        for raw in case["expect"].get("absent", []):
            if raw in text:
                problems.append(f"raw markup is visible: {raw!r}")
        drawing = draw(case, path)
        if drawing is False:
            problems.append("LibreOffice or Chromium could not draw it")
        elif drawing is not None:
            check_drawing(case, drawing, problems)
            picture(case, drawing)
        if case["format"] == "PDF":
            gaps = font_gaps(case)
            if gaps:
                problems.append(f"no font draws {', '.join(gaps)}")
    except Exception as error:  # a reader that cannot open the file is the finding
        problems.append(f"{type(error).__name__}: {error}")
    return case, list(dict.fromkeys(problems))


def main():
    for folder in (PAGES, SHEETS):
        subprocess.run(["rm", "-rf", str(folder)], check=True)
        folder.mkdir()
    manifest = json.loads((OUT / "manifest.json").read_text("utf-8"))
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(judge, manifest))
    failed = [entry for entry in results if entry[1]]
    for case, problems in failed:
        for problem in problems[:8]:
            print(f"FAIL {case['id']}: {problem}")
    print(f"read {len(results)} files with outside programs, {len(results) - len(failed)} right, {len(failed)} wrong")
    return 1 if failed or not results else 0


sys.exit(main())
