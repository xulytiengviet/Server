"""Install the pinned speech engine and the exact demo it ships with."""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
REV = "6b1e25701c4c990baec95fbc806b9a9e08c3ff00"
DEST = ROOT / ".runtime" / REV
URL = "https://github.com/xulytiengviet/bilavoice2.0.0.git"


def run(*args):
    return subprocess.run(args, cwd=DEST, check=True)


if __name__ == "__main__":
    DEST.mkdir(parents=True, exist_ok=True)
    if not (DEST / ".git").is_dir():
        run("git", "init", "-q")
    if subprocess.run(["git", "cat-file", "-e", REV + "^{commit}"], cwd=DEST,
                      stderr=subprocess.DEVNULL).returncode:
        run("git", "fetch", "--depth=1", URL, REV)
    run("git", "-c", "core.autocrlf=false", "checkout", "--detach", REV)
    run("git", "diff", "--quiet", REV, "--")
    run(sys.executable, "tools/site.py")
    (ROOT / ".runtime" / "version").write_text(REV, encoding="ascii")
