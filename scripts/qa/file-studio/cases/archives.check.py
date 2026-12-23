"""Opens one output of cases/archives.mjs with programs the worker does not have and compares names and bytes."""
import hashlib
import json
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

import py7zr

path, form = sys.argv[1:3]
facts = json.loads(sys.argv[3])
password = facts.get("password")


def unzipped():
    with zipfile.ZipFile(path) as book:
        files = [info for info in book.infolist() if not info.is_dir()]
        for info in files:
            # Without the flag Windows reads the name in its own code page.
            assert info.filename.isascii() or info.flag_bits & 0x800, "a name without the UTF-8 flag"
        if password:
            assert all(info.flag_bits & 1 for info in files), "a file without the lock"
            return on_disk("7z", "x", "-y", f"-p{password}", "-o{folder}", path)
        assert all(info.external_attr >> 16 == 0o100644 for info in files), "not a plain file"
        return {info.filename: book.read(info) for info in files}


def on_disk(*command):
    """What another program unpacks: Python has no AES for ZIP, and py7zr no emoji names."""
    with tempfile.TemporaryDirectory() as folder:
        command = [part.replace("{folder}", folder) for part in command]
        subprocess.run(command, check=True, capture_output=True)
        files = [place for place in Path(folder).rglob("*") if place.is_file()]
        return {str(place.relative_to(folder)): place.read_bytes() for place in files}


def untarred():
    with tarfile.open(path) as book:
        members = book.getmembers()
        assert all(member.isfile() and member.mode == 0o644 for member in members), "not a plain file"
        return {member.name: book.extractfile(member).read() for member in members}


def unpacked():
    if not password:
        return on_disk("unar", "-q", "-nr", "-D", "-o", "{folder}", path)
    try:
        with py7zr.SevenZipFile(path) as book:
            raise AssertionError(f"names show without the password: {book.getnames()}")
    except py7zr.exceptions.PasswordRequired:
        pass
    with py7zr.SevenZipFile(path, password=password) as book:
        return {name: body.read() for name, body in book.readall().items()}


found = {"zip": unzipped, "7z": unpacked}.get(form, untarred)()
found = {name: hashlib.sha256(body).hexdigest() for name, body in found.items()}
assert found == facts["entries"], f"holds {sorted(found)}"
