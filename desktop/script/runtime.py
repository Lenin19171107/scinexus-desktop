"""Prepare the OpenScience Windows runtime for desktop builds.

Builds OpenScience 2.0.156 from the pinned upstream source archive with
the context-recovery and attachment patches applied. If the patched build cannot run, the official
prebuilt runtime is used as a fallback unless strict mode is requested.
"""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile


VERSION = "2.0.156"
OFFICIAL_URL = (
    f"https://github.com/synthetic-sciences/openscience/releases/download/v{VERSION}/openscience-windows-x64.zip"
)
OFFICIAL_SHA256 = "7f8834215399c1d5655588983788457ac4da8871e1469de197d7ccf155ea70e8"

SOURCE_URL = f"https://github.com/synthetic-sciences/openscience/archive/refs/tags/v{VERSION}.tar.gz"
SOURCE_SHA256 = "f81017eece8d760cd249fcc0dcbaa380072f815d0bd653d9c3baa42684880d4e"

# Matches "packageManager": "bun@1.3.14" in the pinned OpenScience package.json.
BUN_VERSION = "1.3.14"
BUN_URL = f"https://github.com/oven-sh/bun/releases/download/bun-v{BUN_VERSION}/bun-windows-x64.zip"
BUN_SHA256 = "0a0620930b6675d7ba440e81f4e0e00d3cfbe096c4b140d3fff02205e9e18922"

DESKTOP = Path(__file__).resolve().parents[1]
DEST = DESKTOP / ".runtime"
PATCH = Path(__file__).resolve().with_name("context-recovery.patch")
ATTACHMENT_PATCH = Path(__file__).resolve().with_name("attachment-universal.patch")
STAMP = DEST / "runtime-build.json"
EXE = DEST / "openscience.exe"
OFFICIAL_ARCHIVE = DEST / f"openscience-windows-x64-{VERSION}.zip"
SOURCE_ARCHIVE = DEST / f"openscience-{VERSION}.tar.gz"
BUN_ARCHIVE = DEST / f"bun-{BUN_VERSION}.zip"
BUN_EXE = DEST / f"bun-{BUN_VERSION}" / "bun.exe"

SOURCE_ROOT = f"openscience-{VERSION}"
BUILT_EXE = Path("backend/cli/dist/@synsci/openscience-windows-x64/bin/openscience.exe")
PATCH_TEST_FILES = [
    "./test/session/responses-overflow.test.ts",
    "./test/session/wake.test.ts",
    "./test/session/compaction.test.ts",
    "./test/session/retry.test.ts",
    "./test/session/compaction-edge.test.ts",
]
FRONTEND_PATCH_TESTS = [
    "./src/pages/session-context.test.ts",
    "./src/components/prompt-attachment.test.ts",
]

NO_WINDOW = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


def sha256(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def patch_sha256():
    digest = hashlib.sha256()
    for patch in (PATCH, ATTACHMENT_PATCH):
        digest.update(patch.name.encode("utf-8"))
        digest.update(patch.read_bytes())
    return digest.hexdigest()


def verified(file, expected):
    return file.is_file() and sha256(file) == expected


def truthy(value):
    return value.strip().lower() in {"1", "true", "yes", "on"}


def fetch(url, destination, expected, label):
    if verified(destination, expected):
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as scratch:
        download = Path(scratch) / "download"
        request = urllib.request.Request(url, headers={"User-Agent": f"SciNexus-Desktop/{VERSION}"})
        with urllib.request.urlopen(request, timeout=120) as response, download.open("wb") as output:
            shutil.copyfileobj(response, output)
        if not verified(download, expected):
            raise ValueError(f"{label} does not match the pinned SHA-256 digest.")
        os.replace(download, destination)


def run(command, cwd=None, env=None):
    result = subprocess.run(command, cwd=cwd, env=env, creationflags=NO_WINDOW)
    if result.returncode != 0:
        raise RuntimeError(f"{' '.join(map(str, command))} failed with exit code {result.returncode}.")
    return result


def write_stamp(mode, details):
    record = {"version": VERSION, "mode": mode, **details}
    DEST.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DEST) as scratch:
        temporary = Path(scratch) / STAMP.name
        temporary.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        os.replace(temporary, STAMP)


def cached_patched_runtime():
    if not PATCH.is_file() or not ATTACHMENT_PATCH.is_file():
        return False
    try:
        record = json.loads(STAMP.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if not isinstance(record, dict) or record.get("mode") != "patched":
        return False
    if record.get("version") != VERSION or record.get("source_sha256") != SOURCE_SHA256:
        return False
    if record.get("bun_version") != BUN_VERSION or record.get("patch_sha256") != patch_sha256():
        return False
    binary = record.get("binary_sha256")
    return bool(binary) and EXE.is_file() and sha256(EXE) == binary


def install_official():
    DEST.mkdir(parents=True, exist_ok=True)
    fetch(OFFICIAL_URL, OFFICIAL_ARCHIVE, OFFICIAL_SHA256, "The official OpenScience runtime archive")
    with tempfile.TemporaryDirectory(dir=DEST) as scratch:
        with zipfile.ZipFile(OFFICIAL_ARCHIVE) as bundle:
            executable, = [item for item in bundle.infolist() if Path(item.filename).name == "openscience.exe"]
            binary = Path(scratch) / "openscience.exe"
            with bundle.open(executable) as source, binary.open("wb") as output:
                shutil.copyfileobj(source, output)
        os.replace(binary, EXE)
    write_stamp("official", {"binary_sha256": sha256(EXE)})
    print(f"OpenScience runtime {VERSION} ready (official prebuilt; context-recovery.patch is NOT included)")


def bun_version(binary):
    try:
        result = subprocess.run(
            [str(binary), "--version"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            creationflags=NO_WINDOW,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return result.stdout.strip() if result.returncode == 0 else None


@contextmanager
def ascii_safe_bun(binary):
    if str(binary).isascii():
        yield binary
        return
    roots = [
        tempfile.gettempdir(),
        os.environ.get("PUBLIC", ""),
        os.environ.get("ProgramData", ""),
    ]
    for root in roots:
        directory = Path(root) if root else None
        if not directory or not directory.is_dir() or not str(directory).isascii():
            continue
        try:
            scratch = tempfile.TemporaryDirectory(prefix="scx-bun-", dir=directory)
        except OSError:
            continue
        with scratch as staging:
            staged = Path(staging) / "bun.exe"
            shutil.copy2(binary, staged)
            yield staged
            return
    raise RuntimeError(
        "Bun 1.3.14 needs an ASCII executable path for Windows compilation, but no writable ASCII temporary directory was found."
    )


def ensure_bun():
    if BUN_EXE.is_file() and bun_version(BUN_EXE) == BUN_VERSION:
        return BUN_EXE
    system = shutil.which("bun")
    if system:
        version = bun_version(Path(system))
        if version == BUN_VERSION:
            return Path(system)
        print(f"Found Bun {version or 'unknown'} at {system}; OpenScience {VERSION} pins Bun {BUN_VERSION}.")
    if os.name != "nt":
        raise RuntimeError(f"Bun {BUN_VERSION} is not on PATH; install the pinned Bun to build the patched runtime.")
    print(f"Downloading pinned Bun {BUN_VERSION}...")
    fetch(BUN_URL, BUN_ARCHIVE, BUN_SHA256, f"Bun {BUN_VERSION}")
    with tempfile.TemporaryDirectory(dir=DEST) as scratch:
        with zipfile.ZipFile(BUN_ARCHIVE) as bundle:
            executable, = [item for item in bundle.infolist() if PurePosixPath(item.filename).name == "bun.exe"]
            binary = Path(scratch) / "bun.exe"
            with bundle.open(executable) as source, binary.open("wb") as output:
                shutil.copyfileobj(source, output)
        BUN_EXE.parent.mkdir(parents=True, exist_ok=True)
        os.replace(binary, BUN_EXE)
    if bun_version(BUN_EXE) != BUN_VERSION:
        raise RuntimeError(f"The downloaded Bun binary did not report version {BUN_VERSION}.")
    return BUN_EXE


def extract_source(workdir):
    with tarfile.open(SOURCE_ARCHIVE, "r:gz") as bundle:
        for member in bundle.getmembers():
            parts = PurePosixPath(member.name).parts
            if parts == (SOURCE_ROOT,):
                continue
            if len(parts) < 2 or parts[0] != SOURCE_ROOT or ".." in parts:
                raise ValueError(f"Unexpected path in the OpenScience source archive: {member.name}")
            target = workdir.joinpath(*parts[1:])
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            elif member.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.extractfile(member) as source, target.open("wb") as output:
                    shutil.copyfileobj(source, output)


def apply_patch(source, git, patch):
    check = subprocess.run(
        [git, "apply", "--check", str(patch)],
        cwd=source,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        creationflags=NO_WINDOW,
    )
    if check.returncode != 0:
        detail = (check.stderr or check.stdout or "").strip()
        raise ValueError(
            f"{patch.name} does not cleanly apply to OpenScience {VERSION}."
            + (f" {detail}" if detail else "")
        )
    run([git, "apply", str(patch)], cwd=source)
    print(f"Applied {patch.name} to the OpenScience source tree.")


def tests_requested():
    return truthy(os.environ.get("OPENSCIENCE_RUNTIME_TESTS", ""))


def run_patch_checks(bun, source, env):
    if not tests_requested():
        return
    print("Running runtime patch checks...")
    run([str(bun), "run", "--cwd", "backend/cli", "test", *PATCH_TEST_FILES], cwd=source, env=env)
    run([str(bun), "test", *FRONTEND_PATCH_TESTS], cwd=source / "frontend" / "workspace", env=env)


def build_patched_runtime(env):
    for patch in (PATCH, ATTACHMENT_PATCH):
        if not patch.is_file():
            raise FileNotFoundError(f"Missing runtime patch: {patch}")
    git = shutil.which("git")
    if not git:
        raise RuntimeError("git is required to apply context-recovery.patch.")
    bun = ensure_bun()
    DEST.mkdir(parents=True, exist_ok=True)
    fetch(SOURCE_URL, SOURCE_ARCHIVE, SOURCE_SHA256, f"The OpenScience {VERSION} source archive")
    with tempfile.TemporaryDirectory(prefix="scx-runtime-") as scratch:
        source = Path(scratch)
        extract_source(source)
        apply_patch(source, git, PATCH)
        apply_patch(source, git, ATTACHMENT_PATCH)
        with ascii_safe_bun(bun) as build_bun:
            build_env = {**env, "OPENSCIENCE_CHANNEL": "local", "OPENSCIENCE_VERSION": VERSION}
            print(f"Installing OpenScience {VERSION} dependencies with Bun {BUN_VERSION} (frozen lockfile)...")
            run([str(build_bun), "install", "--frozen-lockfile"], cwd=source, env=build_env)
            run_patch_checks(build_bun, source, build_env)
            print(f"Building patched OpenScience {VERSION} runtime for windows-x64...")
            run(
                [str(build_bun), "run", "--cwd", "backend/cli", "build", "--target=windows-x64"],
                cwd=source,
                env=build_env,
            )
        built = source / BUILT_EXE
        if not built.is_file() or built.stat().st_size == 0:
            raise RuntimeError(f"The OpenScience runtime build did not produce {BUILT_EXE.as_posix()}.")
        with tempfile.TemporaryDirectory(dir=DEST) as install:
            temporary = Path(install) / "openscience.exe"
            shutil.copyfile(built, temporary)
            os.replace(temporary, EXE)


def prepare_patched(rebuild):
    if not rebuild and cached_patched_runtime():
        print(f"OpenScience runtime {VERSION} ready (patched, cached)")
        return
    build_patched_runtime(dict(os.environ))
    write_stamp(
        "patched",
        {
            "binary_sha256": sha256(EXE),
            "patch_sha256": patch_sha256(),
            "source_sha256": SOURCE_SHA256,
            "bun_version": BUN_VERSION,
            "checks": tests_requested(),
        },
    )
    print(f"OpenScience runtime {VERSION} ready (patched with context-recovery.patch and attachment-universal.patch)")


def parse_args():
    parser = argparse.ArgumentParser(
        description=f"Build or fetch the OpenScience {VERSION} runtime for SciNexus desktop builds."
    )
    parser.add_argument("--official", action="store_true", help="use the official prebuilt runtime")
    parser.add_argument("--rebuild", action="store_true", help="ignore the cached patched runtime and build again")
    parser.add_argument("--strict", action="store_true", help="fail instead of falling back to the official runtime")
    return parser.parse_args()


def main():
    args = parse_args()
    requested = os.environ.get("OPENSCIENCE_RUNTIME", "").strip().lower()
    if requested not in {"", "patched", "official"}:
        raise ValueError("OPENSCIENCE_RUNTIME must be 'patched' or 'official'.")
    if args.official or requested == "official":
        install_official()
        return
    strict = args.strict or truthy(os.environ.get("OPENSCIENCE_RUNTIME_STRICT", ""))
    try:
        prepare_patched(args.rebuild)
    except Exception as error:
        if strict:
            raise RuntimeError(f"Patched OpenScience runtime {VERSION} build failed: {error}") from error
        print(f"Warning: could not build the patched OpenScience runtime: {error}")
        print("Falling back to the official prebuilt runtime. context-recovery.patch will NOT be included.")
        install_official()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"error: {error}", file=sys.stderr)
        raise SystemExit(1)
