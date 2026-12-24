"""Verify the bundle tool using synthetic text only."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

with TemporaryDirectory() as temp:
    scratch = Path(temp)
    raw = b'\xef\xbb\xbf{"title":"bad"\r\n'
    selected = scratch / "broken.json"
    selected.write_bytes(raw)
    (scratch / "unselected.json").write_text("canary", encoding="utf-8")
    output = scratch / "bundle.json"
    cmd = [
        sys.executable, str(Path(__file__).with_name("work-legacy-bundle.py")),
        "--source", "QA Chromium", "--origin", "http://127.0.0.1:31111",
        "--output", str(output),
    ]
    entry = ["--entry", "aa-builder-matrix-v2:work-broken", str(selected)]
    subprocess.run(cmd + entry, check=True)
    before = output.read_bytes()
    result = json.loads(before)
    assert result["source"] == "QA Chromium @ http://127.0.0.1:31111"
    assert [item["raw"].encode() for item in result["entries"]] == [raw]
    assert subprocess.run(cmd + entry, capture_output=True).returncode == 2
    assert output.read_bytes() == before
    output.unlink()
    assert subprocess.run(cmd + entry + entry, capture_output=True).returncode == 2
    assert not output.exists()
    selected.write_bytes(b"\xff")
    assert subprocess.run(cmd + entry, capture_output=True).returncode == 2
    assert not output.exists()
    print("PASS selected files only, exact BOM+CRLF, source/origin, no overwrite, duplicate/non-UTF8 rejected")
