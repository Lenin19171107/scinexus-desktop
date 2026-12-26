"""Fetch the matching official Windows runtime for local builds."""
import hashlib
import os
from pathlib import Path
import shutil
import tempfile
import urllib.request
import zipfile


VERSION = "2.0.156"
URL = f"https://github.com/synthetic-sciences/openscience/releases/download/v{VERSION}/openscience-windows-x64.zip"
SHA256 = "7f8834215399c1d5655588983788457ac4da8871e1469de197d7ccf155ea70e8"
DEST = Path(__file__).resolve().parents[1] / ".runtime"


def verified(file):
    if not file.is_file():
        return False
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == SHA256


def prepare():
    DEST.mkdir(exist_ok=True)
    archive = DEST / f"openscience-windows-x64-{VERSION}.zip"
    with tempfile.TemporaryDirectory(dir=DEST) as scratch:
        if not verified(archive):
            download = Path(scratch) / "runtime.zip"
            with urllib.request.urlopen(URL, timeout=120) as response, download.open("xb") as output:
                shutil.copyfileobj(response, output)
            if not verified(download):
                raise ValueError("The runtime archive does not match the official release digest.")
            os.replace(download, archive)
        with zipfile.ZipFile(archive) as bundle:
            executable, = [item for item in bundle.infolist() if Path(item.filename).name == "openscience.exe"]
            binary = Path(scratch) / "openscience.exe"
            with bundle.open(executable) as source, binary.open("xb") as output:
                shutil.copyfileobj(source, output)
            os.replace(binary, DEST / binary.name)
    print(f"OpenScience runtime {VERSION} ready")


if __name__ == "__main__":
    prepare()
