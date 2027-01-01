"""Fail deployment when the published PWA entry point has missing dependencies."""
import json
from html.parser import HTMLParser
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit


class EntryPoint(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("src"):
            self.refs.append(attrs["src"])
        elif tag == "link" and attrs.get("rel") in ("manifest", "icon"):
            self.refs.append(attrs["href"])


def check(root):
    root = root.resolve()

    def asset(ref):
        url = urlsplit(ref)
        path = (root / url.path).resolve()
        if path == root:
            path = root / "index.html"
        if url.scheme or url.netloc or not path.is_relative_to(root):
            raise ValueError(f"Not a local PWA asset: {ref}")
        if not path.is_file() or path.stat().st_size == 0:
            raise ValueError(f"Missing PWA asset: {ref}")
        return path.relative_to(root).as_posix(), url.query

    for name in ("index.html", "app.js", "coach.js", "sw.js", "manifest.webmanifest", "icon.svg"):
        asset(name)

    entry = EntryPoint()
    entry.feed((root / "index.html").read_text())
    if not {"app.js", "manifest.webmanifest", "icon.svg"} <= {asset(ref)[0] for ref in entry.refs}:
        raise ValueError("PWA entry point lacks its application, manifest or icon")

    app = (root / "app.js").read_text()
    imports = re.findall(r"^\s*import\b[^\n;]*?[\"']([^\"']+)[\"']\s*;", app, re.M)
    if "coach.js" not in {asset(ref)[0] for ref in imports}:
        raise ValueError("PWA application lacks its coach module")
    registration = re.search(r"serviceWorker\.register\s*\(\s*[\"']([^\"']+)[\"']", app)
    if not registration or asset(registration.group(1))[0] != "sw.js":
        raise ValueError("PWA application lacks its service-worker registration")

    manifest = json.loads((root / "manifest.webmanifest").read_text())
    if asset(manifest["start_url"])[0] != "index.html":
        raise ValueError("Manifest start_url does not resolve to the entry point")
    if "icon.svg" not in {asset(icon["src"])[0] for icon in manifest["icons"]}:
        raise ValueError("Manifest lacks its local icon")

    worker = (root / "sw.js").read_text()
    cache = re.search(r"\bconst\s+F\s*=\s*(\[[^\]]+\])\s*;", worker)
    if not cache:
        raise ValueError("Service worker precache list is missing")
    cached = {asset(ref) for ref in json.loads(cache.group(1))}
    required = {asset(ref) for ref in entry.refs + imports}
    if not required <= cached or "index.html" not in {path for path, _ in cached}:
        raise ValueError("Service worker precache lacks entry-point references")

    for name in ("app.js", "coach.js"):
        subprocess.run(["node", "--check", "--input-type=module"], input=(root / name).read_bytes(), check=True)
    subprocess.run(["node", "--check", str(root / "sw.js")], check=True)
    print("PWA root: 6 assets, entry point, module, manifest, precache and JavaScript syntax OK")


if __name__ == "__main__":
    try:
        check(Path(sys.argv[1]))
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"PWA root check failed: {error}")
