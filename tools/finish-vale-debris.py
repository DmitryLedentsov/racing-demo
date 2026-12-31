"""Resize the supplied debris textures after running the Blender exporter.
python3 tools/finish-vale-debris.py EXTRACTED_DIR OUTPUT_DIR
"""
import sys
from pathlib import Path
from PIL import Image, ImageChops

source, output = map(Path, sys.argv[1:])
for i, key in enumerate(('cone_a', 'cone_b', 'fallen_branch')):
    src = source / str(i)
    size = 512 if i < 2 else 1024
    def load(suffix):
        return Image.open(next(src.glob('*_' + suffix + '.jpg'))).convert('RGB').resize((size, size), Image.Resampling.LANCZOS)
    color = load('BaseColor')
    Image.blend(color, ImageChops.multiply(color, load('AO')), .55).save(output/(key+'.webp'), quality=86)
    load('Normal').save(output/(key+'_normal.webp'), quality=85)
