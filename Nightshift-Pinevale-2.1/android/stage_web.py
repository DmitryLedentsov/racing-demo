#!/usr/bin/env python3
"""Stage the runtime only. Rewrite the pinned CDN imports for offline APK use."""
import re, shutil, sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
dest=Path(sys.argv[1]).resolve()
if dest.exists(): shutil.rmtree(dest)
dest.mkdir(parents=True)
for path in ('index.html','style.css'):
    shutil.copy2(root/path,dest/path)
for path in root.glob('*.js'): shutil.copy2(path,dest/path.name)
shutil.copytree(root/'assets',dest/'assets')
three=root/'node_modules/three'
rapier=root/'node_modules/rapier'
if not three.is_dir() or not rapier.is_dir():
    raise SystemExit('Install pinned dependencies first: npm ci')
vendor=dest/'vendor'
(vendor/'three/build').mkdir(parents=True)
for path in (three/'build').glob('*.js'): shutil.copy2(path,vendor/'three/build'/path.name)
# Only include transitive addon modules imported by the game (not the whole examples tree).
addon=three/'examples/jsm'
seen=set()
def copy_addon(rel):
    src=(addon/rel).resolve()
    rel=src.relative_to(addon)
    if rel in seen: return
    seen.add(rel)
    dst=vendor/'three/examples/jsm'/rel;dst.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(src,dst)
    for dependency in re.findall(r'''(?:from\s*|import\s*)['"]([^'"]+)['"]''',src.read_text()):
        if dependency.startswith('.'): copy_addon(rel.parent/dependency)
for path in root.glob('*.js'):
    for name in re.findall(r'''['"]three/addons/([^'"]+)['"]''',path.read_text()): copy_addon(Path(name))
shutil.copy2(three/'LICENSE',vendor/'three/LICENSE')
(vendor/'rapier').mkdir()
shutil.copy2(rapier/'rapier.mjs',vendor/'rapier/rapier.mjs')
license=root/'android/licenses/RAPIER-LICENSE.txt'
if license.exists(): shutil.copy2(license,vendor/'rapier/LICENSE')
# Rapier compat embeds the wasm in this single module.
for p in (dest/'index.html',dest/'physics-dependencies.js'):
    s=p.read_text().replace('https://cdn.jsdelivr.net/npm/three@0.188.0/','./vendor/three/').replace('https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.18.0/','./vendor/rapier/')
    p.write_text(s)
print('Staged',len(list(dest.rglob('*'))),'files:',dest)
