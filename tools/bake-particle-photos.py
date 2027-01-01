"""Bake the supplied dust footage, splash EXRs and snow photographs into a game atlas."""
from pathlib import Path
from tempfile import TemporaryDirectory
import io
import subprocess
import zipfile
import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'частицы'
OUT = ROOT / 'assets/vfx'
CELL = 128
atlas = Image.new('RGBA', (CELL * 8, CELL * 8))


def make_mask(luma, alpha=None):
    rgba = np.full((*luma.shape, 4), 255, np.uint8)
    rgba[:, :, :3] = luma[:, :, None]
    rgba[:, :, 3] = luma if alpha is None else alpha
    return Image.fromarray(rgba)


def put(index, im, crop=None):
    if crop is not None:
        im = im.crop(crop)
    im.thumbnail((CELL - 8, CELL - 8), Image.Resampling.LANCZOS)
    x = (index % 8) * CELL + (CELL - im.width) // 2
    y = (index // 8) * CELL + (CELL - im.height) // 2
    atlas.paste(im, (x, y))


def bounds(images, threshold=10, margin=8):
    a = np.maximum.reduce([np.asarray(im)[:, :, 3] for im in images])
    yy, xx = np.where(a > threshold)
    return (max(0, int(xx.min()) - margin), max(0, int(yy.min()) - margin),
            min(a.shape[1], int(xx.max()) + margin + 1), min(a.shape[0], int(yy.max()) + margin + 1))


# Four separate filmed dust waves. Keep the measured evolution and shared pivot.
for first, filename, floor in [(0,'DustWave_0243_2K.mp4',203),(8,'DustWave_0246_2K.mp4',211),(48,'DustWave_0241_2K.mp4',207),(56,'DustWave_0248_2K.mp4',211)]:
    video = cv2.VideoCapture(str(SOURCE / filename))
    count = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
    frames = []
    for t in np.linspace(.09, .52, 8):
        video.set(cv2.CAP_PROP_POS_FRAMES, int(count * t))
        ok, image = video.read()
        if not ok:
            raise RuntimeError(f'Cannot read {filename}')
        image = cv2.resize(image, (512, 270), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32)
        # The footage was shot over black. Remove the narrow lit floor line.
        gray[floor:, :] = 0
        gray[floor-12:floor, :] *= np.linspace(1, 0, 12)[:, None]
        gray[:, :12] *= np.linspace(0, 1, 12)[None, :]
        gray[:, -12:] *= np.linspace(1, 0, 12)[None, :]
        gray = np.clip((gray - 3) / 120, 0, 1)
        alpha = np.uint8(gray ** 1.0 * 255)
        frames.append(make_mask(np.uint8(200 + gray * 55), alpha))
    video.release()
    crop = bounds(frames, 12)
    for i, frame in enumerate(frames):
        put(first + i, frame, crop)

# Decode the original DWAB-compressed EXRs with ImageMagick. The real alpha
# preserves the crown, sheet and separations between airborne droplets.
with TemporaryDirectory() as tmp, zipfile.ZipFile(SOURCE / 'WaterSplash-001-EXR.zip') as z:
    names = sorted(n for n in z.namelist() if n.endswith('.exr') and not n.startswith('__MACOSX'))
    frames = []
    for index in np.linspace(5, 42, 16, dtype=int):
        path = Path(tmp) / 'frame.exr'
        path.write_bytes(z.read(names[index]))
        png = subprocess.check_output(['magick', str(path), '-resize', '1024x', '-depth', '8', 'PNG32:-'])
        data = np.asarray(Image.open(io.BytesIO(png)).convert('RGBA')).copy()
        alpha = np.uint8(np.clip(data[:, :, 3].astype(np.float32) * 1.8, 0, 255))
        luminosity = np.uint8(210 + data[:, :, :3].max(axis=2).astype(np.float32) * (45 / 255))
        frames.append(make_mask(luminosity, alpha))
    crop = bounds(frames, 10, 12)
    for i, frame in enumerate(frames):
        put(16 + i, frame, crop)

# Five actual Bentley photomicrographs. Derive opacity from the photographed
# light on the crystal, retaining its translucent plates and branch details.
for i, filename in enumerate(sorted(SOURCE.glob('*Snow_crystal*.jpg'))):
    im = Image.open(filename).convert('L')
    im.thumbnail((512, 512), Image.Resampling.LANCZOS)
    gray = np.asarray(im).astype(np.float32)
    mask = np.uint8(np.clip((gray - 13) / 125, 0, 1) ** .75 * 255)
    _, labels, stats, _ = cv2.connectedComponentsWithStats((mask > 22).astype(np.uint8), 8)
    label = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    crystal = cv2.dilate((labels == label).astype(np.uint8), np.ones((5, 5), np.uint8))
    mask *= crystal
    image = make_mask(np.uint8(190 + gray / 255 * 65), mask)
    put(32 + i, image, bounds([image], 22))

# Existing photos of grass blades make small torn fragments; the original
# particle pack still supplies the rubber-smoke billows.
for i, name in enumerate(['clump0.webp', 'clump1.webp', 'clump2.webp']):
    image = Image.open(ROOT / 'assets/grass' / name).convert('RGBA')
    image.thumbnail((512, 512), Image.Resampling.LANCZOS)
    data = np.asarray(image)
    alpha = data[:, :, 3]
    image = make_mask(np.uint8(170 + data[:, :, :3].max(axis=2).astype(np.float32) / 255 * 85), alpha)
    put(37 + i, image, bounds([image], 20))
old = Image.open(OUT / 'tire-atlas.png').convert('RGBA')
for i, index in enumerate([12,13,2,3]):
    x=(index%4)*512;y=(index//4)*512;put(40 + i, old.crop((x,y,x+512,y+512)))
for i in range(4):
    put(44 + i, old.crop((i * 512, 512, (i + 1) * 512, 1024)))
atlas.save(OUT / 'particle-photos.png', optimize=True)
print('Baked particle photo atlas', atlas.size)
