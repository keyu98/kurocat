import hashlib
import json
import re
import sys
from pathlib import Path


def main():
    tag, windows, macos = sys.argv[1:]
    match = re.fullmatch(r"v((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})-hachiware", tag, re.ASCII)
    if not match:
        raise SystemExit(f"Expected a Hachiware release tag, got {tag}")
    version = match[1]
    expected_names = (
        f"KuroCatHachiware-Windows-x64-v{version}.exe",
        f"KuroCatHachiware-macOS-universal-v{version}.app.tar.gz",
    )

    assets = []
    for path, expected in zip(map(Path, (windows, macos)), expected_names):
        if path.name != expected or path.stat().st_size == 0:
            raise SystemExit(f"Expected a non-empty update package named {expected}, got {path}")
        with path.open("rb") as package:
            digest = hashlib.file_digest(package, "sha256").hexdigest()
        assets.append({
            "name": path.name,
            "browser_download_url": f"https://github.com/keyu98/kurocat/releases/download/{tag}/{path.name}",
            "digest": f"sha256:{digest}",
            "size": path.stat().st_size,
        })
    print(json.dumps({"tag_name": tag, "assets": assets}))


if __name__ == "__main__":
    main()
