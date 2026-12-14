"""Rebuild the checked-in SVG export coverage using Python 3 + fontconfig.
Run from the repository root after npm ci: python3 scripts/generate-publication-font-coverage.py
No network or user fonts. Only the pinned Noto Sans SC 400 WOFF2 shards are inspected.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess


def points(ranges):
    result = set()
    for part in ranges:
        ends = part.strip().replace("U+", "").split("-")
        start = int(ends[0].replace("?", "0"), 16)
        end = int(ends[-1].replace("?", "F"), 16)
        result.update(range(start, end + 1))
    return result


def compress(values):
    spans = []
    for n in sorted(values):
        if spans and spans[-1][1] == n - 1:
            spans[-1][1] = n
        else:
            spans.append([n, n])
    return ",".join(f"{a:X}-{b:X}" if b > a else f"{a:X}" for a, b in spans)


def generate(package):
    version = json.loads((package / "package.json").read_text())["version"]
    if version != "5.3.1":
        raise ValueError("Review pinned font version before regenerating.")
    rules = re.findall(r"url\(\./files/noto-sans-sc-([a-z0-9-]+)-400-normal\.woff2\).*?unicode-range:\s*([^;]+);",
                       (package / "400.css").read_text(), re.S)
    files = {face: package / "files" / f"noto-sans-sc-{face}-400-normal.woff2" for face, _ in rules}
    if len(rules) != 101 or len(files) != len(rules):
        raise ValueError("Unexpected Noto Sans SC shard count.")
    cmaps = subprocess.check_output(["fc-query", "--format", r"%{charset}\n", *files.values()], text=True).splitlines()
    if len(cmaps) != len(files) or not all(cmaps):
        raise ValueError("One cmap per face is required.")
    covered = {}
    inventory = []
    for (face, ranges), charset in zip(rules, cmaps):
        requested = points(ranges.split(","))
        actual = points(charset.split())
        inventory.append(face + ":" + ",".join(map(str, sorted(requested))))
        for cp in requested:
            covered[cp] = cp in actual  # the last matching font face wins
    inventory_hash = sha256("\n".join(inventory).encode()).hexdigest()
    excluded = compress(n for n, present in covered.items() if not present)
    hashes = {face: sha256(path.read_bytes()).hexdigest() for face, path in files.items()}
    print(f"{len(files)} faces, {len(covered)} declared points, {sum(covered.values())} covered")
    return (f"// Generated via scripts/generate-publication-font-coverage.py · @fontsource/noto-sans-sc {version}.\n"
            f'export const fontInventorySha = "{inventory_hash}";\n'
            f'export const unsupportedGlyphs = "{excluded}";\n'
            f'export const fontHashes: Readonly<Record<string, string>> = {json.dumps(hashes, indent=2)};\n')


if __name__ == "__main__":
    destination = Path("src/app/builder/studio/publication-svg-coverage.ts")
    destination.write_text(generate(Path("node_modules/@fontsource/noto-sans-sc")), encoding="utf-8")
