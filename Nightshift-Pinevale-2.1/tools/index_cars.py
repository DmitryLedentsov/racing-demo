"""Build the optional static-host catalog from the same paths used by Workshop."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "assets" / "cars"
extensions = {".fbx", ".png", ".jpg", ".jpeg", ".webp"}
paths = sorted(
    path.relative_to(root).as_posix()
    for folder in [root, *(p for p in root.iterdir() if p.is_dir() and not p.is_symlink() and not p.name.startswith("."))]
    for path in folder.iterdir()
    if path.suffix.lower() in extensions and not path.name.startswith(".")
    and path.is_file() and not path.is_symlink()
)
(root / "catalog.json").write_text(json.dumps(paths, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("Indexed", sum(p.lower().endswith(".fbx") for p in paths), "cars")
