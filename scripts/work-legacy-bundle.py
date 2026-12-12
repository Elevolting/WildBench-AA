"""Build a migration preview bundle from explicitly selected UTF-8 text files.

Does not open browser profiles, local storage, databases, or the network.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re

MAX_BYTES = 32 * 1024 * 1024
ORIGIN = re.compile(r"http://(?:localhost|127\.0\.0\.1):(?:3000|31111)\Z")


def bundle(source, origin, pairs):
    source = source.strip()
    if origin:
        if not ORIGIN.fullmatch(origin):
            raise ValueError("Use an explicit local 3000 or 31111 origin.")
        source += " @ " + origin
    # The import UI source field limits hand-entered IDs to 120 characters.
    if not source or source.startswith(" @ ") or len(source.encode("utf-16-le")) // 2 > 120 or "\0" in source:
        raise ValueError("Use a non-empty source identifier of at most 120 characters, including the origin.")
    if not 1 <= len(pairs) <= 128:
        raise ValueError("Provide 1–128 explicit storage-key and file pairs.")
    seen = set()
    entries = []
    raw_total = 0
    for key, path in pairs:
        if not key.strip() or key in seen or "\0" in key or len(key.encode("utf-16-le")) // 2 > 512:
            raise ValueError("Storage keys must be non-empty, unique, and no longer than 512 characters.")
        seen.add(key)
        if not path.is_file() or path.stat().st_size > MAX_BYTES:
            raise ValueError(f"Input is not a regular UTF-8 file within 32 MiB: {path.name}")
        with path.open("rb") as handle:
            data = handle.read(MAX_BYTES - raw_total + 1)
        raw_total += len(data)
        if raw_total > MAX_BYTES:
            raise ValueError("Raw input exceeds 32 MiB; split into separate bundles with the same source identifier.")
        # Decode rather than using read_text(), preserving BOM and newline bytes.
        entries.append({"key": key, "raw": data.decode("utf-8", errors="strict")})
    payload = json.dumps({"source": source, "entries": entries}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(payload) > MAX_BYTES:
        raise ValueError("Bundle encoding exceeds 32 MiB; split into separate bundles with the same source identifier.")
    return payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True)
    parser.add_argument("--origin", help="Optional exact local origin such as http://127.0.0.1:3000")
    parser.add_argument("--entry", nargs=2, metavar=("KEY", "FILE"), action="append", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        payload = bundle(args.source, args.origin, [(key, Path(path)) for key, path in args.entry])
        with args.output.open("xb") as handle:
            handle.write(payload)
    except (OSError, UnicodeError, ValueError) as issue:
        parser.exit(2, f"Migration bundle not created: {issue}\n")
    print(f"{len(args.entry)} entries; {len(payload)} bytes; sha256={hashlib.sha256(payload).hexdigest()}")


if __name__ == "__main__":
    main()
