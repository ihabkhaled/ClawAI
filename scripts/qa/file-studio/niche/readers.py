"""Opens every file of a niche run with a program ClawAI did not write, and says what it holds.

python readers.py fixtures /w   writes the source documents of the translation cases
python readers.py read /w       reads /w/outputs.json and writes /w/facts.json and /w/png/*.png
"""

import datetime
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile

import pymupdf as fitz
from PIL import Image


def run(*args, cwd=None):
    done = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=240, check=False)
    return done.returncode, done.stdout + done.stderr


def ink(path):
    """How many colours a picture has: 1 means a blank page."""
    with Image.open(path) as image:
        colours = image.convert("RGB").getcolors(1 << 24)
        return {"width": image.width, "height": image.height, "colours": len(colours or [])}


def pdf_facts(path, png):
    with fitz.open(path) as document:
        text = "\n".join(page.get_text() for page in document)
        if len(document) > 0:
            document[0].get_pixmap(dpi=80).save(png)
        return {"pages": len(document), "text": text}


def office(path, png):
    """What LibreOffice draws of a document."""
    with tempfile.TemporaryDirectory() as folder:
        code, log = run("soffice", "--headless", "--convert-to", "pdf", "--outdir", folder, path)
        made = [name for name in os.listdir(folder) if name.endswith(".pdf")]
        if code != 0 or not made:
            raise RuntimeError(f"LibreOffice could not open it: {log[-300:]}")
        facts = pdf_facts(os.path.join(folder, made[0]), png)
        with fitz.open(os.path.join(folder, made[0])) as document:
            page, spans = document[0], []
            for block in page.get_text("dict")["blocks"]:
                for line in block.get("lines", []):
                    spans += line["spans"]
            bold = " ".join(span["text"] for span in spans if "Bold" in span["font"])
            # Which side of the page the first line stands on.
            box = fitz.Rect(spans[0]["bbox"]) if spans else page.rect
            side = "right" if page.rect.width - box.x1 < box.x0 else "left"
        return {"officePages": facts["pages"], "officeText": facts["text"], "drawnBold": bold != "", "firstLine": side}


def read_ics(path, item, _png):
    import icalendar
    import recurring_ical_events

    with open(path, "rb") as file:
        source = file.read()
    # Under a name no program knows, the zone can only come from the file's own VTIMEZONE.
    source = re.sub(rb'(;TZID="?|\nTZID:)', rb"\1X-", source)
    calendar = icalendar.Calendar.from_ical(source)
    events = calendar.walk("VEVENT")
    start, end = item.get("range", ["2026-01-01", "2030-01-01"])
    found = recurring_ical_events.of(calendar).between(
        datetime.datetime.fromisoformat(start), datetime.datetime.fromisoformat(end)
    )

    def stamp(value):
        if isinstance(value, datetime.datetime):
            return value.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
        return value.isoformat()

    return {
        "events": len(events),
        "summaries": [str(event.get("SUMMARY")) for event in events],
        "locations": [str(event.get("LOCATION", "")) for event in events],
        "alarms": len(calendar.walk("VALARM")),
        "zones": [str(zone.get("TZID"))[2:] for zone in calendar.walk("VTIMEZONE")],
        "starts": sorted(stamp(event["DTSTART"].dt) for event in found),
        "ends": sorted(stamp(event["DTEND"].dt) for event in found),
        "text": "\n".join(str(event.get("DESCRIPTION", "")) for event in events),
    }


def read_vcf(path, _item, _png):
    import vobject

    cards = []
    with open(path, encoding="utf-8", newline="") as file:
        for card in vobject.readComponents(file.read()):
            cards.append(
                {
                    "name": card.fn.value,
                    "given": card.n.value.given,
                    "family": card.n.value.family,
                    "phones": [tel.value for tel in card.contents.get("tel", [])],
                    "emails": [mail.value for mail in card.contents.get("email", [])],
                    "org": card.org.value[0] if "org" in card.contents else "",
                    "url": card.url.value if "url" in card.contents else "",
                    "street": card.adr.value.street if "adr" in card.contents else "",
                    "note": card.note.value if "note" in card.contents else "",
                }
            )
    return {"cards": cards, "text": json.dumps(cards, ensure_ascii=False)}


def read_srt(path, _item, _png):
    import pysrt

    cues = pysrt.open(path, encoding="utf-8")
    return {
        "cues": len(cues),
        "times": [[cue.start.ordinal, cue.end.ordinal] for cue in cues],
        "text": "\n".join(cue.text for cue in cues),
    }


def read_vtt(path, _item, _png):
    import html

    import webvtt

    def ms(stamp):
        *hours, minutes, seconds = stamp.split(":")
        return round(((int(hours[0]) if hours else 0) * 60 + int(minutes)) * 60000 + float(seconds) * 1000)

    cues = webvtt.read(path)
    return {
        "cues": len(cues),
        "times": [[ms(cue.start), ms(cue.end)] for cue in cues],
        "text": html.unescape("\n".join(cue.text for cue in cues)),
    }


def read_ipynb(path, _item, _png):
    import nbformat
    from nbclient import NotebookClient

    book = nbformat.read(path, as_version=4)
    nbformat.validate(book)
    stored = sum(len(cell.get("outputs", [])) for cell in book.cells)
    source = "\n".join(cell.source for cell in book.cells)
    facts = {"cells": [cell.cell_type for cell in book.cells], "storedOutputs": stored}
    facts["kernel"] = book.metadata.get("kernelspec", {}).get("name")
    if book.metadata.get("language_info", {}).get("name") == "python":
        NotebookClient(book, timeout=60).execute()
        shown = [out.get("text", "") for c in book.cells for out in c.get("outputs", [])]
        facts["ran"] = "".join(shown)
    return {**facts, "text": source}


def read_tex(path, _item, png):
    with tempfile.TemporaryDirectory() as folder:
        args = ("xelatex", "-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape")
        code, log = run(*args, f"-output-directory={folder}", path, cwd=folder)
        if code != 0:
            raise RuntimeError(f"XeLaTeX stopped: {log[-600:]}")
        name = os.path.splitext(os.path.basename(path))[0]
        facts = pdf_facts(os.path.join(folder, f"{name}.pdf"), png)
        with open(os.path.join(folder, f"{name}.log"), encoding="utf-8", errors="replace") as file:
            missing = file.read().count("Missing character")
        return {**facts, "missingCharacters": missing}


def read_epub(path, _item, png):
    import ebooklib
    from ebooklib import epub

    code, log = run("java", "-jar", "/usr/share/java/epubcheck.jar", path)
    book = epub.read_epub(path)
    with fitz.open(path) as document:
        text = "\n".join(page.get_text() for page in document)
        page = document[min(1, len(document) - 1)] if len(document) > 1 else document[0]
        page.get_pixmap(dpi=110).save(png)
    titles = [link.title for link in book.toc if hasattr(link, "title")]
    pages = [part.get_content().decode() for part in book.get_items_of_type(ebooklib.ITEM_DOCUMENT)]
    return {
        "epubcheck": code,
        "problems": [line for line in log.splitlines() if re.match(r"(ERROR|FATAL|WARNING)", line)][:5],
        "title": book.title,
        "language": book.get_metadata("DC", "language")[0][0],
        "direction": book.direction or "ltr",
        "toc": titles,
        "chapters": len(book.spine),
        "tables": sum(part.count("<table") for part in pages),
        "text": text,
    }


def read_odt(path, _item, png):
    from odf import teletype
    from odf.opendocument import load
    from odf.table import Table
    from odf.text import H, List, P

    document = load(path)
    headings = document.getElementsByType(H)
    lines = [teletype.extractText(node) for node in headings + document.getElementsByType(P)]
    return {
        "headings": [teletype.extractText(node) for node in headings],
        "tables": len(document.getElementsByType(Table)),
        "lists": len(document.getElementsByType(List)),
        "text": "\n".join(lines),
        **office(path, png),
    }


def read_rtf(path, _item, png):
    from striprtf.striprtf import rtf_to_text

    with open(path, encoding="ascii") as file:
        text = rtf_to_text(file.read())
    return {"text": text, **office(path, png)}


def read_stl(path, _item, png):
    import numpy
    import trimesh
    from PIL import ImageDraw

    mesh = trimesh.load(path, file_type="stl")
    # A plain shaded drawing, nearest face last: enough to see holes and flipped walls.
    turn = numpy.array([[0.87, -0.5, 0], [0.25, 0.43, 0.87], [-0.43, -0.75, 0.5]])
    points = mesh.vertices @ turn.T
    low, high = points.min(axis=0), points.max(axis=0)
    scale = 560 / max(high[0] - low[0], high[1] - low[1])
    picture = Image.new("RGB", (600, 600), "white")
    draw = ImageDraw.Draw(picture)
    normals = mesh.face_normals @ turn.T
    for face in numpy.argsort(points[mesh.faces][:, :, 2].mean(axis=1)):
        if normals[face][2] <= 0:
            continue
        shape = [(20 + (x - low[0]) * scale, 580 - (y - low[1]) * scale) for x, y, _ in points[mesh.faces[face]]]
        shade = int(70 + 170 * abs(normals[face][2]))
        draw.polygon(shape, fill=(shade, shade, 255), outline=(60, 60, 90))
    picture.save(png)
    return {
        "watertight": bool(mesh.is_watertight),
        "volume": round(float(mesh.volume), 1),
        "size": [round(float(side), 2) for side in mesh.extents],
        "bodies": len(mesh.split()),
        "text": "",
    }


def barcodes(png):
    done = subprocess.run(
        ["zbarimg", "--quiet", png], capture_output=True, text=True, timeout=60, check=False
    )
    return [line for line in done.stdout.splitlines() if ":" in line]


def read_svg(path, _item, png):
    from lxml import etree

    root = etree.parse(path).getroot()
    code, log = run("rsvg-convert", "-z", "2", "-b", "white", "-o", png, path)
    if code != 0:
        raise RuntimeError(f"librsvg could not draw it: {log}")
    return {"root": etree.QName(root).localname, **ink(png), "codes": barcodes(png), "text": ""}


def read_png(path, _item, png):
    with Image.open(path) as image:
        image.verify()
    with Image.open(path) as image:
        image.convert("RGB").save(png)
    return {**ink(png), "codes": barcodes(png), "text": ""}


def read_pdf(path, _item, png):
    facts = pdf_facts(path, png)
    return {**facts, **ink(png)}


def read_zip(path, _item, _png):
    with zipfile.ZipFile(path) as archive:
        bad = archive.testzip()
        names = sorted(archive.namelist())
        text = "\n".join(archive.read(name).decode("utf-8") for name in names)
    return {"damaged": bad, "names": names, "text": text}


def read_docx(path, _item, png):
    import docx

    document = docx.Document(path)
    runs = [run for paragraph in document.paragraphs for run in paragraph.runs]
    cells = [cell.text for table in document.tables for row in table.rows for cell in row.cells]
    heads = [p.text for section in document.sections for p in section.header.paragraphs]
    return {
        "paragraphs": [paragraph.text for paragraph in document.paragraphs],
        "bold": [run.text for run in runs if run.bold],
        "cells": cells,
        "headers": heads,
        "text": "\n".join([*(p.text for p in document.paragraphs), *cells, *heads]),
        **office(path, png),
    }


def read_xlsx(path, _item, png):
    import openpyxl

    book = openpyxl.load_workbook(path)
    rows = {sheet.title: [[cell.value for cell in row] for row in sheet.rows] for sheet in book}
    return {
        "rows": rows,
        "rtl": [bool(sheet.sheet_view.rightToLeft) for sheet in book],
        "text": json.dumps(rows, ensure_ascii=False, default=str),
        **office(path, png),
    }


def read_pptx(path, _item, png):
    from pptx import Presentation

    slides = []
    for slide in Presentation(path).slides:
        texts = [shape.text_frame.text for shape in slide.shapes if shape.has_text_frame]
        for shape in slide.shapes:
            if shape.has_table:
                texts += [cell.text for row in shape.table.rows for cell in row.cells]
        notes = slide.notes_slide.notes_text_frame.text if slide.has_notes_slide else ""
        slides.append({"texts": texts, "notes": notes})
    return {"slides": slides, "text": json.dumps(slides, ensure_ascii=False), **office(path, png)}


def read_txt(path, _item, _png):
    with open(path, encoding="utf-8", newline="") as file:
        return {"text": file.read()}


READERS = {name[5:]: reader for name, reader in list(globals().items()) if name.startswith("read_")}
READERS["md"] = read_txt


def read_all(folder):
    with open(os.path.join(folder, "outputs.json"), encoding="utf-8") as file:
        outputs = json.load(file)
    os.makedirs(os.path.join(folder, "png"), exist_ok=True)
    facts = {}
    for item in outputs:
        path = os.path.join(folder, "files", item["file"])
        png = os.path.join(folder, "png", f"{item['file']}.png")
        try:
            facts[item["file"]] = READERS[item["format"]](path, item.get("read") or {}, png)
        except Exception as error:  # noqa: BLE001 - every reader failure is a finding
            facts[item["file"]] = {"unreadable": f"{type(error).__name__}: {error}"[:900]}
    with open(os.path.join(folder, "facts.json"), "w", encoding="utf-8") as file:
        json.dump(facts, file, ensure_ascii=False, indent=1)


def fixtures(folder):
    import docx
    import openpyxl
    from docx.shared import Pt
    from openpyxl.styles import Font
    from pptx import Presentation
    from pptx.util import Inches

    os.makedirs(os.path.join(folder, "fixtures"), exist_ok=True)

    def at(name):
        return os.path.join(folder, "fixtures", name)

    document = docx.Document()
    document.sections[0].header.paragraphs[0].text = "Quarterly report"
    document.add_heading("Sales summary", 1)
    line = document.add_paragraph("Sales grew by ")
    line.add_run("12 percent").bold = True
    line.add_run(" in Cairo.")
    big = document.add_paragraph().add_run("Big italic line")
    big.italic, big.font.size = True, Pt(26)
    document.add_paragraph("Read https://claw-ai.co/report first.", style="List Bullet")
    document.add_paragraph("Then call the client.", style="List Bullet")
    table = document.add_table(2, 2, style="Table Grid")
    for cell, text in zip((c for row in table.rows for c in row.cells), ["City", "Total", "Cairo", "1500"]):
        cell.text = text
    document.add_paragraph("2026-12-22")
    document.save(at("report.docx"))

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = "Sales"
    for row in [["City", "Total"], ["Cairo", 1500], ["Paris", 900], ["Sum", "=SUM(B2:B3)"]]:
        sheet.append(row)
    sheet["A1"].font = Font(bold=True)
    book.save(at("sales.xlsx"))

    deck = Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Our plan"
    slide.placeholders[1].text = "Open two shops\nHire ten people"
    slide.notes_slide.notes_text_frame.text = "Speak slowly here."
    second = deck.slides.add_slide(deck.slide_layouts[5])
    second.shapes.title.text = "Budget"
    grid = second.shapes.add_table(2, 2, Inches(1), Inches(2), Inches(6), Inches(1.5)).table
    for index, text in enumerate(["Item", "Cost", "Rent", "4000"]):
        grid.cell(index // 2, index % 2).text = text
    deck.save(at("plan.pptx"))


if __name__ == "__main__":
    {"read": read_all, "fixtures": fixtures}[sys.argv[1]](sys.argv[2])
