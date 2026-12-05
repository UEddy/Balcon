#!/usr/bin/env python3
"""Fail if any tracked text file contains an em dash or an en dash."""

import subprocess
import sys

FORBIDDEN = {"\u2014": "em dash", "\u2013": "en dash"}


def tracked_files():
    out = subprocess.run(["git", "ls-files", "-z"], check=True, capture_output=True).stdout
    return [p for p in out.decode("utf-8").split("\0") if p]


def main():
    found = 0
    for path in tracked_files():
        try:
            with open(path, encoding="utf-8") as f:
                lines = f.read().splitlines()
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            continue
        for n, line in enumerate(lines, 1):
            for ch, name in FORBIDDEN.items():
                if ch in line:
                    print(f"{path}:{n}: {name}")
                    found += 1
    if found:
        print(f"{found} forbidden dash(es) found", file=sys.stderr)
        return 1
    print("No em or en dashes found")
    return 0


if __name__ == "__main__":
    sys.exit(main())
