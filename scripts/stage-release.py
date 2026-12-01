"""Stage a verified queue capsule and public reports. Run tests before invoking."""
import argparse
import hashlib
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("queue_run", type=Path, help="Output directory printed by npm run demo")
    args = parser.parse_args()
    queue = args.queue_run.resolve()
    capsule = queue / "capsule"
    upstream = ROOT / "artifacts" / "upstream"
    site = ROOT / "site"
    evidence = site / "evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    for slug, good, bad in (
        ("queue", queue / "verified.json", queue / "negative.json"),
        ("upstream", upstream / "report.json", upstream / "disconnected-callback.json"),
    ):
        for source, suffix, expected in ((good, "pass", True), (bad, "negative", False)):
            result = read(source)
            if (result["passed"] is not expected or len(result["cases"]) != 2
                    or any(c["passed"] is not expected or not c["donor"]["steps"] for c in result["cases"])):
                raise ValueError(f"Unexpected acceptance evidence in {source}")
            shutil.copyfile(source, evidence / f"{slug}-{suffix}.json")
    manifest = read(capsule / "actlift.manifest.json")
    for item in manifest["files"] + manifest["licenses"]:
        digest = hashlib.sha256((capsule / "source" / item["path"]).read_bytes()).hexdigest()
        if digest != item["sha256"]:
            raise ValueError(f"Unrestored source in capsule: {item['path']}")
    shutil.copyfile(queue / "trace.json", evidence / "queue-trace.json")
    shutil.copyfile(capsule / "actlift.manifest.json", evidence / "queue-manifest.json")
    shutil.copyfile(upstream / "actlift.manifest.json", evidence / "upstream-manifest.json")
    manual = ROOT / "artifacts" / "manual"
    if (manual / "report.json").exists():
        if not read(manual / "report.json")["passed"]:
            raise ValueError("Manual recording evidence did not pass")
        for name in ("trace", "report"):
            shutil.copyfile(manual / f"{name}.json", evidence / f"manual-{name}.json")
    demo = site / "demo"
    demo.mkdir(exist_ok=True)
    for item in (demo / "assets").glob("*") if (demo / "assets").is_dir() else []:
        if item.is_file() and item.name.startswith("index-"):
            item.unlink()
    shutil.copytree(capsule / "dist", demo, dirs_exist_ok=True)
    license_dir = demo / "licenses"
    license_dir.mkdir(exist_ok=True)
    for pkg in ("react", "react-dom", "scheduler"):
        shutil.copyfile(capsule / "node_modules" / pkg / "LICENSE", license_dir / f"{pkg}.txt")
    shutil.copyfile(ROOT / "LICENSE", license_dir / "queue.txt")
    release = ROOT / "artifacts" / "release"
    release.mkdir(exist_ok=True)
    version = read(ROOT / "package.json")["version"]
    archive = release / f"actlift-queue-{version}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as out:
        files = [p for p in capsule.iterdir() if p.is_file()]
        files += [p for p in (capsule / "source").rglob("*") if p.is_file()]
        for file in sorted(files):
            out.write(file, file.relative_to(capsule).as_posix())
    print(archive)


if __name__ == "__main__":
    main()
