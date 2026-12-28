"""Create independent repository and Foundry release bundles. No network access."""
from pathlib import Path
import json
import shutil
import sys
import zipfile

root = Path(__file__).resolve().parent
manifest = json.loads((root / "module.json").read_text(encoding="utf-8"))
name, version = manifest["id"], manifest["version"]
out = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "dist" / f"{name}-{version}"
repo, release = out / "Repository", out / "Release"
release.mkdir(parents=True, exist_ok=True)
runtime = ["module.json", "README.md", "hexploration.css"]
runtime += [p.relative_to(root).as_posix() for p in sorted((root / "scripts").glob("*.js"))]
sources = runtime + ["build.py", "package.json"]
sources += [p.relative_to(root).as_posix() for p in sorted((root / "tests").glob("*.mjs"))]
for filename in sources:
    target = repo / filename
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / filename, target)

shutil.copyfile(root / "module.json", release / "module.json")
archive = release / f"{name}.zip"
assert manifest["download"].endswith(f"/v{version}/{archive.name}")
assert manifest["manifest"] == manifest["url"] + "/releases/latest/download/module.json"
assert set(manifest["esmodules"] + manifest["styles"]) <= set(runtime)
with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as z:
    for filename in runtime:
        z.write(root / filename, filename)
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    assert set(z.namelist()) == set(runtime)
    assert z.read("module.json") == (release / "module.json").read_bytes()
    for path in runtime:
        assert (repo / path).read_bytes() == z.read(path)
with zipfile.ZipFile(out.parent / f"{name}-{version}.zip", "w", compression=zipfile.ZIP_DEFLATED) as z:
    for filename in sources:
        z.write(repo / filename, "Repository/" + filename)
    for path in (archive, release / "module.json"):
        z.write(path, "Release/" + path.name)
print(f"Verified {name} v{version}, {len(runtime)} files in {archive}, {archive.stat().st_size} bytes")
